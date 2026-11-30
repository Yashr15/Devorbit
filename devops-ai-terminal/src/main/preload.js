const AI = require('../shared/ai-channels');
const { contextBridge, ipcRenderer } = require('electron');
const CHANNELS = require('../shared/ipc-channels');
const WORKSPACE = require('../shared/workspace-channels');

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

contextBridge.exposeInMainWorld(
  'devorbitWorkspace',
  Object.freeze({
    getProfile: () =>
      ipcRenderer.invoke(WORKSPACE.PROFILE_GET),

    listProjects: () =>
      ipcRenderer.invoke(WORKSPACE.PROJECT_LIST),

    createProject: () =>
      ipcRenderer.invoke(WORKSPACE.PROJECT_CREATE),

    openProject: projectId =>
      ipcRenderer.invoke(
        WORKSPACE.PROJECT_OPEN,
        projectId
      ),

    renameProject: (projectId, name) =>
      ipcRenderer.invoke(
        WORKSPACE.PROJECT_RENAME,
        projectId,
        name
      ),

    getActiveProject: () =>
      ipcRenderer.invoke(WORKSPACE.PROJECT_ACTIVE),

    closeProject: () =>
      ipcRenderer.invoke(WORKSPACE.PROJECT_CLOSE)
  })
);

contextBridge.exposeInMainWorld(
  'devorbitAI',
  Object.freeze({
    listProviders: () =>
      ipcRenderer.invoke(
        AI.PROVIDER_LIST
      ),

    createProvider: config =>
      ipcRenderer.invoke(
        AI.PROVIDER_CREATE,
        config
      ),

    updateProvider: (id, config) =>
      ipcRenderer.invoke(
        AI.PROVIDER_UPDATE,
        id,
        config
      ),

    removeProvider: id =>
      ipcRenderer.invoke(
        AI.PROVIDER_REMOVE,
        id
      ),

    selectProvider: id =>
      ipcRenderer.invoke(
        AI.PROVIDER_SELECT,
        id
      ),

    testConnection: id =>
      ipcRenderer.invoke(
        AI.PROVIDER_TEST,
        id
      ),

    getStatus: () =>
      ipcRenderer.invoke(
        AI.STATUS_GET
      ),

    setAutomaticAnalysis: enabled =>
      ipcRenderer.invoke(
        AI.AUTO_ANALYSIS_SET,
        enabled
      )
  })
);
