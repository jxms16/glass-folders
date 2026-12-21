const {
  app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, screen, nativeImage, globalShortcut,
} = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const TILE = 132;                    // lado de la ficha cerrada
const PANEL = { w: 260, h: 460 };    // una columna de ancho; crece hacia la derecha
const ANIM_MS = 260;
const HUES = [
  ['Azul', 212], ['Turquesa', 182], ['Verde', 146], ['Naranja', 28],
  ['Rosa', 332], ['Violeta', 268], ['Gris', -1],
];
const HIDDEN_NAMES = new Set(['desktop.ini', 'thumbs.db', '$recycle.bin']);
const UNIQUE_ICON_EXT = new Set(['.exe', '.lnk', '.ico', '.url', '.msi', '.scr', '']);

// Windows 11 22H2+ (build 22621) soporta backgroundMaterial: 'acrylic'
const ACRYLIC_CAPABLE = process.platform === 'win32' &&
  parseInt(os.release().split('.')[2] || '0', 10) >= 22621;
const hasAcrylic = () => ACRYLIC_CAPABLE && !process.argv.includes('--no-acrylic') && !cfg.noAcrylic;

// registro de diagnóstico en %APPDATA%\glass-folders\glass-folders.log
function log(...a) {
  const line = `${new Date().toISOString()} ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`;
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'glass-folders.log'), line); } catch {}
  console.log(line.trim());
}
process.on('uncaughtException', (e) => { log('uncaughtException', e); try { dialog.showErrorBox('Glass Folders', String(e.stack || e)); } catch {} });
process.on('unhandledRejection', (e) => log('unhandledRejection', e));

if (!app.requestSingleInstanceLock()) {
  app.whenReady().then(() => {
    dialog.showErrorBox('Glass Folders', 'Ya hay una copia abierta. Búscala en la bandeja del sistema (junto al reloj) o ciérrala desde el Administrador de tareas (proceso Electron).');
    app.exit(0);
  });
}

let cfgFile;
let cfg = { tiles: [], alwaysOnTop: false };
const tiles = new Map();      // id -> registro
const byWebContents = new Map(); // webContents.id -> id
const iconCache = new Map();  // clave -> { url, img }
let tray = null;
let hiddenAll = false;
let quitting = false;

/* ---------- configuración ---------- */
function loadCfg() {
  try {
    const raw = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    if (Array.isArray(raw.tiles)) cfg = { alwaysOnTop: false, ...raw };
    return true;
  } catch { return false; }
}
let saveTimer = null;
function saveCfg() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2)); } catch (e) { console.error(e); }
  }, 250);
}

