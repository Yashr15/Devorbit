
'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog
} = require('electron');

const path = require('node:path');
const fs = require('node:fs');

const {
  pathToFileURL
} = require('node:url');

const {
  randomUUID
} = require('node:crypto');

const {
  registerAiIPC
} = require('./ai-ipc');

const {
  registerWorkspaceIPC
} = require('./workspace-ipc');

const {
  initializeDatabase,
  closeDatabase
} = require('../database/database');

const terminalRepository = require(
  '../database/repositories/terminal-sessions'
);

const CHANNELS = require(
  '../shared/ipc-channels'
);

const {
  TerminalSessionManager
} = require('../terminal/session-manager');

const {
  AssistantExplainer
} = require('../assistant/explainer');

const {
  redact
} = require('../assistant/redact');

const {
  ProviderRequestError
} = require(
  '../assistant/providers/openai-compatible'
);

// Application state

const frontendPath = path.join(
  __dirname,
  '../frontend/index.html'
);

const frontendURL = pathToFileURL(
  frontendPath
).href;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_TERMINALS = 32;
const MAX_AI_REQUESTS = 8;

let mainWindow = null;

let aiIPC = null;
let workspaceIPC = null;

let aiManager = null;
let projectManager = null;

let databaseReady = false;
let shuttingDown = false;
let shutdownComplete = false;

const terminalManager =
  new TerminalSessionManager();

const explainer =
  new AssistantExplainer();

const activeRequests = new Map();

const requestTasks = new Set();

const registeredHandlers = new Set();

const registeredListeners = new Map();

// Validation and error handling

function isValidId(value) {
  return (
    typeof value === 'string' &&
    UUID_PATTERN.test(value)
  );
}

function requireId(value) {
  if (!isValidId(value)) {
    throw new Error(
      'Invalid identifier.'
    );
  }

  return value;
}

function isTrustedSender(event) {
  const frame = event.senderFrame;

  return Boolean(
    !shuttingDown &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    frame &&
    !frame.parent &&
    frame.url === frontendURL
  );
}

function safeErrorMessage(error) {
  const message =
    error instanceof Error
      ? error.message
      : 'The operation failed.';

  return redact(message)
    .text
    .slice(0, 1000);
}

function serializeError(error) {
  return {
    message: safeErrorMessage(error),

    code:
      typeof error?.code === 'string'
        ? error.code
        : 'OPERATION_FAILED',

    status:
      Number.isInteger(error?.status)
        ? error.status
        : null,

    provider:
      typeof error?.provider === 'string'
        ? error.provider
        : null,

    model:
      typeof error?.model === 'string'
        ? error.model
        : null,

    retryable:
      error?.retryable === true
  };
}

// Renderer communication

function sendToRenderer(channel, payload) {
  if (
    shuttingDown ||
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed() ||
    mainWindow.webContents.getURL() !== frontendURL
  ) {
    return false;
  }

  try {
    mainWindow.webContents.send(
      channel,
      payload
    );

    return true;

  } catch {
    return false;
  }
}

function reportTerminalError(
  sessionId,
  error
) {
  const message = safeErrorMessage(
    error
  );

  console.error(
    '[DevOrbit] Terminal operation failed:',
    message
  );

  sendToRenderer(
    CHANNELS.TERMINAL_ERROR,

    {
      sessionId,
      message
    }
  );
}

// IPC registration

function registerHandler(channel, callback) {
  if (
    typeof channel !== 'string' ||
    !channel ||
    registeredHandlers.has(channel)
  ) {
    throw new Error(
      'Invalid or duplicate IPC handler.'
    );
  }

  ipcMain.handle(
    channel,

    async (event, ...args) => {
      try {
        if (!isTrustedSender(event)) {
          throw new Error(
            'Request not allowed.'
          );
        }

        const data = await callback(
          ...args
        );

        return {
          success: true,
          data
        };

      } catch (error) {
        return {
          success: false,

          error: safeErrorMessage(error),

          code:
            error?.code ||
            'OPERATION_FAILED'
        };
      }
    }
  );

  registeredHandlers.add(channel);
}

