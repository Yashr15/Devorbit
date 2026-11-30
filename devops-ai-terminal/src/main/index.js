const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const { registerAiIPC } = require('./ai-ipc');

const {
  initializeDatabase,
  closeDatabase
} = require('../database/database');

const {
  registerWorkspaceIPC
} = require('./workspace-ipc');

const CHANNELS = require('../shared/ipc-channels');

const {
  TerminalSessionManager
} = require('../terminal/session-manager');

const {
  AssistantExplainer
} = require('../assistant/explainer');

// ==========================================
// 1. APPLICATION STATE
// ==========================================

let mainWindow = null;
let aiManager = null;

let shuttingDown = false;
let shutdownComplete = false;

const terminalManager =
  new TerminalSessionManager();

const explainer =
  new AssistantExplainer();

const frontendPath = path.join(
  __dirname,
  '../frontend/index.html'
);

const frontendURL =
  pathToFileURL(frontendPath).href;

// ==========================================
// 2. IPC SECURITY
// ==========================================

function isTrustedSender(event) {

  const frame = event.senderFrame;

  return Boolean(
    mainWindow &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    frame &&
    !frame.parent &&
    frame.url === frontendURL
  );

}

function validateSessionId(id) {

  return (
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  );

}

// ==========================================
// 3. RENDERER COMMUNICATION
// ==========================================

function sendToRenderer(channel, data) {

  if (
    !shuttingDown &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isDestroyed()
  ) {

    mainWindow.webContents.send(
      channel,
      data
    );

  }

}

// ==========================================
// 4. TERMINAL SESSION EVENTS
// ==========================================

function registerTerminalEvents() {

  terminalManager.on('data', payload => {

    sendToRenderer(
      CHANNELS.TERMINAL_OUTPUT,
      payload
    );

  });

  terminalManager.on('session-created', session => {

    sendToRenderer(
      CHANNELS.TERMINAL_CREATED,
      session
    );

  });

  terminalManager.on('session-selected', session => {

    sendToRenderer(
      CHANNELS.TERMINAL_SELECTED,
      session
    );

  });

  terminalManager.on('session-renamed', session => {

    sendToRenderer(
      CHANNELS.TERMINAL_RENAMED,
      session
    );

  });

  terminalManager.on('session-closed', payload => {

    sendToRenderer(
      CHANNELS.TERMINAL_CLOSED,
      payload
    );

  });

  terminalManager.on('session-exit', payload => {

    sendToRenderer(
      CHANNELS.TERMINAL_EXIT,
      payload
    );

  });

  terminalManager.on('session-error', payload => {

    console.error(
      '[DevOrbit] Terminal session error:',
      payload.message
    );

    sendToRenderer(
      CHANNELS.TERMINAL_ERROR,
      payload
    );

  });

  // ==========================================
  // AUTOMATIC AI ERROR ANALYSIS
  // ==========================================

  terminalManager.on(
    'error-detected',
    async context => {

      if (!aiManager || shuttingDown) {
        return;
      }

      try {

        const status = aiManager.getStatus();

        if (
          !status.configured ||
          !status.automaticAnalysis
        ) {
          return;
        }

        const session =
          terminalManager.getSession(
            context.sessionId
          );

        if (
          !session ||
          session.status !== 'running'
        ) {
          return;
        }

        const provider =
          aiManager.buildProvider();

        const result = await explainer.explain(
          context,
          provider
        );

        if (shuttingDown) return;

        const currentStatus =
          aiManager.getStatus();

        const currentSession =
          terminalManager.getSession(
            context.sessionId
          );

        if (
          !currentSession ||
          currentSession.status !== 'running' ||
          !currentStatus.automaticAnalysis ||
          currentStatus.activeProvider?.id !==
            status.activeProvider?.id
        ) {
          return;
        }

        sendToRenderer(
          CHANNELS.ERROR_DETECTED,
          {
            ...result,
            sessionId: context.sessionId,
            sessionName: currentSession.name
          }
        );

      } catch {

        console.error(
          '[DevOrbit] Automatic AI analysis failed.'
        );

      }

    }
  );

}

// ==========================================
// 5. SAFE IPC HANDLER WRAPPER
// ==========================================

