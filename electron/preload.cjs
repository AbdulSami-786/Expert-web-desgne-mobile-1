// Safe bridge between the dashboard page and the desktop shell: the page can ask for one slip to be
// printed straight to the default printer. Nothing else is exposed.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ewdDesktop', {
  isDesktop: true,
  printSilent: ({ html, widthMm }) => ipcRenderer.invoke('ewd:print-silent', { html: String(html || ''), widthMm: Number(widthMm) || 72 }),
});