function registerListener(channel, callback) {
  if (
    typeof channel !== 'string' ||
    !channel ||
    registeredListeners.has(channel)
  ) {
    throw new Error(
      'Invalid or duplicate IPC listener.'
    );
  }

  const listener = (event, ...args) => {
    if (!isTrustedSender(event)) {
      return;
    }

    try {
      callback(...args);

    } catch (error) {
      console.error(
        '[DevOrbit] IPC request failed:',
        safeErrorMessage(error)
      );
    }
  };

  ipcMain.on(
    channel,
    listener
  );

  registeredListeners.set(
    channel,
    listener
  );
}

function disposeIPC() {
  aiIPC?.dispose();
  workspaceIPC?.dispose();

  for (const channel of registeredHandlers) {
    ipcMain.removeHandler(channel);
  }

  registeredHandlers.clear();

  for (const [
    channel,
    listener
  ] of registeredListeners) {
    ipcMain.removeListener(
      channel,
      listener
    );
  }

  registeredListeners.clear();
}

// Terminal persistence

function persistTerminal(operation) {
  if (
    !databaseReady ||
    !projectManager
  ) {
    return;
  }

  try {
    operation(
      projectManager.getUserId()
    );

  } catch (error) {
    console.error(
      '[DevOrbit] Terminal persistence failed:',
      safeErrorMessage(error)
    );

    sendToRenderer(
      CHANNELS.TERMINAL_ERROR,

      {
        sessionId: null,

        message:
          'Terminal metadata could not be saved.'
      }
    );
  }
}

function persistWorkingDirectory(sessionId) {
  const session =
    terminalManager.getSession(
      sessionId
    );

  if (!session) {
    return;
  }

  const cwd =
    session.pty?.cwd ||
    session.cwd;

  if (
    typeof cwd !== 'string' ||
    !cwd
  ) {
    return;
  }

  persistTerminal(userId => {
    terminalRepository.updateWorkingDirectory(
      userId,
      sessionId,
      cwd
    );
  });
}

// Terminal creation

function createTerminal(options = {}) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options)
  ) {
    throw new Error(
      'Invalid terminal options.'
    );
  }

  if (
    terminalManager.listSessions().length >=
    MAX_TERMINALS
  ) {
    throw new Error(
      `Maximum of ${MAX_TERMINALS} terminal sessions reached.`
    );
  }

  if (!projectManager) {
    throw new Error(
      'Workspace is unavailable.'
    );
  }

  const projectId = options.projectId;

  if (
    projectId !== undefined &&
    projectId !== null
  ) {
    requireId(projectId);
  }

  const context =
    projectManager.getTerminalContext({
      projectId
    });

  if (
    !fs.existsSync(context.cwd) ||
    !fs.statSync(context.cwd).isDirectory()
  ) {
    throw new Error(
      'The terminal working directory is unavailable.'
    );
  }

  return terminalManager.createSession({
    name: options.name,

    cwd: context.cwd,

    projectId: context.projectId
  });
}

// AI request lifecycle

function requestMetadata(request) {
  return {
    requestId: request.id,

    type: request.type,

    sessionId: request.sessionId,

    sessionName: request.sessionName,

    provider: request.provider,

    model: request.model,

    configurationId:
      request.configurationId,

    configurationRevision:
      request.configurationRevision,

    startedAt: request.startedAt
  };
}

function publishRequestFailure(
  request,
  error
) {
  sendToRenderer(
    CHANNELS.ASSISTANT_REQUEST_FAILED,

    {
      ...requestMetadata(request),

      status: 'failed',

      error: serializeError(error),

      completedAt: Date.now()
    }
  );
}

function publishRequestCancellation(
  request
) {
  sendToRenderer(
    CHANNELS.ASSISTANT_REQUEST_CANCELLED,

    {
      ...requestMetadata(request),

      status: 'cancelled',

      reason:
        request.cancelReason ||
        'Request cancelled.',

      completedAt: Date.now()
    }
  );
}

function cancelRequest(
  requestId,
  reason = 'Request cancelled.'
) {
  const request =
    activeRequests.get(requestId);

  if (!request) {
    return false;
  }

  request.cancelReason = reason;

  request.controller.abort();

  return true;
}

