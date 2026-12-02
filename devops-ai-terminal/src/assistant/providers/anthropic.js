
'use strict';

const {
  ProviderRequestError
} = require('./openai-compatible');

function normalizeTokenCount(value) {
  return Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

class AnthropicProvider {
  constructor({
    baseUrl,
    apiKey,
    model,
    timeoutMs = 30000,
    maxTokens = 4096
  }) {
    if (
      typeof baseUrl !== 'string' ||
      !baseUrl.trim() ||
      typeof model !== 'string' ||
      !model.trim()
    ) {
      throw new Error(
        'Invalid Anthropic configuration.'
      );
    }

    this.name = 'anthropic';

    this.baseUrl =
      baseUrl.trim().replace(/\/+$/, '');

    this.apiKey = apiKey || '';

    this.model = model.trim();

    this.timeoutMs =
      Number.isSafeInteger(timeoutMs) &&
      timeoutMs > 0
        ? timeoutMs
        : 30000;

    this.maxTokens =
      Number.isSafeInteger(maxTokens) &&
      maxTokens > 0
        ? maxTokens
        : 4096;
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
    const errors = {
      400: [
        'INVALID_REQUEST',
        'The provider rejected the request.'
      ],

      401: [
        'AUTHENTICATION_FAILED',
        'Check the configured API key.'
      ],

      403: [
        'ACCESS_DENIED',
        'Access to this provider or model was denied.'
      ],

      404: [
        'MODEL_OR_ENDPOINT_NOT_FOUND',
        'Check the configured model and API endpoint.'
      ],

      408: [
        'REQUEST_TIMEOUT',
        'The provider request timed out.'
      ],

      413: [
        'REQUEST_TOO_LARGE',
        'The request exceeds the provider size limit.'
      ],

      429: [
        'RATE_LIMIT_OR_QUOTA',
        'Check the provider rate limits and available quota.'
      ],

      500: [
        'PROVIDER_ERROR',
        'The provider encountered an internal error.'
      ],

      502: [
        'PROVIDER_UNAVAILABLE',
        'The provider gateway is temporarily unavailable.'
      ],

      503: [
        'PROVIDER_UNAVAILABLE',
        'The provider is temporarily unavailable.'
      ],

      504: [
        'PROVIDER_TIMEOUT',
        'The provider gateway timed out.'
      ],

      529: [
        'PROVIDER_OVERLOADED',
        'Anthropic is temporarily overloaded. Try again later.'
      ]
    };

    const [code, message] =
      errors[status] || [
        'HTTP_ERROR',
        'The provider rejected the request.'
      ];

    return this.createError(
      `anthropic returned HTTP ${status}. ${message}`,
      {
        code,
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

    if (!this.apiKey) {
      throw this.createError(
        'An Anthropic API key is required.',
        {
          code: 'AUTHENTICATION_FAILED'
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

    try {
      const response = await fetch(
        `${this.baseUrl}/v1/messages`,
        {
          method: 'POST',

          redirect: 'error',

          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01'
          },

          body: JSON.stringify({
            model: this.model,

            max_tokens: this.maxTokens,

            system,

            messages: [
              {
                role: 'user',
                content: user
              }
            ]
          }),

          signal: requestSignal
        }
      );

      if (!response.ok) {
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
          'Anthropic returned invalid JSON.',
          {
            code: 'INVALID_RESPONSE'
          }
        );
      }

      const text = Array.isArray(data?.content)
        ? data.content
            .filter(block =>
              block?.type === 'text' &&
              typeof block.text === 'string'
            )
            .map(block => block.text)
            .join('\n')
            .trim()
        : '';

      if (!text) {
        throw this.createError(
          'Anthropic returned no text.',
          {
            code: 'EMPTY_RESPONSE'
          }
        );
      }

      const inputTokens =
        normalizeTokenCount(
          data.usage?.input_tokens
        );

      const outputTokens =
        normalizeTokenCount(
          data.usage?.output_tokens
        );

      const totalTokens =
        inputTokens !== null &&
        outputTokens !== null
          ? normalizeTokenCount(
              inputTokens + outputTokens
            )
          : null;

      return {
        text,

        usage: {
          inputTokens,
          outputTokens,
          totalTokens
        },

        finishReason:
          typeof data.stop_reason === 'string'
            ? data.stop_reason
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
          'Anthropic request timed out.',
          {
            code: 'REQUEST_TIMEOUT',
            retryable: true
          }
        );
      }

      throw this.createError(
        'Unable to communicate with Anthropic. ' +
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
  AnthropicProvider
};
