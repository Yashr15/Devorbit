
'use strict';

module.exports = Object.freeze({
  // Provider management
  PROVIDER_LIST: 'ai:provider:list',
  PROVIDER_CREATE: 'ai:provider:create',
  PROVIDER_UPDATE: 'ai:provider:update',
  PROVIDER_REMOVE: 'ai:provider:remove',
  PROVIDER_SELECT: 'ai:provider:select',

  // Provider connectivity
  PROVIDER_TEST: 'ai:provider:test',

  // AI configuration and status
  STATUS_GET: 'ai:status:get',
  STATUS_CHANGED: 'ai:status:changed',

  // Automatic error analysis
  AUTO_ANALYSIS_SET: 'ai:auto-analysis:set'
});