/* ---------- utilidades ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - Math.pow(1 - t, 4);

function freeSlot() {
  const wa = screen.getPrimaryDisplay().workArea;
  const step = TILE + 24;
  for (let col = 0; col < 30; col++) {
    for (let row = 0; row < 30; row++) {
      const x = wa.x + 32 + col * step;
      const y = wa.y + 32 + row * step;
      if (y + TILE > wa.y + wa.height) break;
      const busy = cfg.tiles.some((t) => Math.abs(t.x - x) < TILE && Math.abs(t.y - y) < TILE);
      if (!busy) return { x, y };
    }
  }
  return { x: wa.x + 40, y: wa.y + 40 };
}

function inside(root, sub) {
  const full = path.resolve(root, sub || '');
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

async function uniqueName(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = name; let i = 2;
  while (true) {
    try { await fsp.access(path.join(dir, candidate)); candidate = `${base} (${i++})${ext}`; }
    catch { return candidate; }
  }
}

/* ---------- ventanas ---------- */
function createTile(t) {
  const win = new BrowserWindow({
    x: Math.round(t.x), y: Math.round(t.y), width: TILE, height: TILE,
    frame: false, show: false, resizable: false, maximizable: false,
    minimizable: false, fullscreenable: false, skipTaskbar: true,
    hasShadow: true,
    backgroundColor: hasAcrylic() ? '#00000000' : '#e61a2030',
    ...(hasAcrylic() ? { backgroundMaterial: 'acrylic' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  if (cfg.alwaysOnTop) win.setAlwaysOnTop(true, 'floating');
  win.setMenuBarVisibility(false);

  const rec = { id: t.id, win, expanded: false, timer: null, watchers: new Map(), watchTimer: null, dragBase: null, moved: false };
  tiles.set(t.id, rec);
  const wcId = win.webContents.id;
  byWebContents.set(wcId, t.id);

  log('createTile', t.name, 'acrylic=' + hasAcrylic());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => { log('loaded', t.name); sendInit(rec); win.showInactive(); });
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load', code, desc));
  win.on('close', (e) => { if (!quitting && !rec.removing) { e.preventDefault(); collapse(rec); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { clearInterval(rec.timer); stopWatch(rec); byWebContents.delete(wcId); tiles.delete(t.id); });
  return rec;
}

function tileCfg(id) { return cfg.tiles.find((t) => t.id === id); }
function sendInit(rec) {
  const t = tileCfg(rec.id);
  if (!t || rec.win.isDestroyed()) return;
  rec.win.webContents.send('init', {
    id: t.id, name: t.name, hue: t.hue, path: t.path, acrylic: hasAcrylic(),
  });
}
function recFromEvent(e) { return tiles.get(byWebContents.get(e.sender.id)); }

function animate(rec, to, ms = ANIM_MS) {
  clearInterval(rec.timer);
  rec.animating = true;
  const win = rec.win;
  const from = win.getBounds();
  const t0 = Date.now();
  return new Promise((resolve) => {
    rec.timer = setInterval(() => {
      if (win.isDestroyed()) { clearInterval(rec.timer); rec.animating = false; return resolve(); }
      const p = Math.min(1, (Date.now() - t0) / ms);
      const k = ease(p);
      win.setBounds({
        x: Math.round(lerp(from.x, to.x, k)), y: Math.round(lerp(from.y, to.y, k)),
        width: Math.round(lerp(from.width, to.width, k)), height: Math.round(lerp(from.height, to.height, k)),
      });
      if (p >= 1) { clearInterval(rec.timer); rec.animating = false; resolve(); }
    }, 12);
  });
}

function expand(rec) {
  if (rec.expanded) return;
  for (const other of tiles.values()) if (other !== rec && other.expanded && !other.win.isDestroyed()) collapse(other);
  const t = tileCfg(rec.id);
  const b = rec.win.getBounds();
  rec.origin = { x: b.x, y: b.y };
  const wa = screen.getDisplayMatching(b).workArea;
  const x = clamp(b.x, wa.x + 8, wa.x + wa.width - PANEL.w - 8);
  const y = clamp(b.y, wa.y + 8, wa.y + wa.height - PANEL.h - 8);
  rec.expanded = true; rec.panelMoved = false;
  rec.win.setAlwaysOnTop(true, 'floating');
  rec.win.focus();
  rec.win.webContents.send('state', { open: true });
  animate(rec, { x, y, width: PANEL.w, height: PANEL.h });
}

function collapse(rec) {
  if (!rec.expanded) return;
  rec.expanded = false;
  stopWatch(rec);
  const b = rec.win.getBounds();
  const origin = rec.panelMoved ? { x: b.x, y: b.y } : rec.origin;
  const t = tileCfg(rec.id);
  if (t) { t.x = origin.x; t.y = origin.y; saveCfg(); }
  rec.win.webContents.send('state', { open: false });
  animate(rec, { x: origin.x, y: origin.y, width: TILE, height: TILE }).then(() => {
    if (!rec.win.isDestroyed() && !cfg.alwaysOnTop) rec.win.setAlwaysOnTop(false);
  });
}

/* ---------- observar carpeta ---------- */
function stopWatch(rec) {
  clearTimeout(rec.watchTimer);
  if (rec.watchers) for (const w of rec.watchers.values()) { try { w.close(); } catch {} }
  rec.watchers = new Map();
}
function watch(rec, dir) {
  if (!rec.watchers) rec.watchers = new Map();
  if (rec.watchers.has(dir)) return;
  try {
    const w = fs.watch(dir, () => {
      clearTimeout(rec.watchTimer);
      rec.watchTimer = setTimeout(() => {
        if (!rec.win.isDestroyed()) rec.win.webContents.send('changed');
      }, 150);
    });
    w.on('error', () => { try { w.close(); } catch {} rec.watchers && rec.watchers.delete(dir); });
    rec.watchers.set(dir, w);
  } catch {}
}

/* ---------- IPC ---------- */
ipcMain.handle('tile:info', (e) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  return t ? { id: t.id, name: t.name, hue: t.hue, path: t.path, acrylic: hasAcrylic() } : null;
});

ipcMain.handle('tile:list', async (e, sub) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t) return { entries: [], error: 'no-tile' };
  const dir = inside(t.path, sub);
  if (!dir) return { entries: [], error: 'denied' };
  try {
    const items = await fsp.readdir(dir, { withFileTypes: true });
    const entries = [];
    for (const it of items) {
      if (it.name.startsWith('.') || HIDDEN_NAMES.has(it.name.toLowerCase())) continue;
      const isDir = it.isDirectory();
      const ext = isDir ? '' : path.extname(it.name).toLowerCase();
      entries.push({ name: it.name, dir: isDir, ext, url: pathToFileURL(path.join(dir, it.name)).href });
    }
    entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1));
    if (rec.expanded) watch(rec, dir);
    return { entries, total: entries.length };
  } catch (err) {
    return { entries: [], error: err.code || 'error' };
  }
});

