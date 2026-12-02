
'use strict';

const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const os = require('node:os');

const { PtyManager } = require('./pty-manager');

class TerminalSessionManager extends EventEmitter {
  constructor() {
    super();

    this.sessions = new Map();
    this.activeSessionId = null;
    this.nextTerminalNumber = 1;

    this.shuttingDown = false;
    this.shutdownPromise = null;
  }

  createSession(options = {}) {
    if (this.shuttingDown) {
      throw new Error(
        'Terminal manager is shutting down.'
      );
    }

    const id = randomUUID();

    const name = options.name === undefined
      ? `Terminal ${this.nextTerminalNumber}`
      : this.validateName(options.name);

    const cwd = options.cwd || os.homedir();

    const pty = new PtyManager({
      id,
      cwd,
      shell: options.shell,
      cols: options.cols,
      rows: options.rows
    });

    if (options.name === undefined) {
      this.nextTerminalNumber++;
    }

    const session = {
      id,
      name,
      cwd,
      projectId: options.projectId || null,
      pty,
      status: 'running',
      createdAt: Date.now(),
      exitedAt: null,
      lastErrorContext: null,
      exitCode: null,
      signal: null,
      closePromise: null
    };

    this.sessions.set(id, session);

    this.registerSessionEvents(session);

    this.activeSessionId = id;

    const metadata = this.serialize(session);

    this.emit('session-created', metadata);

    return metadata;
  }

  registerSessionEvents(session) {
    const { id, pty } = session;

    pty.on('data', data => {
      if (!this.sessions.has(id)) {
        return;
      }

      this.emit('data', {
        sessionId: id,
        data
      });
    });

    pty.on('error-detected', context => {
      if (session.status !== 'running') {
        return;
      }

      session.lastErrorContext = {
        ...context,
        sessionId: id
      };

      session.cwd = context.cwd || session.cwd;

      this.emit('error-detected', {
        ...session.lastErrorContext
      });
    });

    pty.on('error', error => {
      this.reportSessionError(id, error);
    });

    pty.on('exit', ({ exitCode, signal }) => {
      session.exitCode = exitCode;
      session.signal = signal;
      session.exitedAt = Date.now();

      if (session.status !== 'closing') {
        session.status = 'exited';
      }

      this.emit('session-exit', {
        sessionId: id,
        exitCode,
        signal
      });
    });
  }

  serialize(session) {
    return {
      id: session.id,
      name: session.name,
      cwd: session.pty.cwd || session.cwd,
      shell: session.pty.shell,
      projectId: session.projectId,
      status: session.status,
      createdAt: session.createdAt,
      exitedAt: session.exitedAt,
      exitCode: session.exitCode,
      signal: session.signal,
      active: session.id === this.activeSessionId
    };
  }

  validateName(name) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 80 ||
      /[\x00-\x1f\x7f]/.test(name)
    ) {
      throw new Error(
        'Terminal name must contain 1–80 valid characters.'
      );
    }

    return name.trim();
  }

  getSession(id) {
    return this.sessions.get(id) || null;
  }

  requireSession(id) {
    const session = this.getSession(id);

    if (!session) {
      throw new Error(
        'Terminal session not found.'
      );
    }

    return session;
  }

  listSessions() {
    return Array.from(
      this.sessions.values(),
      session => this.serialize(session)
    );
  }

  getActiveSession() {
    return this.getSession(this.activeSessionId);
  }

  selectSession(id) {
    if (this.shuttingDown) {
      throw new Error(
        'Terminal manager is shutting down.'
      );
    }

    const session = this.requireSession(id);

    if (session.status === 'closing') {
      throw new Error(
        'Terminal session is closing.'
      );
    }

    this.activeSessionId = id;

    const metadata = this.serialize(session);

    this.emit('session-selected', metadata);

    return metadata;
  }

  renameSession(id, name) {
    const session = this.requireSession(id);

    if (session.status === 'closing') {
      throw new Error(
        'Terminal session is closing.'
      );
    }

    session.name = this.validateName(name);

    const metadata = this.serialize(session);

    this.emit('session-renamed', metadata);

    return metadata;
  }

  write(id, data) {
    if (this.shuttingDown) {
      return false;
    }

    const session = this.getSession(id);

    if (
      !session ||
      session.status !== 'running' ||
      typeof data !== 'string' ||
      data.length === 0
    ) {
      return false;
    }

    try {
      session.pty.write(data);

      return true;
    } catch (error) {
      this.reportSessionError(id, error);

      return false;
    }
  }

  resize(id, cols, rows) {
    if (this.shuttingDown) {
      return false;
    }

    const session = this.getSession(id);

    if (
      !session ||
      session.status !== 'running' ||
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < 2 ||
      rows < 2 ||
      cols > 500 ||
      rows > 200
    ) {
      return false;
    }

    try {
      session.pty.resize(cols, rows);

      return true;
    } catch (error) {
      this.reportSessionError(id, error);

      return false;
    }
  }

  getLastErrorContext(id) {
    const session = this.getSession(id);

    if (!session?.lastErrorContext) {
      return null;
    }

    return {
      ...session.lastErrorContext
    };
  }

  clearLastErrorContext(id) {
    const session = this.getSession(id);

    if (!session) {
      return false;
    }

    session.lastErrorContext = null;

    return true;
  }

  reportSessionError(id, error) {
    this.emit('session-error', {
      sessionId: id,
      message: error instanceof Error
        ? error.message
        : String(error)
    });
  }

  selectFallbackSession() {
    const remaining = Array.from(
      this.sessions.values()
    );

    const running = remaining.filter(
      session => session.status === 'running'
    );

    if (running.length > 0) {
      this.activeSessionId = running.at(-1).id;

      return;
    }

    const available = remaining.filter(
      session => session.status !== 'closing'
    );

    this.activeSessionId =
      available.at(-1)?.id || null;
  }

  async closeSession(id) {
    const session = this.getSession(id);

    if (!session) {
      return false;
    }

    if (session.closePromise) {
      return session.closePromise;
    }

    session.status = 'closing';

    session.closePromise = (async () => {
      try {
        await session.pty.kill();
      } catch (error) {
        // Retain sessions whose process termination
        // could not be confirmed.

        session.status = session.pty.exited
          ? 'exited'
          : 'close-failed';

        session.closePromise = null;

        this.reportSessionError(id, error);

        throw error;
      }

      session.pty.removeAllListeners();

      session.lastErrorContext = null;

      this.sessions.delete(id);

      if (this.activeSessionId === id) {
        this.selectFallbackSession();
      }

      this.emit('session-closed', {
        sessionId: id,
        activeSessionId: this.activeSessionId
      });

      return true;
    })();

    return session.closePromise;
  }

  closeAll() {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.shuttingDown = true;

    const ids = Array.from(
      this.sessions.keys()
    );

    const attempt = (async () => {
      const results = await Promise.allSettled(
        ids.map(id => this.closeSession(id))
      );

      const failures = results.filter(
        result => result.status === 'rejected'
      );

      if (failures.length > 0) {
        throw new Error(
          `Unable to confirm closure of ${failures.length} terminal session(s).`
        );
      }

      this.activeSessionId = null;
    })();

    this.shutdownPromise = attempt.catch(error => {
      // Restore manager availability when application
      // shutdown cannot be completed.

      this.shuttingDown = false;
      this.shutdownPromise = null;

      if (
        !this.activeSessionId ||
        !this.sessions.has(this.activeSessionId)
      ) {
        this.selectFallbackSession();
      }

      throw error;
    });

    return this.shutdownPromise;
  }
}

module.exports = {
  TerminalSessionManager
};
