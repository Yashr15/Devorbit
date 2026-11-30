const { EventEmitter } = require('events');
const { randomUUID } = require('crypto');
const os = require('os');

const { PtyManager } = require('./pty-manager');

class TerminalSessionManager extends EventEmitter {

  constructor() {
    super();

    this.sessions = new Map();

    this.activeSessionId = null;

    this.nextTerminalNumber = 1;

    this.shuttingDown = false;
  }

  // ==========================================
  // 1. CREATE TERMINAL SESSION
  // ==========================================

  createSession(options = {}) {

    if (this.shuttingDown) {
      throw new Error(
        'Terminal manager is shutting down.'
      );
    }

    const id = randomUUID();

    const name =
      options.name ||
      `Terminal ${this.nextTerminalNumber++}`;

    const cwd =
      options.cwd || os.homedir();

    const pty = new PtyManager({
      id,
      cwd
    });

    const session = {
      id,
      name,
      cwd,
      projectId: options.projectId || null,
      pty,
      status: 'running',
      createdAt: Date.now(),
      lastErrorContext: null,
      exitCode: null,
      closePromise: null
    };

    this.sessions.set(id, session);

    // Route output to the correct terminal.

    pty.on('data', data => {

      if (session.status !== 'running') return;

      this.emit('data', {
        sessionId: id,
        data
      });

    });

    // Keep error context isolated per session.

    pty.on('error-detected', context => {

      if (session.status !== 'running') return;

      session.lastErrorContext = context;

      this.emit('error-detected', {
        ...context,
        sessionId: id
      });

    });

    // Handle PTY errors without crashing the app.

    pty.on('error', error => {

      this.emit('session-error', {
        sessionId: id,
        message: error.message
      });

    });

    // Handle natural shell termination.

    pty.on('exit', ({ exitCode, signal }) => {

      session.exitCode = exitCode;

      if (session.status !== 'closing') {
        session.status = 'exited';
      }

      this.emit('session-exit', {
        sessionId: id,
        exitCode,
        signal
      });

    });

    this.activeSessionId = id;

    const metadata = this.serialize(session);

    this.emit('session-created', metadata);

    return metadata;
  }

  // ==========================================
  // 2. SERIALIZE SESSION METADATA
  // ==========================================

  serialize(session) {

    return {
      id: session.id,
      name: session.name,
      cwd: session.cwd,
      projectId: session.projectId,
      status: session.status,
      createdAt: session.createdAt,
      exitCode: session.exitCode,

      active:
        session.id === this.activeSessionId
    };

  }

  // ==========================================
  // 3. SESSION LOOKUP
  // ==========================================

  getSession(id) {

    return this.sessions.get(id) || null;

  }

  listSessions() {

    return Array.from(
      this.sessions.values(),
      session => this.serialize(session)
    );

  }

  getActiveSession() {

    return this.getSession(
      this.activeSessionId
    );

  }

  // ==========================================
  // 4. SWITCH ACTIVE SESSION
  // ==========================================

  selectSession(id) {

    if (this.shuttingDown) {
      throw new Error(
        'Terminal manager is shutting down.'
      );
    }

    const session = this.getSession(id);

    if (!session) {
      throw new Error(
        'Terminal session not found.'
      );
    }

    if (session.status === 'closing') {
      throw new Error(
        'Terminal session is closing.'
      );
    }

    this.activeSessionId = id;

    const metadata = this.serialize(session);

    this.emit(
      'session-selected',
      metadata
    );

    return metadata;
  }

  // ==========================================
  // 5. RENAME SESSION
  // ==========================================

  renameSession(id, name) {

    const session = this.getSession(id);

    if (!session) {
      throw new Error(
        'Terminal session not found.'
      );
    }

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 80
    ) {
      throw new Error(
        'Terminal name must contain 1–80 characters.'
      );
    }

    session.name = name.trim();

    const metadata = this.serialize(session);

    this.emit(
      'session-renamed',
      metadata
    );

    return metadata;
  }

  // ==========================================
  // 6. TERMINAL INPUT
  // ==========================================

  write(id, data) {

    if (this.shuttingDown) return false;

    const session = this.getSession(id);

    if (
      !session ||
      session.status !== 'running' ||
      typeof data !== 'string' ||
      data.length > 10000
    ) {
      return false;
    }

    session.pty.write(data);

    return true;
  }

  // ==========================================
  // 7. TERMINAL RESIZE
  // ==========================================

  resize(id, cols, rows) {

    if (this.shuttingDown) return false;

    const session = this.getSession(id);

    if (
      !session ||
      session.status !== 'running'
    ) {
      return false;
    }

    if (
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < 2 ||
      rows < 2 ||
      cols > 500 ||
      rows > 200
    ) {
      return false;
    }

    session.pty.resize(cols, rows);

    return true;
  }

  // ==========================================
  // 8. SESSION-SPECIFIC AI CONTEXT
  // ==========================================

  getLastErrorContext(id) {

    const session = this.getSession(id);

    return session?.lastErrorContext || null;

  }

  // ==========================================
  // 9. CLOSE TERMINAL SESSION
  // ==========================================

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

        // Preserve existing native PTY shutdown.

        await session.pty.kill();

        session.pty.removeAllListeners();

        this.sessions.delete(id);

        if (this.activeSessionId === id) {

          const remaining = Array.from(
            this.sessions.values()
          ).filter(
            item => item.status !== 'closing'
          );

          this.activeSessionId =
            remaining.at(-1)?.id || null;

        }

        this.emit('session-closed', {
          sessionId: id,
          activeSessionId: this.activeSessionId
        });

        return true;

      } catch (error) {

        // Retain the session if native process
        // termination could not be confirmed.

        session.status = 'close-failed';

        session.closePromise = null;

        this.emit('session-error', {
          sessionId: id,
          message: error.message
        });

        throw error;

      }

    })();

    return session.closePromise;
  }

  // ==========================================
  // 10. GRACEFUL APPLICATION SHUTDOWN
  // ==========================================

  async closeAll() {

    this.shuttingDown = true;

    const ids = Array.from(
      this.sessions.keys()
    );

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

  }

}

module.exports = {
  TerminalSessionManager
};