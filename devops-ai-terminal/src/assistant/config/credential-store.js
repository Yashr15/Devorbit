
'use strict';

const { safeStorage } = require('electron');

async function ensureEncryptionAvailable() {
  if (
    !safeStorage ||
    typeof safeStorage.isAsyncEncryptionAvailable !== 'function' ||
    typeof safeStorage.encryptStringAsync !== 'function' ||
    typeof safeStorage.decryptStringAsync !== 'function'
  ) {
    throw new Error(
      'Secure credential storage is unavailable in this runtime.'
    );
  }

  const available =
    await safeStorage.isAsyncEncryptionAvailable();

  if (!available) {
    throw new Error(
      'Secure credential storage is unavailable.'
    );
  }

  if (
    process.platform === 'linux' &&
    typeof safeStorage.getSelectedStorageBackend === 'function' &&
    safeStorage.getSelectedStorageBackend() === 'basic_text'
  ) {
    throw new Error(
      'A secure system credential store is required.'
    );
  }
}

function validateApiKey(apiKey) {
  if (typeof apiKey !== 'string') {
    throw new Error('Invalid API key.');
  }

  const key = apiKey.trim();

  if (
    !key ||
    key.length > 8192 ||
    /[\x00-\x1f\x7f]/.test(key)
  ) {
    throw new Error('Invalid API key format.');
  }

  return key;
}

async function encryptApiKey(apiKey) {
  const key = validateApiKey(apiKey);

  await ensureEncryptionAvailable();

  try {
    const encrypted =
      await safeStorage.encryptStringAsync(key);

    return Buffer.from(encrypted);
  } catch {
    throw new Error(
      'Unable to securely encrypt the API key.'
    );
  }
}

async function decryptApiKey(encryptedKey) {
  if (encryptedKey == null) {
    return '';
  }

  if (
    !Buffer.isBuffer(encryptedKey) &&
    !(encryptedKey instanceof Uint8Array)
  ) {
    throw new Error(
      'Invalid encrypted credential format.'
    );
  }

  if (encryptedKey.length === 0) {
    throw new Error(
      'Stored credential is empty.'
    );
  }

  await ensureEncryptionAvailable();

  try {
    return await safeStorage.decryptStringAsync(
      Buffer.from(encryptedKey)
    );
  } catch {
    throw new Error(
      'Unable to decrypt the stored API key. ' +
      'Check system credential storage or re-enter the key.'
    );
  }
}

module.exports = {
  ensureEncryptionAvailable,
  encryptApiKey,
  decryptApiKey
};
