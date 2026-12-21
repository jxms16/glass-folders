'use strict';

const $ = (s) => document.querySelector(s);
const COL_W = 260;
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif']);
const UNIQUE_ICON_EXT = new Set(['.exe', '.lnk', '.ico', '.url', '.msi', '.scr', '']);
const HIDE_EXT = new Set(['.lnk', '.url']);

// cols[0] = raíz de la ficha; cada carpeta que eliges abre una columna nueva a la derecha
const st = { info: null, open: false, cols: [], cur: null }; // cur = elemento seleccionado (para F2)
const iconMemo = new Map();
let editing = false;
let refreshSeq = 0;

const joinSub = (sub, name) => (sub ? sub + '/' + name : name);
const shownName = (e) => (HIDE_EXT.has(e.ext) ? e.name.slice(0, -e.ext.length) : e.name);

/* ---------- eventos desde el proceso principal ---------- */
api.onInit((info) => {
  st.info = info;
  $('#label').textContent = info.name;
  $('#ptitle').textContent = info.name;
  const r = document.documentElement;
  r.style.setProperty('--h', info.hue < 0 ? 215 : info.hue);
  if (info.hue < 0) r.style.removeProperty('--s'); else r.style.setProperty('--s', (info.sat || 85) + '%');
  r.style.setProperty('--z', (info.size || 132) / 132);
  r.classList.toggle('neutral', info.hue < 0);
  r.className = r.className.replace(/\bsty-\S+/g, '').trim(); r.classList.add('sty-' + (info.style || 'glass'));
  r.classList.toggle('solid', !info.acrylic && !info.noBg);
  r.classList.toggle('nobg', !!info.noBg);
  if (!st.cols.length) resetCols(); else renderCols();
});
api.onState(({ open }) => {
  st.open = open;
  document.body.classList.toggle('open', open);
  resetCols();
});
api.onChanged(() => { if (!editing) refreshAll(); });
api.onRename(startTileRename);
api.onRenameEntry(({ sub, name }) => startEntryRename(sub, name));
api.onNavigate(({ sub, name }) => {
  const i = st.cols.findIndex((c) => c.sub === sub);
  if (i >= 0) selectFolder(i, name);
});

/* ---------- datos ---------- */
async function resetCols() {
  st.cols = [{ sub: '', entries: [], sel: null, scroll: 0 }];
  st.cur = null;
  const res = await api.list('');
  st.cols[0].entries = res.entries || [];
  st.cols[0].total = res.total ?? st.cols[0].entries.length;
  st.cols[0].error = res.error;
  renderCols(); renderPeeks(); updateBadge();
}

async function refreshAll() {
  const seq = ++refreshSeq;
  for (let i = 0; i < st.cols.length; i++) {
    const c = st.cols[i];
    const res = await api.list(c.sub);
    if (seq !== refreshSeq) return;
    if (res.error && i > 0) { st.cols.length = i; st.cols[i - 1].sel = null; break; }
    c.entries = res.entries || []; c.total = res.total ?? c.entries.length; c.error = res.error;
    if (c.sel && !c.entries.some((e) => e.dir && e.name === c.sel)) { c.sel = null; st.cols.length = i + 1; break; }
  }
  renderCols(); renderPeeks(); updateBadge(); syncWidth();
}

function updateBadge() {
  const n = st.cols[0] ? st.cols[0].total : 0;
  $('#badge').textContent = n ? String(n) : '';
}

async function iconFor(sub, entry) {
  const key = UNIQUE_ICON_EXT.has(entry.ext) ? null : entry.ext;
  if (key && iconMemo.has(key)) return iconMemo.get(key);
  const url = await api.icon(sub, entry.name);
  if (key && url) iconMemo.set(key, url);
  return url;
}

function syncWidth() { if (st.open) api.setWidth(st.cols.length * COL_W); }

/* ---------- ficha cerrada: vista previa ---------- */
function renderPeeks() {
  const box = $('#peeks');
  const root = st.cols[0]; if (!root) return;
  const files = root.entries.filter((e) => !e.dir).slice(0, 3);
  const list = files.length ? files : root.entries.filter((e) => e.dir).slice(0, 3);
  box.replaceChildren();
  list.forEach((e, i) => {
    const d = document.createElement('div');
    d.className = 'peek p' + i;
    box.appendChild(d);
    if (IMG_EXT.has(e.ext)) { const img = new Image(); img.src = e.url; img.loading = 'lazy'; d.appendChild(img); }
    else if (e.dir) d.style.setProperty('background', 'hsla(var(--h) 80% 75% / .9)');
    else iconFor('', e).then((u) => { if (u) d.style.setProperty('background-image', `url(${u})`); });
  });
}

