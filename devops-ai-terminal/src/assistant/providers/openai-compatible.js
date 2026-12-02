
'use strict';

const HTTP_ERRORS = Object.freeze({
  400: {
    code: 'INVALID_REQUEST',
    message: 'The provider rejected the request.'
  },

  401: {
    code: 'AUTHENTICATION_FAILED',
    message: 'Check the configured API key.'
  },

  403: {
    code: 'ACCESS_DENIED',
    message: 'Access to this provider or model was denied.'
  },

  404: {
    code: 'MODEL_OR_ENDPOINT_NOT_FOUND',
    message: 'Check the configured model and API endpoint.'
  },

  408: {
    code: 'REQUEST_TIMEOUT',
    message: 'The provider request timed out.'
  },

  413: {
    code: 'REQUEST_TOO_LARGE',
    message: 'The request exceeds the provider size limit.'
  },

  422: {
    code: 'INVALID_REQUEST',
    message: 'The provider could not process the request.'
  },

  429: {
    code: 'RATE_LIMIT_OR_QUOTA',
    message: 'Check the provider rate limits and available quota.'
  },

  500: {
    code: 'PROVIDER_ERROR',
    message: 'The provider encountered an internal error.'
  },

  502: {
    code: 'PROVIDER_UNAVAILABLE',
    message: 'The provider gateway is temporarily unavailable.'
  },

  503: {
    code: 'PROVIDER_UNAVAILABLE',
    message: 'The provider is temporarily unavailable. Try again later.'
  },

  504: {
    code: 'PROVIDER_TIMEOUT',
    message: 'The provider gateway timed out.'
  }
});

class ProviderRequestError extends Error {
  constructor(message, details = {}) {
    super(message);

    this.name = 'ProviderRequestError';

    this.code =
      details.code || 'PROVIDER_ERROR';

    this.provider =
      details.provider || null;

    this.model =
      details.model || null;

    this.status =
      details.status ?? null;

    this.retryable =
      Boolean(details.retryable);
  }
}

function normalizeTokenCount(value) {
  return Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

class OpenAICompatibleProvider {
  constructor({
    name,
    baseUrl,
    apiKey,
    model,
    timeoutMs = 30000
  }) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof baseUrl !== 'string' ||
      !baseUrl.trim() ||
      typeof model !== 'string' ||
      !model.trim()
    ) {
      throw new Error(
        'Invalid AI provider configuration.'
      );
    }

    this.name = name.trim();

    this.baseUrl =
      baseUrl.trim().replace(/\/+$/, '');

    this.apiKey = apiKey || '';

    this.model = model.trim();

    this.timeoutMs =
      Number.isSafeInteger(timeoutMs) &&
      timeoutMs > 0
        ? timeoutMs
        : 30000;
  }

  createError(message, details = {}) {
    return new ProviderRequestError(
      message,
      {
        provider: this.name,
        model: this.model,
        ...details
      }
    );
  }

  createHttpError(status) {
    const definition = HTTP_ERRORS[status] || {
      code: 'HTTP_ERROR',
      message: 'The provider rejected the request.'
    };

    return this.createError(
      `${this.name} returned HTTP ${status}. ` +
        definition.message,
      {
        code: definition.code,
        status,
        retryable:
          status === 408 ||
          status === 429 ||
          status >= 500
      }
    );
  }

  async complete({
    system,
    user,
    signal
  } = {}) {
    if (
      typeof system !== 'string' ||
      typeof user !== 'string' ||
      !user.trim()
    ) {
      throw this.createError(
        'Invalid AI request.',
        {
          code: 'INVALID_REQUEST'
        }
      );
    }

    const timeoutSignal =
      AbortSignal.timeout(this.timeoutMs);

    const requestSignal = signal
      ? AbortSignal.any([
          signal,
          timeoutSignal
        ])
      : timeoutSignal;

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };

    if (this.apiKey) {
      headers.Authorization =
        `Bearer ${this.apiKey}`;
    }

    try {
      const response = await fetch(
        `${this.baseUrl}/chat/completions`,
        {
          method: 'POST',

          headers,

          body: JSON.stringify({
            model: this.model,

            messages: [
              {
                role: 'system',
                content: system
              },
              {
                role: 'user',
                content: user
              }
            ]
          }),

          signal: requestSignal,

          redirect: 'error'
        }
      );

      if (!response.ok) {
        // Do not expose raw provider error bodies.
        // They may contain sensitive information.

        if (response.body) {
          response.body.cancel().catch(() => {});
        }

        throw this.createHttpError(
          response.status
        );
      }

      let data;

      try {
        data = await response.json();
      } catch (error) {
        if (requestSignal.aborted) {
          throw error;
        }

        throw this.createError(
          `${this.name} returned invalid JSON.`,
          {
            code: 'INVALID_RESPONSE'
          }
        );
      }

      const choice = data?.choices?.[0];

      const text = choice?.message?.content;

      if (
        typeof text !== 'string' ||
        !text.trim()
      ) {
        throw this.createError(
          `${this.name} returned no text.`,
          {
            code: 'EMPTY_RESPONSE'
          }
        );
      }

      return {
        text: text.trim(),

        usage: {
          inputTokens: normalizeTokenCount(
            data.usage?.prompt_tokens
          ),

          outputTokens: normalizeTokenCount(
            data.usage?.completion_tokens
          ),

          totalTokens: normalizeTokenCount(
            data.usage?.total_tokens
          )
        },

        finishReason:
          typeof choice.finish_reason === 'string'
            ? choice.finish_reason
            : null
      };

    } catch (error) {
      if (
        error instanceof ProviderRequestError
      ) {
        throw error;
      }

      if (signal?.aborted) {
        throw this.createError(
          'AI request cancelled.',
          {
            code: 'REQUEST_CANCELLED'
          }
        );
      }

      if (timeoutSignal.aborted) {
        throw this.createError(
          `${this.name} request timed out.`,
          {
            code: 'REQUEST_TIMEOUT',
            retryable: true
          }
        );
      }

      // Avoid exposing raw network exceptions,
      // request headers or credentials.

      throw this.createError(
        `Unable to communicate with ${this.name}. ` +
          'Check the network and provider endpoint.',
        {
          code: 'NETWORK_ERROR',
          retryable: true
        }
      );
    }
  }
}

module.exports = {
  OpenAICompatibleProvider,
  ProviderRequestError
};
