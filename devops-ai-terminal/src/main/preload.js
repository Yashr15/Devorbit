const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devopsBridge', {
  notifyReady: () => ipcRenderer.send('terminal:ready'),
  sendInput: (data) => ipcRenderer.send('terminal:input', data),
  resize: (cols, rows) => ipcRenderer.send('terminal:resize', { cols, rows }),
  askAssistant: (question) => ipcRenderer.send('assistant:ask', question),
  onOutput: (cb) => ipcRenderer.on('terminal:output', (_e, data) => cb(data)),
  onErrorExplanation: (cb) => ipcRenderer.on('assistant:error-detected', (_e, data) => cb(data)),
});
