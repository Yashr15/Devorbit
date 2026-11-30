module.exports = {
  version: 1,

  up(db) {
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL DEFAULT 'Local User',
        email TEXT,
        google_subject TEXT UNIQUE,
        avatar_url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        root_path TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_opened_at INTEGER,

        UNIQUE(user_id, root_path),
        UNIQUE(id, user_id),

        FOREIGN KEY(user_id)
          REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE terminal_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        project_id TEXT,
        title TEXT NOT NULL DEFAULT 'Terminal',
        shell TEXT,
        cwd TEXT,
        status TEXT NOT NULL DEFAULT 'closed'
          CHECK(status IN (
            'running', 'closed', 'interrupted'
          )),
        created_at INTEGER NOT NULL,
        closed_at INTEGER,

        FOREIGN KEY(user_id)
          REFERENCES users(id) ON DELETE CASCADE,

        FOREIGN KEY(project_id, user_id)
          REFERENCES projects(id, user_id)
          ON DELETE CASCADE
      );

      CREATE TABLE command_history (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        command TEXT NOT NULL,
        cwd TEXT,
        exit_code INTEGER,
        started_at INTEGER NOT NULL,
        completed_at INTEGER,
        duration_ms INTEGER,

        FOREIGN KEY(session_id)
          REFERENCES terminal_sessions(id)
          ON DELETE CASCADE
      );

      CREATE TABLE error_history (
        id TEXT PRIMARY KEY,
        command_id TEXT NOT NULL,
        redacted_output TEXT,
        explanation TEXT,
        created_at INTEGER NOT NULL,

        FOREIGN KEY(command_id)
          REFERENCES command_history(id)
          ON DELETE CASCADE
      );

      CREATE TABLE conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        project_id TEXT,
        title TEXT NOT NULL DEFAULT 'New conversation',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,

        FOREIGN KEY(user_id)
          REFERENCES users(id) ON DELETE CASCADE,

        FOREIGN KEY(project_id, user_id)
          REFERENCES projects(id, user_id)
          ON DELETE CASCADE
      );

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL
          CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        provider TEXT,
        model TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        total_tokens INTEGER,
        created_at INTEGER NOT NULL,

        FOREIGN KEY(conversation_id)
          REFERENCES conversations(id)
          ON DELETE CASCADE
      );

      CREATE TABLE settings (
        user_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,

        PRIMARY KEY(user_id, key),

        FOREIGN KEY(user_id)
          REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE UNIQUE INDEX idx_single_local_profile
        ON settings(key)
        WHERE key = 'local_profile'
          AND value = 'true';

      CREATE INDEX idx_projects_user
        ON projects(user_id);

      CREATE INDEX idx_sessions_project
        ON terminal_sessions(project_id);

      CREATE INDEX idx_sessions_user
        ON terminal_sessions(user_id);

      CREATE INDEX idx_commands_session
        ON command_history(session_id, started_at);

      CREATE INDEX idx_errors_command
        ON error_history(command_id);

      CREATE INDEX idx_conversations_project
        ON conversations(project_id);

      CREATE INDEX idx_conversations_user
        ON conversations(user_id);

      CREATE INDEX idx_messages_conversation
        ON messages(conversation_id, created_at);
    `);
  }
};