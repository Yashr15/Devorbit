
class OpenAICompatibleProvider {
  constructor({ name, baseUrl, apiKey, model, timeoutMs }) {
    this.name = name;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs || 30000;
  }

  async complete({ system, user }) {
    const headers = {
      'Content-Type': 'application/json',
    };

    if (this.apiKey) {
      headers.Authorization = 'Bearer ' + this.apiKey;
    }

    const res = await fetch(
      this.baseUrl + '/chat/completions',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      }
    );

    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);

      throw new Error(
        this.name + ' returned HTTP ' + res.status + ': ' + body
      );
    }

    const data = await res.json();

    const text =
      data?.choices?.[0]?.message?.content;

    if (typeof text !== 'string' || !text.trim()) {
      throw new Error(this.name + ' returned no text.');
    }

    return {
      text: text.trim(),
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? null,
        outputTokens: data.usage?.completion_tokens ?? null,
        totalTokens: data.usage?.total_tokens ?? null,
      },
    };
  }
}

module.exports = { OpenAICompatibleProvider };
