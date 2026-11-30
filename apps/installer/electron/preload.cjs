// Ponte entre a tela e o processo principal do instalador.
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (cb) => {
  const h = (_e, data) => cb(data);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('vxi', {
  loadConfig: () => ipcRenderer.invoke('cfg:load'),
  saveConfig: (cfg) => ipcRenderer.invoke('cfg:save', cfg),
  warnings: (cfg) => ipcRenderer.invoke('cfg:warnings', cfg),
  payload: () => ipcRenderer.invoke('payload:info'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  pickFile: (kind) => ipcRenderer.invoke('file:pick', kind),
  testSsh: (server) => ipcRenderer.invoke('ssh:test', server),
  cfTemplate: () => ipcRenderer.invoke('cf:template'),
  findServiceAccount: (q) => ipcRenderer.invoke('sa:find', q),
  readServiceAccount: (p) => ipcRenderer.invoke('sa:read', p),
  pathForFile: (f) => { try { return require('electron').webUtils.getPathForFile(f); } catch { return f.path || ''; } },
  cfZones: (token) => ipcRenderer.invoke('cf:zones', token),
  openUrl: (url) => ipcRenderer.invoke('open:url', url),
  aiTest: (key) => ipcRenderer.invoke('ai:test', key),
  exportConfig: (password) => ipcRenderer.invoke('cfg:export', password),
  importConfig: (password) => ipcRenderer.invoke('cfg:import', password),
  install: (ids, mode) => ipcRenderer.invoke('install:run', { ids, mode }),
  openLog: (file) => ipcRenderer.invoke('log:open', file),
  onLog: on('install:log'),
  onStatus: on('install:status'),
  fleet: () => ipcRenderer.invoke('fleet:list'),
  saveCentral: (central) => ipcRenderer.invoke('fleet:central', central),
  command: (id, type) => ipcRenderer.invoke('fleet:command', { id, type }),
});
