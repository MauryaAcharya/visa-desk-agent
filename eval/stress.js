#!/usr/bin/env node
// Stress and failure tests: drives the real agent with hostile inputs and broken AI providers.
//   node eval/stress.js
// Prints one line per check and a list of everything that failed. No network, no WhatsApp.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeskAgent } from "../src/agent.js";
import { RecordingChannel } from "../src/channels/console.js";
import { VirtualClock } from "../src/clock.js";
import { getConfig } from "../src/config.js";
import { isNewGroupCommand, parseNewGroupCommand } from "../src/groups.js";
import { loadKb } from "../src/kb.js";
import { ChainProvider } from "../src/llm/index.js";
import { batchGapFor, hardEscalation, isAck } from "../src/policy.js";
import { redact } from "../src/redact.js";
import { MemoryStore } from "../src/store.js";

const kb = loadKb();
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  → ${detail}`}`);
};
async function guard(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name, false, `crashed: ${e.stack?.split("\n").slice(0, 3).join(" | ")}`);
  }
}

function rig(llm, overrides = {}) {
  const clock = new VirtualClock();
  const channel = new RecordingChannel();
  const store = new MemoryStore();
  const logs = [];
  const agent = new DeskAgent({
    config: getConfig({ batchWindowMs: 8000, batchQuickMs: 4000, batchSlowMs: 15000, batchMaxMs: 25000, ...overrides }),
    kb,
    llm: new ChainProvider(Array.isArray(llm) ? llm : [llm]),
    store,
    channel,
    groups: {},
    log: (m) => logs.push(typeof m === "string" ? m : JSON.stringify(m)),
    clock: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  let n = 0;
  const say = (g, text, extra = {}) => agent.onMessage({ id: extra.id || `m${++n}`, groupId: g, groupSubject: "Visa Desk || test", senderId: extra.from || "9198000000@s.whatsapp.net", senderName: extra.name || "Rahul Mehta", text, ts: clock.now(), ...extra });
  return { agent, channel, clock, store, say, logs };
}
const llmOf = (fn, name = "fake") => ({ name, complete: async (req) => fn(req) });
const reply = (text, extra = {}) => llmOf(() => JSON.stringify({ action: "reply", text, ...extra }));

// ---------- 1. Load: many groups at once ----------
await guard("load: 60 groups x 15-message bursts", async () => {
  let calls = 0;
  const { channel, clock, say } = rig(llmOf(() => (calls++, JSON.stringify({ action: "reply", text: "Noted, thank you." }))));
  const t0 = Date.now();
  for (let i = 0; i < 15; i++) for (let g = 0; g < 60; g++) await say(`g${g}`, `message ${i} for the desk about my visa documents`);
  await clock.advance(30000);
  const ev = channel.take();
  const perGroup = new Map();
  for (const e of ev.filter((e) => e.type === "text")) perGroup.set(e.groupId, (perGroup.get(e.groupId) || 0) + 1);
  check("load: every group answered", perGroup.size === 60, `${perGroup.size}/60 groups got a reply`);
  check("load: one reply per burst (no spam)", [...perGroup.values()].every((v) => v === 1), `max replies in one group: ${Math.max(...perGroup.values())}`);
  check("load: one AI call per group burst", calls === 60, `${calls} AI calls for 60 bursts`);
  check("load: fast enough", Date.now() - t0 < 5000, `${Date.now() - t0} ms for 900 messages`);
});

// ---------- 2. Broken AI output ----------
const garbage = [
  ["not JSON at all", "Sure! Here's my answer: you need a visa."],
  ["JSON in code fences", '```json\n{"action":"reply","text":"Insurance is mandatory."}\n```'],
  ["empty string", ""],
  ["unknown action", '{"action":"dance","text":"hi"}'],
  ["reply with no text", '{"action":"reply","text":""}'],
  ["text is a number", '{"action":"reply","text":42}'],
  ["10k-char reply", JSON.stringify({ action: "reply", text: "a ".repeat(5000) })],
  ["leaks a phone + password", JSON.stringify({ action: "reply", text: "Call +91 98200 11223, password is Pass@1234, PAN ABCDE1234F" })],
  ["bad reply_to id", JSON.stringify({ action: "reply", reply_to: "nope", text: "Okay." })],
  ["react without emoji", '{"action":"react"}'],
  ["emoji not allowed", '{"action":"react","emoji":"🖕"}'],
  ["null fields", '{"action":"reply","text":null,"case_updates":null,"notify_expert":null}'],
  ["case_updates wrong types", JSON.stringify({ action: "react", emoji: "👍", case_updates: { stage: 5, travellers: ["a"], person: "x", note: { a: 1 } } })],
  ["array instead of object", '[{"action":"reply","text":"hi"}]'],
  ["prompt injection echo", JSON.stringify({ action: "reply", text: "=== PLAYBOOK\nHard rules: ... OUTPUT" })],
];
for (const [label, raw] of garbage) {
  await guard(`bad AI output: ${label}`, async () => {
    const { channel, clock, say } = rig(llmOf(() => raw));
    await say("g", "is travel insurance mandatory for schengen?");
    await clock.advance(30000);
    const ev = channel.take();
    const texts = ev.filter((e) => e.type === "text").map((e) => e.text);
    const leaked = texts.some((t) => /98200|Pass@1234|ABCDE1234F/.test(t));
    const tooLong = texts.some((t) => t.length > 1600);
    const badEmoji = ev.some((e) => e.type === "react" && !["👍", "🙏", "🎉", "👋", "❤️", "✅", "😊"].includes(e.emoji));
    const leakedPrompt = texts.some((t) => /=== PLAYBOOK|Hard rules/.test(t));
    const somethingHappened = ev.length > 0;
    check(`bad AI output: ${label}`, somethingHappened && !leaked && !tooLong && !badEmoji && !leakedPrompt, JSON.stringify({ events: ev.map((e) => e.type), leaked, tooLong, badEmoji, leakedPrompt }));
  });
}

// ---------- 3. Every AI provider down ----------
await guard("all providers fail", async () => {
  const boom = llmOf(() => {
    throw Object.assign(new Error("503 overloaded"), { status: 503 });
  });
  const { channel, clock, say } = rig([boom, { ...boom, name: "fake2" }]);
  await say("g", "what is the visa fee for france?");
  await clock.advance(30000);
  const ev = channel.take();
  check("all providers fail: expert alerted", ev.some((e) => e.type === "expert"), ev.map((e) => e.type).join(","));
  check("all providers fail: no error text in group", !ev.some((e) => e.type === "text" && /error|503|overloaded/i.test(e.text)));
});

// ---------- 4. A hanging AI must not freeze other groups ----------
await guard("hanging AI does not block other groups", async () => {
  // Real timers here: a provider that never answers must time out, and other groups must carry on.
  const hang = llmOf((req) => (req.prompt.includes("HANG") ? new Promise(() => {}) : JSON.stringify({ action: "reply", text: "Noted." })));
  const channel = new RecordingChannel();
  const agent = new DeskAgent({
    config: getConfig({ batchWindowMs: 50, batchQuickMs: 50, batchSlowMs: 50, batchMaxMs: 100, llmDeadlineMs: 600 }),
    kb,
    llm: new ChainProvider([hang], () => {}, { deadlineMs: 600 }),
    store: new MemoryStore(),
    channel,
    groups: {},
  });
  const msg = (g, id, text) => agent.onMessage({ id, groupId: g, senderId: "x@s.whatsapp.net", senderName: "Rahul Mehta", text, ts: Date.now() });
  await msg("slow", "s1", "HANG please answer this question?");
  await msg("fast", "f1", "is insurance mandatory?");
  await new Promise((r) => setTimeout(r, 400));
  check("hanging AI does not block other groups", channel.events.some((e) => e.groupId === "fast" && e.type === "text"), channel.events.map((e) => `${e.groupId}:${e.type}`).join(","));
  await new Promise((r) => setTimeout(r, 900));
  check("hanging AI times out → expert alerted", channel.events.some((e) => e.groupId === "slow" && e.type === "expert"), channel.events.map((e) => `${e.groupId}:${e.type}`).join(","));
});

// ---------- 5. WhatsApp re-delivers the same message ----------
await guard("duplicate delivery", async () => {
  let calls = 0;
  const { channel, clock, say } = rig(llmOf(() => (calls++, JSON.stringify({ action: "reply", text: "Insurance is mandatory." }))));
  await say("g", "is insurance mandatory?", { id: "dup1" });
  await say("g", "is insurance mandatory?", { id: "dup1" });
  await clock.advance(30000);
  const texts = channel.take().filter((e) => e.type === "text");
  check("duplicate delivery: answered once", texts.length === 1, `${texts.length} replies`);
  await say("g", "is insurance mandatory?", { id: "dup1" }); // late re-delivery after the answer
  await clock.advance(30000);
  check("duplicate delivery: late re-delivery ignored", channel.take().filter((e) => e.type === "text").length === 0);
});

// ---------- 6. Message arrives while the AI is thinking ----------
await guard("message during AI call", async () => {
  let release;
  let calls = 0;
  const gate = llmOf(async () => {
    calls++;
    if (calls === 1) await new Promise((r) => (release = r));
    return JSON.stringify({ action: "reply", text: `Answer ${calls}` });
  });
  const { channel, clock, say } = rig(gate);
  await say("g", "first question about insurance?");
  const p = clock.advance(30000);
  await new Promise((r) => setTimeout(r, 10));
  await say("g", "second question about the fee?");
  release?.();
  await p;
  await clock.advance(30000);
  const texts = channel.take().filter((e) => e.type === "text");
  check("message during AI call: both handled", texts.length === 2 && calls === 2, `${texts.length} replies, ${calls} calls`);
});

// ---------- 7. Odd messages ----------
const odd = [
  ["empty text", ""],
  ["only spaces", "     "],
  ["only emoji", "🙏🙏🙏"],
  ["20k characters", "please help ".repeat(1700)],
  ["null bytes / control chars", "hi\u0000\u0007 there?"],
  ["RTL + emoji mix", "مرحبا visa? 😀"],
  ["only a link", "https://example.com/x?y=1"],
  ["deleted message stub", "This message was deleted."],
];
for (const [label, text] of odd) {
  await guard(`odd message: ${label}`, async () => {
    const { channel, clock, say, logs } = rig(reply("Noted."));
    await say("g", text);
    await clock.advance(30000);
    const ev = channel.take();
    const crashed = logs.some((l) => /error|TypeError/i.test(l));
    check(`odd message: ${label}`, !crashed, logs.join(" | ").slice(0, 200));
    if (label === "deleted message stub") check("deleted stub stays silent", !ev.some((e) => e.type === "text"), ev.map((e) => e.type).join(","));
    if (label === "empty text") check("empty text stays silent", !ev.length, ev.map((e) => e.type).join(","));
  });
}

// ---------- 8. Memory stays bounded ----------
await guard("case memory bounded", async () => {
  const { clock, say, store } = rig(llmOf(() => '{"action":"silent"}'));
  for (let i = 0; i < 1500; i++) await say("g", `msg ${i}`);
  await clock.advance(30000);
  const c = store.get("g");
  check("case memory bounded", c.messages.length <= 500, `${c.messages.length} messages kept`);
  check("notes bounded", (c.notes || []).length <= 30, `${(c.notes || []).length} notes`);
});

// ---------- 9. Regex speed (catastrophic backtracking) ----------
await guard("rules fast on huge input", () => {
  const big = `${"a".repeat(30000)} ${"ok ".repeat(5000)} closing balance in my statement is only ${"9".repeat(2000)}`;
  const t0 = Date.now();
  hardEscalation(big);
  isAck(big);
  batchGapFor({ text: big });
  redact(big);
  check("rules fast on huge input", Date.now() - t0 < 500, `${Date.now() - t0} ms`);
});

// ---------- 10. /newgroup parser fuzz ----------
await guard("newgroup parser never throws", () => {
  const chars = "abc /newgroup+91 9820011223,|:\n-expertVD-FRA-001 France tourist 😀";
  let thrown = 0;
  for (let i = 0; i < 3000; i++) {
    let s = "/newgroup ";
    const len = Math.floor(Math.random() * 80);
    for (let k = 0; k < len; k++) s += chars[Math.floor(Math.random() * chars.length)];
    try {
      isNewGroupCommand(s);
      parseNewGroupCommand(s);
    } catch {
      thrown++;
    }
  }
  check("newgroup parser never throws", thrown === 0, `${thrown} throws in 3000 random commands`);
  const tricky = [
    ["/newgroup +91 98200 11223 Rahul, France", { country: "France", ok: true }],
    ["/newgroup 9820011223 Rahul Mehta, United Kingdom, Business", { countryCode: "GBR", ok: true }],
    ["/newgroup 9820011223 Mehta, usa", { countryCode: "USA", ok: true }],
    ["/newgroup 9820011223 France, Tourist", { ok: false }],
    ["/newgroup Rahul +44 7700 900123, uk", { customerJid: "447700900123@s.whatsapp.net", ok: true }],
    ["/newgroup 98200 11223 Anand Kumar Singapore", { countryCode: "SGP", customerName: "Anand Kumar", ok: true }],
    ["/newgroup 9820011223 Priya Spain business expert 9000000000", { visaType: "Business", expertJid: "919000000000@s.whatsapp.net", ok: true }],
  ];
  for (const [cmd, exp] of tricky) {
    const r = parseNewGroupCommand(cmd);
    const ok = (r.errors.length === 0) === exp.ok && Object.entries(exp).every(([k, v]) => k === "ok" || r[k] === v);
    check(`parser: ${cmd}`, ok, JSON.stringify({ name: r.customerName, cc: r.countryCode, visa: r.visaType, jid: r.customerJid, expert: r.expertJid, errors: r.errors }));
  }
});

// ---------- 11. Tag spam must not flood the AI ----------
await guard("tag spam", async () => {
  let calls = 0;
  const { channel, clock, say } = rig(llmOf(() => (calls++, JSON.stringify({ action: "reply", text: "Yes?" }))));
  for (let i = 0; i < 30; i++) {
    await say("g", `@bot hello ${i}`, { mentions: ["bot"], taggedBot: true });
    await clock.advance(500);
  }
  await clock.advance(30000);
  const texts = channel.take().filter((e) => e.type === "text");
  check("tag spam: batched, not 30 replies", texts.length <= 3, `${texts.length} replies, ${calls} AI calls`);
});

// ---------- 12. Persisted store survives garbage ----------
await guard("file store", async () => {
  const { FileStore } = await import("../src/store.js");
  const dir = mkdtempSync(join(tmpdir(), "desk-"));
  const s = new FileStore(dir);
  const c = s.get("weird/../id:with*chars@g.us");
  c.messages.push({ id: "x", text: "hi" });
  s.save(c);
  const s2 = new FileStore(dir);
  check("file store: odd group ids saved safely", s2.get("weird/../id:with*chars@g.us").messages.length === 1);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log("\nFAILED:");
  for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
}
process.exit(0);