function cancelSessionRequests(sessionId) {
  for (const request of activeRequests.values()) {
    if (
      request.sessionId === sessionId &&
      request.type === 'explanation'
    ) {
      cancelRequest(
        request.id,
        'Terminal session closed.'
      );
    }
  }
}

function cancelAllRequests(reason) {
  for (const request of activeRequests.values()) {
    cancelRequest(
      request.id,
      reason
    );
  }
}

function validateRequestState(request) {
  if (
    shuttingDown ||
    request.controller.signal.aborted
  ) {
    throw new ProviderRequestError(
      'AI request cancelled.',

      {
        code: 'REQUEST_CANCELLED'
      }
    );
  }

  const status = aiManager.getStatus();

  if (
    status.revision !==
      request.configurationRevision ||

    status.activeProvider?.id !==
      request.configurationId
  ) {
    request.cancelReason =
      'AI configuration changed.';

    request.controller.abort();

    throw new ProviderRequestError(
      request.cancelReason,

      {
        code: 'REQUEST_CANCELLED'
      }
    );
  }

  if (
    request.type === 'explanation' &&
    !status.automaticAnalysis
  ) {
    request.cancelReason =
      'Automatic analysis disabled.';

    request.controller.abort();

    throw new ProviderRequestError(
      request.cancelReason,

      {
        code: 'REQUEST_CANCELLED'
      }
    );
  }
}

function handleProviderStatusChange(status) {
  for (const request of activeRequests.values()) {
    if (
      request.configurationRevision !==
        status.revision ||

      request.configurationId !==
        status.activeProvider?.id ||

      (
        request.type === 'explanation' &&
        !status.automaticAnalysis
      )
    ) {
      cancelRequest(
        request.id,
        'AI configuration changed.'
      );
    }
  }
}

function createRequest(
  type,
  sessionId,
  status,
  requestId
) {
  const session = sessionId
    ? terminalManager.getSession(sessionId)
    : null;

  return {
    id: requestId || randomUUID(),

    type,

    sessionId:
      session?.id || null,

    sessionName:
      session?.name || null,

    provider:
      status.activeProvider?.provider_type ||
      null,

    model:
      status.activeProvider?.model ||
      null,

    configurationId:
      status.activeProvider?.id ||
      null,

    configurationRevision:
      status.revision,

    startedAt: Date.now(),

    controller:
      new AbortController(),

    cancelReason: null
  };
}

function trackTask(task) {
  requestTasks.add(task);

  task.then(
    () => requestTasks.delete(task),

    () => requestTasks.delete(task)
  );
}

async function executeAIRequest(
  request,
  operation,
  resultChannel
) {
  activeRequests.set(
    request.id,
    request
  );

  try {
    validateRequestState(request);

    const provider =
      await aiManager.buildProvider(
        request.configurationId
      );

    validateRequestState(request);

    if (
      provider.configurationId !==
        request.configurationId ||

      provider.configurationRevision !==
        request.configurationRevision
    ) {
      throw new ProviderRequestError(
        'AI configuration changed.',

        {
          code: 'REQUEST_CANCELLED'
        }
      );
    }

    const result = await operation(
      provider,
      request.controller.signal
    );

    validateRequestState(request);

    sendToRenderer(
      resultChannel,

      {
        ...result,

        ...requestMetadata(request),

        status: 'completed',

        completedAt: Date.now()
      }
    );

  } catch (error) {
    if (
      request.controller.signal.aborted ||
      error?.code === 'REQUEST_CANCELLED'
    ) {
      publishRequestCancellation(
        request
      );

    } else {
      console.error(
        '[DevOrbit] AI request failed:',
        error?.code ||
        'OPERATION_FAILED'
      );

      publishRequestFailure(
        request,
        error
      );
    }

  } finally {
    activeRequests.delete(
      request.id
    );
  }
}

// Automatic terminal error analysis

