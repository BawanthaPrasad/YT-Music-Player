const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let server;
let appUrl;

async function startBackend() {
  process.env.EASYMUSIC_CACHE_DIR = path.join(app.getPath('userData'), 'youtubei-cache');
  const serverEntry = path.join(app.getAppPath(), 'dist-server', 'index.js');
  const serverModule = await import(pathToFileURL(serverEntry).href);
  server = await serverModule.startServer(0, 'localhost');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The local music service did not provide a usable address.');
  }
  appUrl = `http://localhost:${address.port}`;
}

function createLauncher() {
  const window = new BrowserWindow({
    width: 520,
    height: 360,
    resizable: false,
    title: 'EasyMusic Desktop',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.loadFile(path.join(__dirname, 'launcher.html'));
}

app.whenReady().then(async () => {
  try {
    await startBackend();
    ipcMain.handle('easymusic:open-app', () => shell.openExternal(appUrl));
    ipcMain.handle('easymusic:copy-url', async () => {
      const { clipboard } = require('electron');
      clipboard.writeText(appUrl);
    });
    ipcMain.handle('easymusic:quit', () => app.quit());
    createLauncher();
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