ipcMain.handle('tile:icon', async (e, sub, name) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t) return null;
  const dir = inside(t.path, sub); if (!dir) return null;
  const full = path.join(dir, String(name));
  if (!inside(t.path, path.relative(t.path, full))) return null;
  const ext = path.extname(full).toLowerCase();
  const key = UNIQUE_ICON_EXT.has(ext) ? full : ext;
  if (iconCache.has(key)) return iconCache.get(key).url;
  try {
    if (badIcons.has(full)) return null;
    const img = await queueIcon(async () => {
      if (badIcons.has(full)) return null;
      try { fs.writeFileSync(udFile('icon-pending.txt'), full); } catch {}
      log('icon>', full);
      const r = await resolveIcon(full, ext);
      try { fs.unlinkSync(udFile('icon-pending.txt')); } catch {}
      log('icon<', full, r && !r.isEmpty() ? 'ok' : 'vacío');
      return r;
    });
    if (!img || img.isEmpty()) return null;
    const url = img.toDataURL();
    iconCache.set(key, { url, img });
    return url;
  } catch { return null; }
});

// Si un archivo tumba la app al leer su icono, queda anotado y la próxima vez se omite
let badIcons = new Set();
const udFile = (n) => path.join(app.getPath('userData'), n);
function saveBad() { try { fs.writeFileSync(udFile('icon-bad.json'), JSON.stringify([...badIcons])); } catch {} }
function loadBad() {
  try { badIcons = new Set(JSON.parse(fs.readFileSync(udFile('icon-bad.json'), 'utf8'))); } catch {}
  try {
    const p = fs.readFileSync(udFile('icon-pending.txt'), 'utf8').trim();
    if (p) { badIcons.add(p); saveBad(); log('icono problemático, se omitirá:', p); }
    fs.unlinkSync(udFile('icon-pending.txt'));
  } catch {}
}
let iconChain = Promise.resolve();
function queueIcon(fn) { const p = iconChain.then(fn, fn); iconChain = p.catch(() => {}); return p; }

const expandEnv = (p) => String(p || '').replace(/%([^%]+)%/g, (m, v) => process.env[v] || m).replace(/^"|"$/g, '');

async function iconFromFile(p) {
  if (!p) return null;
  try {
    if (!fs.existsSync(p)) return null;
    if (path.extname(p).toLowerCase() === '.ico') {
      const ico = nativeImage.createFromPath(p);
      if (!ico.isEmpty()) return ico;
    }
    const img = await app.getFileIcon(p, { size: 'large' });
    return img.isEmpty() ? null : img;
  } catch { return null; }
}

