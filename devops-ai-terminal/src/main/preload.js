const {
  contextBridge,
  ipcRenderer
} = require('electron');

const CHANNELS =
  require('../shared/ipc-channels');

const WORKSPACE =
  require('../shared/workspace-channels');

const AI =
  require('../shared/ai-channels');

// ==========================================
// 1. SAFE EVENT SUBSCRIPTION
// ==========================================

function subscribe(channel, callback) {

  if (typeof callback !== 'function') {

    throw new TypeError(
      'Event callback must be a function.'
    );

  }

  const listener = (_event, data) => {

    callback(data);

  };

  ipcRenderer.on(
    channel,
    listener
  );

  return () => {

    ipcRenderer.removeListener(
      channel,
      listener
    );

  };

}

// ==========================================
// 2. EXISTING TERMINAL AND AI BRIDGE
// ==========================================

// Retained so the existing frontend continues
// working during the multi-terminal migration.

contextBridge.exposeInMainWorld(
  'devopsBridge',

  Object.freeze({

    notifyReady: () => {

      ipcRenderer.send(
        CHANNELS.TERMINAL_READY
      );

    },

    sendInput: data => {

      if (typeof data === 'string') {

        ipcRenderer.send(
          CHANNELS.TERMINAL_INPUT,
          data
        );

      }

    },

    resize: (cols, rows) => {

      ipcRenderer.send(
        CHANNELS.TERMINAL_RESIZE,
        {
          cols,
          rows
        }
      );

    },

    askAssistant: question => {

      if (
        typeof question === 'string' &&
        question.trim()
      ) {

        ipcRenderer.send(
          CHANNELS.ASSISTANT_ASK,
          question.trim()
        );

      }

    },

    onOutput: callback => {

      if (typeof callback !== 'function') {

        throw new TypeError(
          'Output callback must be a function.'
        );

      }

      return subscribe(
        CHANNELS.TERMINAL_OUTPUT,
        payload => {

          // Convert session-specific output
          // into the existing string format.

          if (typeof payload === 'string') {

            callback(payload);

          } else if (
            payload &&
            typeof payload.data === 'string'
          ) {

            callback(payload.data);

          }

        }
      );

    },

    onErrorExplanation: callback =>

      subscribe(
        CHANNELS.ERROR_DETECTED,
        callback
      ),

    onAssistantReply: callback =>

      subscribe(
        CHANNELS.ASSISTANT_REPLY,
        callback
      )

  })

);

// ==========================================
// 3. MULTI-TERMINAL SESSION BRIDGE
// ==========================================

contextBridge.exposeInMainWorld(
  'devorbitTerminal',

  Object.freeze({

    // ======================================
    // SESSION MANAGEMENT
    // ======================================

    createSession: () =>

      ipcRenderer.invoke(
        CHANNELS.TERMINAL_CREATE
      ),

    listSessions: () =>

      ipcRenderer.invoke(
        CHANNELS.TERMINAL_LIST
      ),

    selectSession: sessionId =>

      ipcRenderer.invoke(
        CHANNELS.TERMINAL_SELECT,
        sessionId
      ),

    renameSession: (sessionId, name) =>

      ipcRenderer.invoke(
        CHANNELS.TERMINAL_RENAME,
        sessionId,
        name
      ),

    closeSession: sessionId =>

      ipcRenderer.invoke(
        CHANNELS.TERMINAL_CLOSE,
        sessionId
      ),

    // ======================================
    // SESSION INPUT AND RESIZE
    // ======================================

    sendInput: (sessionId, data) => {

      if (
        typeof sessionId !== 'string' ||
        typeof data !== 'string'
      ) {
        return;
      }

      ipcRenderer.send(
        CHANNELS.TERMINAL_INPUT,
        {
          sessionId,
          data
        }
      );

    },

    resize: (sessionId, cols, rows) => {

      if (
        typeof sessionId !== 'string' ||
        !Number.isInteger(cols) ||
        !Number.isInteger(rows)
      ) {
        return;
      }

      ipcRenderer.send(
        CHANNELS.TERMINAL_RESIZE,
        {
          sessionId,
          cols,
          rows
        }
      );

    },

    // ======================================
    // SESSION EVENT SUBSCRIPTIONS
    // ======================================

    onOutput: callback =>

      subscribe(
        CHANNELS.TERMINAL_OUTPUT,
        callback
      ),

    onCreated: callback =>

      subscribe(
        CHANNELS.TERMINAL_CREATED,
        callback
      ),

    onSelected: callback =>

      subscribe(
        CHANNELS.TERMINAL_SELECTED,
        callback
      ),

    onRenamed: callback =>

      subscribe(
        CHANNELS.TERMINAL_RENAMED,
        callback
      ),

    onClosed: callback =>

      subscribe(
        CHANNELS.TERMINAL_CLOSED,
        callback
      ),

    onExit: callback =>

      subscribe(
        CHANNELS.TERMINAL_EXIT,
        callback
      ),

    onError: callback =>

      subscribe(
        CHANNELS.TERMINAL_ERROR,
        callback
      )

  })

);

// ==========================================
// 4. WORKSPACE BRIDGE
// ==========================================

contextBridge.exposeInMainWorld(
  'devorbitWorkspace',

  Object.freeze({

    getProfile: () =>

      ipcRenderer.invoke(
        WORKSPACE.PROFILE_GET
      ),

    listProjects: () =>

      ipcRenderer.invoke(
        WORKSPACE.PROJECT_LIST
      ),

    createProject: () =>

      ipcRenderer.invoke(
        WORKSPACE.PROJECT_CREATE
      ),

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

      ipcRenderer.invoke(
        WORKSPACE.PROJECT_ACTIVE
      ),

    closeProject: () =>

      ipcRenderer.invoke(
        WORKSPACE.PROJECT_CLOSE
      )

  })

);

// ==========================================
// 5. AI PROVIDER BRIDGE
// ==========================================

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