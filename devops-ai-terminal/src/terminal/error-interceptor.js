const { EventEmitter } = require('events');

const ANSI_REGEX = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
const OSC_REGEX = /\x1b\]133;D;(\d+)\x07/;

class ErrorInterceptor extends EventEmitter {
  constructor(sessionId, cwd) {
    super();
    this.sessionId = sessionId;
    this.cwd = cwd;
    this.currentInput = '';
    this.lastCommand = '';
    this.outputBuffer = '';
    this.isCapturing = false;
  }

  feedInput(data) {
    data = data.replace(/\x1b\[(?:200|201)~/g, '');
    for (const ch of data) {
      if (ch === '\r' || ch === '\n') {
        const trimmed = this.currentInput.trim();
        if (trimmed.length > 0) {
          this.lastCommand = trimmed;
          this.outputBuffer = '';
          this.isCapturing = true;
        }
        this.currentInput = '';
      } else if (ch === '\u007f' || ch === '\b') {
        this.currentInput = this.currentInput.slice(0, -1);
      } else if (ch >= ' ' && ch <= '~') {
        // Prevent unlimited command capture.

        if (this.currentInput.length < 8192) {

          this.currentInput += ch;

        }
      }
    }
  }

  feedOutput(chunk) {
    if (!this.isCapturing) return;

    // Retain recent output without allowing
    // unlimited memory growth.

    const MAX_OUTPUT_BUFFER = 64 * 1024;

    this.outputBuffer = (
      this.outputBuffer + chunk
    ).slice(-MAX_OUTPUT_BUFFER);

    const match = this.outputBuffer.match(OSC_REGEX);
    if (match) {
      const exitCode = parseInt(match[1], 10);
      this.isCapturing = false;

      if (exitCode !== 0 && this.lastCommand) {
        const cleanOutput = this.outputBuffer
          .replace(OSC_REGEX, '')
          .replace(ANSI_REGEX, '')
          .split('\n')
          .map((l) => l.trimEnd())
          .filter((l) => l.length > 0 && l !== this.lastCommand)
          .slice(-30)
          .join('\n');

        this.emit('error-detected', {
          sessionId: this.sessionId,
          command: this.lastCommand,
          exitCode,
          outputBuffer: cleanOutput || '(Command exited with non-zero status)',
          cwd: this.cwd,
          timestamp: Date.now(),
        });
      }
    }
  }
}

module.exports = { ErrorInterceptor };
