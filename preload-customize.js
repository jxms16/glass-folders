const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  get: () => ipcRenderer.invoke('custom:get'),
  set: (patch) => ipcRenderer.invoke('custom:set', patch),
  snap: (on) => ipcRenderer.invoke('custom:snap', on),
  sizeAll: () => ipcRenderer.invoke('custom:sizeall'),
  arrange: () => ipcRenderer.invoke('custom:arrange'),
  close: () => ipcRenderer.send('custom:close'),
  onState: (cb) => ipcRenderer.on('custom:state', (_e, d) => cb(d)),
});
