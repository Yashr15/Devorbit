const { registerAiIPC } = require('./ai-ipc');

const {
  initializeDatabase,
  closeDatabase
} = require('../database/database');

const {
  registerWorkspaceIPC
} = require('./workspace-ipc');

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const CHANNELS = require('../shared/ipc-channels');
const { PtyManager } = require('../terminal/pty-manager');
const { AssistantExplainer } = require('../assistant/explainer');

let mainWindow = null;
let ptyManager = null;
let aiManager = null;
let lastErrorContext = null;
let terminalStarted = false;

let shuttingDown = false;
let shutdownComplete = false;

let lastCols = 0;
let lastRows = 0;




const explainer = new AssistantExplainer();

function sendToRenderer(channel, data) {
  if (
    !shuttingDown &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isDestroyed()
  ) {
    mainWindow.webContents.send(channel, data);
  }
}

function startTerminal() {
  if (terminalStarted || shuttingDown) return;

  terminalStarted = true;

  try {
    ptyManager = new PtyManager();

    ptyManager.on('data', (data) => {
      sendToRenderer(
        CHANNELS.TERMINAL_OUTPUT,
        data
      );
    });

    ptyManager.on('error-detected', async (context) => {
      lastErrorContext = context;

      if (!aiManager || shuttingDown) return;

      try {
        const status = aiManager.getStatus();

        if (
          !status.configured ||
          !status.automaticAnalysis
        ) {
          return;
        }

        const provider = aiManager.buildProvider();

        const result = await explainer.explain(
          context,
          provider
        );

        if (shuttingDown) return;

        const currentStatus = aiManager.getStatus();

        if (
          !currentStatus.automaticAnalysis ||
          currentStatus.activeProvider?.id !==
            status.activeProvider?.id
        ) {
          return;
        }

        sendToRenderer(
          CHANNELS.ERROR_DETECTED,
          result
        );

      } catch {
        console.error(
          '[DevOrbit] Automatic AI analysis failed.'
        );
      }
    });

  } catch (error) {
    terminalStarted = false;

    console.error(
      'PTY initialization failed:',
      error
    );
  }
}

function registerIpcHandlers() {

  ipcMain.on(CHANNELS.TERMINAL_READY, () => {
    startTerminal();
  });

  ipcMain.on(CHANNELS.TERMINAL_INPUT, (_event, data) => {
    if (
      shuttingDown ||
      typeof data !== 'string' ||
      data.length > 10000 ||
      !ptyManager
    ) {
      return;
    }

    ptyManager.write(data);
  });

  ipcMain.on(
    CHANNELS.TERMINAL_RESIZE,
    (_event, dimensions) => {

      if (
        shuttingDown ||
        !ptyManager ||
        !dimensions
      ) {
        return;
      }

      const { cols, rows } = dimensions;

      if (
        !Number.isInteger(cols) ||
        !Number.isInteger(rows) ||
        cols < 2 ||
        rows < 2 ||
        cols > 500 ||
        rows > 200
      ) {
        return;
      }

      if (cols === lastCols && rows === lastRows) {
        return;
      }

      lastCols = cols;
      lastRows = rows;

      try {
        ptyManager.resize(cols, rows);

      } catch (error) {
        console.error(
          'PTY resize failed:',
          error.message
        );
      }
    }
  );

  ipcMain.on(
    CHANNELS.ASSISTANT_ASK,
    async (event, question) => {

      if (
        shuttingDown ||
        typeof question !== 'string' ||
        !question.trim() ||
        question.length > 2000
      ) {
        return;
      }

      const sender = event.sender;

      try {
        if (!aiManager) {
          throw new Error(
            'AI configuration is unavailable.'
          );
        }

        const status = aiManager.getStatus();

        if (!status.configured) {
          throw new Error(
            'Configure an AI provider in Settings first.'
          );
        }

        const provider = aiManager.buildProvider();

        const reply = await explainer.answerQuestion(
          question.trim(),

          status.automaticAnalysis
            ? lastErrorContext
            : null,

          provider
        );

        if (
          !shuttingDown &&
          !sender.isDestroyed()
        ) {
          sender.send(
            CHANNELS.ASSISTANT_REPLY,
            reply
          );
        }

      } catch (error) {
        console.error(
          'Assistant question failed:',
          error.message
        );

        if (
          !shuttingDown &&
          !sender.isDestroyed()
        ) {
          sender.send(CHANNELS.ASSISTANT_REPLY, {
            type: 'chat',
            answer: `Unable to get an AI response: ${error.message}`,
          });
        }
      }
    }
  );
}

function createWindow() {

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 780,
    minWidth: 800,
    minHeight: 500,
    title: 'DevOrbit',
    backgroundColor: '#0f111a',

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(
    path.join(__dirname, '../frontend/index.html')
  );

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Register existing terminal and assistant IPC.
registerIpcHandlers();

// Initialize the database and workspace.
app.whenReady().then(() => {
  initializeDatabase(app.getPath('userData'));

  registerWorkspaceIPC();

  aiManager = registerAiIPC();

  console.log('[DevOrbit] Database initialized.');
  console.log('[DevOrbit] Workspace IPC registered.');
  console.log('[DevOrbit] AI configuration IPC registered.');

  createWindow();
});

// Route window closure through the same
// graceful shutdown lifecycle.
app.on('window-all-closed', () => {
  app.quit();
});

// Graceful application shutdown.
app.on('before-quit', (event) => {

  // Allow Electron to quit after cleanup.
  if (shutdownComplete) return;

  // Prevent Electron from exiting prematurely.
  event.preventDefault();

  // Prevent duplicate shutdown operations.
  if (shuttingDown) return;

  shuttingDown = true;

  (async () => {
    try {
      console.log('[DevOrbit] Shutting down...');

      if (ptyManager) {
        console.log('[DevOrbit] Closing terminal...');

        await ptyManager.kill();

        console.log('[DevOrbit] Terminal closed.');
      }

      ptyManager = null;
      terminalStarted = false;

      closeDatabase();

      console.log('[DevOrbit] Database closed.');

      shutdownComplete = true;

      console.log('[DevOrbit] Shutdown complete.');

      app.quit();

    } catch (error) {
      console.error(
        '[DevOrbit] Shutdown paused:',
        error.message
      );
    }
  })();
});
