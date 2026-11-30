const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  initializeDatabase,
  closeDatabase
} = require('../database');

const {
  ProjectManager
} = require('../../workspace/project-manager');

function fixture(t) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'devorbit-workspace-')
  );

  t.after(() => {
    closeDatabase();

    fs.rmSync(directory, {
      recursive: true,
      force: true
    });
  });

  initializeDatabase(directory);

  const root = path.join(directory, 'project');
  fs.mkdirSync(root);

  return {
    directory,
    root,
    manager: new ProjectManager()
  };
}

test('workspace supports guest profiles', t => {
  const { manager } = fixture(t);
  const profile = manager.getProfile();

  assert.ok(profile.id);
  assert.equal(profile.authenticated, false);
});

test('new workspace has no active project', t => {
  const { manager } = fixture(t);

  assert.equal(manager.getActiveProject(), null);
});

test('creating a project makes it active', t => {
  const { manager, root } = fixture(t);

  const project = manager.create({
    rootPath: root
  });

  assert.equal(
    manager.getActiveProject().id,
    project.id
  );
});

test('closing a project preserves its registration', t => {
  const { manager, root } = fixture(t);

  manager.create({ rootPath: root });
  manager.closeActiveProject();

  assert.equal(manager.getActiveProject(), null);
  assert.equal(manager.list().length, 1);
});

test('switching projects updates active context', t => {
  const { manager, root, directory } = fixture(t);

  const first = manager.create({
    rootPath: root
  });

  const secondRoot = path.join(directory, 'second');
  fs.mkdirSync(secondRoot);

  const second = manager.create({
    rootPath: secondRoot
  });

  assert.equal(
    manager.getActiveProject().id,
    second.id
  );

  manager.open(first.id);

  assert.equal(
    manager.getActiveProject().id,
    first.id
  );
});

test('registered projects survive restart', t => {
  const { manager, root, directory } = fixture(t);

  const project = manager.create({
    rootPath: root
  });

  closeDatabase();
  initializeDatabase(directory);

  const restored = new ProjectManager();

  assert.equal(restored.list().length, 1);

  assert.equal(
    restored.open(project.id).id,
    project.id
  );
});