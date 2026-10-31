class AnthropicProvider {
  constructor({ baseUrl, apiKey, model, timeoutMs }) {
    this.name = 'anthropic';
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs || 30000;
  }

  async complete({ system, user }) {
    const res = await fetch(this.baseUrl + '/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 800,
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      throw new Error('anthropic returned HTTP ' + res.status + ': ' + body);
    }
    const data = await res.json();
    const block = Array.isArray(data && data.content) ? data.content.find((b) => b && b.type === 'text') : null;
    if (!block || typeof block.text !== 'string' || !block.text.trim()) throw new Error('anthropic returned no text.');
    return block.text;
  }
}

module.exports = { AnthropicProvider };
