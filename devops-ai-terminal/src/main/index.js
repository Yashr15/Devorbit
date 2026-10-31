const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const CHANNELS = require('../shared/ipc-channels');
const { PtyManager } = require('../terminal/pty-manager');
const { AssistantExplainer } = require('../assistant/explainer');

let mainWindow;
let ptyManager;
let lastErrorContext = null;
const explainer = new AssistantExplainer();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 780,
    title: 'DevOps AI Terminal',
    backgroundColor: '#0f111a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '../frontend/index.html'));

  // Start the PTY only after the frontend UI is ready to receive output
  ipcMain.once(CHANNELS.TERMINAL_READY, () => {
    ptyManager = new PtyManager();

    ptyManager.on('data', (data) => {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send(CHANNELS.TERMINAL_OUTPUT, data);
      }
    });

    ptyManager.on('error-detected', (context) => {
      lastErrorContext = context;
      const explanation = explainer.explain(context);
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send(CHANNELS.ERROR_DETECTED, explanation);
      }
    });
  });

  ipcMain.on(CHANNELS.TERMINAL_INPUT, (_e, data) => {
    if (ptyManager) ptyManager.write(data);
  });

  ipcMain.on(CHANNELS.TERMINAL_RESIZE, (_e, { cols, rows }) => {
    if (ptyManager) ptyManager.resize(cols, rows);
  });

  ipcMain.on(CHANNELS.ASSISTANT_ASK, (_e, question) => {
    const reply = explainer.answerQuestion(question, lastErrorContext);
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS.ERROR_DETECTED, reply);
    }
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (ptyManager) ptyManager.kill();
  app.quit();
});