function registerHandler(channel, handler) {

  ipcMain.handle(
    channel,
    async (event, ...args) => {

      if (
        shuttingDown ||
        !isTrustedSender(event)
      ) {

        return {
          success: false,
          error: 'Request not allowed.'
        };

      }

      try {

        const data = await handler(...args);

        return {
          success: true,
          data
        };

      } catch (error) {

        return {
          success: false,
          error: error.message
        };

      }

    }
  );

}

// ==========================================
// 6. TERMINAL IPC HANDLERS
// ==========================================

function registerTerminalIPC() {

  // Existing terminal initialization.
  // Retained for frontend compatibility.

  ipcMain.on(
    CHANNELS.TERMINAL_READY,
    event => {

      if (
        shuttingDown ||
        !isTrustedSender(event)
      ) {
        return;
      }

      if (
        terminalManager.listSessions().length > 0
      ) {
        return;
      }

      try {

        terminalManager.createSession();

      } catch (error) {

        console.error(
          '[DevOrbit] Terminal initialization failed:',
          error.message
        );

        sendToRenderer(
          CHANNELS.TERMINAL_ERROR,
          {
            sessionId: null,
            message: error.message
          }
        );

      }

    }
  );

  // Create independent terminal session.

  registerHandler(
    CHANNELS.TERMINAL_CREATE,
    () => {

      // Temporary resource protection.
      // Prevent accidental unlimited shell creation.

      if (
        terminalManager.listSessions().length >= 32
      ) {

        throw new Error(
          'Maximum of 32 terminal sessions reached.'
        );

      }

      return terminalManager.createSession();

    }
  );

  // List existing terminal sessions.

  registerHandler(
    CHANNELS.TERMINAL_LIST,
    () => terminalManager.listSessions()
  );

  // Switch active terminal.

  registerHandler(
    CHANNELS.TERMINAL_SELECT,
    id => {

      if (!validateSessionId(id)) {
        throw new Error('Invalid terminal ID.');
      }

      return terminalManager.selectSession(id);

    }
  );

  // Rename terminal.

  registerHandler(
    CHANNELS.TERMINAL_RENAME,
    (id, name) => {

      if (!validateSessionId(id)) {
        throw new Error('Invalid terminal ID.');
      }

      return terminalManager.renameSession(
        id,
        name
      );

    }
  );

  // Close terminal.

  registerHandler(
    CHANNELS.TERMINAL_CLOSE,
    async id => {

      if (!validateSessionId(id)) {
        throw new Error('Invalid terminal ID.');
      }

      return terminalManager.closeSession(id);

    }
  );

  // ==========================================
  // TERMINAL INPUT
  // ==========================================

  ipcMain.on(
    CHANNELS.TERMINAL_INPUT,
    (event, payload) => {

      if (
        shuttingDown ||
        !isTrustedSender(event)
      ) {
        return;
      }

      let sessionId;
      let data;

      // Support existing single-terminal frontend.

      if (typeof payload === 'string') {

        sessionId =
          terminalManager.activeSessionId;

        data = payload;

      } else if (
        payload &&
        typeof payload === 'object'
      ) {

        sessionId = payload.sessionId;
        data = payload.data;

      }

      if (
        !validateSessionId(sessionId) ||
        typeof data !== 'string' ||
        data.length > 10000
      ) {
        return;
      }

      try {

        terminalManager.write(
          sessionId,
          data
        );

      } catch (error) {

        console.error(
          '[DevOrbit] Terminal input failed:',
          error.message
        );

      }

    }
  );

  // ==========================================
  // TERMINAL RESIZE
  // ==========================================

  ipcMain.on(
    CHANNELS.TERMINAL_RESIZE,
    (event, payload) => {

      if (
        shuttingDown ||
        !isTrustedSender(event) ||
        !payload ||
        typeof payload !== 'object'
      ) {
        return;
      }

      const sessionId =
        payload.sessionId ??
        terminalManager.activeSessionId;

      if (!validateSessionId(sessionId)) {
        return;
      }

      try {

        terminalManager.resize(
          sessionId,
          payload.cols,
          payload.rows
        );

      } catch (error) {

        console.error(
          '[DevOrbit] Terminal resize failed:',
          error.message
        );

      }

    }
  );

}

// ==========================================
// 7. MANUAL AI CONVERSATIONS
// ==========================================

