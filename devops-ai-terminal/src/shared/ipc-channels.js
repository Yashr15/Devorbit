module.exports = Object.freeze({

  // ==========================================
  // EXISTING TERMINAL CHANNELS
  // ==========================================

  TERMINAL_READY: 'terminal:ready',

  TERMINAL_INPUT: 'terminal:input',

  TERMINAL_OUTPUT: 'terminal:output',

  TERMINAL_RESIZE: 'terminal:resize',

  // ==========================================
  // TERMINAL SESSION MANAGEMENT
  // ==========================================

  TERMINAL_CREATE: 'terminal:create',

  TERMINAL_LIST: 'terminal:list',

  TERMINAL_SELECT: 'terminal:select',

  TERMINAL_RENAME: 'terminal:rename',

  TERMINAL_CLOSE: 'terminal:close',

  // ==========================================
  // TERMINAL SESSION EVENTS
  // ==========================================

  TERMINAL_CREATED: 'terminal:created',

  TERMINAL_SELECTED: 'terminal:selected',

  TERMINAL_RENAMED: 'terminal:renamed',

  TERMINAL_CLOSED: 'terminal:closed',

  TERMINAL_EXIT: 'terminal:exit',

  TERMINAL_ERROR: 'terminal:error',

  // ==========================================
  // AUTOMATIC AI ERROR EXPLANATIONS
  // ==========================================

  ERROR_DETECTED: 'assistant:error-detected',

  // ==========================================
  // USER-INITIATED AI CONVERSATIONS
  // ==========================================

  ASSISTANT_ASK: 'assistant:ask',

  ASSISTANT_REPLY: 'assistant:reply'

});