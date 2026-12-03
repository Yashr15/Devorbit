
'use strict';

const {
  ipcMain,
  dialog
} = require('electron');

const path = require('node:path');
const fs = require('node:fs');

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


// Input validation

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

function validateDescription(value = '') {
  if (
    typeof value !== 'string' ||
    value.length > 2000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  ) {
    throw new Error(
      'Project description must contain no more than 2000 valid characters.'
    );
  }

  return value.trim();
}

function validateDirectory(rootPath) {
  if (
    typeof rootPath !== 'string' ||
    !rootPath.trim() ||
    rootPath.length > 4096 ||
    /[\x00-\x1f\x7f]/.test(rootPath) ||
    !path.isAbsolute(rootPath)
  ) {
    throw new Error(
      'Select a valid project directory.'
    );
  }

  let resolved;

  try {
    resolved = fs.realpathSync(rootPath);

    if (!fs.statSync(resolved).isDirectory()) {
      throw new Error('Not a directory.');
    }

  } catch {
    throw new Error(
      'The selected project directory is unavailable.'
    );
  }

  return resolved;
}

function validateProjectOptions(options) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options)
  ) {
    throw new Error(
      'Invalid project configuration.'
    );
  }

  return {
    name: validateProjectName(
      options.name
    ),

    rootPath: validateDirectory(
      options.rootPath
    ),

    description: validateDescription(
      options.description
    )
  };
}


// Error handling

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


// Workspace IPC registration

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


  // Trusted renderer validation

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


  // IPC handler registration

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


  // Native directory selection

  async function selectProjectDirectory(event) {
    if (directoryPickerOpen) {
      throw new Error(
        'A project directory picker is already open.'
      );
    }

    const window = validateSender(event);

    directoryPickerOpen = true;

    try {
      const result =
        await dialog.showOpenDialog(
          window,

          {
            title: 'Select Project Directory',

            buttonLabel: 'Select Directory',

            properties: [
              'openDirectory'
            ]
          }
        );

      validateSender(event);

      if (
        result.canceled ||
        !result.filePaths.length
      ) {
        return null;
      }

      const rootPath = validateDirectory(
        result.filePaths[0]
      );

      const existingProject =
        manager.list().find(
          project =>
            project.root_path === rootPath
        ) || null;

      return {
        rootPath,

        suggestedName:
          path.basename(rootPath) ||
          rootPath,

        existingProject
      };

    } finally {
      directoryPickerOpen = false;
    }
  }


  // Project registration

  function createProject(options) {
    const configuration =
      validateProjectOptions(options);

    const existingProject =
      manager.list().find(
        project =>
          project.root_path ===
          configuration.rootPath
      );

    if (existingProject) {
      const error = new Error(
        'This directory is already registered as a project. Open the existing project instead.'
      );

      error.code =
        'PROJECT_ALREADY_EXISTS';

      throw error;
    }

    return manager.create(
      configuration
    );
  }


  // Workspace state synchronization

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


  // Resource cleanup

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


    // Select a project directory

    handle(
      CHANNELS.PROJECT_DIRECTORY_SELECT,

      event => selectProjectDirectory(
        event
      )
    );


    // Create a configured project

    handle(
      CHANNELS.PROJECT_CREATE,

      (_, configuration) =>
        createProject(configuration)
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


    // Close active project context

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