// Para accesos directos (.lnk) y de Internet (.url) usa el icono del programa o juego al que apuntan
async function resolveIcon(full, ext) {
  if ((ext === '.lnk' || ext === '.url') && process.platform === 'win32') {
    // la imagen que muestra el Explorador para ese acceso directo
    try {
      const th = await nativeImage.createThumbnailFromPath(full, { width: 64, height: 64 });
      if (th && !th.isEmpty()) return th;
    } catch (e) { log('thumbnail falló', full, e.message); }
  }
  if (ext === '.lnk' && process.platform === 'win32') {
    try {
      const l = shell.readShortcutLink(full);
      const fromIcon = await iconFromFile(expandEnv(l.icon));
      if (fromIcon) return fromIcon;
      const fromTarget = await iconFromFile(expandEnv(l.target));
      if (fromTarget) return fromTarget;
    } catch {}
  } else if (ext === '.url') {
    try {
      const txt = await fsp.readFile(full, 'utf8');
      const m = txt.match(/^IconFile=(.+)$/im);
      const fromIcon = m && await iconFromFile(expandEnv(m[1].trim()));
      if (fromIcon) return fromIcon;
    } catch {}
  }
  return app.getFileIcon(full, { size: 'large' });
}

ipcMain.handle('tile:open', async (e, sub, name) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t) return 'no-tile';
  const dir = inside(t.path, sub); if (!dir) return 'denied';
  const full = path.join(dir, String(name));
  if (!inside(t.path, path.relative(t.path, full))) return 'denied';
  return shell.openPath(full);
});

ipcMain.handle('tile:drop', async (e, sub, paths) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t || !Array.isArray(paths)) return 0;
  const dest = inside(t.path, sub); if (!dest) return 0;
  let n = 0;
  for (const src of paths) {
    try {
      if (typeof src !== 'string' || !path.isAbsolute(src)) continue;
      if (path.resolve(path.dirname(src)) === path.resolve(dest)) continue; // ya está ahí
      if (path.resolve(dest).startsWith(path.resolve(src) + path.sep)) continue; // no copiar en sí misma
      const name = await uniqueName(dest, path.basename(src));
      const target = path.join(dest, name);
      const rel = path.relative(t.path, src);
      const fromInside = rel && !rel.startsWith('..') && !path.isAbsolute(rel);
      if (fromInside) {            // reorganizar dentro de la misma ficha = mover
        try { await fsp.rename(src, target); }
        catch (err) {
          if (err.code !== 'EXDEV') throw err;
          await fsp.cp(src, target, { recursive: true, errorOnExist: true, force: false });
          await fsp.rm(src, { recursive: true, force: true });
        }
      } else {
        await fsp.cp(src, target, { recursive: true, errorOnExist: true, force: false });
      }
      n++;
    } catch (err) { console.error('drop', err.message); }
  }
  return n;
});

ipcMain.handle('tile:newfolder', async (e, sub) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t) return false;
  const dir = inside(t.path, sub); if (!dir) return false;
  try {
    const name = await uniqueName(dir, 'Nueva carpeta');
    await fsp.mkdir(path.join(dir, name));
    return name;
  } catch { return false; }
});

