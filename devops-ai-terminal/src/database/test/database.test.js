const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const {
  initializeDatabase,
  getDatabase,
  getOrCreateLocalUser,
  closeDatabase
} = require('../database');

const projects = require('../repositories/projects');

function fixture(t) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'devorbit-test-')
  );

  t.after(() => {
    closeDatabase();

    fs.rmSync(directory, {
      recursive: true,
      force: true
    });
  });

  const db = initializeDatabase(directory);
  const user = getOrCreateLocalUser();

  const root = path.join(directory, 'project');
  fs.mkdirSync(root);

  return { db, user, directory, root };
}

test('database creates all required tables', t => {
  const { db } = fixture(t);

  const tables = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table'
  `).all().map(row => row.name);

  for (const name of [
    'users',
    'projects',
    'terminal_sessions',
    'command_history',
    'error_history',
    'conversations',
    'messages',
    'settings',
    'schema_migrations'
  ]) {
    assert.ok(tables.includes(name));
  }
});

test('guest identity requires no account', t => {
  const { user } = fixture(t);

  assert.ok(user.id);
  assert.equal(user.google_subject, null);
  assert.equal(user.display_name, 'Local User');
});

test('guest identity survives restart', t => {
  const { user, directory } = fixture(t);

  closeDatabase();
  initializeDatabase(directory);

  assert.equal(
    getOrCreateLocalUser().id,
    user.id
  );
});

test('project creation and listing work', t => {
  const { user, root } = fixture(t);

  const project = projects.createProject(user.id, {
    name: 'DevOrbit',
    rootPath: root
  });

  assert.equal(project.name, 'DevOrbit');
  assert.equal(projects.listProjects(user.id).length, 1);
});

test('duplicate project directories are prevented', t => {
  const { user, root } = fixture(t);

  const first = projects.createProject(user.id, {
    rootPath: root
  });

  const second = projects.createProject(user.id, {
    rootPath: root
  });

  assert.equal(first.id, second.id);
  assert.equal(projects.listProjects(user.id).length, 1);
});

test('project renaming works', t => {
  const { user, root } = fixture(t);

  const project = projects.createProject(user.id, {
    rootPath: root
  });

  const renamed = projects.renameProject(
    user.id,
    project.id,
    'Renamed Project'
  );

  assert.equal(renamed.name, 'Renamed Project');
});

test('projects survive application restart', t => {
  const { user, root, directory } = fixture(t);

  const project = projects.createProject(user.id, {
    rootPath: root
  });

  closeDatabase();
  initializeDatabase(directory);

  assert.equal(
    projects.openProject(user.id, project.id).id,
    project.id
  );
});

test('multiple terminals can share a project', t => {
  const { db, user, root } = fixture(t);

  const project = projects.createProject(user.id, {
    rootPath: root
  });

  const insert = db.prepare(`
    INSERT INTO terminal_sessions (
      id, user_id, project_id,
      title, created_at
    ) VALUES (?, ?, ?, ?, ?)
  `);

  for (const title of ['Backend', 'Docker', 'Git']) {
    insert.run(
      randomUUID(),
      user.id,
      project.id,
      title,
      Date.now()
    );
  }

  const result = db.prepare(`
    SELECT COUNT(*) AS count
    FROM terminal_sessions
    WHERE project_id = ?
  `).get(project.id);

  assert.equal(result.count, 3);
});

test('standalone terminals need no project', t => {
  const { db, user } = fixture(t);
  const id = randomUUID();

  db.prepare(`
    INSERT INTO terminal_sessions (
      id, user_id, title, created_at
    ) VALUES (?, ?, ?, ?)
  `).run(id, user.id, 'Terminal', Date.now());

  const session = db.prepare(`
    SELECT * FROM terminal_sessions WHERE id = ?
  `).get(id);

  assert.equal(session.project_id, null);
});

test('projects are isolated between users', t => {
  const { db, user, root } = fixture(t);

  const project = projects.createProject(user.id, {
    rootPath: root
  });

  const otherUser = randomUUID();

  db.prepare(`
    INSERT INTO users (
      id, display_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?)
  `).run(
    otherUser,
    'Other User',
    Date.now(),
    Date.now()
  );

  assert.equal(
    projects.getProject(otherUser, project.id),
    null
  );

  assert.throws(() => {
    db.prepare(`
      INSERT INTO terminal_sessions (
        id, user_id, project_id, created_at
      ) VALUES (?, ?, ?, ?)
    `).run(
      randomUUID(),
      otherUser,
      project.id,
      Date.now()
    );
  }, /FOREIGN KEY/);
});

test('removing a project preserves its directory', t => {
  const { user, root } = fixture(t);

  const project = projects.createProject(user.id, {
    rootPath: root
  });

  assert.equal(
    projects.removeProject(user.id, project.id),
    true
  );

  assert.ok(fs.existsSync(root));
  assert.equal(projects.listProjects(user.id).length, 0);
});

test('migrations are applied only once', t => {
  const { directory } = fixture(t);

  closeDatabase();
  initializeDatabase(directory);

  const result = getDatabase().prepare(`
    SELECT COUNT(*) AS count
    FROM schema_migrations
  `).get();

  assert.equal(result.count, 2);
});