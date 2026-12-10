#!/usr/bin/env node
// Replays a real exported WhatsApp case chat through the bot, on the chat's own timeline,
// and writes a side-by-side report: what the bot would have done vs what the human expert did.
//
//   node eval/replay.js "<chat.txt>" --staff "Name One,Name Two" [--agency "Agency Person"] [--mode solo|copilot]
//
// solo    = the bot is the only the desk voice (staff messages hidden from it): "could it have run this case?"
// copilot = staff messages visible: shows the bot staying out of the way while humans are active.
// Reports go to eval/replays/ (git-ignored: they contain chat content).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createAgent } from "../src/app.js";
import { RecordingChannel } from "../src/channels/console.js";
import { VirtualClock } from "../src/clock.js";
import { ROOT } from "../src/config.js";
import { redact } from "../src/redact.js";
import { parseChat } from "./parse-chat.js";

const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith(".txt"));
const opt = (k, d = "") => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
if (!file) {
  console.error('usage: node eval/replay.js "<chat.txt>" --staff "A,B" [--agency "C"] [--mode solo|copilot]');
  process.exit(1);
}
const staff = opt("staff").split(",").map((s) => s.trim()).filter(Boolean);
const agency = opt("agency").split(",").map((s) => s.trim()).filter(Boolean);
const mode = opt("mode", "solo");
const delay = Number(process.env.EVAL_DELAY_MS ?? 0);

const msgs = parseChat(readFileSync(file, "utf8"));
const isStaff = (n) => staff.includes(n) || /\b(Desk|Visa Desk)\b|hotline/i.test(n);
const roleOf = (n) => (isStaff(n) ? "staff" : agency.includes(n) ? "agency" : "customer");

const clock = new VirtualClock(msgs[0]?.ts || Date.now());
const channel = new RecordingChannel();
const roles = Object.fromEntries([...new Set(msgs.map((m) => m.senderName))].map((n) => [n, roleOf(n)]));
const { agent, llm } = createAgent({
  channel,
  persist: false,
  clock,
  groups: { replay: { expert: { name: "the visa expert", contact: "" }, roles } },
});

const rows = [];
let lastCustomer = [];
for (let i = 0; i < msgs.length; i++) {
  const m = msgs[i];
  await clock.advance(Math.max(0, m.ts - clock.now()));
  const flushed = channel.take();
  if (flushed.length) rows.push({ trigger: lastCustomer, events: flushed, humanNext: nextStaff(i) });
  const role = roles[m.senderName];
  if (role === "staff" && mode === "solo") continue;
  if (role !== "staff" && !m.system) lastCustomer = [...lastCustomer.slice(-2), `${m.senderName}: ${m.text || m.attachments.map((a) => `📎 ${a.name}`).join(", ")}`];
  await agent.onMessage({ ...m, groupId: "replay", groupSubject: basename(file), role });
  if (delay) await new Promise((r) => setTimeout(r, delay));
}
await clock.advance(60 * 60000);
const tail = channel.take();
if (tail.length) rows.push({ trigger: lastCustomer, events: tail, humanNext: "" });

function nextStaff(i) {
  for (let j = i; j < msgs.length; j++) if (roles[msgs[j].senderName] === "staff" && msgs[j].text) return `${msgs[j].senderName}: ${msgs[j].text}`;
  return "";
}

const cell = (s) => redact(String(s || "")).replace(/\n/g, "<br>").replace(/\|/g, "/").slice(0, 400);
const counts = { text: 0, react: 0, expert: 0 };
for (const r of rows) for (const e of r.events) counts[e.type] = (counts[e.type] || 0) + 1;
const md = `# Replay: ${basename(file)}

Mode: \`${mode}\` · brain: \`${llm.name}\` · ${msgs.length} messages · bot replies ${counts.text - (counts.expert || 0)} · reactions ${counts.react} · escalations ${counts.expert || 0}

| Customer said (latest) | Bot did | Human expert actually said next |
|---|---|---|
${rows
  .map((r) => {
    const did = r.events
      .map((e) => (e.type === "text" ? `💬 ${e.text}` : e.type === "react" ? `${e.emoji} react` : `🔔 escalated: ${e.summary.split("\n").slice(-2).join(" ")}`))
      .join("<br>");
    return `| ${cell(r.trigger.slice(-1)[0])} | ${cell(did)} | ${cell(r.humanNext)} |`;
  })
  .join("\n")}
`;
const outDir = join(ROOT, "eval", "replays");
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `${basename(file, ".txt").replace(/[^\w]+/g, "_").slice(0, 60)}-${mode}.md`);
writeFileSync(out, md);
console.log(`${rows.length} bot turns · written to ${out}`);
