const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { getDatabase } = require('../database');

function normalizeRoot(rootPath) {
  if (
    typeof rootPath !== 'string' ||
    !rootPath.trim()
  ) {
    throw new Error('Project directory is required.');
  }

  const resolved = fs.realpathSync(
    path.resolve(rootPath)
  );

  if (!fs.statSync(resolved).isDirectory()) {
    throw new Error(
      'Project path must be a directory.'
    );
  }

  return resolved;
}

function getProject(userId, projectId) {
  return getDatabase().prepare(`
    SELECT *
    FROM projects
    WHERE id = ? AND user_id = ?
  `).get(projectId, userId) || null;
}

function createProject(userId, options) {
  const db = getDatabase();

  const rootPath = normalizeRoot(options.rootPath);

  const name = String(
    options.name || path.basename(rootPath) || rootPath
  ).trim();

  if (!name || name.length > 120) {
    throw new Error('Invalid project name.');
  }

  return db.transaction(() => {
    const existing = db.prepare(`
      SELECT *
      FROM projects
      WHERE user_id = ? AND root_path = ?
    `).get(userId, rootPath);

    if (existing) {
      return existing;
    }

    const id = randomUUID();
    const now = Date.now();

    db.prepare(`
      INSERT INTO projects (
        id,
        user_id,
        name,
        root_path,
        description,
        created_at,
        updated_at,
        last_opened_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      name,
      rootPath,
      String(options.description || '').slice(0, 2000),
      now,
      now,
      now
    );

    return getProject(userId, id);
  }).immediate();
}

function listProjects(userId) {
  return getDatabase().prepare(`
    SELECT *
    FROM projects
    WHERE user_id = ?
    ORDER BY last_opened_at DESC, name ASC
  `).all(userId);
}

function renameProject(userId, projectId, name) {
  const cleanName = String(name || '').trim();

  if (!cleanName || cleanName.length > 120) {
    throw new Error('Invalid project name.');
  }

  const result = getDatabase().prepare(`
    UPDATE projects
    SET name = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    cleanName,
    Date.now(),
    projectId,
    userId
  );

  if (!result.changes) {
    throw new Error('Project not found.');
  }

  return getProject(userId, projectId);
}

function openProject(userId, projectId) {
  const project = getProject(userId, projectId);

  if (!project) {
    throw new Error('Project not found.');
  }

  normalizeRoot(project.root_path);

  getDatabase().prepare(`
    UPDATE projects
    SET last_opened_at = ?
    WHERE id = ? AND user_id = ?
  `).run(Date.now(), projectId, userId);

  return getProject(userId, projectId);
}

function removeProject(userId, projectId) {
  const db = getDatabase();

  return db.transaction(() => {
    const running = db.prepare(`
      SELECT COUNT(*) AS count
      FROM terminal_sessions
      WHERE project_id = ?
        AND user_id = ?
        AND status = 'running'
    `).get(projectId, userId);

    if (running.count > 0) {
      throw new Error(
        'Close active project terminals first.'
      );
    }

    const result = db.prepare(`
      DELETE FROM projects
      WHERE id = ? AND user_id = ?
    `).run(projectId, userId);

    return result.changes > 0;
  }).immediate();
}

module.exports = {
  createProject,
  getProject,
  listProjects,
  renameProject,
  openProject,
  removeProject
};