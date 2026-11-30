const { ipcMain } = require('electron');

const path = require('node:path');

const {
  pathToFileURL
} = require('node:url');

const CHANNELS = require('../shared/ai-channels');

const {
  ProviderManager
} = require('../assistant/config/provider-manager');

const trustedURL = pathToFileURL(
  path.join(__dirname, '../frontend/index.html')
).href;

function validateSender(event) {
  const frame = event.senderFrame;

  if (
    !frame ||
    frame.parent ||
    frame.url !== trustedURL
  ) {
    throw new Error('Unauthorized AI request.');
  }
}

function validateId(id) {
  if (
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new Error('Invalid provider ID.');
  }

  return id;
}

function registerAiIPC() {
  const manager = new ProviderManager();

  let connectionTestRunning = false;

  function handle(channel, callback) {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        validateSender(event);

        const data = await callback(...args);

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
    });
  }

  handle(CHANNELS.PROVIDER_LIST, () => {
    return manager.list();
  });

  handle(CHANNELS.PROVIDER_CREATE, input => {
    return manager.create(input);
  });

  handle(
    CHANNELS.PROVIDER_UPDATE,
    (id, input) => {
      return manager.update(
        validateId(id),
        input
      );
    }
  );

  handle(CHANNELS.PROVIDER_REMOVE, id => {
    return manager.remove(validateId(id));
  });

  handle(CHANNELS.PROVIDER_SELECT, id => {
    return manager.select(validateId(id));
  });

  handle(CHANNELS.PROVIDER_TEST, async id => {
    if (connectionTestRunning) {
      throw new Error(
        'A connection test is already running.'
      );
    }

    connectionTestRunning = true;

    try {
      return await manager.testConnection(
        validateId(id)
      );
    } finally {
      connectionTestRunning = false;
    }
  });

  handle(CHANNELS.STATUS_GET, () => {
    return manager.getStatus();
  });

  handle(CHANNELS.AUTO_ANALYSIS_SET, enabled => {
    return manager.setAutomaticAnalysis(enabled);
  });

  return manager;
}

module.exports = { registerAiIPC };