function handleDetectedError(context) {
  if (
    shuttingDown ||
    !aiManager ||
    !context
  ) {
    return;
  }

  persistWorkingDirectory(
    context.sessionId
  );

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

  const request = createRequest(
    'explanation',
    session.id,
    status
  );

  sendToRenderer(
    CHANNELS.ASSISTANT_REQUEST_STARTED,

    {
      ...requestMetadata(request),

      status: 'pending',

      command:
        redact(
          String(context.command || '')
        ).text.slice(0, 500),

      exitCode:
        context.exitCode
    }
  );

  if (
    activeRequests.size >=
    MAX_AI_REQUESTS
  ) {
    publishRequestFailure(
      request,

      new ProviderRequestError(
        'Too many AI requests are running.',

        {
          code: 'REQUEST_LIMIT_REACHED',
          retryable: true
        }
      )
    );

    return;
  }

  const task = executeAIRequest(
    request,

    (provider, signal) =>
      explainer.explain(
        context,
        provider,
        { signal }
      ),

    CHANNELS.ERROR_DETECTED
  );

  trackTask(task);
}

// Manual AI questions

function handleAssistantQuestion(payload) {
  if (!aiManager) {
    return;
  }

  const input =
    typeof payload === 'string'
      ? { question: payload }
      : payload;

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    return;
  }

  const status = aiManager.getStatus();

  const requestedSessionId =
    input.sessionId === undefined
      ? terminalManager.activeSessionId
      : input.sessionId;

  const sessionId =
    isValidId(requestedSessionId)
      ? requestedSessionId
      : null;

  const requestId =
    isValidId(input.requestId)
      ? input.requestId
      : randomUUID();

  if (activeRequests.has(requestId)) {
    return;
  }

  const request = createRequest(
    'chat',
    sessionId,
    status,
    requestId
  );

  sendToRenderer(
    CHANNELS.ASSISTANT_REQUEST_STARTED,

    {
      ...requestMetadata(request),
      status: 'pending'
    }
  );

  if (
    typeof input.question !== 'string' ||
    !input.question.trim() ||
    Array.from(input.question).length > 2000
  ) {
    publishRequestFailure(
      request,

      new ProviderRequestError(
        'Enter a question containing 1 to 2000 characters.',

        {
          code: 'INVALID_QUESTION'
        }
      )
    );

    return;
  }

  if (!status.configured) {
    publishRequestFailure(
      request,

      new ProviderRequestError(
        'Configure an AI provider in Settings first.',

        {
          code: 'PROVIDER_NOT_CONFIGURED'
        }
      )
    );

    return;
  }

  if (
    activeRequests.size >=
    MAX_AI_REQUESTS
  ) {
    publishRequestFailure(
      request,

      new ProviderRequestError(
        'Too many AI requests are running.',

        {
          code: 'REQUEST_LIMIT_REACHED',
          retryable: true
        }
      )
    );

    return;
  }

  // Explicit context attachment for new clients.
  // Preserve the previous behaviour for legacy
  // clients until the frontend is replaced.

  const includeContext =
    input.includeContext === undefined
      ? status.automaticAnalysis
      : input.includeContext === true;

  const context =
    includeContext &&
    request.sessionId

      ? terminalManager.getLastErrorContext(
          request.sessionId
        )

      : null;

  const task = executeAIRequest(
    request,

    (provider, signal) =>
      explainer.answerQuestion(
        input.question.trim(),
        context,
        provider,
        { signal }
      ),

    CHANNELS.ASSISTANT_REPLY
  );

  trackTask(task);
}

// Terminal lifecycle events

