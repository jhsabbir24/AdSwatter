'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const NAMES = ['get', 'change', 'setup', 'undo', 'update', 'recent', 'startup', 'resetStats', 'password', 'unlock', 'exportSettings', 'importSettings', 'licences', 'report', 'window'];
contextBridge.exposeInMainWorld('still', {
  mac: process.platform === 'darwin' || process.env.ADSWATTER_LOOK === 'mac', // the second is for looking at the Mac screens elsewhere
  ...Object.fromEntries(NAMES.map((n) => [n, (args) => ipcRenderer.invoke(n, args)])),
  onState: (f) => { ipcRenderer.on('state', (_e, d) => f(d)); },
  onStats: (f) => { ipcRenderer.on('stats', (_e, d) => f(d)); },
});
