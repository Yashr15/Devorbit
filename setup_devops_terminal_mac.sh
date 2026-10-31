#!/bin/sh
# ==============================================================================
# DevOps AI Terminal - macOS Modular Starter (Zero-Crash Python PTY Bridge)
# Eliminates node-pty / node-gyp C++ Napi::Error (SIGABRT) crashes and works
# seamlessly even in directories with spaces (like "major project").
# ==============================================================================

set -e

APP_DIR="devops-ai-terminal"
echo "🚀 Setting up clean project directory: ./$APP_DIR"

# Remove old broken node-pty build artifacts if present
rm -rf "$APP_DIR/node_modules/node-pty" "$APP_DIR/node_modules/@electron/rebuild" 2>/dev/null || true

mkdir -p \
  "$APP_DIR/src/main" \
  "$APP_DIR/src/terminal" \
  "$APP_DIR/src/assistant/providers" \
  "$APP_DIR/src/frontend" \
  "$APP_DIR/src/deploy" \
  "$APP_DIR/src/monitor" \
  "$APP_DIR/src/shared"
cd "$APP_DIR"

# 1. Create package.json (Pure JS + macOS built-in Python PTY — no C++ Napi::Error crash!)
cat << 'EOF' > package.json
{
  "name": "devops-ai-terminal",
  "version": "0.2.0",
  "description": "Modular DevOps Terminal with AI Error Explainer for macOS",
  "main": "src/main/index.js",
  "scripts": {
    "start": "electron ."
  },
  "dependencies": {
    "@xterm/addon-fit": "^0.10.0",
    "@xterm/xterm": "^5.5.0"
  },
  "devDependencies": {
    "electron": "^33.0.0"
  }
}
EOF

# 2. Shared IPC Channels
cat << 'EOF' > src/shared/ipc-channels.js
module.exports = {
  TERMINAL_READY: 'terminal:ready',
  TERMINAL_INPUT: 'terminal:input',
  TERMINAL_OUTPUT: 'terminal:output',
  TERMINAL_RESIZE: 'terminal:resize',
  ERROR_DETECTED: 'assistant:error-detected',
  ASSISTANT_ASK: 'assistant:ask',
};
EOF

# 3. Terminal Module: Error Interceptor
cat << 'EOF' > src/terminal/error-interceptor.js
const { EventEmitter } = require('events');

const ANSI_REGEX = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
const OSC_REGEX = /\x1b\]133;D;(\d+)\x07/;

const DEVOPS_ERROR_PATTERNS = [
  /command not found/i,
  /no such file or directory/i,
  /permission denied/i,
  /cannot connect to the docker daemon/i,
  /connection refused/i,
  /the connection to the server/i,
  /error from server/i,
  /fatal:/i,
  /error:/i,
];

class ErrorInterceptor extends EventEmitter {
  constructor(sessionId, cwd) {
    super();
    this.sessionId = sessionId;
    this.cwd = cwd;
    this.currentInput = '';
    this.lastCommand = '';
    this.outputBuffer = '';
    this.isCapturing = false;
    this.fallbackTimer = null;
  }

  feedInput(data) {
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
        this.currentInput += ch;
      }
    }
  }

  feedOutput(chunk) {
    if (!this.isCapturing) return;

    this.outputBuffer += chunk;

    // 1. Exact exit code via OSC 133 shell hook
    const match = this.outputBuffer.match(OSC_REGEX);
    if (match) {
      if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
      const exitCode = parseInt(match[1], 10);
      this.isCapturing = false;

      if (exitCode !== 0 && this.lastCommand) {
        this.emitCleanError(exitCode);
      }
      return;
    }

    // 2. Fallback pattern detection if custom shell config overrides PROMPT_COMMAND
    const cleanCheck = this.outputBuffer.replace(ANSI_REGEX, '');
    if (DEVOPS_ERROR_PATTERNS.some((rx) => rx.test(cleanCheck))) {
      if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
      this.fallbackTimer = setTimeout(() => {
        if (this.isCapturing && this.lastCommand) {
          this.isCapturing = false;
          this.emitCleanError(1);
        }
      }, 250);
    }
  }

  emitCleanError(exitCode) {
    const cleanOutput = this.outputBuffer
      .replace(OSC_REGEX, '')
      .replace(ANSI_REGEX, '')
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0 && !l.includes(this.lastCommand))
      .slice(-25)
      .join('\n')
      .trim();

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

module.exports = { ErrorInterceptor };
EOF

