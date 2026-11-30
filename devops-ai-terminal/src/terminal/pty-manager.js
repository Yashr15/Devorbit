const os = require('os');
const { EventEmitter } = require('events');
const { ErrorInterceptor } = require('./error-interceptor');

class PtyManager extends EventEmitter {
  constructor(options = {}) {
    super();

    this.sessionId = options.id || 'main-session';
    this.cwd = options.cwd || os.homedir();
    this.shell = process.env.SHELL || '/bin/zsh';

    this.ptyProcess = null;
    this.interceptor = new ErrorInterceptor(
      this.sessionId,
      this.cwd
    );

    this.lastCols = 0;
    this.lastRows = 0;
    this.closed = false;
    this.exited = false;
    this.shutdownPromise = null;

    this.initialize();
  }

  initialize() {
    let pty;

    try {
      pty = require('node-pty');
    } catch (error) {
      throw new Error(
        `node-pty could not be loaded: ${error.message}`
      );
    }

    const cols = this.normalizeDimension(100, 500);
    const rows = this.normalizeDimension(30, 200);

    const env = {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
    };

    if (this.shell.includes('bash')) {
      env.PROMPT_COMMAND =
        '__devorbit_status=$?; printf "\\033]133;D;%s\\007" "$__devorbit_status"';
    }

    if (this.shell.includes('zsh')) {
      env.PROMPT_COMMAND = undefined;
      env.PRECMD_FUNCTIONS = undefined;
    }

    try {
      this.ptyProcess = pty.spawn(
        this.shell,
        ['-l'],
        {
          name: 'xterm-256color',
          cols,
          rows,
          cwd: this.cwd,
          env,
        }
      );

      this.lastCols = cols;
      this.lastRows = rows;

      this.dataSubscription = this.ptyProcess.onData((data) => {
        if (this.closed) return;

        this.emit('data', data);
        this.interceptor.feedOutput(data);
      });

      this.exitSubscription = this.ptyProcess.onExit(
        ({ exitCode, signal }) => {
          this.closed = true;
          this.exited = true;

          this.emit('exit', {
            exitCode,
            signal,
          });
        }
      );

      this.interceptor.on('error-detected', (context) => {
        if (!this.closed) {
          this.emit('error-detected', context);
        }
      });

    } catch (error) {
      throw new Error(
        `Unable to initialize terminal: ${error.message}`
      );
    }
  }

  normalizeDimension(value, maximum) {
    const number = Number(value);

    if (!Number.isInteger(number)) {
      return 30;
    }

    return Math.max(2, Math.min(number, maximum));
  }

  write(data) {
    if (
      this.closed ||
      !this.ptyProcess ||
      typeof data !== 'string'
    ) {
      return;
    }

    this.ptyProcess.write(data);
    this.interceptor.feedInput(data);
  }

  resize(cols, rows) {
    if (this.closed || !this.ptyProcess) {
      return;
    }

    cols = this.normalizeDimension(cols, 500);
    rows = this.normalizeDimension(rows, 200);

    if (
      cols === this.lastCols &&
      rows === this.lastRows
    ) {
      return;
    }

    try {
      this.ptyProcess.resize(cols, rows);

      this.lastCols = cols;
      this.lastRows = rows;

    } catch (error) {
      this.emit('error', error);
    }
  }

  kill() {

  if (this.shutdownPromise) {
    return this.shutdownPromise;
  }

  this.closed = true;

  const terminal = this.ptyProcess;

  this.dataSubscription?.dispose();

  this.dataSubscription = null;

  const attempt = new Promise((resolve, reject) => {

    let escalation;
    let deadline;
    let settled = false;

    const cleanup = () => {

      clearTimeout(escalation);

      clearTimeout(deadline);

      this.removeListener('exit', finish);

    };

    const finish = () => {

      if (settled) return;

      settled = true;

      cleanup();

      // Allow the native callback to return
      // before disposing its subscription.

      setImmediate(() => {

        this.exitSubscription?.dispose();

        this.exitSubscription = null;

        this.ptyProcess = null;

        resolve();

      });

    };

    if (!terminal || this.exited) {

      finish();

      return;

    }

    this.once('exit', finish);

    // Escalate if graceful termination fails.

    escalation = setTimeout(() => {

      if (settled || this.exited) return;

      try {

        terminal.kill('SIGKILL');

      } catch (error) {

        console.error(
          '[DevOrbit] PTY escalation:',
          error.message
        );

      }

    }, 2000);

    // Never report successful cleanup unless
    // the native process exit is confirmed.

    deadline = setTimeout(() => {

      if (settled) return;

      if (this.exited) {

        finish();

        return;

      }

      settled = true;

      cleanup();

      reject(
        new Error(
          'PTY exit was not confirmed. Closure can be retried.'
        )
      );

    }, 5000);

    try {

      terminal.kill();

    } catch (error) {

      console.error(
        '[DevOrbit] PTY shutdown:',
        error.message
      );

    }

  });

  this.shutdownPromise = attempt.catch(error => {

    // Allow a subsequent termination attempt.

    this.shutdownPromise = null;

    throw error;

  });

  return this.shutdownPromise;

}
}

module.exports = { PtyManager };