const { redact } = require('./redact');

const MAX_LINES = 40;
const MAX_CHARS = 4000;

// raw = { command, exitCode, outputBuffer, cwd }
function buildContext(raw) {
  raw = raw || {};
  const command = redact(raw.command);
  const cwd = redact(raw.cwd);
  const out = redact(raw.outputBuffer);

  let output = out.text.split(/\r?\n/).slice(-MAX_LINES).join('\n');
  if (output.length > MAX_CHARS) output = output.slice(-MAX_CHARS);

  return {
    command: command.text.slice(0, 500),
    cwd: cwd.text.slice(0, 300),
    exitCode: Number.isInteger(raw.exitCode) ? raw.exitCode : null,
    output,
    redactionCount: command.count + cwd.count + out.count,
  };
}

module.exports = { buildContext };