ipcMain.handle('tile:renameentry', async (e, sub, oldName, newName) => {
  const rec = recFromEvent(e); const t = rec && tileCfg(rec.id);
  if (!t) return false;
  const dir = inside(t.path, sub); if (!dir) return false;
  const clean = String(newName || '').trim();
  if (!clean || clean === oldName || /[\\/:*?"<>|]/.test(clean) || clean.endsWith('.')) return false;
  const from = path.join(dir, String(oldName)); const to = path.join(dir, clean);
  if (!inside(t.path, path.relative(t.path, from)) || !inside(t.path, path.relative(t.path, to))) return false;
  try { await fsp.access(to); return false; } catch {}
  try { await fsp.rename(from, to); return true; } catch { return false; }
});

ipcMain.on('tile:toggle', (e) => { const r = recFromEvent(e); if (r) (r.expanded ? collapse(r) : expand(r)); });
ipcMain.on('tile:setwidth', (e, w) => {
  const r = recFromEvent(e); if (!r || !r.expanded || r.win.isDestroyed()) return;
  const b = r.win.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const width = clamp(Math.round(Number(w) || PANEL.w), PANEL.w, wa.width - 16);
  const x = clamp(b.x, wa.x + 8, wa.x + wa.width - width - 8);
  animate(r, { x, y: b.y, width, height: PANEL.h }, 230);
});
ipcMain.on('tile:collapse', (e) => { const r = recFromEvent(e); if (r) collapse(r); });
ipcMain.on('tile:explorer', (e) => { const r = recFromEvent(e); const t = r && tileCfg(r.id); if (t) shell.openPath(t.path); });

ipcMain.on('tile:rename', (e, name) => {
  const r = recFromEvent(e); const t = r && tileCfg(r.id);
  if (!t) return;
  const clean = String(name || '').trim().slice(0, 40);
  if (clean) { t.name = clean; saveCfg(); sendInit(r); }
});

// arrastrar la ventana (el renderer envía deltas respecto al punto de inicio)
ipcMain.on('tile:dragstart', (e) => { const r = recFromEvent(e); if (r) { r.dragBase = r.win.getBounds(); r.moved = false; } });
ipcMain.on('tile:dragmove', (e, dx, dy) => {
  const r = recFromEvent(e); if (!r || !r.dragBase) return;
  r.moved = true;
  const b = r.dragBase;
  r.win.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: b.width, height: b.height });
});
ipcMain.on('tile:dragend', (e, moved) => {
  const r = recFromEvent(e); if (!r) return;
  r.dragBase = null;
  if (!moved) return;
  const b = r.win.getBounds();
  if (r.expanded) { r.panelMoved = true; return; }
  const t = tileCfg(r.id);
  if (t) { t.x = b.x; t.y = b.y; saveCfg(); }
});

// arrastrar un archivo del panel hacia fuera (a otra ventana o al escritorio)
ipcMain.on('tile:filedrag', (e, sub, name) => {
  const r = recFromEvent(e); const t = r && tileCfg(r.id);
  if (!t) return;
  const dir = inside(t.path, sub); if (!dir) return;
  const full = path.join(dir, String(name));
  if (!inside(t.path, path.relative(t.path, full))) return;
  const ext = path.extname(full).toLowerCase();
  const cached = iconCache.get(UNIQUE_ICON_EXT.has(ext) ? full : ext);
  const icon = cached ? cached.img : trayImage();
  try { e.sender.startDrag({ file: full, icon }); } catch (err) { console.error(err.message); }
});

/* ---------- menús ---------- */
function tileMenu(rec) {
  const t = tileCfg(rec.id);
  return Menu.buildFromTemplate([
    { label: 'Abrir en el Explorador', click: () => shell.openPath(t.path) },
    { label: 'Nueva carpeta', click: async () => {
        await ipcNewFolder(rec);
      } },
    { label: 'Cambiar nombre…', click: () => rec.win.webContents.send('rename') },
    { label: 'Color', submenu: HUES.map(([label, hue]) => ({
        label, type: 'radio', checked: t.hue === hue,
        click: () => { t.hue = hue; saveCfg(); sendInit(rec); },
      })) },
    { type: 'separator' },
    { label: 'Añadir otra carpeta…', click: addFolderDialog },
    { label: 'Quitar del escritorio', click: () => removeTile(rec.id) },
  ]);
}
async function ipcNewFolder(rec) {
  const t = tileCfg(rec.id);
  try { await fsp.mkdir(path.join(t.path, await uniqueName(t.path, 'Nueva carpeta'))); } catch {}
  if (!rec.win.isDestroyed()) rec.win.webContents.send('changed');
}
ipcMain.on('tile:menu', (e) => { const r = recFromEvent(e); if (r) tileMenu(r).popup({ window: r.win }); });

