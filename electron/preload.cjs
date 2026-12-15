const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('easyMusicDesktop', {
  openMiniPlayer: () => ipcRenderer.invoke('easymusic:open-mini-player'),
  publishPlayerState: (state) => ipcRenderer.send('easymusic:player-state', state),
  publishPlayerEnergy: (energy) => ipcRenderer.send('easymusic:player-energy', energy),
  onMiniPlayerCommand: (callback) => subscribe('easymusic:mini-player-command', callback),
  onMiniPlayerState: (callback) => subscribe('easymusic:player-state', callback),
  onMiniPlayerEnergy: (callback) => subscribe('easymusic:player-energy', callback),
  sendMiniPlayerCommand: (command) => ipcRenderer.send('easymusic:mini-player-command', command),
  closeMiniPlayer: () => ipcRenderer.send('easymusic:close-mini-player'),
});
