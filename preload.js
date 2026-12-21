const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel, cb) => ipcRenderer.on(channel, (_e, data) => cb(data));

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('tile:info'),
  list: (sub) => ipcRenderer.invoke('tile:list', sub),
  icon: (sub, name) => ipcRenderer.invoke('tile:icon', sub, name),
  open: (sub, name) => ipcRenderer.invoke('tile:open', sub, name),
  drop: (sub, paths) => ipcRenderer.invoke('tile:drop', sub, paths),
  renameEntry: (sub, o, n) => ipcRenderer.invoke('tile:renameentry', sub, o, n),
  newFolder: (sub) => ipcRenderer.invoke('tile:newfolder', sub),
  rename: (name) => ipcRenderer.send('tile:rename', name),
  setWidth: (w) => ipcRenderer.send('tile:setwidth', w),
  menuColumn: (sub) => ipcRenderer.send('tile:menucol', sub),
  toggle: () => ipcRenderer.send('tile:toggle'),
  collapse: () => ipcRenderer.send('tile:collapse'),
  showInExplorer: () => ipcRenderer.send('tile:explorer'),
  dragStart: () => ipcRenderer.send('tile:dragstart'),
  dragMove: (dx, dy) => ipcRenderer.send('tile:dragmove', dx, dy),
  dragEnd: (moved) => ipcRenderer.send('tile:dragend', moved),
  fileDrag: (sub, name) => ipcRenderer.send('tile:filedrag', sub, name),
  menuTile: () => ipcRenderer.send('tile:menu'),
  menuEntry: (sub, name, isDir) => ipcRenderer.send('tile:menuentry', sub, name, isDir),
  pathFor: (file) => webUtils.getPathForFile(file),
  onInit: (cb) => on('init', cb),
  onState: (cb) => on('state', cb),
  onChanged: (cb) => on('changed', cb),
  onRenameEntry: (cb) => on('renameentry', cb),
  onRename: (cb) => on('rename', cb),
  onNavigate: (cb) => on('navigate', cb),
});