ipcMain.on('tile:menucol', (e, sub) => {
  const r = recFromEvent(e); const t = r && tileCfg(r.id);
  if (!t) return;
  const dir = inside(t.path, sub); if (!dir) return;
  Menu.buildFromTemplate([
    { label: 'Nueva carpeta aquí', click: async () => {
        try { await fsp.mkdir(path.join(dir, await uniqueName(dir, 'Nueva carpeta'))); } catch {}
        if (!r.win.isDestroyed()) r.win.webContents.send('changed');
      } },
    { label: 'Abrir esta carpeta en el Explorador', click: () => shell.openPath(dir) },
    { type: 'separator' },
    { label: 'Añadir otra carpeta al escritorio…', click: addFolderDialog },
  ]).popup({ window: r.win });
});

ipcMain.on('tile:menuentry', (e, sub, name, isDir) => {
  const r = recFromEvent(e); const t = r && tileCfg(r.id);
  if (!t) return;
  const dir = inside(t.path, sub); if (!dir) return;
  const full = path.join(dir, String(name));
  if (!inside(t.path, path.relative(t.path, full))) return;
  Menu.buildFromTemplate([
    { label: isDir ? 'Abrir carpeta' : 'Abrir', click: () => (isDir ? r.win.webContents.send('navigate', { sub, name }) : shell.openPath(full)) },
    ...(isDir ? [{ label: 'Nueva carpeta dentro', click: async () => {
        try { await fsp.mkdir(path.join(full, await uniqueName(full, 'Nueva carpeta'))); } catch {}
        if (!r.win.isDestroyed()) r.win.webContents.send('changed');
      } }] : []),
    { label: 'Cambiar nombre', click: () => r.win.webContents.send('renameentry', { sub, name }) },
    { label: 'Mostrar en el Explorador', click: () => shell.showItemInFolder(full) },
    { label: 'Copiar ruta', click: () => require('electron').clipboard.writeText(full) },
    { type: 'separator' },
    { label: 'Mover a la papelera', click: async () => {
        try { await shell.trashItem(full); } catch (err) { console.error(err.message); }
        if (!r.win.isDestroyed()) r.win.webContents.send('changed');
      } },
  ]).popup({ window: r.win });
});

/* ---------- altas y bajas ---------- */
function addTile(folderPath, extra = {}) {
  const slot = freeSlot();
  const t = {
    id: crypto.randomUUID(), path: folderPath,
    name: path.basename(folderPath) || folderPath,
    hue: HUES[cfg.tiles.length % (HUES.length - 1)][1],
    x: slot.x, y: slot.y, ...extra,
  };
  cfg.tiles.push(t); saveCfg();
  return createTile(t);
}
async function addFolderDialog() {
  const res = await dialog.showOpenDialog({ title: 'Elige una carpeta para el escritorio', properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths[0]) return;
  if (cfg.tiles.some((t) => path.resolve(t.path) === path.resolve(res.filePaths[0]))) return;
  addTile(res.filePaths[0]);
}
function removeTile(id) {
  const rec = tiles.get(id);
  cfg.tiles = cfg.tiles.filter((t) => t.id !== id); saveCfg();
  if (rec) { rec.removing = true; stopWatch(rec); rec.win.destroy(); }
}

/* ---------- visibles solo en el escritorio ---------- */
let GetForegroundWindow = null; let GetClassNameW = null;
function initDesktopWatch() {
  if (process.platform !== 'win32') return;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    GetForegroundWindow = user32.func('void *__stdcall GetForegroundWindow()');
    GetClassNameW = user32.func('int __stdcall GetClassNameW(void *hWnd, _Out_ uint8_t *buf, int max)');
    log('desktop-watch listo');
  } catch (e) { GetForegroundWindow = null; log('desktop-watch no disponible', e); }
}
const NEUTRAL = new Set(['Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'TopLevelWindowForTaskbar', 'TaskListThumbnailWnd',
  'NotifyIconOverflowWindow', 'TrayShowDesktopButtonWClass', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow',
  'Shell_InputSwitchTopLevelWindow', 'ForegroundStaging', 'MultitaskingViewFrame', 'XamlWindow']);
