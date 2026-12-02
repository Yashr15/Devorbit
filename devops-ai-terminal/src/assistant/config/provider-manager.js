
'use strict';

const { EventEmitter } = require('node:events');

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

class ProviderManager extends EventEmitter {
  constructor() {
    super();

    this.userId = getOrCreateLocalUser().id;

    this.revision = 0;
    this.connectionResults = new Map();
    this.mutationQueue = Promise.resolve();
  }

  getSetting(key, fallback = null) {
    const row = getDatabase().prepare(`
      SELECT value
      FROM settings
      WHERE user_id = ?
        AND key = ?
    `).get(this.userId, key);

    return row ? row.value : fallback;
  }

  setSetting(key, value) {
    getDatabase().prepare(`
      INSERT INTO settings (
        user_id,
        key,
        value
      ) VALUES (?, ?, ?)

      ON CONFLICT(user_id, key)
      DO UPDATE SET value = excluded.value
    `).run(
      this.userId,
      key,
      String(value)
    );
  }

  enqueueMutation(callback) {
    const operation =
      this.mutationQueue.then(callback);

    this.mutationQueue =
      operation.catch(() => {});

    return operation;
  }

  validateText(value, maximum, message) {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.trim().length > maximum ||
      /[\x00-\x1f\x7f]/.test(value)
    ) {
      throw new Error(message);
    }

