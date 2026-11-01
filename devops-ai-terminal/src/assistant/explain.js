
const { buildContext } = require('./context');
const { SYSTEM, buildUserMessage } = require('./prompt');
const { createProvider } = require('./providers');
const { parseModelJson, validateExplanation } = require('./schema');

function previewPayload(rawContext) {
  const ctx = buildContext(rawContext);

  return {
    system: SYSTEM,
    user: buildUserMessage(ctx),
    redactionCount: ctx.redactionCount,
  };
}

async function explainWithModel(rawContext, options) {
  options = options || {};

  const provider =
    options.provider || createProvider(options.env || process.env);

  const ctx = buildContext(rawContext);

  const response = await provider.complete({
    system: SYSTEM,
    user: buildUserMessage(ctx),
  });

  const explanation = validateExplanation(
    parseModelJson(response.text),
    ctx.output
  );

  return Object.assign({}, explanation, {
    command: ctx.command,
    exitCode: ctx.exitCode,

    meta: {
      provider: provider.name,
      model: provider.model,
      redactions: ctx.redactionCount,
      usage: response.usage || {
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
      },
    },
  });
}

module.exports = {
  explainWithModel,
  previewPayload,
};
