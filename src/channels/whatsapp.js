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
    quotedId: ctx.stanzaId || "",
    quotedFrom: ctx.participant ? jidNormalizedUser(ctx.participant) : "",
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
  constructor({ authDir, logger, isAllowedGroup, onMessage, onTyping, onDirect, callReply = "", log = console.log, typingMsPerChar = 12, typingMaxMs = 2500 }) {
    this.onDirect = onDirect;
    this.callReply = callReply;
    this.pendingWelcome = new Map(); // groupId -> { text, mentions, who } for customers who join by invite link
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
        this.connected = true;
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
        this.connected = false;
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

    // The bot can't talk on calls: decline politely and point to the group / the expert.
    this.sock.ev.on("call", async (calls) => {
      for (const call of calls || []) {
        if (call.status !== "offer") continue;
        try {
          await this.sock.rejectCall(call.id, call.from);
          await this.sock.sendMessage(call.from, { text: this.callReply || "Hi! This is the visa desk assistant, so I can't take calls. Please message in your visa group and your expert will get back to you." });
          this.log("[wa] declined a call with a message");
        } catch (e) {
          this.log(`[wa] could not decline call: ${e.message}`);
        }
      }
    });

    // A customer who joined by invite link gets the welcome message then.
    this.sock.ev.on("group-participants.update", async ({ id, participants, action }) => {
      const p = this.pendingWelcome.get(id);
      if (!p || action !== "add") return;
      const joined = (participants || []).map((x) => jidNormalizedUser(typeof x === "string" ? x : x.phoneNumber || x.id || ""));
      if (!joined.some((j) => j === p.who || j.endsWith("@lid"))) return;
      this.pendingWelcome.delete(id);
      try {
        await this.sock.sendMessage(id, { text: p.text, mentions: p.mentions });
        this.log(`[groups] customer joined ${id}; welcome posted`);
      } catch (e) {
        this.log(`[groups] could not post welcome: ${e.message}`);
      }
    });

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
          if (!isJidGroup(jid)) {
            // 1:1 chats: the bot never chats here, it only takes commands (e.g. /newgroup) from admins.
            const msg = this.onDirect && normaliseWaMessage(wa);
            if (msg && msg.text && !msg.system) {
              const chat = jidNormalizedUser(wa.key.remoteJidAlt || jid);
              const myLid = this.sock.user?.lid ? jidNormalizedUser(this.sock.user.lid) : "";
              const self = msg.fromMe && (chat === this.me || (myLid && jidNormalizedUser(jid) === myLid));
              await this.onDirect({ ...msg, chat, rawChat: jid, self });
            }
            continue;
          }
          const subject = await this.subjectOf(jid);
          if (!this.isAllowedGroup(jid, subject)) continue;
          const msg = normaliseWaMessage(wa);
          if (!msg) continue;
          this.remember(wa);
          msg.groupSubject = subject;
          // Tags: WhatsApp mentions carry the bot's phone id or its hidden LID. Normalise to "bot".
          const mine = this.myIds();
          msg.taggedBot = msg.mentions.some((j) => mine.has(j));
          msg.mentions = msg.mentions.map((j) => (mine.has(j) ? "bot" : j));
          msg.repliedToBot = !!msg.quotedFrom && mine.has(msg.quotedFrom);
          // Blue ticks: mark it read, like a person who opened the chat.
          if (!msg.fromMe) this.sock.readMessages([wa.key]).catch(() => {});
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

  myIds() {
    const ids = new Set([this.me]);
    if (this.sock.user?.lid) ids.add(jidNormalizedUser(this.sock.user.lid));
    return ids;
  }

  // Delete a bot message for everyone (staff replied "/del" to it).
  async deleteMessage(groupId, messageId, from) {
    if (from && !this.myIds().has(from)) return; // only the bot's own messages
    const key = this.recent.get(messageId)?.key || { remoteJid: groupId, id: messageId, fromMe: true };
    await this.sock.sendMessage(groupId, { delete: key });
    this.log(`[wa] deleted bot message ${messageId} on staff request`);
  }

  async addParticipants(groupId, jids) {
    const res = await this.sock.groupParticipantsUpdate(groupId, jids, "add");
    const blocked = res.filter((r) => !["200", "409"].includes(String(r.status)));
    if (blocked.length) {
      const link = `https://chat.whatsapp.com/${await this.sock.groupInviteCode(groupId)}`;
      await this.sendText(groupId, `Couldn't add ${blocked.length === 1 ? "that number" : "some numbers"} directly (their privacy settings). Please share this invite link with them: ${link}`);
    }
    this.log(`[wa] /add: ${res.length - blocked.length} added, ${blocked.length} need the invite link`);
  }

  // Plain 1:1 message (replies to admin commands).
  async sendDirect(jid, text) {
    await this.sock.sendMessage(jid, { text });
  }

  async createBulkGroup(opts) {
    const { createBulkGroup } = await import("../groups.js");
    const r = await createBulkGroup(this.sock, { ...opts, log: this.log });
    if (r.ok) {
      this.subjects.set(r.groupId, r.subject);
      if (this.isAllowedGroup(r.groupId, r.subject)) this.watchTyping(r.groupId);
    }
    return r;
  }

  async createCaseGroup(cmd, opts) {
    const { createCaseGroup } = await import("../groups.js");
    const r = await createCaseGroup(this.sock, cmd, { ...opts, log: this.log });
    if (r.ok) {
      this.subjects.set(r.groupId, r.subject);
      this.watchTyping(r.groupId);
      if (!r.added) this.pendingWelcome.set(r.groupId, { text: r.welcome, mentions: r.mentions, who: cmd.customerJid });
    }
    return r;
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