# 4. Terminal Module: Native macOS PTY Manager (via built-in Python pty.fork)
cat << 'EOF' > src/terminal/pty-manager.js
const os = require('os');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { ErrorInterceptor } = require('./error-interceptor');

const PY_PTY_BRIDGE = `
import os, pty, select, struct, fcntl, termios, sys

pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLORTERM"] = "truecolor"
    os.environ["BASH_SILENCE_DEPRECATION_WARNING"] = "1"
    os.environ["PROMPT_COMMAND"] = 'printf "\\033]133;D;%s\\007" "$?"'
    shell = "/bin/bash" if os.path.exists("/bin/bash") else "/bin/zsh"
    os.execvp(shell, [shell])

os.set_blocking(0, False)
os.set_blocking(3, False)

while True:
    try:
        r, _, _ = select.select([fd, 0, 3], [], [])
    except Exception:
        break
    if fd in r:
        try:
            data = os.read(fd, 4096)
            if not data:
                break
            os.write(1, data)
        except OSError:
            break
    if 0 in r:
        try:
            data = os.read(0, 4096)
            if not data:
                break
            os.write(fd, data)
        except OSError:
            break
    if 3 in r:
        try:
            msg = os.read(3, 1024).decode("utf-8", "ignore").strip()
            if msg:
                for line in msg.splitlines():
                    parts = line.split(",")
                    if len(parts) == 2:
                        rows, cols = int(parts[0]), int(parts[1])
                        winsz = struct.pack("HHHH", rows, cols, 0, 0)
                        fcntl.ioctl(fd, termios.TIOCSWINSZ, winsz)
        except Exception:
            pass
`;

class PtyManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.sessionId = options.id || 'main-session';
    this.cwd = options.cwd || os.homedir();
    this.interceptor = new ErrorInterceptor(this.sessionId, this.cwd);

    this.proc = spawn('python3', ['-u', '-c', PY_PTY_BRIDGE], {
      cwd: this.cwd,
      env: {
        ...process.env,
        PATH: `${process.env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    });

    this.proc.stdout.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      this.emit('data', str);
      this.interceptor.feedOutput(str);
    });

    this.proc.stderr.on('data', (chunk) => {
      this.emit('data', chunk.toString('utf8'));
    });

    this.interceptor.on('error-detected', (context) => {
      this.emit('error-detected', context);
    });
  }

  write(data) {
    if (this.proc && !this.proc.killed) {
      this.proc.stdin.write(data);
      this.interceptor.feedInput(data);
    }
  }

  resize(cols, rows) {
    if (this.proc && !this.proc.killed && this.proc.stdio[3] && cols > 0 && rows > 0) {
      try {
        this.proc.stdio[3].write(`${rows},${cols}\n`);
      } catch (_e) {}
    }
  }

  kill() {
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
  }
}

module.exports = { PtyManager };
EOF

# 5. Assistant Module: Error Explainer + Question Handler
cat << 'EOF' > src/assistant/explainer.js
class AssistantExplainer {
  explain(context) {
    const out = (context.outputBuffer || '').toLowerCase();
    const cmd = context.command || 'command';
    const bin = cmd.split(/\s+/)[0];

    if (out.includes('command not found') || context.exitCode === 127) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: `The shell could not find the executable "${bin}".`,
        rootCause: `"${bin}" is either not installed on your Mac or its binary folder is missing from your $PATH.`,
        recommendedChecks: [
          `which ${bin}`,
          `brew search ${bin}`,
          'echo $PATH',
        ],
      };
    }

    if (out.includes('cannot connect to the docker daemon')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: 'Docker CLI cannot reach the local Docker daemon socket.',
        rootCause: 'Docker Desktop (or Colima) is not currently running on your Mac.',
        recommendedChecks: [
          'open -a Docker',
          'docker context ls',
          'ls -la /var/run/docker.sock',
        ],
      };
    }

    if (out.includes('no such file or directory')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: `File or directory referenced in "${cmd}" does not exist.`,
        rootCause: 'The file path does not exist in your current working directory or is misspelled.',
        recommendedChecks: [
          'pwd',
          'ls -la',
        ],
      };
    }

    if (out.includes('permission denied')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: `Permission denied while running "${cmd}".`,
        rootCause: 'Your current user account lacks read, write, or execute permissions on the target file or socket.',
        recommendedChecks: [
          'ls -la',
          'whoami',
        ],
      };
    }

    if (out.includes('connection refused') || out.includes('the connection to the server')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: 'Network connection to the target endpoint or cluster was refused.',
        rootCause: 'The target service, local port-forward, or Kubernetes cluster (Minikube / Kind / EKS) is stopped or unreachable.',
        recommendedChecks: [
          'kubectl config current-context',
          'kubectl cluster-info',
          'lsof -i -P -n | grep LISTEN',
        ],
      };
    }

    return {
      command: cmd,
      exitCode: context.exitCode,
      outputBuffer: context.outputBuffer,
      summary: `Command "${cmd}" failed with exit code ${context.exitCode}.`,
      rootCause: context.outputBuffer
        ? `Terminal output: ${context.outputBuffer}`
        : 'The command exited with a non-zero status code.',
      recommendedChecks: [
        `${bin} --help`,
        'ls -la',
      ],
    };
  }

  answerQuestion(question, lastError) {
    return {
      command: `Q: ${question}`,
      exitCode: 0,
      summary: lastError
        ? `Context from last failed command ("${lastError.command}"): ${lastError.outputBuffer}`
        : 'You can run any failing command on the left (e.g. cat missing.yaml or docker ps) to capture live error context.',
      rootCause: 'To enable full LLM chat responses, add your Gemini / OpenAI / local Ollama API call inside src/assistant/explainer.js.',
      recommendedChecks: [
        'Try running: cat missing.yaml',
        'Try running: kubectl get pods',
      ],
    };
  }
}

module.exports = { AssistantExplainer };
EOF

# 6. Preload Script (Self-contained for Electron 33)
cat << 'EOF' > src/main/preload.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devopsBridge', {
  notifyReady: () => ipcRenderer.send('terminal:ready'),
  sendInput: (data) => ipcRenderer.send('terminal:input', data),
  resize: (cols, rows) => ipcRenderer.send('terminal:resize', { cols, rows }),
  askAssistant: (question) => ipcRenderer.send('assistant:ask', question),
  onOutput: (cb) => ipcRenderer.on('terminal:output', (_e, data) => cb(data)),
  onErrorExplanation: (cb) => ipcRenderer.on('assistant:error-detected', (_e, data) => cb(data)),
});
EOF

# 7. Main Process Entrypoint
cat << 'EOF' > src/main/index.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const CHANNELS = require('../shared/ipc-channels');
const { PtyManager } = require('../terminal/pty-manager');
const { AssistantExplainer } = require('../assistant/explainer');

let mainWindow;
let ptyManager;
let lastErrorContext = null;
const explainer = new AssistantExplainer();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 780,
    title: 'DevOps AI Terminal',
    backgroundColor: '#0f111a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '../frontend/index.html'));

  ipcMain.once(CHANNELS.TERMINAL_READY, () => {
    ptyManager = new PtyManager();

    ptyManager.on('data', (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(CHANNELS.TERMINAL_OUTPUT, data);
      }
    });

    ptyManager.on('error-detected', (context) => {
      lastErrorContext = context;
      const explanation = explainer.explain(context);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(CHANNELS.ERROR_DETECTED, explanation);
      }
    });
  });

  ipcMain.on(CHANNELS.TERMINAL_INPUT, (_e, data) => {
    if (ptyManager) ptyManager.write(data);
  });

  ipcMain.on(CHANNELS.TERMINAL_RESIZE, (_e, { cols, rows }) => {
    if (ptyManager) ptyManager.resize(cols, rows);
  });

  ipcMain.on(CHANNELS.ASSISTANT_ASK, (_e, question) => {
    const reply = explainer.answerQuestion(question, lastErrorContext);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS.ERROR_DETECTED, reply);
    }
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (ptyManager) ptyManager.kill();
  app.quit();
});
EOF

# 8. Frontend Module: Split Terminal + Interactive AI Error Explainer
cat << 'EOF' > src/frontend/index.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>DevOps AI Terminal</title>
  <link rel="stylesheet" href="../../node_modules/@xterm/xterm/css/xterm.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      display: flex;
      height: 100vh;
      background: #0f111a;
      color: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overflow: hidden;
    }
    #terminal-pane {
      flex: 1;
      height: 100%;
      padding: 12px;
      background: #0f111a;
      cursor: text;
    }
    #assistant-pane {
      width: 420px;
      height: 100%;
      background: #161926;
      border-left: 1px solid #2a2f45;
      display: flex;
      flex-direction: column;
    }
    .panel-header {
      padding: 16px 18px;
      border-bottom: 1px solid #2a2f45;
      font-size: 13px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #7aa2f7;
    }
    #explanations {
      flex: 1;
      padding: 18px;
      overflow-y: auto;
    }
    .empty-state {
      color: #94a3b8;
      font-size: 13px;
      line-height: 1.6;
      background: #1e2235;
      padding: 12px;
      border-radius: 8px;
      margin-bottom: 14px;
    }
    .error-card {
      background: #1e2235;
      border: 1px solid #f7768e55;
      border-radius: 8px;
      padding: 14px;
      margin-bottom: 14px;
    }
    .cmd-badge {
      display: inline-block;
      background: #f7768e22;
      color: #f7768e;
      font-family: monospace;
      font-size: 12px;
      padding: 4px 8px;
      border-radius: 4px;
      margin-bottom: 10px;
    }
    .section-label {
      font-size: 11px;
      text-transform: uppercase;
      color: #94a3b8;
      margin-top: 10px;
      margin-bottom: 4px;
      font-weight: 600;
    }
    .section-body {
      font-size: 13px;
      line-height: 1.5;
      color: #e2e8f0;
      white-space: pre-wrap;
    }
    ul.checks {
      margin-left: 18px;
      font-family: monospace;
      font-size: 12px;
      color: #7dcfff;
    }
    ul.checks li { margin-top: 4px; }
    .chat-input-bar {
      padding: 12px;
      border-top: 1px solid #2a2f45;
      display: flex;
      gap: 8px;
      background: #121521;
    }
    .chat-input-bar input {
      flex: 1;
      background: #1e2235;
      border: 1px solid #3b4261;
      border-radius: 6px;
      padding: 8px 12px;
      color: #e2e8f0;
      font-size: 13px;
      outline: none;
    }
    .chat-input-bar input:focus {
      border-color: #7aa2f7;
    }
    .chat-input-bar button {
      background: #7aa2f7;
      color: #0f111a;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="terminal-pane"></div>
  <div id="assistant-pane">
    <div class="panel-header">AI Error Explainer</div>
    <div id="explanations">
      <div class="empty-state">
        <strong>Terminal Error Listener Active</strong><br/>
        Type any command in the left terminal (like <code>ls -la</code>, <code>cat missing.yaml</code>, or <code>docker ps</code>). Failed commands are automatically explained here.
      </div>
    </div>
    <form class="chat-input-bar" id="ask-form">
      <input type="text" id="ask-input" placeholder="Ask about an error or command..." autocomplete="off" />
      <button type="submit">Ask</button>
    </form>
  </div>

  <script src="../../node_modules/@xterm/xterm/lib/xterm.js"></script>
  <script src="../../node_modules/@xterm/addon-fit/lib/addon-fit.js"></script>
  <script>
    const term = new window.Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      theme: { background: '#0f111a', foreground: '#c0caf5', cursor: '#7aa2f7' }
    });
    const fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);

    const container = document.getElementById('terminal-pane');
    term.open(container);
    fitAddon.fit();
    term.focus();

    container.addEventListener('click', () => term.focus());

    // Strip internal OSC 133 exit-code sequences before rendering in xterm
    window.devopsBridge.onOutput((data) => {
      const displayData = data.replace(/\x1b\]133;D;\d+\x07/g, '');
      term.write(displayData);
    });

    term.onData((data) => window.devopsBridge.sendInput(data));

    window.devopsBridge.notifyReady();

    window.addEventListener('resize', () => {
      fitAddon.fit();
      window.devopsBridge.resize(term.cols, term.rows);
    });
    setTimeout(() => {
      fitAddon.fit();
      window.devopsBridge.resize(term.cols, term.rows);
      term.focus();
    }, 150);

    window.devopsBridge.onErrorExplanation((exp) => {
      const list = document.getElementById('explanations');
      const card = document.createElement('div');
      card.className = 'error-card';
      card.innerHTML = `
        <div class="cmd-badge">${exp.command} (Exit ${exp.exitCode})</div>
        <div class="section-label">What Failed</div>
        <div class="section-body">${exp.summary}</div>
        <div class="section-label">Probable Root Cause</div>
        <div class="section-body">${exp.rootCause}</div>
        <div class="section-label">Diagnostic Checks</div>
        <ul class="checks">
          ${exp.recommendedChecks.map((c) => `<li>${c}</li>`).join('')}
        </ul>
      `;
      list.prepend(card);
    });

    document.getElementById('ask-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('ask-input');
      const q = input.value.trim();
      if (!q) return;
      window.devopsBridge.askAssistant(q);
      input.value = '';
    });
  </script>
</body>
</html>
EOF

echo "📦 Installing packages (no C++ compilation required)..."
npm install

echo "✅ Setup complete! Launching DevOps AI Terminal..."
npm start