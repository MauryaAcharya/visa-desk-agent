#!/usr/bin/env node
// Terminal simulator: play a WhatsApp case group without WhatsApp (no ban risk, no phone).
//
//   node src/sim.js                         interactive, default scenario's participants
//   node src/sim.js --script sim/scenarios/schengen-business.json   replay a scripted demo
//
// Interactive input:  "rahul: is insurance mandatory?"  or just type as the current speaker.
// Commands: /as <id>  /file <name>  /flush  /state  /who  /quit
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { createAgent } from "./app.js";
import { RecordingChannel } from "./channels/console.js";
import { VirtualClock } from "./clock.js";
import { ROOT } from "./config.js";

const args = process.argv.slice(2);
const scriptIdx = args.indexOf("--script");
const scenarioPath = scriptIdx >= 0 ? args[scriptIdx + 1] : args.find((a) => a.endsWith(".json")) || join(ROOT, "sim", "scenarios", "schengen-business.json");
const scenario = JSON.parse(readFileSync(scenarioPath, "utf8").replace(/^\uFEFF/, ""));
const scripted = scriptIdx >= 0;

const plain = !!process.env.NO_COLOR;
const dim = (s) => (plain ? s : `\x1b[2m${s}\x1b[0m`);
const roleColor = plain ? {} : { customer: "\x1b[36m", agency: "\x1b[34m", staff: "\x1b[35m", family: "\x1b[36m" };
const reset = plain ? "" : "\x1b[0m";

const groups = { [scenario.groupId]: { expert: scenario.expert, roles: Object.fromEntries(scenario.participants.map((p) => [p.id, p.role])) } };
const channel = new RecordingChannel({ print: true });
const clock = scripted ? new VirtualClock() : null;
const { agent, llm, config } = createAgent({
  channel,
  groups,
  persist: false,
  clock,
  configOverrides: scripted ? {} : { batchWindowMs: 4000, staffCooldownMs: 60000 },
  log: (m) => {
    if (typeof m === "string") console.error(dim(m));
    else console.log(dim(`   · ${m.action} (${m.provider}): ${m.reason}`));
  },
});

console.log(`\n${scenario.title}\nGroup: ${scenario.subject}\nBrain: ${llm.name} · batch window ${config.batchWindowMs / 1000}s · staff cooldown ${config.staffCooldownMs / 1000}s\n`);

let n = 0;
function say(p, text, { files = [], mentions = [] } = {}) {
  const color = roleColor[p.role] || "";
  const time = clock ? new Date(clock.now()).toISOString().slice(5, 16).replace("T", " ") : new Date().toTimeString().slice(0, 5);
  console.log(`${dim(time)} ${color || ""}${p.name} (${p.role})${reset}:${text}${files.length ? dim(` [📎 ${files.join(", ")}]`) : ""}`);
  return agent.onMessage({
    id: `m${++n}`,
    groupId: scenario.groupId,
    groupSubject: scenario.subject,
    senderId: p.id,
    senderName: p.name,
    text: files.length && text === files[0] ? "" : text,
    attachments: files.map((name) => ({ name, kind: "document" })),
    mentions,
    ts: clock ? clock.now() : Date.now(),
  });
}

const byId = Object.fromEntries(scenario.participants.map((p) => [p.id, p]));

if (scripted) {
  for (const step of scenario.script) {
    await clock.advance((step.after ?? 0.5) * 60000);
    await say(byId[step.from], step.text, step);
  }
  await clock.advance(30 * 60000);
  process.exit(0);
}

let current = scenario.participants.find((p) => p.role === "customer") || scenario.participants[0];
console.log(dim(`Participants: ${scenario.participants.map((p) => `${p.id} (${p.role})`).join(", ")}. Speaking as ${current.id}.`));
const rl = createInterface({ input: process.stdin, output: process.stdout });
let pendingFile = null;
for (;;) {
  const line = (await rl.question("")).trim();
  if (!line) continue;
  if (line === "/quit") break;
  if (line === "/flush") {
    await agent.flushAll();
    continue;
  }
  if (line === "/state") {
    console.log(JSON.stringify({ ...agent.store.get(scenario.groupId), messages: undefined }, null, 2));
    continue;
  }
  if (line === "/who") {
    console.log(dim(`Speaking as ${current.id}. Participants: ${Object.keys(byId).join(", ")}`));
    continue;
  }
  if (line.startsWith("/as ")) {
    current = byId[line.slice(4).trim()] || current;
    console.log(dim(`Now speaking as ${current.name} (${current.role})`));
    continue;
  }
  if (line.startsWith("/file ")) {
    pendingFile = line.slice(6).trim();
    await say(current, pendingFile, { files: [pendingFile] });
    pendingFile = null;
    continue;
  }
  const m = line.match(/^(\w+):\s*(.+)$/);
  const speaker = m && byId[m[1]] ? byId[m[1]] : current;
  const text = m && byId[m[1]] ? m[2] : line;
  const mentions = [...text.matchAll(/@(\w+)/g)].map((x) => x[1]).filter((id) => byId[id]);
  await say(speaker, text, { mentions });
}
rl.close();
process.exit(0);
