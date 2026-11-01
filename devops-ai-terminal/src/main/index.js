
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const CHANNELS = require('../shared/ipc-channels');
const { PtyManager } = require('../terminal/pty-manager');
const { AssistantExplainer } = require('../assistant/explainer');

let mainWindow = null;
let ptyManager = null;
let lastErrorContext = null;
let terminalStarted = false;

let lastCols = 0;
let lastRows = 0;

const explainer = new AssistantExplainer();

function sendToRenderer(channel, data) {
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isDestroyed()
  ) {
    mainWindow.webContents.send(channel, data);
  }
}

function startTerminal() {
  if (terminalStarted) return;

  terminalStarted = true;

  try {
    ptyManager = new PtyManager();

    ptyManager.on('data', (data) => {
      sendToRenderer(CHANNELS.TERMINAL_OUTPUT, data);
    });

    ptyManager.on('error-detected', async (context) => {
      lastErrorContext = context;

      try {
        const explanation = await explainer.explain(context);

        sendToRenderer(
          CHANNELS.ERROR_DETECTED,
          explanation
        );
      } catch (error) {
        console.error('Terminal explanation failed:', error.message);
      }
    });

  } catch (error) {
    terminalStarted = false;
    console.error('PTY initialization failed:', error);
  }
}

function registerIpcHandlers() {

  ipcMain.on(CHANNELS.TERMINAL_READY, () => {
    startTerminal();
  });

  ipcMain.on(CHANNELS.TERMINAL_INPUT, (_event, data) => {
    if (
      typeof data !== 'string' ||
      data.length > 10000 ||
      !ptyManager
    ) {
      return;
    }

    ptyManager.write(data);
  });

  ipcMain.on(CHANNELS.TERMINAL_RESIZE, (_event, dimensions) => {

    if (!ptyManager || !dimensions) return;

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
      console.error('PTY resize failed:', error.message);
    }
  });

  ipcMain.on(CHANNELS.ASSISTANT_ASK, async (event, question) => {

    if (
      typeof question !== 'string' ||
      !question.trim() ||
      question.length > 2000
    ) {
      return;
    }

    const sender = event.sender;

    try {
      const reply = await explainer.answerQuestion(
        question.trim(),
        lastErrorContext
      );

      if (!sender.isDestroyed()) {
        sender.send(CHANNELS.ASSISTANT_REPLY, reply);
      }

    } catch (error) {

      console.error('Assistant question failed:', error.message);

      if (!sender.isDestroyed()) {
        sender.send(CHANNELS.ASSISTANT_REPLY, {
          type: 'chat',
          answer: `Unable to get an AI response: ${error.message}`,
        });
      }
    }
  });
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

registerIpcHandlers();

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {

  if (ptyManager) {
    ptyManager.kill();
    ptyManager = null;
  }

  terminalStarted = false;
  app.quit();
});

app.on('before-quit', () => {
  if (ptyManager) {
    ptyManager.kill();
    ptyManager = null;
  }
});
