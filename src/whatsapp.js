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
  onDirect: (msg) => handleDirect(msg),
  callReply: `Hi! This is the visa desk assistant, so I can't take calls. Please message in your visa group${process.env.EXPERT_CONTACT ? `, or call your visa expert on ${process.env.EXPERT_CONTACT}` : " and your expert will get back to you"}.`,
  typingMaxMs: Number(process.env.TYPING_MAX_MS || 2500),
  log: (m) => console.log(m),
});

let store;
({ agent, store } = createAgent({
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

// Who may give commands by DM: the bot's own phone ("Message yourself"), the expert, and ADMIN_WA_IDS.
const digits = (j) => String(j || "").split("@")[0].replace(/\D/g, "");
const admins = new Set([process.env.EXPERT_WA_ID, ...(process.env.ADMIN_WA_IDS || "").split(",")].map(digits).filter(Boolean));
const HELP = "To create a case group, send:\n/newgroup +91 98XXXXXXXX Customer Name, France, Tourist\n(optional: expert +91 9XXXXXXXXX · case VD-FRA-00827 · or one field per line: customer / country / visa / expert / agency / case)";

async function handleDirect(msg) {
  const { isNewGroupCommand, parseNewGroupCommand } = await import("./groups.js");
  if (!isNewGroupCommand(msg.text) && !/^\s*\/help\b/i.test(msg.text)) return;
  const allowed = msg.self || admins.has(digits(msg.chat));
  if (!allowed) {
    console.log(`[cmd] ignored command from a number that is not an admin (…${digits(msg.chat).slice(-4)})`);
    return;
  }
  const reply = (t) => channel.sendDirect(msg.rawChat, t).catch((e) => console.log(`[cmd] could not reply: ${e.message}`));
  if (/^\s*\/help\b/i.test(msg.text)) return reply(HELP);
  const cmd = parseNewGroupCommand(msg.text);
  if (cmd.errors.length) return reply(`I couldn't create the group. Missing: ${cmd.errors.join(", ")}.\n\n${HELP}`);
  console.log(`[cmd] /newgroup for ${cmd.customerName} · ${cmd.country} ${cmd.visaType}`);
  try {
    const expert = { id: process.env.EXPERT_WA_ID || "", name: process.env.EXPERT_NAME || "your visa expert" };
    const r = await channel.createCaseGroup(cmd, { defaultExpert: expert, counterFile: join(process.cwd(), "data", "group-counter.json") });
    if (r.ok) agent.seedCase(r.groupId, { caseId: r.caseId, country: cmd.country, visaType: cmd.visaType, stage: "confirm_details", customer: cmd.customerName, agency: cmd.agency, subject: r.subject });
    console.log(`[cmd] ${r.message.split("\n")[0]}`);
    await reply(r.message);
  } catch (e) {
    console.log(`[cmd] group creation failed: ${e.message}`);
    await reply(`❌ Group creation failed: ${e.message}`);
  }
}

if (process.env.CONSOLE_PORT !== "off") {
  const { startConsole } = await import("./admin/server.js");
  startConsole({
    agent,
    store,
    channel,
    dataDir: agent.config.dataDir,
    port: Number(process.env.CONSOLE_PORT || 4610),
    defaultExpert: { id: process.env.EXPERT_WA_ID || "", name: process.env.EXPERT_NAME || "" },
    log: (m) => console.log(m),
  });
}

await channel.start({
  onQr: (qr) => {
    console.log("\nScan this with the spare phone: WhatsApp > Settings > Linked devices > Link a device\n");
    qrcode.generate(qr, { small: true });
  },
});
