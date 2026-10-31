const { OpenAICompatibleProvider } = require('./openai-compatible');
const { AnthropicProvider } = require('./anthropic');

class ConfigError extends Error {}

const PRESETS = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  ollama: 'http://localhost:11434/v1',
};

// Configure with environment variables:
//   ASSISTANT_PROVIDER = anthropic | openai | gemini | ollama
//   ASSISTANT_MODEL    = model name (required except for anthropic)
//   ASSISTANT_API_KEY  = key (not needed for ollama)
//   ASSISTANT_BASE_URL = optional override
function createProvider(env) {
  env = env || process.env;
  const kind = (env.ASSISTANT_PROVIDER || '').toLowerCase().trim();
  const model = (env.ASSISTANT_MODEL || '').trim();
  const apiKey = (env.ASSISTANT_API_KEY || '').trim();
  const override = (env.ASSISTANT_BASE_URL || '').trim().replace(/\/$/, '');

  if (!kind) {
    throw new ConfigError('No assistant configured. Set ASSISTANT_PROVIDER to anthropic, openai, gemini or ollama.');
  }
  if (kind === 'anthropic') {
    if (!apiKey) throw new ConfigError('ASSISTANT_API_KEY is required for anthropic.');
    return new AnthropicProvider({
      baseUrl: override || 'https://api.anthropic.com',
      apiKey,
      model: model || 'claude-haiku-5-5', // set ASSISTANT_MODEL if this name is not available to you
    });
  }
  if (PRESETS[kind]) {
    if (!model) throw new ConfigError('ASSISTANT_MODEL is required for ' + kind + '.');
    if (kind !== 'ollama' && !apiKey) throw new ConfigError('ASSISTANT_API_KEY is required for ' + kind + '.');
    return new OpenAICompatibleProvider({ name: kind, baseUrl: override || PRESETS[kind], apiKey, model });
  }
  throw new ConfigError('Unknown ASSISTANT_PROVIDER "' + kind + '". Use anthropic, openai, gemini or ollama.');
}

module.exports = { createProvider, ConfigError };
