const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('easyMusicDesktop', {
  openApp: () => ipcRenderer.invoke('easymusic:open-app'),
  copyUrl: () => ipcRenderer.invoke('easymusic:copy-url'),
  quit: () => ipcRenderer.invoke('easymusic:quit'),
});