function registerAssistantIPC() {

  ipcMain.on(
    CHANNELS.ASSISTANT_ASK,
    async (event, question) => {

      if (
        shuttingDown ||
        !isTrustedSender(event) ||
        typeof question !== 'string' ||
        !question.trim() ||
        question.length > 2000
      ) {
        return;
      }

      const sender = event.sender;

      // Capture the active terminal when
      // the user submits the question.

      const sessionId =
        terminalManager.activeSessionId;
      
      const sessionName =
        terminalManager.getSession(sessionId)?.name ||
        null;

      try {

        if (!aiManager) {

          throw new Error(
            'AI configuration is unavailable.'
          );

        }

        const status =
          aiManager.getStatus();

        if (!status.configured) {

          throw new Error(
            'Configure an AI provider in Settings first.'
          );

        }

        const provider =
          aiManager.buildProvider();

        // Never use another terminal's error context.

        const context =
          status.automaticAnalysis && sessionId
            ? terminalManager.getLastErrorContext(
                sessionId
              )
            : null;

        const reply =
          await explainer.answerQuestion(
            question.trim(),
            context,
            provider
          );

        if (
          !shuttingDown &&
          !sender.isDestroyed()
        ) {

          sender.send(
            CHANNELS.ASSISTANT_REPLY,
            {
              ...reply,
              sessionId,
              sessionName
            }
          );

        }

      } catch (error) {

        console.error(
          '[DevOrbit] Assistant question failed:',
          error.message
        );

        if (
          !shuttingDown &&
          !sender.isDestroyed()
        ) {

          sender.send(
            CHANNELS.ASSISTANT_REPLY,
            {
              type: 'chat',
              answer:
                `Unable to get an AI response: ${error.message}`,
              sessionId,
              sessionName
            }
          );

        }

      }

    }
  );

}

// ==========================================
// 8. CREATE APPLICATION WINDOW
// ==========================================

function createWindow() {

  mainWindow = new BrowserWindow({

    width: 1280,
    height: 780,

    minWidth: 800,
    minHeight: 500,

    title: 'DevOrbit',

    backgroundColor: '#0f111a',

    webPreferences: {

      preload: path.join(
        __dirname,
        'preload.js'
      ),

      contextIsolation: true,

      nodeIntegration: false,

      sandbox: false

    }

  });

  // Prevent unexpected external navigation.

  mainWindow.webContents.on(
    'will-navigate',
    (event, url) => {

      if (url !== frontendURL) {
        event.preventDefault();
      }

    }
  );

  mainWindow.webContents.setWindowOpenHandler(
    () => ({
      action: 'deny'
    })
  );

  mainWindow.loadFile(frontendPath);

  mainWindow.on('closed', () => {

    mainWindow = null;

  });

}

// ==========================================
// 9. REGISTER APPLICATION SERVICES
// ==========================================

registerTerminalEvents();

registerTerminalIPC();

registerAssistantIPC();

// ==========================================
// 10. APPLICATION INITIALIZATION
// ==========================================

app.whenReady().then(() => {

  initializeDatabase(
    app.getPath('userData')
  );

  registerWorkspaceIPC();

  aiManager = registerAiIPC();

  console.log(
    '[DevOrbit] Database initialized.'
  );

  console.log(
    '[DevOrbit] Workspace IPC registered.'
  );

  console.log(
    '[DevOrbit] AI configuration IPC registered.'
  );

  console.log(
    '[DevOrbit] Terminal session manager initialized.'
  );

  createWindow();

});

// ==========================================
// 11. WINDOW LIFECYCLE
// ==========================================

app.on('window-all-closed', () => {

  app.quit();

});

// ==========================================
// 12. GRACEFUL APPLICATION SHUTDOWN
// ==========================================

app.on('before-quit', event => {

  if (shutdownComplete) return;

  event.preventDefault();

  if (shuttingDown) return;

  shuttingDown = true;

  (async () => {

    try {

      console.log(
        '[DevOrbit] Shutting down...'
      );

      const count =
        terminalManager.listSessions().length;

      console.log(
        `[DevOrbit] Closing ${count} terminal session(s)...`
      );

      await terminalManager.closeAll();

      console.log(
        '[DevOrbit] All terminal sessions closed.'
      );

      closeDatabase();

      console.log(
        '[DevOrbit] Database closed.'
      );

      shutdownComplete = true;

      console.log(
        '[DevOrbit] Shutdown complete.'
      );

      app.quit();

    } catch (error) {

      console.error(
        '[DevOrbit] Shutdown paused:',
        error.message
      );

      // Permit another application quit attempt.

      shuttingDown = false;

    }

  })();

});