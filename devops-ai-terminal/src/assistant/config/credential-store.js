const { safeStorage } = require('electron');

function ensureEncryptionAvailable() {
  if (!safeStorage.isEncryptionAvailable()) {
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

function encryptApiKey(apiKey) {
  if (typeof apiKey !== 'string') {
    throw new Error('Invalid API key.');
  }

  const key = apiKey.trim();

  if (!key || key.length > 8192) {
    throw new Error('Invalid API key length.');
  }

  ensureEncryptionAvailable();

  return safeStorage.encryptString(key);
}

function decryptApiKey(encryptedKey) {
  if (!encryptedKey) {
    return '';
  }

  ensureEncryptionAvailable();

  return safeStorage.decryptString(
    Buffer.from(encryptedKey)
  );
}

module.exports = {
  encryptApiKey,
  decryptApiKey
};