function liveTiles() { return [...tiles.values()].filter((r) => r.win && !r.win.isDestroyed()); }
let desktopHidden = false;
let manualShow = false;   // mostradas a propósito con el atajo: no ocultar hasta volver al escritorio
let graceUntil = Date.now() + 5000;
// Sin transparencia animada: las ventanas acrílicas de Windows 11 no la soportan bien. Solo mostrar / ocultar.
function fadeTo(rec, target, done) {
  const w = rec.win; if (w.isDestroyed()) return;
  clearInterval(rec.fade); rec.fading = false;
  try {
    if (target > 0) {
      if (w.getOpacity() < 1) w.setOpacity(1);
      if (cfg.alwaysOnTop || rec.expanded) w.setAlwaysOnTop(true, 'floating');
      w.showInactive(); w.moveTop();
    } else w.hide();
  } catch (e) { log('fadeTo error', e); }
  if (done) done();
}
function dumpTiles(why) {
  log('estado', why, liveTiles().map((r) => { const b = r.win.getBounds(); return { n: (tileCfg(r.id) || {}).name, vis: r.win.isVisible(), op: r.win.getOpacity(), x: b.x, y: b.y, w: b.width, h: b.height, exp: r.expanded, top: r.win.isAlwaysOnTop() }; }));
}
function setDesktopVisible(vis) {
  if (vis === !desktopHidden) return;
  desktopHidden = !vis;
  log('escritorio', vis ? 'visible' : 'oculto');
  setTimeout(() => dumpTiles(vis ? 'tras mostrar' : 'tras ocultar'), 500);
  if (hiddenAll) return;
  for (const r of liveTiles()) {
    if (vis) { fadeTo(r, 1); }
    else { if (r.expanded) collapse(r); fadeTo(r, 0); }
  }
}
// Autocorrección: si el estado dice "visibles" pero alguna ficha no lo está (o quedó fuera de sitio), se repone
function reconcile() {
  const want = !hiddenAll && !desktopHidden;
  for (const r of liveTiles()) {
    if (want && !r.fading && !r.win.isVisible()) { log('reponer ficha', r.id); fadeTo(r, 1); }
    if (want && !r.expanded && !r.animating) {
      const t = tileCfg(r.id); const b = r.win.getBounds();
      if (t && (b.width !== TILE || b.height !== TILE || b.x !== Math.round(t.x) || b.y !== Math.round(t.y)) && !r.dragBase) {
        log('recolocar ficha', t.name, b); r.win.setBounds({ x: Math.round(t.x), y: Math.round(t.y), width: TILE, height: TILE });
      }
    }
  }
}
let neutralSince = 0;
function pollForeground() {
  if (!GetForegroundWindow || cfg.desktopOnly === false || hiddenAll) return;
  if (Date.now() < graceUntil) return;
  try {
    if (BrowserWindow.getFocusedWindow()) return setDesktopVisible(true);
    const fw = GetForegroundWindow(); if (!fw) return;
    const buf = Buffer.alloc(512);
    const n = GetClassNameW(fw, buf, 256);
    const cls = buf.toString('utf16le', 0, n * 2);
    const onDesktop = cls === 'Progman' || cls === 'WorkerW';
    if (manualShow) { if (onDesktop) manualShow = false; return; }
    const isTray = cls === 'Shell_TrayWnd' || cls === 'Shell_SecondaryTrayWnd' || cls === 'TopLevelWindowForTaskbar';
    if (onDesktop) { neutralSince = 0; setDesktopVisible(true); }
    else if (isTray) {      // foco en la barra de tareas más de un instante = ya estás en el escritorio
      if (!neutralSince) neutralSince = Date.now();
      else if (Date.now() - neutralSince > 1200) setDesktopVisible(true);
    } else if (!NEUTRAL.has(cls)) { neutralSince = 0; setDesktopVisible(false); }
    reconcile();
  } catch (e) { log('poll error', e); GetForegroundWindow = null; }
}

