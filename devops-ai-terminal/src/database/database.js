const Database = require('better-sqlite3');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const migrations = [
  require('./migrations/001-initial'),
  require('./migrations/002-ai-providers')
];

let db = null;
let activePath = null;

function initializeDatabase(dataDirectory) {
  const directory = path.resolve(dataDirectory);
  const databasePath = path.join(
    directory,
    'devorbit.db'
  );

  if (db) {
    if (activePath !== databasePath) {
      throw new Error(
        'A different database is already open.'
      );
    }

    return db;
  }

  fs.mkdirSync(directory, {
    recursive: true,
    mode: 0o700
  });

  db = new Database(databasePath);
  activePath = databasePath;

  try {
    fs.chmodSync(databasePath, 0o600);

    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');

    runMigrations();

    return db;
  } catch (error) {
    closeDatabase();
    throw error;
  }
}

function runMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )
  `);

  for (const migration of migrations) {
    db.transaction(() => {
      const existing = db.prepare(`
        SELECT version
        FROM schema_migrations
        WHERE version = ?
      `).get(migration.version);

      if (existing) return;

      migration.up(db);

      db.prepare(`
        INSERT INTO schema_migrations (
          version,
          applied_at
        ) VALUES (?, ?)
      `).run(migration.version, Date.now());
    }).immediate();
  }
}

function getDatabase() {
  if (!db) {
    throw new Error(
      'DevOrbit database is not initialized.'
    );
  }

  return db;
}

function getOrCreateLocalUser() {
  const database = getDatabase();

  return database.transaction(() => {
    const existing = database.prepare(`
      SELECT users.*
      FROM users
      INNER JOIN settings
        ON settings.user_id = users.id
      WHERE settings.key = 'local_profile'
        AND settings.value = 'true'
      LIMIT 1
    `).get();

    if (existing) {
      return existing;
    }

    const id = randomUUID();
    const now = Date.now();

    database.prepare(`
      INSERT INTO users (
        id,
        display_name,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?)
    `).run(id, 'Local User', now, now);

    database.prepare(`
      INSERT INTO settings (
        user_id,
        key,
        value
      ) VALUES (?, ?, ?)
    `).run(id, 'local_profile', 'true');

    return database.prepare(`
      SELECT * FROM users WHERE id = ?
    `).get(id);
  }).immediate();
}

function closeDatabase() {
  if (db) {
    db.close();
    db = null;
    activePath = null;
  }
}

module.exports = {
  initializeDatabase,
  getDatabase,
  getOrCreateLocalUser,
  closeDatabase
};