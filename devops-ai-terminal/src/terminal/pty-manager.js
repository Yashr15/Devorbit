
'use strict';

const os = require('node:os');
const { EventEmitter } = require('node:events');

const {
  ErrorInterceptor
} = require('./error-interceptor');

const {
  createShellConfiguration
} = require('./shell-integration');

class PtyManager extends EventEmitter {
  constructor(options = {}) {
    super();

    this.sessionId = options.id || 'main-session';
    this.cwd = options.cwd || os.homedir();

    this.shell = null;
    this.shellConfiguration = null;
    this.ptyProcess = null;

    this.dataSubscription = null;
    this.exitSubscription = null;

    this.lastCols = 0;
    this.lastRows = 0;

    this.closed = false;
    this.closing = false;
    this.exited = false;

    this.shutdownPromise = null;

    this.interceptor = new ErrorInterceptor(
      this.sessionId,
      this.cwd
    );

    this.interceptor.on('error-detected', context => {
      if (!this.closed && !this.closing) {
        this.emit('error-detected', context);
      }
    });

    this.initialize(options);
  }

  initialize(options) {
    let pty;

    try {
      pty = require('node-pty');
    } catch (error) {
      throw new Error(
        `Unable to load node-pty: ${error.message}`
      );
    }

    try {
      this.shellConfiguration =
        createShellConfiguration({
          shell: options.shell
        });

      const configuration =
        this.shellConfiguration;

      this.shell = configuration.shell;

      const cols = this.normalizeDimension(
        options.cols ?? 100,
        500,
        100
      );

      const rows = this.normalizeDimension(
        options.rows ?? 30,
        200,
        30
      );

      this.ptyProcess = pty.spawn(
        configuration.shell,
        configuration.args,
        {
          name: 'xterm-256color',
          cols,
          rows,
          cwd: this.cwd,
          env: configuration.env
        }
      );

      this.lastCols = cols;
      this.lastRows = rows;

      this.dataSubscription =
        this.ptyProcess.onData(data => {
          this.handleData(data);
        });

      this.exitSubscription =
        this.ptyProcess.onExit(result => {
          this.handleExit(result);
        });

    } catch (error) {
      if (this.ptyProcess) {
        try {
          this.ptyProcess.kill();
        } catch (shutdownError) {
          console.error(
            '[DevOrbit] PTY initialization cleanup:',
            shutdownError.message
          );
        }
      }

      this.cleanupShellConfiguration();

      throw new Error(
        `Unable to initialize terminal: ${error.message}`
      );
    }
  }

  handleData(data) {
    if (
      this.closed ||
      typeof data !== 'string'
    ) {
      return;
    }

    this.emit('data', data);

    if (this.closing) {
      return;
    }

    try {
      this.interceptor.feedOutput(data);

      this.cwd = this.interceptor.cwd;
    } catch (error) {
      console.error(
        '[DevOrbit] Error interceptor:',
        error.message
      );
    }
  }

  handleExit({ exitCode, signal }) {
    if (this.exited) {
      return;
    }

    this.closed = true;
    this.closing = false;
    this.exited = true;

    this.interceptor.reset();

    // Dispose native subscriptions only after
    // the native exit callback has returned.
    setImmediate(() => {
      this.releaseResources();
    });

    this.emit('exit', {
      exitCode,
      signal
    });
  }

  normalizeDimension(value, maximum, fallback = 30) {
    const number = Number(value);

    if (!Number.isInteger(number)) {
      return fallback;
    }

    return Math.max(
      2,
      Math.min(number, maximum)
    );
  }

  write(data) {
    if (
      this.closed ||
      this.closing ||
      !this.ptyProcess ||
      typeof data !== 'string' ||
      data.length === 0
    ) {
      return;
    }

    this.ptyProcess.write(data);
  }

  resize(cols, rows) {
    if (
      this.closed ||
      this.closing ||
      !this.ptyProcess
    ) {
      return;
    }

    cols = this.normalizeDimension(
      cols,
      500,
      this.lastCols || 100
    );

    rows = this.normalizeDimension(
      rows,
      200,
      this.lastRows || 30
    );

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

  cleanupShellConfiguration() {
    if (!this.shellConfiguration) {
      return;
    }

    try {
      this.shellConfiguration.cleanup();

      this.shellConfiguration = null;
    } catch (error) {
      console.error(
        '[DevOrbit] Shell configuration cleanup:',
        error.message
      );
    }
  }

  releaseResources() {
    if (!this.exited && this.ptyProcess) {
      return;
    }

    try {
      this.dataSubscription?.dispose();
    } catch (error) {
      console.error(
        '[DevOrbit] PTY data disposal:',
        error.message
      );
    }

    this.dataSubscription = null;

    try {
      this.exitSubscription?.dispose();
    } catch (error) {
      console.error(
        '[DevOrbit] PTY exit disposal:',
        error.message
      );
    }

    this.exitSubscription = null;
    this.ptyProcess = null;

    this.cleanupShellConfiguration();
    this.interceptor.reset();
  }

  kill() {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    if (!this.ptyProcess || this.exited) {
      this.closed = true;
      this.closing = false;

      this.shutdownPromise = new Promise(resolve => {
        setImmediate(() => {
          this.releaseResources();
          resolve();
        });
      });

      return this.shutdownPromise;
    }

    this.closing = true;

    const terminal = this.ptyProcess;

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
        if (settled) {
          return;
        }

        settled = true;

        cleanup();

        setImmediate(() => {
          this.releaseResources();
          resolve();
        });
      };

      this.once('exit', finish);

      escalation = setTimeout(() => {
        if (settled || this.exited) {
          return;
        }

        try {
          if (process.platform === 'win32') {
            terminal.kill();
          } else {
            terminal.kill('SIGKILL');
          }
        } catch (error) {
          console.error(
            '[DevOrbit] PTY escalation:',
            error.message
          );
        }
      }, 2000);

      deadline = setTimeout(() => {
        if (settled) {
          return;
        }

        if (this.exited) {
          finish();
          return;
        }

        settled = true;

        cleanup();

        this.closing = false;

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
      this.shutdownPromise = null;

      throw error;
    });

    return this.shutdownPromise;
  }
}

module.exports = { PtyManager };
