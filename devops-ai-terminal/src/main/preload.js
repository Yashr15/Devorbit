
'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { randomUUID } = require('node:crypto');

const CHANNELS = require('../shared/ipc-channels');
const WORKSPACE = require('../shared/workspace-channels');
const AI = require('../shared/ai-channels');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Input validation

function validateId(value) {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new TypeError('Invalid identifier.');
  }

  return value;
}

function validateText(value, maximumLength, label) {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a string.`);
  }

  const normalized = value.trim();

  if (
    !normalized ||
    Array.from(normalized).length > maximumLength
  ) {
    throw new TypeError(
      `${label} must contain between 1 and ${maximumLength} characters.`
    );
  }

  return normalized;
}

function validateObject(value, label) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new TypeError(`Invalid ${label}.`);
  }

  return value;
}

function validateBoolean(value) {
  if (typeof value !== 'boolean') {
    throw new TypeError('Expected a boolean value.');
  }

  return value;
}

function validateDimensions(cols, rows) {
  if (
    !Number.isInteger(cols) ||
    !Number.isInteger(rows) ||
    cols < 2 ||
    cols > 500 ||
    rows < 2 ||
    rows > 200
  ) {
    throw new TypeError('Invalid terminal dimensions.');
  }
}

// Safe event subscriptions

function subscribe(channel, callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('Event callback must be a function.');
  }

  let subscribed = true;

  const listener = (_event, payload) => {
    if (subscribed) {
      callback(payload);
    }
  };

  ipcRenderer.on(channel, listener);

  return () => {
    if (!subscribed) {
      return;
    }

    subscribed = false;

    ipcRenderer.removeListener(channel, listener);
  };
}

// Terminal creation options

function normalizeTerminalOptions(options = {}) {
  validateObject(options, 'terminal options');

  const result = {};

  if (options.name !== undefined) {
    result.name = validateText(
      options.name,
      80,
      'Terminal name'
    );
  }

  if (options.projectId !== undefined) {
    result.projectId =
      options.projectId === null
        ? null
        : validateId(options.projectId);
  }

  return result;
}

// Terminal bridge

const terminalBridge = Object.freeze({
  createSession: (options = {}) =>
    ipcRenderer.invoke(
      CHANNELS.TERMINAL_CREATE,
      normalizeTerminalOptions(options)
    ),

  listSessions: () =>
    ipcRenderer.invoke(CHANNELS.TERMINAL_LIST),

  selectSession: sessionId =>
    ipcRenderer.invoke(
      CHANNELS.TERMINAL_SELECT,
      validateId(sessionId)
    ),

  renameSession: (sessionId, name) =>
    ipcRenderer.invoke(
      CHANNELS.TERMINAL_RENAME,
      validateId(sessionId),
      validateText(name, 80, 'Terminal name')
    ),

  closeSession: sessionId =>
    ipcRenderer.invoke(
      CHANNELS.TERMINAL_CLOSE,
      validateId(sessionId)
    ),

  sendInput: (sessionId, data) => {
    validateId(sessionId);

    if (typeof data !== 'string') {
      throw new TypeError(
        'Terminal input must be a string.'
      );
    }

    if (!data.length) {
      return;
    }

    ipcRenderer.send(CHANNELS.TERMINAL_INPUT, {
      sessionId,
      data
    });
  },

  resize: (sessionId, cols, rows) => {
    validateId(sessionId);
    validateDimensions(cols, rows);

    ipcRenderer.send(CHANNELS.TERMINAL_RESIZE, {
      sessionId,
      cols,
      rows
    });
  },

  onOutput: callback =>
    subscribe(CHANNELS.TERMINAL_OUTPUT, callback),

  onCreated: callback =>
    subscribe(CHANNELS.TERMINAL_CREATED, callback),

  onSelected: callback =>
    subscribe(CHANNELS.TERMINAL_SELECTED, callback),

  onRenamed: callback =>
    subscribe(CHANNELS.TERMINAL_RENAMED, callback),

  onClosed: callback =>
    subscribe(CHANNELS.TERMINAL_CLOSED, callback),

  onExit: callback =>
    subscribe(CHANNELS.TERMINAL_EXIT, callback),

  onError: callback =>
    subscribe(CHANNELS.TERMINAL_ERROR, callback)
});

// Workspace configuration validation

function normalizeProjectOptions(options) {
  validateObject(
    options,
    'project configuration'
  );

  const name = validateText(
    options.name,
    120,
    'Project name'
  );

  if (
    name.length > 120 ||
    /[\x00-\x1f\x7f]/.test(name)
  ) {
    throw new TypeError(
      'Invalid project name.'
    );
  }

  const rootPath = options.rootPath;

  if (
    typeof rootPath !== 'string' ||
    !rootPath.trim() ||
    rootPath.length > 4096 ||
    /[\x00-\x1f\x7f]/.test(rootPath)
  ) {
    throw new TypeError(
      'Invalid project directory.'
    );
  }

  const description =
    options.description === undefined
      ? ''
      : options.description;

  if (
    typeof description !== 'string' ||
    description.length > 2000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description)
  ) {
    throw new TypeError(
      'Invalid project description.'
    );
  }

  return {
    name,
    rootPath,
    description: description.trim()
  };
}


// Workspace bridge

const workspaceBridge = Object.freeze({
  getProfile: () =>
    ipcRenderer.invoke(
      WORKSPACE.PROFILE_GET
    ),

  listProjects: () =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_LIST
    ),

  selectDirectory: () =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_DIRECTORY_SELECT
    ),

  createProject: options =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_CREATE,
      normalizeProjectOptions(options)
    ),

  openProject: projectId =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_OPEN,
      validateId(projectId)
    ),

  renameProject: (projectId, name) =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_RENAME,
      validateId(projectId),
      validateText(
        name,
        120,
        'Project name'
      )
    ),

  getActiveProject: () =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_ACTIVE
    ),

  closeProject: () =>
    ipcRenderer.invoke(
      WORKSPACE.PROJECT_CLOSE
    ),

  onProjectChanged: callback =>
    subscribe(
      WORKSPACE.PROJECT_CHANGED,
      callback
    )
});


// AI provider configuration bridge

const aiBridge = Object.freeze({
  listProviders: () =>
    ipcRenderer.invoke(AI.PROVIDER_LIST),

  createProvider: config =>
    ipcRenderer.invoke(
      AI.PROVIDER_CREATE,
      validateObject(config, 'provider configuration')
    ),

  updateProvider: (id, config) =>
    ipcRenderer.invoke(
      AI.PROVIDER_UPDATE,
      validateId(id),
      validateObject(config, 'provider configuration')
    ),

  removeProvider: id =>
    ipcRenderer.invoke(
      AI.PROVIDER_REMOVE,
      validateId(id)
    ),

  selectProvider: id =>
    ipcRenderer.invoke(
      AI.PROVIDER_SELECT,
      validateId(id)
    ),

  testConnection: id =>
    ipcRenderer.invoke(
      AI.PROVIDER_TEST,
      validateId(id)
    ),

  getStatus: () =>
    ipcRenderer.invoke(AI.STATUS_GET),

  setAutomaticAnalysis: enabled =>
    ipcRenderer.invoke(
      AI.AUTO_ANALYSIS_SET,
      validateBoolean(enabled)
    ),

  onStatusChanged: callback =>
    subscribe(AI.STATUS_CHANGED, callback)
});

// Assistant request bridge

function askAssistant(question, options = {}) {
  const normalizedQuestion = validateText(
    question,
    2000,
    'Question'
  );

  validateObject(options, 'assistant options');

  const requestId =
    options.requestId === undefined
      ? randomUUID()
      : validateId(options.requestId);

  const payload = {
    requestId,
    question: normalizedQuestion
  };

  if (options.sessionId !== undefined) {
    payload.sessionId =
      options.sessionId === null
        ? null
        : validateId(options.sessionId);
  }

  if (options.includeContext !== undefined) {
    payload.includeContext =
      validateBoolean(options.includeContext);
  }

  ipcRenderer.send(
    CHANNELS.ASSISTANT_ASK,
    payload
  );

  return requestId;
}

const assistantBridge = Object.freeze({
  ask: askAssistant,

  cancel: requestId =>
    ipcRenderer.invoke(
      CHANNELS.ASSISTANT_CANCEL,
      validateId(requestId)
    ),

  onRequestStarted: callback =>
    subscribe(
      CHANNELS.ASSISTANT_REQUEST_STARTED,
      callback
    ),

  onRequestFailed: callback =>
    subscribe(
      CHANNELS.ASSISTANT_REQUEST_FAILED,
      callback
    ),

  onRequestCancelled: callback =>
    subscribe(
      CHANNELS.ASSISTANT_REQUEST_CANCELLED,
      callback
    ),

  onExplanation: callback =>
    subscribe(CHANNELS.ERROR_DETECTED, callback),

  onReply: callback =>
    subscribe(CHANNELS.ASSISTANT_REPLY, callback)
});

// Expose restricted application APIs.

contextBridge.exposeInMainWorld(
  'devorbitTerminal',
  terminalBridge
);

contextBridge.exposeInMainWorld(
  'devorbitWorkspace',
  workspaceBridge
);

contextBridge.exposeInMainWorld(
  'devorbitAI',
  aiBridge
);

contextBridge.exposeInMainWorld(
  'devorbitAssistant',
  assistantBridge
);
