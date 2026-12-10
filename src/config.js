// Loads .env (no dependency) and exposes typed settings.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export function loadEnv(file = join(ROOT, ".env")) {
  if (!existsSync(file)) return;
  // If a key appears twice in .env, the LAST line wins (people append new values at the bottom).
  // Real environment variables still beat the file.
  const fromFile = {};
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    // Allow inline comments: "BATCH_WINDOW_MS=8000   # comment" (needs a space before the #).
    let val = line.slice(eq + 1).replace(/\s+#.*$/, "").trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fromFile[key] = val;
  }
  for (const [key, val] of Object.entries(fromFile)) {
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnv();

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));

export function getConfig(overrides = {}) {
  const env = process.env;
  return {
    botName: env.BOT_NAME || "Visa Desk",
    llm: {
      // "gemini" | "openai" (any OpenAI-compatible API: Groq, OpenRouter, Ollama) | "mock"
      provider: env.LLM_PROVIDER || (env.GEMINI_API_KEY ? "gemini" : "mock"),
      fallback: env.LLM_FALLBACK || (env.OPENAI_API_KEY ? "openai" : "mock"),
      gemini: {
        apiKey: env.GEMINI_API_KEY || "",
        // Free tier quotas are per model per day (gemini-3.6-flash: 20 requests/day on the free tier,
        // as returned by the API on 9 Dec 2026), so the chain rolls over to the next model on a 429.
        model: env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        fallbackModels: (env.GEMINI_FALLBACK_MODELS ?? "gemini-3.8-flash,gemini-3.6-flash").split(",").map((s) => s.trim()).filter(Boolean),
      },
      openai: {
        apiKey: env.OPENAI_API_KEY || "",
        baseUrl: env.OPENAI_BASE_URL || "https://api.groq.com/openai/v1",
        model: env.OPENAI_MODEL || "openai/gpt-oss-20b",
      },
      // A typical call takes about 1 s. A stuck call moves to the next model after this.
      timeoutMs: num(env.LLM_TIMEOUT_MS, 20000),
    },
    // Adaptive batching: after each message the bot waits for a quiet gap before answering,
    // so "hi" / "one doubt" / "insurance mandatory?" gets one reply. The gap depends on how
    // finished the last message looks (see batchGapFor in policy.js):
    batchQuickMs: num(env.BATCH_QUICK_MS, 4000), //   a complete question, a document or an "ok"
    batchWindowMs: num(env.BATCH_WINDOW_MS, 8000), // anything else
    batchSlowMs: num(env.BATCH_SLOW_MS, 15000), //    "hi", "one doubt", a line ending in "and" or ","
    batchMaxMs: num(env.BATCH_MAX_MS, 25000), //      never hold a burst longer than this
    // How long to show "typing…" before a reply, in total. Time spent thinking counts towards it.
    typingMaxMs: num(env.TYPING_MAX_MS, 2500),
    // If an human expert posted in the group within this window, the bot stays out unless
    // it is mentioned or something must be escalated.
    staffCooldownMs: num(env.STAFF_COOLDOWN_MS, 5 * 60 * 1000),
    // Don't re-escalate the same group more often than this.
    reEscalateMs: num(env.RE_ESCALATE_MS, 30 * 60 * 1000),
    historyTurns: num(env.HISTORY_TURNS, 30),
    dataDir: env.DATA_DIR || join(ROOT, "data"),
    groupsFile: env.GROUPS_FILE || join(ROOT, "config", "groups.json"),
    ...overrides,
  };
}