    return value.trim();
  }

  validateBaseUrl(value) {
    if (
      typeof value !== 'string' ||
      value.length > 2048
    ) {
      throw new Error('Invalid provider URL.');
    }

    let url;

    try {
      url = new URL(value.trim());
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

    return url.href.replace(/\/+$/, '');
  }

  requiresApiKey(providerType) {
    return (
      providerType !== 'ollama' &&
      providerType !== 'custom'
    );
  }

  async validateConfig(input, existing = null) {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input)
    ) {
      throw new Error(
        'Invalid provider configuration.'
      );
    }

    const providerType =
      existing?.provider_type ??
      input.providerType;

    if (
      typeof providerType !== 'string' ||
      !Object.hasOwn(PRESETS, providerType)
    ) {
      throw new Error(
        'Unsupported AI provider.'
      );
    }

    if (
      existing &&
      input.providerType !== undefined &&
      input.providerType !== existing.provider_type
    ) {
      throw new Error(
        'An existing provider type cannot be changed.'
      );
    }

    const preset = PRESETS[providerType];

    const name = this.validateText(
      input.name ??
        existing?.name ??
        preset.name,
      120,
      'Invalid provider name.'
    );

    const model = this.validateText(
      input.model ??
        existing?.model ??
        '',
      200,
      'A valid model is required.'
    );

    const customEndpoint =
      providerType === 'custom' ||
      providerType === 'ollama';

    const baseUrl = this.validateBaseUrl(
      customEndpoint
        ? input.baseUrl ??
          existing?.base_url ??
          preset.baseUrl
        : preset.baseUrl
    );

    if (
      input.apiKey !== undefined &&
      typeof input.apiKey !== 'string'
    ) {
      throw new Error('Invalid API key.');
    }

    const newKey = input.apiKey?.trim();

    if (
      existing?.encrypted_api_key &&
      existing.base_url !== baseUrl &&
      !newKey
    ) {
      throw new Error(
        'Re-enter the API key when changing the provider URL.'
      );
    }

    if (
      this.requiresApiKey(providerType) &&
      !newKey &&
      !existing?.encrypted_api_key
    ) {
      throw new Error(
        'An API key is required for this provider.'
      );
    }

    let encryptedApiKey;

    if (newKey) {
      encryptedApiKey =
        await encryptApiKey(newKey);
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
    return repository.listProviders(
      this.userId
    );
  }

  getProvider(providerId) {
    return repository.getProvider(
      this.userId,
      providerId
    );
  }

  create(input) {
    return this.enqueueMutation(async () => {
      const config =
        await this.validateConfig(input);

      const provider =
        getDatabase().transaction(() => {
          const created =
            repository.createProvider(
              this.userId,
              config
            );

          if (!this.getActiveProvider()) {
            this.setSetting(
              'active_ai_provider',
              created.id
            );
          }

          return created;
        })();

      this.notifyChange('created');

      return provider;
    });
  }

  update(providerId, input) {
    return this.enqueueMutation(async () => {
      const existing =
        repository.getProviderWithCredential(
          this.userId,
          providerId
        );

      if (!existing) {
        throw new Error(
          'AI provider not found.'
        );
      }

      const config =
        await this.validateConfig(
          input,
          existing
        );

      const provider =
        repository.updateProvider(
          this.userId,
          providerId,
          config
        );

      if (!provider) {
        throw new Error(
          'AI provider could not be updated.'
        );
      }

      this.connectionResults.delete(
        providerId
      );

      this.notifyChange('updated');

      return provider;
    });
  }

  remove(providerId) {
    return this.enqueueMutation(() => {
      const removed =
        getDatabase().transaction(() => {
          const activeId = this.getSetting(
            'active_ai_provider'
          );

          const result =
            repository.removeProvider(
              this.userId,
              providerId
            );

          if (
            result &&
            activeId === providerId
          ) {
            this.setSetting(
              'active_ai_provider',
              ''
            );

            this.setSetting(
              'automatic_error_analysis',
              false
            );
          }

          return result;
        })();

      if (removed) {
        this.connectionResults.delete(
          providerId
        );

        this.notifyChange('removed');
      }

      return removed;
    });
  }

  select(providerId) {
    return this.enqueueMutation(() => {
      const provider =
        this.getProvider(providerId);

      if (!provider || !provider.enabled) {
        throw new Error(
          'AI provider is unavailable.'
        );
      }

      const previousId = this.getSetting(
        'active_ai_provider'
      );

      if (previousId !== provider.id) {
        this.setSetting(
          'active_ai_provider',
          provider.id
        );

        this.notifyChange('selected');
      }

      return provider;
    });
  }

  getActiveProvider() {
    const id = this.getSetting(
      'active_ai_provider'
    );

    if (!id) {
      return null;
    }

    const provider = this.getProvider(id);

    return provider?.enabled
      ? provider
      : null;
  }

  getAutomaticAnalysis() {
    return this.getSetting(
      'automatic_error_analysis',
      'false'
    ) === 'true';
  }

  setAutomaticAnalysis(enabled) {
    return this.enqueueMutation(() => {
      if (typeof enabled !== 'boolean') {
        throw new Error(
          'Invalid analysis setting.'
        );
      }

      if (
        enabled &&
        !this.getActiveProvider()
      ) {
        throw new Error(
          'Configure an AI provider first.'
        );
      }

      if (
        this.getAutomaticAnalysis() !== enabled
      ) {
        this.setSetting(
          'automatic_error_analysis',
          enabled
        );

        this.notifyChange(
          'automatic-analysis-changed'
        );
      }

      return enabled;
    });
  }

  getStatus() {
    const provider =
      this.getActiveProvider();

    const connection = provider
      ? this.connectionResults.get(
          provider.id
        ) || null
      : null;

    return {
      configured: Boolean(provider),

      activeProvider: provider,

      automaticAnalysis:
        Boolean(provider) &&
        this.getAutomaticAnalysis(),

      connectionStatus: connection
        ? connection.status
        : 'untested',

      lastConnectionTest: connection,

      revision: this.revision
    };
  }

  notifyChange(reason) {
    this.revision++;

    this.emit('status-changed', {
      reason,
      ...this.getStatus()
    });
  }

  async buildProvider(providerId) {
    await this.mutationQueue;

    const id =
      providerId ??
      this.getSetting('active_ai_provider');

    if (!id) {
      throw new Error(
        'No AI provider configured.'
      );
    }

    const config =
      repository.getProviderWithCredential(
        this.userId,
        id
      );

    if (!config || !config.enabled) {
      throw new Error(
        'AI provider unavailable.'
      );
    }

    const revision = this.revision;

    const apiKey = await decryptApiKey(
      config.encrypted_api_key
    );

    if (revision !== this.revision) {
      throw new Error(
        'AI configuration changed. Retry the request.'
      );
    }

    if (
      this.requiresApiKey(
        config.provider_type
      ) &&
      !apiKey
    ) {
      throw new Error(
        'The selected provider requires an API key.'
      );
    }

    const options = {
      name: config.provider_type,
      baseUrl: this.validateBaseUrl(
        config.base_url
      ),
      model: config.model,
      apiKey
    };

    const provider =
      config.provider_type === 'anthropic'
        ? new AnthropicProvider(options)
        : new OpenAICompatibleProvider(
            options
          );

    provider.configurationId = config.id;
    provider.configurationRevision = revision;

    return provider;
  }

  async testConnection(providerId) {
    const started = Date.now();

    let provider;

    try {
      provider =
        await this.buildProvider(providerId);

      const response =
        await provider.complete({
          system:
            'You are testing an API connection.',

          user:
            'Reply with the single word OK.'
        });

      if (
        typeof response?.text !== 'string' ||
        !response.text.trim()
      ) {
        throw new Error(
          'Empty provider response.'
        );
      }

      if (
        provider.configurationRevision !==
        this.revision
      ) {
        throw new Error(
          'AI configuration changed during the test.'
        );
      }

      const result = {
        connected: true,
        providerId:
          provider.configurationId,
        provider: provider.name,
        model: provider.model,
        latencyMs: Date.now() - started,
        usage: response.usage || null
      };

      this.connectionResults.set(
        provider.configurationId,
        {
          status: 'connected',
          testedAt: Date.now(),
          latencyMs: result.latencyMs
        }
      );

      this.emit('status-changed', {
        reason: 'connection-tested',
        ...this.getStatus()
      });

      return result;

    } catch (error) {
      if (
        provider &&
        provider.configurationRevision ===
          this.revision
      ) {
        this.connectionResults.set(
          provider.configurationId,
          {
            status: 'failed',
            testedAt: Date.now()
          }
        );

        this.emit('status-changed', {
          reason: 'connection-failed',
          ...this.getStatus()
        });
      }

      throw error;
    }
  }
}

module.exports = {
  ProviderManager,
  PRESETS
};
