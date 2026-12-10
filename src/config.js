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
    let val = line.slice(eq + 1).trim();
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
      timeoutMs: num(env.LLM_TIMEOUT_MS, 45000),
    },
    // Wait this long after the last message in a group before answering, so a burst
    // of messages ("hi" / "one doubt" / "insurance mandatory?") gets one reply.
    batchWindowMs: num(env.BATCH_WINDOW_MS, 45000),
    // If a human expert posted in the group within this window, the bot stays out unless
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
