
'use strict';

const { ipcMain } = require('electron');

const path = require('node:path');

const {
  pathToFileURL
} = require('node:url');

const CHANNELS = require(
  '../shared/ai-channels'
);

const {
  ProviderManager
} = require(
  '../assistant/config/provider-manager'
);

const TRUSTED_URL = pathToFileURL(
  path.join(
    __dirname,
    '../frontend/index.html'
  )
).href;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateId(id) {
  if (
    typeof id !== 'string' ||
    !UUID_PATTERN.test(id)
  ) {
    throw new Error(
      'Invalid provider ID.'
    );
  }

  return id;
}

function validateConfig(input) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error(
      'Invalid provider configuration.'
    );
  }

  return input;
}

function validateBoolean(value) {
  if (typeof value !== 'boolean') {
    throw new Error(
      'Automatic analysis requires a boolean value.'
    );
  }

  return value;
}

function serializeError(error) {
  return {
    success: false,

    error:
      error instanceof Error
        ? error.message
        : 'The AI operation failed.',

    code:
      typeof error?.code === 'string'
        ? error.code
        : 'AI_OPERATION_FAILED',

    provider:
      typeof error?.provider === 'string'
        ? error.provider
        : null,

    model:
      typeof error?.model === 'string'
        ? error.model
        : null,

    status:
      Number.isInteger(error?.status)
        ? error.status
        : null,

    retryable:
      error?.retryable === true
  };
}

function registerAiIPC(options = {}) {
  const manager =
    options.manager ||
    new ProviderManager();

  const getWindow =
    typeof options.getWindow === 'function'
      ? options.getWindow
      : () => null;

  const isShuttingDown =
    typeof options.isShuttingDown === 'function'
      ? options.isShuttingDown
      : () => false;

  const registeredChannels = new Set();

  let connectionTestRunning = false;

  let disposed = false;

  function validateSender(event) {
    if (
      disposed ||
      isShuttingDown()
    ) {
      throw new Error(
        'DevOrbit is shutting down.'
      );
    }

    const frame = event.senderFrame;

    if (
      !frame ||
      frame.parent ||
      frame.url !== TRUSTED_URL
    ) {
      throw new Error(
        'Unauthorized AI request.'
      );
    }

    const window = getWindow();

    if (
      !window ||
      window.isDestroyed() ||
      window.webContents.isDestroyed() ||
      event.sender !== window.webContents
    ) {
      throw new Error(
        'Unauthorized application window.'
      );
    }
  }

  function handle(channel, callback) {
    if (
      typeof channel !== 'string' ||
      !channel
    ) {
      throw new Error(
        'Invalid AI IPC channel.'
      );
    }

    if (registeredChannels.has(channel)) {
      throw new Error(
        `Duplicate AI IPC channel: ${channel}`
      );
    }

    ipcMain.handle(
      channel,

      async (event, ...args) => {
        try {
          validateSender(event);

          const data = await callback(
            ...args
          );

          return {
            success: true,
            data
          };

        } catch (error) {
          return serializeError(error);
        }
      }
    );

    registeredChannels.add(channel);
  }

  function publishStatus(status) {
    if (
      disposed ||
      isShuttingDown()
    ) {
      return;
    }

    const window = getWindow();

    if (
      !window ||
      window.isDestroyed() ||
      window.webContents.isDestroyed()
    ) {
      return;
    }

    if (
      window.webContents.getURL() !==
      TRUSTED_URL
    ) {
      return;
    }

    try {
      window.webContents.send(
        CHANNELS.STATUS_CHANGED,
        status
      );

    } catch {
      // The renderer may have closed while
      // an asynchronous operation completed.
    }
  }

  function dispose() {
    if (disposed) {
      return;
    }

    disposed = true;

    manager.removeListener(
      'status-changed',
      publishStatus
    );

    for (const channel of registeredChannels) {
      ipcMain.removeHandler(channel);
    }

    registeredChannels.clear();
  }

  try {
    handle(
      CHANNELS.PROVIDER_LIST,

      () => manager.list()
    );

    handle(
      CHANNELS.PROVIDER_CREATE,

      input => manager.create(
        validateConfig(input)
      )
    );

    handle(
      CHANNELS.PROVIDER_UPDATE,

      (id, input) => manager.update(
        validateId(id),
        validateConfig(input)
      )
    );

    handle(
      CHANNELS.PROVIDER_REMOVE,

      id => manager.remove(
        validateId(id)
      )
    );

    handle(
      CHANNELS.PROVIDER_SELECT,

      id => manager.select(
        validateId(id)
      )
    );

    handle(
      CHANNELS.PROVIDER_TEST,

      async id => {
        const providerId = validateId(id);

        if (connectionTestRunning) {
          throw new Error(
            'A connection test is already running.'
          );
        }

        connectionTestRunning = true;

        try {
          return await manager.testConnection(
            providerId
          );

        } finally {
          connectionTestRunning = false;
        }
      }
    );

    handle(
      CHANNELS.STATUS_GET,

      () => manager.getStatus()
    );

    handle(
      CHANNELS.AUTO_ANALYSIS_SET,

      enabled => manager.setAutomaticAnalysis(
        validateBoolean(enabled)
      )
    );

    manager.on(
      'status-changed',
      publishStatus
    );

  } catch (error) {
    dispose();
    throw error;
  }

  return {
    manager,
    dispose
  };
}

module.exports = {
  registerAiIPC
};
