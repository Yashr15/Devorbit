const {
  getDatabase,
  getOrCreateLocalUser
} = require('../../database/database');

const repository = require(
  '../../database/repositories/ai-providers'
);

const {
  encryptApiKey,
  decryptApiKey
} = require('./credential-store');

const {
  OpenAICompatibleProvider
} = require('../providers/openai-compatible');

const {
  AnthropicProvider
} = require('../providers/anthropic');

const PRESETS = Object.freeze({
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1'
  },

  gemini: {
    name: 'Google Gemini',
    baseUrl:
      'https://generativelanguage.googleapis.com/v1beta/openai'
  },

  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com'
  },

  ollama: {
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1'
  },

  custom: {
    name: 'Custom Provider',
    baseUrl: ''
  }
});

class ProviderManager {
  constructor() {
    this.userId = getOrCreateLocalUser().id;
  }

  getSetting(key, fallback = null) {
    const row = getDatabase().prepare(`
      SELECT value
      FROM settings
      WHERE user_id = ? AND key = ?
    `).get(this.userId, key);

    return row ? row.value : fallback;
  }

  setSetting(key, value) {
    getDatabase().prepare(`
      INSERT INTO settings (
        user_id, key, value
      ) VALUES (?, ?, ?)

      ON CONFLICT(user_id, key)
      DO UPDATE SET value = excluded.value
    `).run(this.userId, key, String(value));
  }

  validateConfig(input, existing = null) {
    if (!input || typeof input !== 'object') {
      throw new Error('Invalid provider configuration.');
    }

    const providerType =
      existing?.provider_type || input.providerType;

    if (!Object.hasOwn(PRESETS, providerType)) {
      throw new Error('Unsupported AI provider.');
    }

    const preset = PRESETS[providerType];

    const name = String(
      input.name ??
      existing?.name ??
      preset.name
    ).trim();

    const model = String(
      input.model ??
      existing?.model ??
      ''
    ).trim();

    if (!name || name.length > 120) {
      throw new Error('Invalid provider name.');
    }

    if (!model || model.length > 200) {
      throw new Error('A valid model is required.');
    }

    let baseUrl;

    if (
      providerType === 'custom' ||
      providerType === 'ollama'
    ) {
      baseUrl = String(
        input.baseUrl ??
        existing?.base_url ??
        preset.baseUrl
      ).trim();
    } else {
      baseUrl = preset.baseUrl;
    }

    let url;

    try {
      url = new URL(baseUrl);
    } catch {
      throw new Error('Invalid provider URL.');
    }

    const isLocal = [
      'localhost',
      '127.0.0.1',
      '[::1]'
    ].includes(url.hostname);

    if (
      url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && isLocal)
    ) {
      throw new Error(
        'HTTPS is required for remote providers.'
      );
    }

    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        'Provider URL must not contain credentials, queries or fragments.'
      );
    }

    baseUrl = url.href.replace(/\/+$/, '');

    let encryptedApiKey;

    if (
      input.apiKey !== undefined &&
      typeof input.apiKey !== 'string'
    ) {
      throw new Error('Invalid API key.');
    }

    if (input.apiKey?.trim()) {
      encryptedApiKey = encryptApiKey(
        input.apiKey
      );
    }

    const hasKey = Boolean(
      encryptedApiKey ||
      existing?.encrypted_api_key
    );

    if (
      providerType !== 'ollama' &&
      providerType !== 'custom' &&
      !hasKey
    ) {
      throw new Error(
        'An API key is required for this provider.'
      );
    }

    // Do not silently forward an existing key
    // to a newly configured endpoint.
    if (
      existing?.encrypted_api_key &&
      existing.base_url !== baseUrl &&
      !encryptedApiKey
    ) {
      throw new Error(
        'Re-enter the API key when changing the provider URL.'
      );
    }

    return {
      name,
      providerType,
      baseUrl,
      model,
      encryptedApiKey
    };
  }

  list() {
    return repository.listProviders(this.userId);
  }

  create(input) {
    const config = this.validateConfig(input);

    const provider = repository.createProvider(
      this.userId,
      config
    );

    if (!this.getActiveProvider()) {
      this.select(provider.id);
    }

    return provider;
  }

  update(providerId, input) {
    const existing =
      repository.getProviderWithCredential(
        this.userId,
        providerId
      );

    if (!existing) {
      throw new Error('AI provider not found.');
    }

    const config = this.validateConfig(
      input,
      existing
    );

    return repository.updateProvider(
      this.userId,
      providerId,
      config
    );
  }

  remove(providerId) {
    const activeId = this.getSetting(
      'active_ai_provider'
    );

    return getDatabase().transaction(() => {
      const removed = repository.removeProvider(
        this.userId,
        providerId
      );

      if (removed && activeId === providerId) {
        this.setSetting('active_ai_provider', '');
        this.setAutomaticAnalysis(false);
      }

      return removed;
    })();
  }

  select(providerId) {
    const provider = repository.getProvider(
      this.userId,
      providerId
    );

    if (!provider || !provider.enabled) {
      throw new Error(
        'AI provider is unavailable.'
      );
    }

    this.setSetting(
      'active_ai_provider',
      provider.id
    );

    return provider;
  }

  getActiveProvider() {
    const id = this.getSetting(
      'active_ai_provider'
    );

    if (!id) return null;

    const provider = repository.getProvider(
      this.userId,
      id
    );

    return provider?.enabled ? provider : null;
  }

  getAutomaticAnalysis() {
    return this.getSetting(
      'automatic_error_analysis',
      'false'
    ) === 'true';
  }

  setAutomaticAnalysis(enabled) {
    if (typeof enabled !== 'boolean') {
      throw new Error('Invalid analysis setting.');
    }

    if (enabled && !this.getActiveProvider()) {
      throw new Error(
        'Configure an AI provider first.'
      );
    }

    this.setSetting(
      'automatic_error_analysis',
      enabled
    );

    return enabled;
  }

  getStatus() {
    const provider = this.getActiveProvider();

    return {
      configured: Boolean(provider),
      activeProvider: provider,
      automaticAnalysis:
        Boolean(provider) &&
        this.getAutomaticAnalysis()
    };
  }

  buildProvider(providerId) {
    const id =
      providerId ||
      this.getSetting('active_ai_provider');

    if (!id) {
      throw new Error('No AI provider configured.');
    }

    const config =
      repository.getProviderWithCredential(
        this.userId,
        id
      );

    if (!config || !config.enabled) {
      throw new Error('AI provider unavailable.');
    }

    const apiKey = decryptApiKey(
      config.encrypted_api_key
    );

    const options = {
      name: config.provider_type,
      baseUrl: config.base_url,
      model: config.model,
      apiKey
    };

    if (config.provider_type === 'anthropic') {
      return new AnthropicProvider(options);
    }

    return new OpenAICompatibleProvider(options);
  }

  async testConnection(providerId) {
    const provider = this.buildProvider(providerId);

    const started = Date.now();

    try {
      const response = await provider.complete({
        system: 'You are testing an API connection.',
        user: 'Reply with the single word OK.'
      });

      if (
        typeof response?.text !== 'string' ||
        !response.text.trim()
      ) {
        throw new Error('Empty provider response.');
      }

      return {
        connected: true,
        provider: provider.name,
        model: provider.model,
        latencyMs: Date.now() - started,
        usage: response.usage || null
      };

    } catch {
      throw new Error(
        'Connection test failed. Check the API key, model, endpoint, network and available quota.'
      );
    }
  }
}

module.exports = {
  ProviderManager,
  PRESETS
};