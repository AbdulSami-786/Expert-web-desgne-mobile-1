// Desktop shell for the dashboard (Electron). It only opens the built web app (dist/index.html);
// all data still lives in the Google Sheet / the app's own storage, exactly as in the browser.

import { app, BrowserWindow, Menu, shell, ipcMain } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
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
      preload: path.join(here, 'preload.cjs'),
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


// Print one slip straight to the default printer, no dialog. The page sends the slip's HTML; it is
// written to a temp file (so the logo, a local file, still loads), measured, and printed on paper as
// wide as the receipt and as tall as the slip, which is what a thermal roll needs to cut after it.
ipcMain.handle('ewd:print-silent', async (_e, { html, widthMm }) => {
  const file = path.join(os.tmpdir(), `ewd-slip-${Date.now()}.html`);
  let w = null;
  try {
    // The page's logo address points into the app folder; keep it working from the temp file.
    fs.writeFileSync(file, html, 'utf8');
    w = new BrowserWindow({
      show: false, width: Math.round(widthMm * 3.8), height: 600,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await w.loadFile(file);
    const heightPx = await w.webContents.executeJavaScript(
      'Promise.all(Array.from(document.images).map(function (i) { return i.decode ? i.decode().catch(function () {}) : 0; }))'
      + '.then(function () { return Math.ceil(document.documentElement.scrollHeight); })');
    const heightMm = Math.max(40, Math.ceil((heightPx * 25.4) / 96) + 6);
    await new Promise((resolve, reject) => {
      w.webContents.print({
        silent: true, printBackground: true, margins: { marginType: 'none' },
        pageSize: { width: Math.round(widthMm * 1000), height: Math.round(heightMm * 1000) },
      }, (ok, why) => (ok ? resolve() : reject(new Error(why || 'print failed'))));
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    if (w) w.destroy();
    fs.rm(file, { force: true }, () => {});
  }
});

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
