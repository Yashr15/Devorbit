module.exports = {
  version: 2,

  up(db) {
    db.exec(`
      CREATE TABLE ai_providers (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,

        name TEXT NOT NULL,

        provider_type TEXT NOT NULL
          CHECK(provider_type IN (
            'openai',
            'gemini',
            'anthropic',
            'ollama',
            'custom'
          )),

        base_url TEXT NOT NULL,
        model TEXT NOT NULL,

        encrypted_api_key BLOB,

        enabled INTEGER NOT NULL DEFAULT 1
          CHECK(enabled IN (0, 1)),

        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,

        FOREIGN KEY(user_id)
          REFERENCES users(id)
          ON DELETE CASCADE
      );

      CREATE INDEX idx_ai_providers_user
        ON ai_providers(user_id);
    `);
  }
};