/* ---------- columnas ---------- */
function renderCols() {
  const wrap = $('#cols');
  [...wrap.children].forEach((el, i) => { if (st.cols[i]) st.cols[i].scroll = el.querySelector('.col-list').scrollTop; });
  wrap.replaceChildren();
  st.cols.forEach((c, i) => wrap.appendChild(buildCol(c, i)));
  st.cols.forEach((c, i) => { const el = wrap.children[i]; if (el) el.querySelector('.col-list').scrollTop = c.scroll || 0; c.fresh = false; });
}

function colTitle(c) {
  if (!c.sub) return st.info ? st.info.name : '';
  return c.sub.split('/').pop();
}

function buildCol(c, i) {
  const col = document.createElement('div');
  col.className = 'col' + (c.fresh ? ' fresh' : '');
  col.dataset.i = i; col.dataset.sub = c.sub;

  const head = document.createElement('div'); head.className = 'col-head';
  const t = document.createElement('span'); t.className = 'col-title'; t.textContent = colTitle(c);
  const add = document.createElement('button'); add.className = 'mini-btn add'; add.title = 'Nueva carpeta aquí';
  add.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  add.onclick = async (ev) => {
    ev.stopPropagation();
    const name = await api.newFolder(c.sub);
    await refreshAll();
    if (name) startEntryRename(c.sub, name);
  };
  head.append(t, add);

  const list = document.createElement('div'); list.className = 'col-list';
  c.entries.slice(0, 600).forEach((e, k) => list.appendChild(buildRow(c, i, e, k)));
  if (!c.entries.length) {
    const em = document.createElement('div'); em.className = 'col-empty';
    em.textContent = c.error ? 'No se puede leer' : 'Vacía';
    const sm = document.createElement('small'); sm.textContent = c.error ? '' : 'Arrastra cosas aquí';
    em.appendChild(sm); list.appendChild(em);
  }
  col.append(head, list);
  return col;
}

function buildRow(c, i, e, k) {
  const row = document.createElement('div');
  row.className = 'row' + (c.sel === e.name || isCur(c.sub, e.name) ? ' sel' : '');
  row.style.setProperty('--k', Math.min(k, 14));
  row.draggable = true; row.dataset.name = e.name; row.dataset.dir = e.dir ? '1' : ''; row.title = e.name;

  const ic = document.createElement('div'); ic.className = 'ric';
  if (e.dir) ic.innerHTML = '<div class="rf"><i class="b"></i><i class="t"></i><i class="f"></i></div>';
  else if (IMG_EXT.has(e.ext)) { const img = new Image(); img.className = 'thumb'; img.src = e.url; img.loading = 'lazy'; img.draggable = false; ic.appendChild(img); }
  else {
    const ph = document.createElement('div'); ph.className = 'gf'; ic.appendChild(ph);
    iconFor(c.sub, e).then((u) => { if (!u) return; const img = new Image(); img.src = u; img.draggable = false; ph.replaceWith(img); });
  }
  const nm = document.createElement('div'); nm.className = 'rn'; nm.textContent = shownName(e);
  row.append(ic, nm);
  if (e.dir) { const ch = document.createElement('span'); ch.className = 'chev'; ch.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'; row.appendChild(ch); }
  return row;
}

const isCur = (sub, name) => !!st.cur && st.cur.sub === sub && st.cur.name === name;
function setCur(sub, name) {
  st.cur = { sub, name };
  document.querySelectorAll('.col').forEach((col) => {
    const c = st.cols[+col.dataset.i];
    col.querySelectorAll('.row').forEach((r) => r.classList.toggle('sel', (c && c.sel === r.dataset.name) || isCur(col.dataset.sub, r.dataset.name)));
  });
}

function selectFolder(i, name) {
  const c = st.cols[i]; if (!c) return;
  if (c.sel === name) { c.sel = null; st.cols.length = i + 1; renderCols(); syncWidth(); return; }
  c.sel = name; st.cols.length = i + 1;
  const sub = joinSub(c.sub, name);
  const next = { sub, entries: [], sel: null, scroll: 0, fresh: true };
  st.cols.push(next);
  syncWidth();
  api.list(sub).then((res) => {
    if (!st.cols.includes(next)) return;
    next.entries = res.entries || []; next.total = res.total; next.error = res.error;
    renderCols();
    const wrap = $('#cols'); setTimeout(() => wrap.scrollTo({ left: wrap.scrollWidth, behavior: 'smooth' }), 60);
  });
  renderCols();
}

function closeLastCol() {
  if (st.cols.length > 1) { st.cols.length -= 1; st.cols[st.cols.length - 1].sel = null; renderCols(); syncWidth(); }
  else api.collapse();
}

$('#cols').addEventListener('click', (ev) => {
  if (editing) return;
  const row = ev.target.closest('.row'); if (!row) return;
  const i = +row.closest('.col').dataset.i;
  const c = st.cols[i];
  st.cur = { sub: c.sub, name: row.dataset.name };
  if (row.dataset.dir) selectFolder(i, row.dataset.name);
  else { setCur(c.sub, row.dataset.name); api.open(c.sub, row.dataset.name); }
});
$('#cols').addEventListener('dragstart', (ev) => {
  const row = ev.target.closest('.row'); if (!row) return;
  ev.preventDefault();
  api.fileDrag(row.closest('.col').dataset.sub, row.dataset.name);
});
$('#close').onclick = () => api.collapse();
$('#explorer').onclick = () => api.showInExplorer();

addEventListener('keydown', (e) => {
  if (!st.open || editing) return;
  if (e.key === 'F2' && st.cur) { e.preventDefault(); startEntryRename(st.cur.sub, st.cur.name); return; }
  if (e.key === 'Escape' || e.key === 'Backspace') closeLastCol();
});

/* ---------- arrastrar la ventana / clic en la ficha ---------- */
let drag = null;
addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const onTile = !st.open;
  const onBar = st.open && e.target.closest('#bar') && !e.target.closest('button');
  if (!onTile && !onBar) return;
  if (e.target.closest('#rename')) return;
  drag = { sx: e.screenX, sy: e.screenY, moved: false };
  document.documentElement.setPointerCapture?.(e.pointerId);
  api.dragStart();
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.screenX - drag.sx, dy = e.screenY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
  if (drag.moved) api.dragMove(dx, dy);
});
addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  api.dragEnd(d.moved);
  if (!d.moved && !st.open) api.toggle();
});
addEventListener('dblclick', (e) => { if (st.open && e.target.closest('#bar') && !e.target.closest('button')) api.collapse(); });

