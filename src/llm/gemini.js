// Google Gemini via the REST generateContent endpoint (free tier works with an AI Studio key).
// The key goes in the x-goog-api-key header, never in the URL.
export class GeminiProvider {
  constructor({ apiKey, model, timeoutMs = 20000 }) {
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.name = `gemini:${model}`;
    this.jsonMode = true;
  }

  // "Model is experiencing high demand" (503) is usually brief: retry once, quickly. If it is
  // still busy, the chain moves on to the next model rather than keep the customer waiting.
  async complete(req) {
    const waits = [1000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(req);
      } catch (err) {
        if (err.status !== 503 || attempt >= waits.length) throw err;
        await new Promise((r) => setTimeout(r, waits[attempt]));
      }
    }
  }

  async once({ system, prompt }) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1024, ...(this.jsonMode ? { responseMimeType: "application/json" } : {}) },
    };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (res.status === 400 && this.jsonMode) {
      // Some models reject JSON mode; retry once without it (the prompt still asks for JSON).
      const detail = await res.text();
      if (/responseMimeType|response_mime_type|mime/i.test(detail)) {
        this.jsonMode = false;
        return this.once({ system, prompt });
      }
      throw new Error(`Gemini 400: ${detail.slice(0, 200)}`);
    }
    if (!res.ok) {
      const detail = await res.text();
      let info = detail.slice(0, 200);
      try {
        const details = JSON.parse(detail)?.error?.details || [];
        const quota = details.flatMap((d) => d.violations || []).map((v) => `${v.quotaId}${v.quotaValue ? `=${v.quotaValue}` : ""}`);
        const retry = details.find((d) => d.retryDelay)?.retryDelay;
        if (quota.length || retry) info = `quota ${quota.join(", ") || "?"}${retry ? `, retry after ${retry}` : ""}`;
      } catch {}
      const err = new Error(`Gemini ${res.status}: ${info}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    this.lastUsage = data?.usageMetadata;
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    if (!text) throw new Error(`Gemini returned no text (finishReason=${data?.candidates?.[0]?.finishReason || "?"})`);
    return text;
  }
}
