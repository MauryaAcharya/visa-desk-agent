#!/usr/bin/env node
// Runs the desk agent on a real WhatsApp number (use a spare number: unofficial clients can get banned).
//   npm run whatsapp      -> scan the QR from WhatsApp > Linked devices on the spare phone
import { join } from "node:path";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { createAgent } from "./app.js";
import { WhatsAppChannel } from "./channels/whatsapp.js";

const authDir = process.env.WA_AUTH_DIR || join(process.cwd(), ".wa-auth");
const subjectPattern = new RegExp(process.env.WA_GROUP_SUBJECT_REGEX || "Visa Desk|VD-", "i");

let agent;
let groups;
const channel = new WhatsAppChannel({
  authDir,
  logger: pino({ level: process.env.WA_LOG_LEVEL || "silent" }),
  // Only act in groups listed in config/groups.json, or whose subject matches WA_GROUP_SUBJECT_REGEX.
  isAllowedGroup: (jid, subject) => Boolean(groups[jid]) || subjectPattern.test(subject || ""),
  onMessage: (msg) => agent.onMessage(msg),
  onTyping: (groupId, typing) => agent.onTyping(groupId, typing),
  typingMaxMs: Number(process.env.TYPING_MAX_MS || 2500),
  log: (m) => console.log(m),
});

({ agent } = createAgent({
  channel,
  log: (d) => {
    if (typeof d === "string") return console.error(d);
    console.log(`[agent] ${d.groupId.slice(0, 18)}… ${d.action.toUpperCase()} (${d.provider}) ${d.reason}${d.text ? `\n         → ${d.text.replace(/\n/g, " ").slice(0, 140)}` : ""}`);
  },
}));
groups = agent.groups;
const s = (ms) => `${ms / 1000}s`;
const cfg = agent.config;
console.log(`[app] brain: ${agent.llm.name} · wait after a message: ${s(cfg.batchQuickMs)} if complete, ${s(cfg.batchWindowMs)} default, ${s(cfg.batchSlowMs)} after "hi", max ${s(cfg.batchMaxMs)} · groups configured: ${Object.keys(groups).length}`);

await channel.start({
  onQr: (qr) => {
    console.log("\nScan this with the spare phone: WhatsApp > Settings > Linked devices > Link a device\n");
    qrcode.generate(qr, { small: true });
  },
});
