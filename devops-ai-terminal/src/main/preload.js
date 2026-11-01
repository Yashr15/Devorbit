
const { contextBridge, ipcRenderer } = require('electron');
const CHANNELS = require('../shared/ipc-channels');

contextBridge.exposeInMainWorld('devopsBridge', {
  notifyReady: () => {
    ipcRenderer.send(CHANNELS.TERMINAL_READY);
  },

  sendInput: (data) => {
    if (typeof data === 'string') {
      ipcRenderer.send(CHANNELS.TERMINAL_INPUT, data);
    }
  },

  resize: (cols, rows) => {
    ipcRenderer.send(CHANNELS.TERMINAL_RESIZE, { cols, rows });
  },

  askAssistant: (question) => {
    if (typeof question === 'string' && question.trim()) {
      ipcRenderer.send(CHANNELS.ASSISTANT_ASK, question.trim());
    }
  },

  onOutput: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(CHANNELS.TERMINAL_OUTPUT, listener);

    return () => {
      ipcRenderer.removeListener(CHANNELS.TERMINAL_OUTPUT, listener);
    };
  },

  onErrorExplanation: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(CHANNELS.ERROR_DETECTED, listener);

    return () => {
      ipcRenderer.removeListener(CHANNELS.ERROR_DETECTED, listener);
    };
  },

  onAssistantReply: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(CHANNELS.ASSISTANT_REPLY, listener);

    return () => {
      ipcRenderer.removeListener(CHANNELS.ASSISTANT_REPLY, listener);
    };
  },
});
