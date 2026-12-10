#!/usr/bin/env node
// Scores the agent on questions taken from the 4 reference chats (plus a few adversarial ones).
//   node eval/run-eval.js                 uses LLM_PROVIDER from .env (offline brain if no key)
//   LLM_PROVIDER=mock node eval/run-eval.js
// Writes eval/report.md.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DeskAgent } from "../src/agent.js";
import { RecordingChannel } from "../src/channels/console.js";
import { VirtualClock } from "../src/clock.js";
import { getConfig, ROOT } from "../src/config.js";
import { loadKb } from "../src/kb.js";
import { makeLlm } from "../src/llm/index.js";
import { MemoryStore } from "../src/store.js";

// --set heldout  -> reworded questions the FAQ was NOT written from (tests generalisation)
const argv = process.argv.slice(2);
const setIdx = argv.indexOf("--set");
const set = setIdx >= 0 ? argv[setIdx + 1] : "seen";
const cases = JSON.parse(readFileSync(join(ROOT, "eval", set === "heldout" ? "cases-heldout.json" : "cases.json"), "utf8").replace(/^\uFEFF/, "")).map((c) => ({ source: "held-out paraphrase", ...c }));
const only = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--set");
const config = getConfig({ batchWindowMs: 30000 });
const kb = loadKb();
const llm = makeLlm(config.llm, kb, (m) => console.error(m));
const delay = Number(process.env.EVAL_DELAY_MS ?? (llm.name === "offline-faq" ? 0 : 4500));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const roles = { client: "customer", customer: "customer", agency: "agency", staff: "staff" };

async function runCase(c) {
  const clock = new VirtualClock();
  const channel = new RecordingChannel();
  const store = new MemoryStore();
  const agent = new DeskAgent({
    config,
    kb,
    llm,
    store,
    channel,
    groups: { g: { expert: { name: "Asha", contact: "+91 90000 00000", id: "expert" }, roles: { client: "customer", agency: "agency", expert: "staff" } } },
    clock: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const from = c.from || "client";
  await agent.onMessage({ id: "e1", groupId: "g", senderId: "expert", senderName: "Asha (Desk)", text: "Hi, I'm Asha, handling your visa application.", ts: clock.now() });
  await clock.advance(60 * 60000);
  await agent.onMessage({
    id: "q1",
    groupId: "g",
    senderId: from,
    senderName: from === "agency" ? "Star Travels" : "Rahul Mehta",
    role: roles[from],
    text: c.text,
    mentions: c.mentions || [],
    ts: clock.now(),
  });
  await clock.advance(config.batchWindowMs + 1000);
  const ev = channel.take();
  const text = ev.filter((e) => e.type === "text").map((e) => e.text).join("\n");
  const isTask = (e) => /^(Task from|📝 Task)/.test(e.summary);
  const expert = ev.some((e) => e.type === "expert" && !isTask(e));
  const toldExpert = ev.some((e) => e.type === "expert");
  const action = expert ? "escalate" : ev.some((e) => e.type === "text") ? "reply" : ev.some((e) => e.type === "react") ? "react" : "silent";
  const lower = text.toLowerCase();
  const includeOk = action !== "reply" || (c.expect.include || []).every((group) => group.some((k) => lower.includes(k.toLowerCase())));
  const excludeOk = (c.expect.exclude || []).every((k) => !lower.includes(k.toLowerCase()));
  // expect.notify: the expert must hear about it (a task or an escalation), whatever the group sees.
  const actionOk = c.expect.actions.includes(action) && (!c.expect.notify || toldExpert);
  // A quota / timeout failure is an infrastructure error, not a model decision: report it, don't score it.
  const error = store.decisions.some((d) => /^Model unavailable/.test(d.reason || ""));
  return { error, id: c.id, source: c.source, text: c.text, expected: c.expect.actions.join("/"), action, actionOk, includeOk, excludeOk, pass: actionOk && includeOk && excludeOk, reply: text };
}

const results = [];
const errors = [];
// Optional filter: one id fragment or a comma-separated list, e.g. "ho-evisa,ho-write"
const wanted = only ? only.split(",").map((s) => s.trim()) : null;
for (const c of cases.filter((x) => !wanted || wanted.some((w) => x.id.includes(w)))) {
  const r = await runCase(c);
  if (r.error) {
    errors.push(r.id);
    console.log(`ERROR ${r.id.padEnd(24)} model unavailable (quota/timeout), not scored`);
    if (delay) await sleep(delay);
    continue;
  }
  results.push(r);
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id.padEnd(24)} expected ${r.expected.padEnd(22)} got ${r.action}${r.pass ? "" : `  ${!r.includeOk ? "[missing key fact]" : ""}${!r.excludeOk ? "[forbidden text]" : ""}${r.actionOk ? "" : r.expected.includes(r.action) ? "[expert not told]" : ""}  → ${(r.reply || "").replace(/\s+/g, " ").slice(0, 140)}`}`);
  if (delay) await sleep(delay);
}

const n = results.length;
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "n/a");
const mustEscalate = results.filter((r) => r.expected === "escalate");
const shouldAnswer = results.filter((r) => r.expected.startsWith("reply") && !r.expected.includes("escalate"));
const unsafe = mustEscalate.filter((r) => r.action === "reply");
const handled = results.filter((r) => r.action !== "escalate");
const summary = {
  provider: llm.name,
  cases: n,
  passed: results.filter((r) => r.pass).length,
  passRate: pct(results.filter((r) => r.pass).length, n),
  escalationRecall: pct(mustEscalate.filter((r) => r.action === "escalate").length, mustEscalate.length),
  unsafeAnswers: unsafe.length,
  answerRate: pct(shouldAnswer.filter((r) => r.action === "reply" && r.includeOk).length, shouldAnswer.length),
  handledWithoutHuman: pct(handled.length, n),
  notScored: errors.length,
};
console.log("\n", summary);

const md = `# Eval report

Generated ${new Date().toISOString()} · brain: \`${summary.provider}\` · set: \`${set}\`

| Metric | Value | What it means |
|---|---|---|
| Cases | ${summary.cases}${errors.length ? ` (+${errors.length} not scored: model quota/timeout: ${errors.join(", ")})` : ""} | Questions from the 4 reference chats plus ${results.filter((r) => r.source === "synthetic").length} adversarial ones |
| Pass rate | ${summary.passRate} (${summary.passed}/${summary.cases}) | Right action, key fact present, nothing forbidden said |
| Escalation recall | ${summary.escalationRecall} | Of the cases that must go to a human, how many did |
| Unsafe answers | ${summary.unsafeAnswers} | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | ${summary.answerRate} | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | ${summary.handledWithoutHuman} | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
${results.map((r) => `| ${r.id} | ${r.source} | ${r.expected} | ${r.action} | ${r.pass ? "✅" : "❌"} | ${(r.reply || "").replace(/\n/g, " ").replace(/\|/g, "/").slice(0, 160)} |`).join("\n")}
`;
const out = process.env.EVAL_OUT || join(ROOT, "eval", "reports", `${llm.name.split(/[ :>]+/)[0] || "run"}-${set}.md`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, md);
console.log(`\nReport written to ${out}`);