function registerTerminalEvents() {
  terminalManager.on(
    'data',

    payload => {
      sendToRenderer(
        CHANNELS.TERMINAL_OUTPUT,
        payload
      );
    }
  );

  terminalManager.on(
    'session-created',

    session => {
      persistTerminal(userId => {
        terminalRepository.createSession(
          userId,
          session
        );
      });

      sendToRenderer(
        CHANNELS.TERMINAL_CREATED,
        session
      );
    }
  );

  terminalManager.on(
    'session-selected',

    session => {
      persistWorkingDirectory(
        session.id
      );

      sendToRenderer(
        CHANNELS.TERMINAL_SELECTED,
        session
      );
    }
  );

  terminalManager.on(
    'session-renamed',

    session => {
      persistTerminal(userId => {
        terminalRepository.renameSession(
          userId,
          session.id,
          session.name
        );
      });

      sendToRenderer(
        CHANNELS.TERMINAL_RENAMED,
        session
      );
    }
  );

  terminalManager.on(
    'session-closed',

    payload => {
      const sessionId =
        payload.sessionId ||
        payload.id;

      cancelSessionRequests(
        sessionId
      );

      persistTerminal(userId => {
        terminalRepository.closeSession(
          userId,
          sessionId,
          'closed'
        );
      });

      sendToRenderer(
        CHANNELS.TERMINAL_CLOSED,
        payload
      );
    }
  );

  terminalManager.on(
    'session-exit',

    payload => {
      const sessionId =
        payload.sessionId ||
        payload.id;

      cancelSessionRequests(
        sessionId
      );

      persistWorkingDirectory(
        sessionId
      );

      persistTerminal(userId => {
        terminalRepository.closeSession(
          userId,
          sessionId,
          'closed'
        );
      });

      sendToRenderer(
        CHANNELS.TERMINAL_EXIT,
        payload
      );
    }
  );

  terminalManager.on(
    'session-error',

    payload => {
      reportTerminalError(
        payload.sessionId || null,

        new Error(
          payload.message ||
          'Terminal session failed.'
        )
      );
    }
  );

  terminalManager.on(
    'error-detected',

    context => {
      try {
        handleDetectedError(context);

      } catch (error) {
        console.error(
          '[DevOrbit] Error analysis initialization failed:',
          safeErrorMessage(error)
        );
      }
    }
  );
}

// Terminal IPC

function registerTerminalIPC() {
  registerListener(
    CHANNELS.TERMINAL_READY,

    () => {
      if (
        terminalManager.listSessions().length
      ) {
        return;
      }

      try {
        createTerminal();

      } catch (error) {
        reportTerminalError(
          null,
          error
        );
      }
    }
  );

  registerHandler(
    CHANNELS.TERMINAL_CREATE,

    options => createTerminal(
      options
    )
  );

  registerHandler(
    CHANNELS.TERMINAL_LIST,

    () => terminalManager.listSessions()
  );

  registerHandler(
    CHANNELS.TERMINAL_SELECT,

    id => terminalManager.selectSession(
      requireId(id)
    )
  );

  registerHandler(
    CHANNELS.TERMINAL_RENAME,

    (id, name) =>
      terminalManager.renameSession(
        requireId(id),
        name
      )
  );

  registerHandler(
    CHANNELS.TERMINAL_CLOSE,

    async id => {
      const sessionId = requireId(id);

      persistWorkingDirectory(
        sessionId
      );

      return terminalManager.closeSession(
        sessionId
      );
    }
  );

  registerListener(
    CHANNELS.TERMINAL_INPUT,

    payload => {
      const input =
        typeof payload === 'string'

          ? {
              sessionId:
                terminalManager.activeSessionId,

              data: payload
            }

          : payload;

      if (
        !input ||
        !isValidId(input.sessionId) ||
        typeof input.data !== 'string' ||
        !input.data.length
      ) {
        return;
      }

      terminalManager.write(
        input.sessionId,
        input.data
      );
    }
  );

  registerListener(
    CHANNELS.TERMINAL_RESIZE,

    payload => {
      if (
        !payload ||
        typeof payload !== 'object'
      ) {
        return;
      }

      const sessionId =
        payload.sessionId ??
        terminalManager.activeSessionId;

      if (
        !isValidId(sessionId) ||
        !Number.isInteger(payload.cols) ||
        !Number.isInteger(payload.rows)
      ) {
        return;
      }

      terminalManager.resize(
        sessionId,
        payload.cols,
        payload.rows
      );
    }
  );
}

// Assistant IPC

function registerAssistantIPC() {
  registerListener(
    CHANNELS.ASSISTANT_ASK,

    payload => handleAssistantQuestion(
      payload
    )
  );

  registerHandler(
    CHANNELS.ASSISTANT_CANCEL,

    requestId => ({
      cancelled: cancelRequest(
        requireId(requestId)
      )
    })
  );
}

