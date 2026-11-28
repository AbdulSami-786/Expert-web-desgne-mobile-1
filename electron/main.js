// Desktop shell for the dashboard (Electron). It only opens the built web app (dist/index.html);
// all data still lives in the Google Sheet / the app's own storage, exactly as in the browser.

import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.ELECTRON_START_URL || '';   // optional override
const isDev = !app.isPackaged && process.argv.includes('--dev');

// One window only: opening the app twice just focuses the first one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#F6F7F9',
    title: 'Expert Webs Designs',
    icon: path.join(here, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());

  // Print / PDF windows (window.open('') + document.write) open inside the app; real web links
  // (http/https) open in the user's browser instead of replacing the dashboard.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(here, '..', 'build', 'icon.png') },
    };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (/^https?:/i.test(url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  if (DEV_URL || isDev) win.loadURL(DEV_URL || 'http://localhost:5199');
  else win.loadFile(path.join(here, '..', 'dist', 'index.html'));

  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
