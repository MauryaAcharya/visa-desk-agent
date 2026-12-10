// WhatsApp channel over Baileys (unofficial WhatsApp Web protocol, multi-device).
// Swap this file for a WhatsApp Cloud API channel in production. The agent only needs
// sendText / react / notifyExpert, plus onMessage() calls with the normalised message shape.
import {
  DisconnectReason,
  getContentType,
  isJidGroup,
  jidNormalizedUser,
  makeWASocket,
  useMultiFileAuthState,
} from "baileys";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "associatedChildMessage",
  "groupMentionedMessage",
  "botInvokeMessage",
  "lottieStickerMessage",
];
const NOT_MEDIA = new Set(["conversation", "extendedTextMessage", "protocolMessage", "reactionMessage", "senderKeyDistributionMessage", "messageContextInfo", "pollUpdateMessage", "keepInChatMessage", "pinInChatMessage"]);

function unwrap(message) {
  // View-once / ephemeral / document-with-caption / album-child wrappers
  let m = message;
  for (let i = 0; i < 4 && m; i++) {
    const key = WRAPPERS.find((k) => m[k]?.message);
    if (!key) break;
    m = m[key].message;
  }
  return m;
}

export function normaliseWaMessage(wa) {
  const message = unwrap(wa.message);
  if (!message) return null;
  const type = getContentType(message);
  const body = message[type] || {};
  const text =
    (type === "conversation" && message.conversation) ||
    body.text ||
    body.caption ||
    "";
  const attachments = [];
  // Any non-text message type (image, document, video, voice note, sticker, contact, location,
  // album, poll…) counts as an attachment, so the bot can acknowledge it.
  if (type && !NOT_MEDIA.has(type) && type.endsWith("Message")) {
    const kind = type.replace(/Message$/, "").replace(/^ptv$/, "video").replace(/^album$/, "photos");
    attachments.push({ kind, name: body.fileName || body.title || kind });
  }
  const ctx = body.contextInfo || {};
  const quoted = ctx.quotedMessage ? unwrap(ctx.quotedMessage) : null;
  const quotedText = quoted ? quoted.conversation || quoted.extendedTextMessage?.text || quoted[getContentType(quoted)]?.caption || "" : "";
  const system = !!wa.messageStubType || type === "protocolMessage" || type === "reactionMessage" || type === "senderKeyDistributionMessage";
  const sender = wa.key.participantAlt || wa.key.participant || wa.key.remoteJid;
  return {
    id: wa.key.id,
    groupId: wa.key.remoteJid,
    senderId: jidNormalizedUser(sender),
    senderName: wa.pushName || jidNormalizedUser(sender).split("@")[0],
    fromMe: !!wa.key.fromMe,
    text,
    attachments,
    mentions: (ctx.mentionedJid || []).map((j) => jidNormalizedUser(j)),
    quotedText,
    ts: Number(wa.messageTimestamp || 0) * 1000 || Date.now(),
    system,
  };
}

export class WhatsAppChannel {
  constructor({ authDir, logger, isAllowedGroup, onMessage, onTyping, log = console.log, typingMsPerChar = 12, typingMaxMs = 2500 }) {
    this.authDir = authDir;
    this.logger = logger;
    this.isAllowedGroup = isAllowedGroup;
    this.onMessage = onMessage;
    this.onTyping = onTyping;
    this.log = log;
    this.typingMsPerChar = typingMsPerChar;
    this.typingMaxMs = typingMaxMs;
    this.typingSince = new Map(); // groupId -> when "typing…" started
    this.othersTyping = new Map(); // groupId -> Set of participants currently typing
    this.recent = new Map(); // message id -> raw WAMessage (for quoting and reacting)
    this.subjects = new Map();
  }

  remember(wa) {
    this.recent.set(wa.key.id, wa);
    if (this.recent.size > 2000) this.recent.delete(this.recent.keys().next().value);
  }

  async subjectOf(jid) {
    if (!this.subjects.has(jid)) {
      try {
        const meta = await this.sock.groupMetadata(jid);
        this.subjects.set(jid, meta.subject || "");
      } catch {
        this.subjects.set(jid, "");
      }
    }
    return this.subjects.get(jid);
  }

