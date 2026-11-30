const { randomUUID } = require('node:crypto');
const { getDatabase } = require('../database');

const PUBLIC_FIELDS = `
  id,
  name,
  provider_type,
  base_url,
  model,
  enabled,
  created_at,
  updated_at,
  CASE
    WHEN encrypted_api_key IS NOT NULL THEN 1
    ELSE 0
  END AS has_api_key
`;

function listProviders(userId) {
  return getDatabase().prepare(`
    SELECT ${PUBLIC_FIELDS}
    FROM ai_providers
    WHERE user_id = ?
    ORDER BY created_at ASC
  `).all(userId);
}

function getProvider(userId, providerId) {
  return getDatabase().prepare(`
    SELECT ${PUBLIC_FIELDS}
    FROM ai_providers
    WHERE id = ? AND user_id = ?
  `).get(providerId, userId) || null;
}

function getProviderWithCredential(userId, providerId) {
  return getDatabase().prepare(`
    SELECT *
    FROM ai_providers
    WHERE id = ? AND user_id = ?
  `).get(providerId, userId) || null;
}

function createProvider(userId, config) {
  const id = randomUUID();
  const now = Date.now();

  getDatabase().prepare(`
    INSERT INTO ai_providers (
      id,
      user_id,
      name,
      provider_type,
      base_url,
      model,
      encrypted_api_key,
      enabled,
      created_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    userId,
    config.name,
    config.providerType,
    config.baseUrl,
    config.model,
    config.encryptedApiKey || null,
    1,
    now,
    now
  );

  return getProvider(userId, id);
}

function updateProvider(userId, providerId, config) {
  const existing = getProviderWithCredential(
    userId,
    providerId
  );

  if (!existing) {
    throw new Error('AI provider not found.');
  }

  const encryptedKey =
    config.encryptedApiKey === undefined
      ? existing.encrypted_api_key
      : config.encryptedApiKey;

  getDatabase().prepare(`
    UPDATE ai_providers
    SET
      name = ?,
      base_url = ?,
      model = ?,
      encrypted_api_key = ?,
      updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    config.name,
    config.baseUrl,
    config.model,
    encryptedKey,
    Date.now(),
    providerId,
    userId
  );

  return getProvider(userId, providerId);
}

function setProviderEnabled(userId, providerId, enabled) {
  const result = getDatabase().prepare(`
    UPDATE ai_providers
    SET enabled = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    enabled ? 1 : 0,
    Date.now(),
    providerId,
    userId
  );

  if (!result.changes) {
    throw new Error('AI provider not found.');
  }

  return getProvider(userId, providerId);
}

function removeProvider(userId, providerId) {
  const result = getDatabase().prepare(`
    DELETE FROM ai_providers
    WHERE id = ? AND user_id = ?
  `).run(providerId, userId);

  return result.changes > 0;
}

module.exports = {
  listProviders,
  getProvider,
  getProviderWithCredential,
  createProvider,
  updateProvider,
  setProviderEnabled,
  removeProvider
};