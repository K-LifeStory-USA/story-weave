const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('sw', {
  invoke: (ch, ...args) => ipcRenderer.invoke('sw:' + ch, ...args),
  on: (ch, fn) => { const h = (_e, v) => fn(v); ipcRenderer.on('sw:' + ch, h); return () => ipcRenderer.removeListener('sw:' + ch, h) },
})
