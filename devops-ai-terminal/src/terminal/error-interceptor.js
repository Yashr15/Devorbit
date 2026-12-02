
'use strict';

const { EventEmitter } = require('node:events');

const MAX_OUTPUT = 64 * 1024;
const MAX_COMMAND = 8192;
const MAX_MARKER = 32768;
const MAX_LINES = 30;

const OSC_START = '\x1b]';
const BEL = '\x07';
const ST = '\x1b\\';

const ANSI_REGEX =
  /\x1b\[[0-?]*[ -/]*[@-~]/g;

class ErrorInterceptor extends EventEmitter {
  constructor(sessionId, cwd) {
    super();

    this.sessionId = sessionId;
    this.cwd = cwd;

    this.command = '';
    this.outputBuffer = '';
    this.pendingOutput = '';

    this.isCapturing = false;
    this.startedAt = null;
  }

  setCwd(cwd) {
    if (
      typeof cwd === 'string' &&
      cwd.length > 0 &&
      cwd.length <= 4096 &&
      !/[\x00-\x1f\x7f]/.test(cwd)
    ) {
      this.cwd = cwd;
    }
  }

  // Retained for compatibility with the current PTY manager.
  // Raw keyboard input is deliberately not recorded.
  feedInput() {}

  startCommand(command) {
    this.resetCommand();

    if (typeof command !== 'string') {
      return;
    }

    command = command.trim();

    if (!command) {
      return;
    }

    this.command = command.slice(0, MAX_COMMAND);
    this.startedAt = Date.now();
    this.isCapturing = true;
  }

  appendOutput(text) {
    if (!this.isCapturing || !text) {
      return;
    }

    this.outputBuffer = (
      this.outputBuffer + text
    ).slice(-MAX_OUTPUT);
  }

  feedOutput(chunk) {
    if (typeof chunk !== 'string' || !chunk) {
      return;
    }

    let data = this.pendingOutput + chunk;

    this.pendingOutput = '';

    while (data.length > 0) {
      const start = data.indexOf(OSC_START);

      if (start === -1) {
        // Preserve a fragmented OSC prefix.
        if (data.endsWith('\x1b')) {
          this.appendOutput(data.slice(0, -1));
          this.pendingOutput = '\x1b';
        } else {
          this.appendOutput(data);
        }

        return;
      }

      this.appendOutput(data.slice(0, start));

      data = data.slice(start);

      const belIndex = data.indexOf(BEL, 2);
      const stIndex = data.indexOf(ST, 2);

      let end = -1;
      let terminatorLength = 0;

      if (
        belIndex !== -1 &&
        (stIndex === -1 || belIndex < stIndex)
      ) {
        end = belIndex;
        terminatorLength = 1;
      } else if (stIndex !== -1) {
        end = stIndex;
        terminatorLength = 2;
      }

      if (end === -1) {
        if (data.length <= MAX_MARKER) {
          this.pendingOutput = data;
        } else {
          // Discard malformed, oversized control sequences.
          this.resetCommand();
        }

        return;
      }

      const marker = data.slice(2, end);

      if (marker.length <= MAX_MARKER) {
        this.handleMarker(marker);
      }

      data = data.slice(end + terminatorLength);
    }
  }

  handleMarker(marker) {
    // DevOrbit shell integration:
    // OSC 633;E;<base64 command>
    if (marker.startsWith('633;E;')) {
      const encoded = marker.slice(6);

      if (!this.isValidBase64(encoded)) {
        this.resetCommand();
        return;
      }

      const command = Buffer
        .from(encoded, 'base64')
        .toString('utf8');

      this.startCommand(command);
      return;
    }

    // DevOrbit shell integration:
    // OSC 633;P;Cwd=<base64 directory>
    if (marker.startsWith('633;P;Cwd=')) {
      const encoded = marker.slice(10);

      if (this.isValidBase64(encoded)) {
        this.setCwd(
          Buffer.from(encoded, 'base64').toString('utf8')
        );
      }

      return;
    }

    // Support both exit-status marker formats.
    const exitMatch = marker.match(
      /^(?:133|633);D;(-?\d+)$/
    );

    if (exitMatch) {
      this.finishCommand(Number(exitMatch[1]));
    }
  }

  isValidBase64(value) {
    return (
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= MAX_MARKER &&
      value.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(value)
    );
  }

  finishCommand(exitCode) {
    if (!this.isCapturing) {
      return;
    }

    const command = this.command;
    const cwd = this.cwd;
    const startedAt = this.startedAt;
    const timestamp = Date.now();

    const output = this.cleanOutput(
      this.outputBuffer
    );

    this.resetCommand();

    if (
      !Number.isSafeInteger(exitCode) ||
      exitCode === 0 ||
      !command
    ) {
      return;
    }

    this.emit('error-detected', {
      sessionId: this.sessionId,
      command,
      exitCode,
      outputBuffer:
        output ||
        '(Command exited with non-zero status)',
      cwd,
      timestamp,
      startedAt,
      durationMs: startedAt
        ? timestamp - startedAt
        : null
    });
  }

  cleanOutput(output) {
    return output
      .replace(ANSI_REGEX, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,
        ''
      )
      .split('\n')
      .map(line => line.trimEnd())
      .filter(line => line.trim().length > 0)
      .slice(-MAX_LINES)
      .join('\n');
  }

  resetCommand() {
    this.command = '';
    this.outputBuffer = '';
    this.startedAt = null;
    this.isCapturing = false;
  }

  reset() {
    this.resetCommand();
    this.pendingOutput = '';
  }
}

module.exports = { ErrorInterceptor };
