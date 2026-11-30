const {
  ipcMain,
  dialog,
  BrowserWindow
} = require('electron');

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CHANNELS = require('../shared/workspace-channels');

const {
  ProjectManager
} = require('../workspace/project-manager');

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
    throw new Error('Unauthorized workspace request.');
  }
}

function validateProjectId(id) {
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(id)
  ) {
    throw new Error('Invalid project ID.');
  }

  return id;
}

function registerWorkspaceIPC() {
  const manager = new ProjectManager();

  function handle(channel, callback) {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        validateSender(event);

        const data = await callback(event, ...args);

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

  handle(CHANNELS.PROFILE_GET, () => {
    return manager.getProfile();
  });

  handle(CHANNELS.PROJECT_LIST, () => {
    return manager.list();
  });

  handle(CHANNELS.PROJECT_CREATE, async event => {
    const window = BrowserWindow.fromWebContents(
      event.sender
    );

    if (!window || window.isDestroyed()) {
      throw new Error('Application window unavailable.');
    }

    const result = await dialog.showOpenDialog(window, {
      title: 'Open DevOrbit Project',
      buttonLabel: 'Open Project',
      properties: ['openDirectory']
    });

    if (
      result.canceled ||
      !result.filePaths.length
    ) {
      return null;
    }

    return manager.create({
      rootPath: result.filePaths[0]
    });
  });

  handle(CHANNELS.PROJECT_OPEN, (_, projectId) => {
    return manager.open(
      validateProjectId(projectId)
    );
  });

  handle(
    CHANNELS.PROJECT_RENAME,
    (_, projectId, name) => {
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 120
      ) {
        throw new Error('Invalid project name.');
      }

      return manager.rename(
        validateProjectId(projectId),
        name
      );
    }
  );

  handle(CHANNELS.PROJECT_ACTIVE, () => {
    return manager.getActiveProject();
  });

  handle(CHANNELS.PROJECT_CLOSE, () => {
    return manager.closeActiveProject();
  });

  return manager;
}

module.exports = { registerWorkspaceIPC };