// Application window

async function createWindow() {
  const window = new BrowserWindow({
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

      sandbox: false,

      webSecurity: true
    }
  });

  mainWindow = window;

  window.webContents.on(
    'will-navigate',

    (event, url) => {
      if (url !== frontendURL) {
        event.preventDefault();
      }
    }
  );

  window.webContents.on(
    'will-redirect',

    (event, url) => {
      if (url !== frontendURL) {
        event.preventDefault();
      }
    }
  );

  window.webContents.setWindowOpenHandler(
    () => ({
      action: 'deny'
    })
  );

  window.webContents.on(
    'render-process-gone',

    () => {
      cancelAllRequests(
        'Renderer process disconnected.'
      );

      console.error(
        '[DevOrbit] Renderer process disconnected.'
      );
    }
  );

  window.on(
    'closed',

    () => {
      if (mainWindow === window) {
        mainWindow = null;
      }

      cancelAllRequests(
        'Application window closed.'
      );
    }
  );

  await window.loadFile(
    frontendPath
  );
}

// Application initialization

async function initializeApplication() {
  initializeDatabase(
    app.getPath('userData')
  );

  databaseReady = true;

  const ipcOptions = {
    getWindow: () => mainWindow,

    isShuttingDown: () =>
      shuttingDown
  };

  workspaceIPC =
    registerWorkspaceIPC(
      ipcOptions
    );

  projectManager =
    workspaceIPC.manager;

  aiIPC = registerAiIPC(
    ipcOptions
  );

  aiManager = aiIPC.manager;

  const recovered =
    terminalRepository.recoverInterruptedSessions(
      projectManager.getUserId()
    );

  if (recovered > 0) {
    console.log(
      `[DevOrbit] Recovered ${recovered} interrupted session(s).`
    );
  }

  aiManager.on(
    'status-changed',
    handleProviderStatusChange
  );

  registerTerminalEvents();

  registerTerminalIPC();

  registerAssistantIPC();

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

  await createWindow();
}

// Graceful shutdown

async function shutdownApplication() {
  cancelAllRequests(
    'DevOrbit is shutting down.'
  );

  await Promise.allSettled(
    Array.from(requestTasks)
  );

  // Allow already queued provider mutations
  // to finish before closing SQLite.

  if (aiManager?.mutationQueue) {
    await aiManager.mutationQueue;
  }

  for (
    const session of terminalManager.listSessions()
  ) {
    persistWorkingDirectory(
      session.id
    );
  }

  await terminalManager.closeAll();

  aiManager?.removeListener(
    'status-changed',
    handleProviderStatusChange
  );

  disposeIPC();

  if (databaseReady) {
    closeDatabase();

    databaseReady = false;
  }

  shutdownComplete = true;

  console.log(
    '[DevOrbit] Shutdown complete.'
  );
}

// Prevent multiple application instances from
// recovering or modifying the same live sessions.

const hasInstanceLock =
  app.requestSingleInstanceLock();

if (!hasInstanceLock) {
  app.quit();

} else {
  app.on(
    'second-instance',

    () => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }

        mainWindow.focus();
      }
    }
  );

  app.on(
    'window-all-closed',

    () => app.quit()
  );

  app.on(
    'before-quit',

    event => {
      if (shutdownComplete) {
        return;
      }

      event.preventDefault();

      if (shuttingDown) {
        return;
      }

      shuttingDown = true;

      shutdownApplication()
        .then(() => app.quit())

        .catch(error => {
          console.error(
            '[DevOrbit] Shutdown paused:',
            safeErrorMessage(error)
          );

          shuttingDown = false;

          dialog.showErrorBox(
            'DevOrbit shutdown',

            'Some application resources could not be closed. Please try quitting again.'
          );
        });
    }
  );

  app.whenReady()
    .then(initializeApplication)

    .catch(error => {
      console.error(
        '[DevOrbit] Startup failed:',
        safeErrorMessage(error)
      );

      dialog.showErrorBox(
        'DevOrbit startup failed',

        safeErrorMessage(error)
      );

      app.quit();
    });
}
