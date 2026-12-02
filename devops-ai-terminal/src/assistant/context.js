
'use strict';

const { redact } = require('./redact');

const LIMITS = Object.freeze({
  command: 500,
  cwd: 300,
  outputLines: 40,
  outputChars: 4000
});

function cleanTerminalText(value) {
  if (typeof value !== 'string') {
    return '';
  }

  return value

    // Remove OSC terminal sequences.
    .replace(
      /\x1b\][\s\S]*?(?:\x07|\x1b\\)/g,
      ''
    )

    // Remove CSI terminal sequences.
    .replace(
      /\x1b\[[0-?]*[ -/]*[@-~]/g,
      ''
    )

    // Normalize line endings.
    .replace(/\r\n?/g, '\n')

    // Remove remaining control characters,
    // while preserving tabs and newlines.
    .replace(
      /[\x00-\x08\x0b-\x1f\x7f]/g,
      ''
    );
}

function truncateText(text, limit) {
  const characters = Array.from(text);

  if (characters.length <= limit) {
    return {
      text,
      truncated: false
    };
  }

  return {
    text: characters.slice(0, limit).join(''),
    truncated: true
  };
}

function limitOutput(text) {
  const lines = text.split('\n');

  const originalLineCount =
    text.length > 0
      ? lines.length
      : 0;

  let output = lines
    .slice(-LIMITS.outputLines)
    .join('\n');

  const linesTruncated =
    originalLineCount > LIMITS.outputLines;

  const characters = Array.from(output);

  const charactersTruncated =
    characters.length > LIMITS.outputChars;

  if (charactersTruncated) {
    output = characters
      .slice(-LIMITS.outputChars)
      .join('');
  }

  return {
    text: output,

    truncated:
      linesTruncated ||
      charactersTruncated,

    originalLineCount,

    includedLineCount:
      output.length > 0
        ? output.split('\n').length
        : 0
  };
}

function normalizeDuration(value) {
  return Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

function buildContext(raw) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  ) {
    raw = {};
  }

  // Clean and redact complete input before
  // applying context length limits.

  const command = redact(
    cleanTerminalText(raw.command)
  );

  const cwd = redact(
    cleanTerminalText(raw.cwd)
  );

  const output = redact(
    cleanTerminalText(raw.outputBuffer)
  );

  const limitedCommand = truncateText(
    command.text,
    LIMITS.command
  );

  const limitedCwd = truncateText(
    cwd.text,
    LIMITS.cwd
  );

  const limitedOutput = limitOutput(
    output.text
  );

  return {
    command: limitedCommand.text,

    cwd: limitedCwd.text,

    exitCode:
      Number.isSafeInteger(raw.exitCode)
        ? raw.exitCode
        : null,

    output: limitedOutput.text,

    redactionCount:
      command.count +
      cwd.count +
      output.count,

    durationMs: normalizeDuration(
      raw.durationMs
    ),

    metadata: {
      commandTruncated:
        limitedCommand.truncated,

      cwdTruncated:
        limitedCwd.truncated,

      outputTruncated:
        limitedOutput.truncated,

      originalOutputLines:
        limitedOutput.originalLineCount,

      includedOutputLines:
        limitedOutput.includedLineCount,

      hasOutput:
        limitedOutput.text.trim().length > 0
    }
  };
}

module.exports = {
  buildContext
};
