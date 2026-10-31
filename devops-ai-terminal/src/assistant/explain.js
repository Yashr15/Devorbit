const { buildContext } = require('./context');
const { SYSTEM, buildUserMessage } = require('./prompt');
const { createProvider } = require('./providers');
const { parseModelJson, validateExplanation } = require('./schema');

// Exactly what would be sent to the model. Show this to the user before sending.
function previewPayload(rawContext) {
  const ctx = buildContext(rawContext);
  return { system: SYSTEM, user: buildUserMessage(ctx), redactionCount: ctx.redactionCount };
}

// Explain-only: this module has no access to the terminal and cannot run anything.
async function explainWithModel(rawContext, options) {
  options = options || {};
  const provider = options.provider || createProvider(options.env || process.env);
  const ctx = buildContext(rawContext);
  const text = await provider.complete({ system: SYSTEM, user: buildUserMessage(ctx) });
  const explanation = validateExplanation(parseModelJson(text), ctx.output);
  return Object.assign({}, explanation, {
    command: ctx.command,
    exitCode: ctx.exitCode,
    meta: { provider: provider.name, model: provider.model, redactions: ctx.redactionCount },
  });
}

module.exports = { explainWithModel, previewPayload };