  async start({ onQr } = {}) {
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    this.sock = makeWASocket({ auth: state, logger: this.logger, markOnlineOnConnect: false, syncFullHistory: false });
    this.sock.ev.on("creds.update", saveCreds);

    this.sock.ev.on("connection.update", async (u) => {
      if (u.qr && onQr) onQr(u.qr);
      if (u.connection === "open") {
        this.me = jidNormalizedUser(this.sock.user?.id);
        this.log(`[wa] connected as ${this.me?.split("@")[0]}`);
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const g of Object.values(groups)) {
            this.subjects.set(g.id, g.subject);
            const active = this.isAllowedGroup(g.id, g.subject);
            this.log(`[wa] group ${g.id}  "${g.subject}"  ${active ? "(bot active)" : "(ignored)"}`);
            if (active) this.watchTyping(g.id);
          }
        } catch (e) {
          this.log(`[wa] could not list groups: ${e.message}`);
        }
      }
      if (u.connection === "close") {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          this.log("[wa] logged out. Delete the auth folder and scan the QR again.");
          return;
        }
        this.log(`[wa] connection closed (${code ?? "unknown"}), reconnecting in 3s`);
        await sleep(3000);
        this.start({ onQr });
      }
    });

    // Keep group names fresh: a group renamed to include "Visa Desk" becomes active without a restart.
    const onGroups = (list) => {
      for (const g of list) {
        if (!g.id || typeof g.subject !== "string") continue;
        const was = this.subjects.get(g.id);
        this.subjects.set(g.id, g.subject);
        if (was !== g.subject) {
          const active = this.isAllowedGroup(g.id, g.subject);
          this.log(`[wa] group ${g.id}  "${g.subject}"  ${active ? "(bot active)" : "(ignored)"}`);
          if (active) this.watchTyping(g.id);
        }
      }
    };
    this.sock.ev.on("groups.upsert", onGroups);
    this.sock.ev.on("groups.update", onGroups);

    // Someone typing in an active group: tell the agent, so it waits for their next line.
    this.sock.ev.on("presence.update", ({ id, presences }) => {
      if (!isJidGroup(id) || !this.onTyping || !this.isAllowedGroup(id, this.subjects.get(id) || "")) return;
      const typing = this.othersTyping.get(id) || new Set();
      for (const [who, p] of Object.entries(presences || {})) {
        if (jidNormalizedUser(who) === this.me) continue;
        if (p?.lastKnownPresence === "composing" || p?.lastKnownPresence === "recording") typing.add(who);
        else typing.delete(who);
      }
      const was = (this.othersTyping.get(id)?.size || 0) > 0;
      this.othersTyping.set(id, typing);
      if (typing.size > 0 || was) this.onTyping(id, typing.size > 0);
    });

    this.sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return; // ignore history sync
      for (const wa of messages) {
        try {
          const jid = wa.key.remoteJid;
          if (!isJidGroup(jid)) continue; // never act in 1:1 chats
          const subject = await this.subjectOf(jid);
          if (!this.isAllowedGroup(jid, subject)) continue;
          const msg = normaliseWaMessage(wa);
          if (!msg) continue;
          this.remember(wa);
          msg.groupSubject = subject;
          await this.onMessage(msg);
        } catch (e) {
          this.log(`[wa] failed to handle message: ${e.message}`);
        }
      }
    });
  }

  // Mentions render only when the text contains "@<number>" and the jid is in `mentions`.
  withMentions(text, mentions) {
    let out = text;
    for (const jid of mentions) {
      const user = jid.split("@")[0];
      if (!out.includes(`@${user}`)) out = out.replace(/@[^\s,.]+(\s\(Desk\))?/, `@${user}`);
    }
    return out;
  }

  // Best effort: some WhatsApp setups don't deliver group presence. Batching works without it.
  async watchTyping(groupId) {
    try {
      await this.sock.presenceSubscribe(groupId);
    } catch {}
  }

  async startTyping(groupId) {
    if (this.typingSince.has(groupId)) return;
    this.typingSince.set(groupId, Date.now());
    try {
      await this.sock.sendPresenceUpdate("composing", groupId);
    } catch {}
  }

  async stopTyping(groupId) {
    if (!this.typingSince.delete(groupId)) return;
    try {
      await this.sock.sendPresenceUpdate("paused", groupId);
    } catch {}
  }

  async sendText(groupId, text, { quotedId, mentions = [] } = {}) {
    const jids = mentions.filter((m) => m.includes("@"));
    const body = this.withMentions(text, jids);
    // Look human: show "typing…" briefly. Time already spent typing (while the model thought) counts.
    const target = Math.min(this.typingMaxMs, 500 + body.length * this.typingMsPerChar);
    await this.startTyping(groupId);
    const shown = Date.now() - this.typingSince.get(groupId);
    if (target > shown) await sleep(target - shown);
    await this.stopTyping(groupId);
    const quoted = quotedId ? this.recent.get(quotedId) : undefined;
    const sent = await this.sock.sendMessage(groupId, { text: body, mentions: jids }, quoted ? { quoted } : {});
    return sent?.key?.id;
  }

  async react(groupId, messageId, emoji) {
    const wa = this.recent.get(messageId);
    if (!wa) return;
    await this.sock.sendMessage(groupId, { react: { text: emoji, key: wa.key } });
  }

  async notifyExpert(groupId, expert, summary) {
    const subject = this.subjects.get(groupId) || groupId;
    const text = `*Visa Desk* · group "${subject}"\n${summary}`;
    if (expert.id && expert.id.includes("@")) {
      try {
        await this.sock.sendMessage(expert.id, { text });
        this.log(`[wa] expert notified (${expert.id.split("@")[0].slice(-4).padStart(8, "•")})`);
      } catch (e) {
        this.log(`[wa] could not message the expert: ${e.message}\n${text}`);
      }
    } else {
      this.log(`[wa] (no EXPERT_WA_ID set) escalation for ${subject}:\n${summary}`);
    }
  }
}
