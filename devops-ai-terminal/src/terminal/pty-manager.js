const os = require('os');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { ErrorInterceptor } = require('./error-interceptor');

let pty = null;
try {
  pty = require('node-pty');
} catch (err) {
  console.error('node-pty failed to load, falling back to child_process:', err.message);
}

class PtyManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.sessionId = options.id || 'main-session';
    this.cwd = options.cwd || os.homedir();
    const shell = process.env.SHELL || '/bin/zsh';
    this.interceptor = new ErrorInterceptor(this.sessionId, this.cwd);
    this.ptyProcess = null;
    this.fallbackProcess = null;

    if (pty) {
      try {
        this.ptyProcess = pty.spawn(shell, ['-l'], {
          name: 'xterm-256color',
          cols: options.cols || 100,
          rows: options.rows || 30,
          cwd: this.cwd,
          env: {
            ...process.env,
            TERM: 'xterm-256color',
            COLORTERM: 'truecolor',
          },
        });

        setTimeout(() => {
          if (shell.includes('zsh')) {
            this.ptyProcess.write(
              ' __devops_precmd() { printf "\\033]133;D;%s\\007" "$?"; }; precmd_functions+=(__devops_precmd); clear\r'
            );
          } else if (shell.includes('bash')) {
            this.ptyProcess.write(
              ' PROMPT_COMMAND=\'printf "\\033]133;D;%s\\007" "$?"\'; clear\r'
            );
          }
        }, 250);

        this.ptyProcess.onData((data) => {
          this.emit('data', data);
          this.interceptor.feedOutput(data);
        });
      } catch (spawnErr) {
        this.startFallbackShell(shell);
      }
    } else {
      this.startFallbackShell(shell);
    }

    this.interceptor.on('error-detected', (context) => {
      this.emit('error-detected', context);
    });
  }

  startFallbackShell(shell) {
    this.fallbackProcess = spawn(shell, ['-i'], {
      cwd: this.cwd,
      env: { ...process.env, TERM: 'xterm-256color' },
    });

    this.emit('data', '\r\n\x1b[32m[DevOps Terminal Active]\x1b[0m\r\n$ ');

    this.fallbackProcess.stdout.on('data', (data) => {
      const str = data.toString().replace(/\n/g, '\r\n');
      this.emit('data', str);
      this.interceptor.feedOutput(str);
    });

    this.fallbackProcess.stderr.on('data', (data) => {
      const str = data.toString().replace(/\n/g, '\r\n');
      this.emit('data', '\x1b[31m' + str + '\x1b[0m$ ');
      this.emit('error-detected', {
        sessionId: this.sessionId,
        command: this.interceptor.lastCommand || 'shell command',
        exitCode: 1,
        outputBuffer: data.toString(),
        cwd: this.cwd,
        timestamp: Date.now(),
      });
    });
  }

  write(data) {
    if (this.ptyProcess) {
      this.ptyProcess.write(data);
    } else if (this.fallbackProcess) {
      if (data === '\r') {
        this.emit('data', '\r\n');
        this.fallbackProcess.stdin.write(this.interceptor.currentInput + '\n');
      } else if (data === '\u007f' || data === '\b') {
        if (this.interceptor.currentInput.length > 0) {
          this.emit('data', '\b \b');
        }
      } else {
        this.emit('data', data);
      }
    }
    this.interceptor.feedInput(data);
  }

  resize(cols, rows) {
    if (this.ptyProcess && cols > 0 && rows > 0) {
      this.ptyProcess.resize(cols, rows);
    }
  }

  kill() {
    if (this.ptyProcess) this.ptyProcess.kill();
    if (this.fallbackProcess) this.fallbackProcess.kill();
  }
}

module.exports = { PtyManager };
