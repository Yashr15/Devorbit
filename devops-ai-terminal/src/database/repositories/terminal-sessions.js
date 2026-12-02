
'use strict';

const { getDatabase } = require('../database');

const SESSION_COLUMNS = `
  id,
  user_id,
  project_id,
  title,
  shell,
  cwd,
  status,
  created_at,
  closed_at
`;

function getSession(userId, sessionId) {
  return getDatabase().prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM terminal_sessions
    WHERE user_id = ?
      AND id = ?
  `).get(userId, sessionId) || null;
}

function createSession(userId, session) {
  const db = getDatabase();

  if (
    !session ||
    typeof session.id !== 'string' ||
    !session.id ||
    typeof session.name !== 'string' ||
    !session.name.trim() ||
    session.name.trim().length > 80
  ) {
    throw new Error(
      'Invalid terminal session metadata.'
    );
  }

  db.prepare(`
    INSERT INTO terminal_sessions (
      id,
      user_id,
      project_id,
      title,
      shell,
      cwd,
      status,
      created_at,
      closed_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, 'running', ?, NULL
    )
  `).run(
    session.id,
    userId,
    session.projectId ?? null,
    session.name.trim(),
    session.shell ?? null,
    session.cwd ?? null,
    session.createdAt ?? Date.now()
  );

  return getSession(userId, session.id);
}

function listSessions(userId, options = {}) {
  const conditions = ['user_id = ?'];
  const values = [userId];

  if (options.projectId === null) {
    conditions.push('project_id IS NULL');
  } else if (options.projectId !== undefined) {
    conditions.push('project_id = ?');
    values.push(options.projectId);
  }

  if (options.status !== undefined) {
    validateStatus(options.status);

    conditions.push('status = ?');
    values.push(options.status);
  }

  return getDatabase().prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM terminal_sessions
    WHERE ${conditions.join(' AND ')}
    ORDER BY created_at DESC, id ASC
  `).all(...values);
}

function renameSession(userId, sessionId, title) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim().length > 80 ||
    /[\x00-\x1f\x7f]/.test(title)
  ) {
    throw new Error(
      'Terminal name must contain 1–80 valid characters.'
    );
  }

  const result = getDatabase().prepare(`
    UPDATE terminal_sessions
    SET title = ?
    WHERE user_id = ?
      AND id = ?
  `).run(
    title.trim(),
    userId,
    sessionId
  );

  if (!result.changes) {
    return null;
  }

  return getSession(userId, sessionId);
}

function updateWorkingDirectory(
  userId,
  sessionId,
  cwd
) {
  if (
    typeof cwd !== 'string' ||
    !cwd.trim() ||
    cwd.length > 4096 ||
    /[\x00-\x1f\x7f]/.test(cwd)
  ) {
    throw new Error(
      'Invalid terminal working directory.'
    );
  }

  const result = getDatabase().prepare(`
    UPDATE terminal_sessions
    SET cwd = ?
    WHERE user_id = ?
      AND id = ?
      AND status = 'running'
  `).run(cwd, userId, sessionId);

  return result.changes > 0;
}

function validateStatus(status) {
  if (
    !['running', 'closed', 'interrupted']
      .includes(status)
  ) {
    throw new Error(
      'Invalid terminal session status.'
    );
  }
}

function closeSession(
  userId,
  sessionId,
  status = 'closed'
) {
  if (
    status !== 'closed' &&
    status !== 'interrupted'
  ) {
    throw new Error(
      'Invalid terminal closure status.'
    );
  }

  getDatabase().prepare(`
    UPDATE terminal_sessions
    SET status = ?,
        closed_at = ?
    WHERE user_id = ?
      AND id = ?
      AND status = 'running'
  `).run(
    status,
    Date.now(),
    userId,
    sessionId
  );

  return getSession(userId, sessionId);
}

function recoverInterruptedSessions(userId) {
  const result = getDatabase().prepare(`
    UPDATE terminal_sessions
    SET status = 'interrupted',
        closed_at = ?
    WHERE user_id = ?
      AND status = 'running'
  `).run(Date.now(), userId);

  return result.changes;
}

function countRunningSessions(userId, projectId) {
  const db = getDatabase();

  if (projectId === undefined) {
    return db.prepare(`
      SELECT COUNT(*) AS count
      FROM terminal_sessions
      WHERE user_id = ?
        AND status = 'running'
    `).get(userId).count;
  }

  if (projectId === null) {
    return db.prepare(`
      SELECT COUNT(*) AS count
      FROM terminal_sessions
      WHERE user_id = ?
        AND project_id IS NULL
        AND status = 'running'
    `).get(userId).count;
  }

  return db.prepare(`
    SELECT COUNT(*) AS count
    FROM terminal_sessions
    WHERE user_id = ?
      AND project_id = ?
      AND status = 'running'
  `).get(userId, projectId).count;
}

module.exports = {
  getSession,
  createSession,
  listSessions,
  renameSession,
  updateWorkingDirectory,
  closeSession,
  recoverInterruptedSessions,
  countRunningSessions
};
