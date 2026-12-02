
'use strict';

const {
  ipcMain,
  dialog
} = require('electron');

const path = require('node:path');

const {
  pathToFileURL
} = require('node:url');

const CHANNELS = require(
  '../shared/workspace-channels'
);

const {
  ProjectManager
} = require(
  '../workspace/project-manager'
);

const TRUSTED_URL = pathToFileURL(
  path.join(
    __dirname,
    '../frontend/index.html'
  )
).href;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateProjectId(id) {
  if (
    typeof id !== 'string' ||
    !UUID_PATTERN.test(id)
  ) {
    throw new Error(
      'Invalid project ID.'
    );
  }

  return id;
}

function validateProjectName(name) {
  if (typeof name !== 'string') {
    throw new Error(
      'Invalid project name.'
    );
  }

  const normalized = name.trim();

  if (
    !normalized ||
    normalized.length > 120 ||
    /[\x00-\x1f\x7f]/.test(normalized)
  ) {
    throw new Error(
      'Project names must contain between 1 and 120 valid characters.'
    );
  }

  return normalized;
}

function serializeError(error) {
  return {
    success: false,

    error:
      error instanceof Error
        ? error.message
        : 'The workspace operation failed.',

    code:
      typeof error?.code === 'string'
        ? error.code
        : 'WORKSPACE_OPERATION_FAILED'
  };
}

function registerWorkspaceIPC(options = {}) {
  const manager =
    options.manager ||
    new ProjectManager();

  const getWindow =
    typeof options.getWindow === 'function'
      ? options.getWindow
      : () => null;

  const isShuttingDown =
    typeof options.isShuttingDown === 'function'
      ? options.isShuttingDown
      : () => false;

  const registeredChannels = new Set();

  let directoryPickerOpen = false;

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
        'Unauthorized workspace request.'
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

    return window;
  }

  function handle(channel, callback) {
    if (
      typeof channel !== 'string' ||
      !channel
    ) {
      throw new Error(
        'Invalid workspace IPC channel.'
      );
    }

    if (registeredChannels.has(channel)) {
      throw new Error(
        `Duplicate workspace IPC channel: ${channel}`
      );
    }

    ipcMain.handle(
      channel,

      async (event, ...args) => {
        try {
          validateSender(event);

          const data = await callback(
            event,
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

  function publishProjectChange(state) {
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
        CHANNELS.PROJECT_CHANGED,
        state
      );

    } catch {
      // The renderer may have closed.
    }
  }

  function dispose() {
    if (disposed) {
      return;
    }

    disposed = true;

    manager.removeListener(
      'project-changed',
      publishProjectChange
    );

    for (const channel of registeredChannels) {
      ipcMain.removeHandler(channel);
    }

    registeredChannels.clear();
  }

  try {
    // Local user profile

    handle(
      CHANNELS.PROFILE_GET,

      () => manager.getProfile()
    );

    // Registered projects

    handle(
      CHANNELS.PROJECT_LIST,

      () => manager.list()
    );

    // Register and open a project directory

    handle(
      CHANNELS.PROJECT_CREATE,

      async event => {
        if (directoryPickerOpen) {
          throw new Error(
            'A project directory picker is already open.'
          );
        }

        const window = validateSender(
          event
        );

        directoryPickerOpen = true;

        try {
          const result =
            await dialog.showOpenDialog(
              window,

              {
                title: 'Open DevOrbit Project',

                buttonLabel: 'Open Project',

                properties: [
                  'openDirectory'
                ]
              }
            );

          // Revalidate after the asynchronous
          // native directory picker completes.

          validateSender(event);

          if (
            result.canceled ||
            !result.filePaths.length
          ) {
            return null;
          }

          return manager.create({
            rootPath: result.filePaths[0]
          });

        } finally {
          directoryPickerOpen = false;
        }
      }
    );

    // Open an existing project

    handle(
      CHANNELS.PROJECT_OPEN,

      (_, projectId) => manager.open(
        validateProjectId(projectId)
      )
    );

    // Rename a registered project

    handle(
      CHANNELS.PROJECT_RENAME,

      (_, projectId, name) => manager.rename(
        validateProjectId(projectId),

        validateProjectName(name)
      )
    );

    // Retrieve active project

    handle(
      CHANNELS.PROJECT_ACTIVE,

      () => manager.getActiveProject()
    );

    // Close the active project context

    handle(
      CHANNELS.PROJECT_CLOSE,

      () => manager.closeActiveProject()
    );

    // Publish workspace changes

    manager.on(
      'project-changed',
      publishProjectChange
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
  registerWorkspaceIPC
};
