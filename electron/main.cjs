const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let server;
let appUrl;
let mainWindow;
let miniPlayerWindow;
let playerState = {
  trackId: '',
  title: 'Nothing playing',
  artist: 'Choose a track to get started',
  thumbnail: '',
  auroraColors: ['#4ecdc4', '#9b87f5', '#ff917a'],
  lyrics: null,
  isPlaying: false,
  isLoading: false,
  currentTime: 0,
  duration: 0,
};

async function startBackend() {
  process.env.EASYMUSIC_CACHE_DIR = path.join(app.getPath('userData'), 'youtubei-cache');
  const serverEntry = path.join(app.getAppPath(), 'dist-server', 'index.js');
  const serverModule = await import(pathToFileURL(serverEntry).href);
  server = await serverModule.startServer(3001, 'localhost');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The local music service did not provide a usable address.');
  }
  appUrl = `http://localhost:${address.port}`;
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'EasyMusic',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    if (target.pathname === '/__/auth/handler') {
      return { action: 'allow' };
    }
    if (target.protocol === 'https:' || target.protocol === 'http:') {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(appUrl);
  mainWindow.on('closed', () => {
    if (miniPlayerWindow) miniPlayerWindow.close();
    mainWindow = null;
  });
}

ipcMain.handle('easymusic:open-mini-player', async () => {
  if (miniPlayerWindow) {
    miniPlayerWindow.show();
    miniPlayerWindow.focus();
    return;
  }

  miniPlayerWindow = new BrowserWindow({
    width: 360,
    height: 210,
    minWidth: 320,
    minHeight: 190,
    title: 'EasyMusic Mini Player',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const window = miniPlayerWindow;
  window.on('closed', () => {
    if (miniPlayerWindow === window) miniPlayerWindow = null;
  });
  window.webContents.on('did-finish-load', () => {
    if (!window.isDestroyed()) window.webContents.send('easymusic:player-state', playerState);
  });
  try {
    await window.loadFile(path.join(__dirname, 'mini-player.html'));
  } catch (error) {
    window.close();
    throw error;
  }
});

ipcMain.on('easymusic:player-state', (_event, state) => {
  playerState = state;
  if (miniPlayerWindow && !miniPlayerWindow.isDestroyed()) {
    miniPlayerWindow.webContents.send('easymusic:player-state', playerState);
  }
});

ipcMain.on('easymusic:player-energy', (_event, energy) => {
  if (
    !energy ||
    !Number.isFinite(energy.bass) ||
    !Number.isFinite(energy.mid) ||
    !Number.isFinite(energy.high)
  ) {
    console.warn('Ignoring invalid audio visualization level.');
    return;
  }
  const bands = {
    bass: Math.max(0, Math.min(1, energy.bass)),
    mid: Math.max(0, Math.min(1, energy.mid)),
    high: Math.max(0, Math.min(1, energy.high)),
  };
  if (miniPlayerWindow && !miniPlayerWindow.isDestroyed()) {
    miniPlayerWindow.webContents.send('easymusic:player-energy', bands);
  }
});

ipcMain.on('easymusic:mini-player-command', (_event, command) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('easymusic:mini-player-command', command);
  }
});

ipcMain.on('easymusic:close-mini-player', () => {
  if (miniPlayerWindow && !miniPlayerWindow.isDestroyed()) miniPlayerWindow.close();
});

app.whenReady().then(async () => {
  try {
    await startBackend();
    await createMainWindow();
  } catch (error) {
    dialog.showErrorBox(
      'EasyMusic could not start',
      error instanceof Error ? error.message : 'The local music service could not be started.'
    );
    app.quit();
  }
});

app.on('before-quit', () => {
  if (server) server.close();
});

app.on('window-all-closed', () => app.quit());
