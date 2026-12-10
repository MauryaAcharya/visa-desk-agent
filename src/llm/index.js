// LLM providers behind one interface: complete({ system, prompt, meta }) -> string (JSON text).
// A chain tries the primary provider, then the fallback, so a free-tier 429 doesn't drop a reply.
import { GeminiProvider } from "./gemini.js";
import { MockProvider } from "./mock.js";
import { OpenAICompatProvider } from "./openai.js";

export function makeProvider(name, cfg, kb) {
  switch (name) {
    case "gemini":
      if (!cfg.gemini.apiKey) throw new Error("GEMINI_API_KEY is not set");
      return new GeminiProvider({ ...cfg.gemini, timeoutMs: cfg.timeoutMs });
    case "openai":
      if (!cfg.openai.apiKey) throw new Error("OPENAI_API_KEY is not set");
      return new OpenAICompatProvider({ ...cfg.openai, timeoutMs: cfg.timeoutMs });
    case "mock":
      return new MockProvider({ kb });
    default:
      throw new Error(`Unknown LLM provider: ${name}`);
  }
}

export class ChainProvider {
  constructor(providers, log = () => {}, { deadlineMs = 45000 } = {}) {
    this.providers = providers;
    this.log = log;
    this.deadlineMs = deadlineMs; // hard cap per provider, even if its own timeout fails
    this.name = providers.map((p) => p.name).join(" -> ");
    this.exhaustedUntil = new Map(); // provider name -> time its daily quota resets
  }
  async complete(req) {
    let lastErr;
    for (const p of this.providers) {
      if ((this.exhaustedUntil.get(p.name) || 0) > Date.now()) continue;
      try {
        let timer;
        const stall = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`no answer in ${Math.round(this.deadlineMs / 1000)}s`)), this.deadlineMs);
          timer.unref?.();
        });
        const out = await Promise.race([p.complete(req), stall]).finally(() => clearTimeout(timer));
        return { text: out, provider: p.name };
      } catch (err) {
        lastErr = err;
        this.log(`[llm] ${p.name} failed: ${err.message}`);
        // Daily quota gone: skip this model until the API's retry time instead of hitting it every message.
        const retry = err.status === 429 && /PerDay/.test(err.message) ? Number(err.message.match(/retry after (\d+)s/)?.[1] || 3600) : 0;
        if (retry) this.exhaustedUntil.set(p.name, Date.now() + retry * 1000);
      }
    }
    throw lastErr || new Error("No LLM provider available (all daily quotas used)");
  }
}

export function makeLlm(cfg, kb, log) {
  const names = [...new Set([cfg.provider, cfg.fallback].filter(Boolean))];
  const providers = [];
  for (const n of names) {
    try {
      providers.push(makeProvider(n, cfg, kb));
      // Each Gemini model has its own free daily quota: add the fallback models right after.
      if (n === "gemini") {
        for (const model of cfg.gemini.fallbackModels || []) {
          if (model !== cfg.gemini.model) providers.push(new GeminiProvider({ ...cfg.gemini, model, timeoutMs: cfg.timeoutMs }));
        }
      }
    } catch (err) {
      log?.(`[llm] skipping ${n}: ${err.message}`);
    }
  }
  if (!providers.length) providers.push(new MockProvider({ kb }));
  return new ChainProvider(providers, log, { deadlineMs: (cfg.timeoutMs || 40000) + 5000 });
}

// Models sometimes wrap JSON in fences or add prose. Pull out the first JSON object.
export function parseJsonLoose(text) {
  if (!text) throw new Error("empty LLM response");
  const cleaned = String(text).replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error(`LLM did not return JSON: ${cleaned.slice(0, 120)}`);
  }
}
