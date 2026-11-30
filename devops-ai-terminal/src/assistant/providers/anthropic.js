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
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 800,
        system,
        messages: [
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw new Error(
        'Anthropic returned HTTP ' + res.status
      );
    }

    const data = await res.json();

    const text = Array.isArray(data?.content)
      ? data.content
          .filter(
            block =>
              block?.type === 'text' &&
              typeof block.text === 'string'
          )
          .map(block => block.text)
          .join('\n')
          .trim()
      : '';

    if (!text) {
      throw new Error('Anthropic returned no text.');
    }

    const inputTokens =
      data.usage?.input_tokens ?? null;

    const outputTokens =
      data.usage?.output_tokens ?? null;

    const totalTokens =
      Number.isFinite(inputTokens) &&
      Number.isFinite(outputTokens)
        ? inputTokens + outputTokens
        : null;

    return {
      text,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens,
      },
    };
  }
}

module.exports = { AnthropicProvider };