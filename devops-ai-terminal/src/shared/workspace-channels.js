
'use strict';

module.exports = Object.freeze({
  // Local user profile
  PROFILE_GET: 'workspace:profile:get',

  // Project directory selection
  PROJECT_DIRECTORY_SELECT: 'workspace:project:directory:select',

  // Project management
  PROJECT_LIST: 'workspace:project:list',
  PROJECT_CREATE: 'workspace:project:create',
  PROJECT_OPEN: 'workspace:project:open',
  PROJECT_RENAME: 'workspace:project:rename',
  PROJECT_ACTIVE: 'workspace:project:active',
  PROJECT_CLOSE: 'workspace:project:close',

  // Workspace state synchronization
  PROJECT_CHANGED: 'workspace:project:changed'
});
