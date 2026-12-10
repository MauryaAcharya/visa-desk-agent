// Any OpenAI-compatible chat API: Groq (free tier), OpenRouter free models, or a local Ollama.
export class OpenAICompatProvider {
  constructor({ apiKey, baseUrl, model, timeoutMs = 20000 }) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.name = `openai-compat:${model}`;
    this.jsonMode = true;
  }

  async complete({ system, prompt }) {
    const body = {
      model: this.model,
      temperature: 0.3,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      ...(this.jsonMode ? { response_format: { type: "json_object" } } : {}),
    };
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (res.status === 400 && this.jsonMode) {
      const detail = await res.text();
      if (/response_format|json/i.test(detail)) {
        this.jsonMode = false;
        return this.complete({ system, prompt });
      }
      throw new Error(`LLM 400: ${detail.slice(0, 200)}`);
    }
    if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || "";
    if (!text) throw new Error("LLM returned no text");
    return text;
  }
}