/* ---------- menús contextuales ---------- */
addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const row = st.open ? e.target.closest('.row') : null;
  const col = st.open ? e.target.closest('.col') : null;
  if (row) { setCur(col.dataset.sub, row.dataset.name); api.menuEntry(col.dataset.sub, row.dataset.name, !!row.dataset.dir); }
  else if (col) api.menuColumn(col.dataset.sub);
  else api.menuTile();
});

/* ---------- renombrar elementos ---------- */
function startEntryRename(sub, name) {
  const col = [...document.querySelectorAll('.col')].find((c) => c.dataset.sub === sub);
  const row = col && [...col.querySelectorAll('.row')].find((r) => r.dataset.name === name);
  if (!row) return;
  editing = true;
  row.scrollIntoView({ block: 'nearest' });
  const nm = row.querySelector('.rn');
  const inp = document.createElement('input');
  inp.className = 'entry-input'; inp.value = name; inp.spellcheck = false; inp.maxLength = 120;
  nm.replaceWith(inp);
  row.draggable = false;
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (save && v && v !== name && await api.renameEntry(sub, name, v)) st.cur = { sub, name: v };
    editing = false;
    refreshAll();
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', (e) => e.stopPropagation());
  setTimeout(() => { inp.focus(); const dot = name.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 && !row.dataset.dir ? dot : name.length); }, 30);
}

/* ---------- renombrar la ficha ---------- */
function startTileRename() {
  const inp = $('#rename'), lbl = $('#label');
  if (st.open) api.collapse();
  inp.value = st.info.name; inp.hidden = false; lbl.hidden = true;
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
}
function endTileRename(save) {
  const inp = $('#rename');
  if (inp.hidden) return;
  inp.hidden = true; $('#label').hidden = false;
  if (save && inp.value.trim()) api.rename(inp.value.trim());
}
$('#rename').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') endTileRename(true);
  if (e.key === 'Escape') endTileRename(false);
  e.stopPropagation();
});
$('#rename').addEventListener('blur', () => endTileRename(true));

/* ---------- soltar: ves en qué columna o carpeta cae ---------- */
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
function dropTarget(e) {
  if (!st.open) return { sub: '', el: null };
  const row = e.target.closest('.row');
  const col = e.target.closest('.col');
  if (row && row.dataset.dir && col) return { sub: joinSub(col.dataset.sub, row.dataset.name), el: row };
  if (col) return { sub: col.dataset.sub, el: col };
  return { sub: st.cols.length ? st.cols[st.cols.length - 1].sub : '', el: null };
}
const clearDT = () => document.querySelectorAll('.dt').forEach((n) => n.classList.remove('dt'));
addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); clearDT(); } });
addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  clearDT(); const t = dropTarget(e); if (t.el) t.el.classList.add('dt');
});
addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0; document.body.classList.remove('dragging');
  const t = dropTarget(e); clearDT();
  if (!hasFiles(e)) return;
  const paths = Array.from(e.dataTransfer.files).map((f) => api.pathFor(f)).filter(Boolean);
  const n = await api.drop(t.sub, paths);
  if (n) { document.body.classList.add('pulse'); setTimeout(() => document.body.classList.remove('pulse'), 600); }
  refreshAll();
});
