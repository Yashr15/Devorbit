
'use strict';

const { buildContext } = require('./context');

const {
  SYSTEM,
  buildUserMessage
} = require('./prompt');

const {
  parseModelJson,
  validateExplanation
} = require('./schema');

const {
  ProviderRequestError
} = require('./providers/openai-compatible');

function preparePayload(rawContext) {
  const context = buildContext(rawContext);

  return {
    context,

    system: SYSTEM,

    user: buildUserMessage(context)
  };
}

function previewPayload(rawContext) {
  const payload = preparePayload(rawContext);

  return {
    system: payload.system,

    user: payload.user,

    redactionCount:
      payload.context.redactionCount,

    metadata: {
      ...payload.context.metadata
    }
  };
}

function normalizeTokenCount(value) {
  return Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

function normalizeUsage(usage) {
  return {
    inputTokens: normalizeTokenCount(
      usage?.inputTokens
    ),

    outputTokens: normalizeTokenCount(
      usage?.outputTokens
    ),

    totalTokens: normalizeTokenCount(
      usage?.totalTokens
    )
  };
}

function requireProvider(provider) {
  if (
    !provider ||
    typeof provider.complete !== 'function'
  ) {
    throw new ProviderRequestError(
      'No AI provider configured.',
      {
        code: 'PROVIDER_NOT_CONFIGURED'
      }
    );
  }

  return provider;
}

function ensureNotCancelled(signal) {
  if (signal?.aborted) {
    throw new ProviderRequestError(
      'AI request cancelled.',
      {
        code: 'REQUEST_CANCELLED'
      }
    );
  }
}

function validateCompletion(response, provider) {
  const details = {
    provider: provider.name,
    model: provider.model
  };

  if (
    !response ||
    typeof response.text !== 'string' ||
    !response.text.trim()
  ) {
    throw new ProviderRequestError(
      'The AI provider returned an empty response.',
      {
        ...details,
        code: 'EMPTY_RESPONSE'
      }
    );
  }

  const incompleteReasons = [
    'length',
    'max_tokens',
    'model_context_window_exceeded'
  ];

  if (
    incompleteReasons.includes(
      response.finishReason
    )
  ) {
    throw new ProviderRequestError(
      'The AI response was incomplete because a token limit was reached.',
      {
        ...details,
        code: 'INCOMPLETE_RESPONSE'
      }
    );
  }

  if (
    response.finishReason === 'content_filter' ||
    response.finishReason === 'refusal'
  ) {
    throw new ProviderRequestError(
      'The AI provider declined to complete the response.',
      {
        ...details,
        code: 'RESPONSE_BLOCKED'
      }
    );
  }
}

async function explainWithModel(
  rawContext,
  options = {}
) {
  const provider = requireProvider(
    options?.provider
  );

  const signal = options?.signal;

  ensureNotCancelled(signal);

  const payload = preparePayload(
    rawContext
  );

  const context = payload.context;

  const startedAt = Date.now();

  const response = await provider.complete({
    system: payload.system,

    user: payload.user,

    signal
  });

  ensureNotCancelled(signal);

  validateCompletion(
    response,
    provider
  );

  let explanation;

  try {
    const parsed = parseModelJson(
      response.text
    );

    explanation = validateExplanation(
      parsed,
      context.output,
      context.metadata
    );

  } catch {
    throw new ProviderRequestError(
      'The AI provider returned an invalid explanation.',
      {
        code: 'INVALID_EXPLANATION',
        provider: provider.name,
        model: provider.model
      }
    );
  }

  return {
    ...explanation,

    command: context.command,

    exitCode: context.exitCode,

    durationMs: context.durationMs,

    meta: {
      provider: provider.name,

      model: provider.model,

      configurationId:
        provider.configurationId ?? null,

      configurationRevision:
        provider.configurationRevision ?? null,

      redactions:
        context.redactionCount,

      usage: normalizeUsage(
        response.usage
      ),

      latencyMs:
        Date.now() - startedAt,

      finishReason:
        response.finishReason ?? null,

      context: {
        ...context.metadata
      }
    }
  };
}

module.exports = {
  explainWithModel,
  previewPayload
};
