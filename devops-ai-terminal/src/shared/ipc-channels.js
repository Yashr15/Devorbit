
'use strict';

module.exports = Object.freeze({
  // Terminal session operations
  TERMINAL_READY: 'terminal:ready',
  TERMINAL_CREATE: 'terminal:create',
  TERMINAL_LIST: 'terminal:list',
  TERMINAL_SELECT: 'terminal:select',
  TERMINAL_RENAME: 'terminal:rename',
  TERMINAL_CLOSE: 'terminal:close',

  // Terminal communication
  TERMINAL_INPUT: 'terminal:input',
  TERMINAL_OUTPUT: 'terminal:output',
  TERMINAL_RESIZE: 'terminal:resize',

  // Terminal lifecycle events
  TERMINAL_CREATED: 'terminal:created',
  TERMINAL_SELECTED: 'terminal:selected',
  TERMINAL_RENAMED: 'terminal:renamed',
  TERMINAL_CLOSED: 'terminal:closed',
  TERMINAL_EXIT: 'terminal:exit',
  TERMINAL_ERROR: 'terminal:error',

  // Terminal error detection
  ERROR_DETECTED: 'assistant:error-detected',

  // Manual AI requests
  ASSISTANT_ASK: 'assistant:ask',
  ASSISTANT_REPLY: 'assistant:reply',

  // AI request lifecycle
  ASSISTANT_REQUEST_STARTED: 'assistant:request-started',
  ASSISTANT_REQUEST_FAILED: 'assistant:request-failed',
  ASSISTANT_REQUEST_CANCELLED: 'assistant:request-cancelled',
  ASSISTANT_CANCEL: 'assistant:cancel'
});
