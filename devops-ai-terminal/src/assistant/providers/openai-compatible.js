class OpenAICompatibleProvider {
  constructor({
    name,
    baseUrl,
    apiKey,
    model,
    timeoutMs
  }) {
    this.name = name;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs || 30000;
  }

  async complete({ system, user }) {
    const headers = {
      'Content-Type': 'application/json'
    };

    if (this.apiKey) {
      headers.Authorization =
        'Bearer ' + this.apiKey;
    }

    const res = await fetch(
      this.baseUrl + '/chat/completions',
      {
        method: 'POST',
        headers,

        redirect: 'error',

        body: JSON.stringify({
          model: this.model,

          messages: [
            {
              role: 'system',
              content: system
            },
            {
              role: 'user',
              content: user
            }
          ]
        }),

        signal: AbortSignal.timeout(
          this.timeoutMs
        )
      }
    );

    if (!res.ok) {
      const messages = {
        400: 'Invalid request or model configuration.',
        401: 'Invalid or expired API key.',
        403: 'Access denied by the provider.',
        404: 'Model or endpoint not found.',
        429: 'Rate limit or API quota exceeded.'
      };

      const message =
        messages[res.status] ||
        'The provider could not complete the request.';

      throw new Error(
        `${this.name} returned HTTP ${res.status}. ${message}`
      );
    }

    const data = await res.json();

    const text =
      data?.choices?.[0]?.message?.content;

    if (
      typeof text !== 'string' ||
      !text.trim()
    ) {
      throw new Error(
        this.name + ' returned no text.'
      );
    }

    return {
      text: text.trim(),

      usage: {
        inputTokens:
          data.usage?.prompt_tokens ?? null,

        outputTokens:
          data.usage?.completion_tokens ?? null,

        totalTokens:
          data.usage?.total_tokens ?? null
      }
    };
  }
}

module.exports = { OpenAICompatibleProvider };