/* ---------- bandeja y atajos ---------- */
let trayImg = null;
function trayImage() {
  if (!trayImg) {
    const p = path.join(__dirname, 'assets', 'tray.png');
    trayImg = fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
  }
  return trayImg;
}
function anyVisible() { return liveTiles().some((r) => r.win.isVisible()); }
function showAll() {
  hiddenAll = false; desktopHidden = false; manualShow = true; graceUntil = Date.now() + 3000;
  for (const r of liveTiles()) { fadeTo(r, 1); r.win.moveTop(); }
}
function toFront() { showAll(); }
function toggleAll() {
  if (anyVisible()) {
    hiddenAll = true; manualShow = false;
    for (const r of liveTiles()) { if (r.expanded) collapse(r); fadeTo(r, 0); }
  } else showAll();
}
function loginOpts() { return { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] }; }
function buildTray() {
  tray = new Tray(trayImage());
  tray.setToolTip('Glass Folders');
  const rebuild = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Añadir carpeta…', click: addFolderDialog },
    { label: 'Traer todas al frente', click: toFront },
    { label: 'Mostrar / ocultar todas  (Ctrl+Alt+D)', click: toggleAll },
    { type: 'separator' },
    ...(GetForegroundWindow ? [{ label: 'Mostrar solo en el escritorio', type: 'checkbox', checked: cfg.desktopOnly !== false, click: (m) => {
        cfg.desktopOnly = m.checked; saveCfg(); if (!m.checked) setDesktopVisible(true);
      } }] : []),
    { label: 'Siempre encima de otras ventanas', type: 'checkbox', checked: !!cfg.alwaysOnTop, click: (m) => {
        cfg.alwaysOnTop = m.checked; saveCfg();
        for (const r of liveTiles()) r.win.setAlwaysOnTop(m.checked || r.expanded, 'floating');
      } },
    ...(ACRYLIC_CAPABLE ? [{ label: 'Efecto acrílico (reiniciar para aplicar)', type: 'checkbox', checked: !cfg.noAcrylic, click: (m) => { cfg.noAcrylic = !m.checked; saveCfg(); } }] : []),
    { label: 'Iniciar con Windows', type: 'checkbox', checked: app.getLoginItemSettings(loginOpts()).openAtLogin, click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked, ...loginOpts() }) },
    { type: 'separator' },
    { label: 'Salir', click: () => { quitting = true; app.quit(); } },
  ]));
  rebuild();
  tray.on('click', toFront);
}

/* ---------- arranque ---------- */
app.on('second-instance', toFront);
app.on('window-all-closed', () => { /* se queda en la bandeja */ });
app.on('before-quit', () => { quitting = true; log('before-quit'); });
app.on('quit', (_e, code) => log('quit code', code));
app.on('render-process-gone', (_e, _wc, d) => log('render-process-gone', d));
app.on('child-process-gone', (_e, d) => log('child-process-gone', d));
app.on('will-quit', () => globalShortcut.unregisterAll());

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  cfgFile = path.join(app.getPath('userData'), 'tiles.json');
  loadBad();
  log('ready', process.versions.electron, os.release(), 'acrylicCapable=' + ACRYLIC_CAPABLE);
  const existed = loadCfg();
  if (!existed || cfg.tiles.length === 0) {
    cfg.tiles = [];
    for (const [key, hue] of [['documents', 212], ['downloads', 146], ['pictures', 332]]) {
      try {
        const p = app.getPath(key);
        if (fs.existsSync(p)) {
          const s = freeSlot();
          cfg.tiles.push({ id: crypto.randomUUID(), path: p, name: path.basename(p), hue, x: s.x, y: s.y });
        }
      } catch {}
    }
    saveCfg();
  }
  for (const t of cfg.tiles) if (fs.existsSync(t.path)) createTile(t);
  initDesktopWatch();
  buildTray();
  setInterval(pollForeground, 300);
  globalShortcut.register('Control+Alt+D', toggleAll);
});
