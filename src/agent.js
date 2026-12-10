// The desk agent: receives group messages from any channel (WhatsApp, simulator, eval),
// batches them, decides reply / react / silent / escalate, and acts through the channel.
import { Batcher } from "./batcher.js";
import { parseJsonLoose } from "./llm/index.js";
import { asksIfBot, batchGapFor, hardEscalation, isAck, isNoise, isQuestion } from "./policy.js";
import { ACTIONS, buildSystemPrompt, buildUserPrompt } from "./prompt.js";
import { redact } from "./redact.js";
import { metaFromSubject } from "./store.js";

const HONORIFICS = /^(mr|mrs|ms|miss|dr|adv|er|shri|smt)\.?$/i;

export function firstName(senderName = "") {
  const parts = senderName.replace(/^~\s*/, "").replace(/\(.*?\)/g, "").split(/[\s,]+/).filter(Boolean);
  const name = parts.find((p) => !HONORIFICS.test(p)) || parts[0] || "";
  return name ? name[0].toUpperCase() + name.slice(1).toLowerCase() : "";
}

const STAFF_NAME = /\b(Desk|Visa Desk)\b|hotline/i;

export class DeskAgent {
  constructor({ config, kb, llm, store, channel, groups = {}, log = () => {}, clock = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
    this.config = config;
    this.kb = kb;
    this.llm = llm;
    this.store = store;
    this.channel = channel;
    this.groups = groups;
    this.log = log;
    this.clock = clock;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.system = buildSystemPrompt({ kb, botName: config.botName });
    this.deferred = new Map();
    this.batcher = new Batcher({
      windowMs: config.batchWindowMs,
      maxWaitMs: config.batchMaxMs ?? config.batchWindowMs * 3,
      onFlush: (groupId, msgs) => this.handleBatch(groupId, msgs),
      setTimer,
      clearTimer,
      now: clock,
    });
  }

  // ---------- group + role resolution ----------

  groupInfo(groupId) {
    return this.groups[groupId] || this.groups["*"] || {};
  }

  expertFor(groupId) {
    const g = this.groupInfo(groupId);
    return {
      name: g.expert?.name || process.env.EXPERT_NAME || "your visa expert",
      contact: g.expert?.contact || process.env.EXPERT_CONTACT || "",
      id: g.expert?.id || process.env.EXPERT_WA_ID || "",
    };
  }

  roleOf(groupId, c, senderId, senderName, fromMe) {
    if (fromMe) return "bot";
    const g = this.groupInfo(groupId);
    const configured = g.roles?.[senderId] || g.roles?.[senderName];
    if (configured) return configured;
    if (c.participants?.[senderId]?.role) return c.participants[senderId].role;
    if (STAFF_NAME.test(senderName || "")) return "staff";
    const staffIds = [process.env.EXPERT_WA_ID, ...(process.env.STAFF_WA_IDS || "").split(",")].map((s) => (s || "").trim()).filter(Boolean);
    if (senderId && staffIds.includes(senderId)) return "staff";
    if (g.expert && (g.expert.id === senderId || g.expert.name === senderName)) return "staff";
    if (g.agency && new RegExp(g.agency, "i").test(senderName || "")) return "agency";
    return "customer";
  }

  // ---------- inbound ----------

  async onMessage(raw) {
    const groupId = raw.groupId;
    const meta = { ...metaFromSubject(raw.groupSubject), ...this.groupInfo(groupId) };
    const c = this.store.get(groupId, meta);
    c.participants ||= {};
    const role = raw.role || this.roleOf(groupId, c, raw.senderId, raw.senderName, raw.fromMe);
    const msg = {
      id: raw.id,
      senderId: raw.senderId,
      senderName: raw.senderName || raw.senderId,
      role,
      text: raw.text || "",
      ts: raw.ts || this.clock(),
      attachments: raw.attachments || [],
      mentions: raw.mentions || [],
      quotedText: raw.quotedText || "",
      system: !!raw.system,
    };
    if (msg.senderId) c.participants[msg.senderId] = { name: msg.senderName, role };
    c.messages.push({ ...msg, text: redact(msg.text) });

    if (role === "bot") {
      this.store.save(c);
      return;
    }
    if (role === "staff") {
      c.lastStaffAt = msg.ts;
      this.cancelDeferred(groupId);
      if (c.openEscalation && msg.text) {
        // A human answered after an escalation: keep the pair as a candidate playbook entry.
        this.store.logLearning({
          at: new Date(msg.ts).toISOString(),
          groupId,
          category: c.openEscalation.category,
          question: c.openEscalation.question,
          expertAnswer: redact(msg.text),
        });
        c.openEscalation = null;
      }
      this.store.save(c);
      return;
    }
    this.store.save(c);
    if (isNoise(msg)) return;
    this.batcher.push(groupId, msg, this.gapMs(batchGapFor(msg)));
  }

  gapMs(kind) {
    const { batchQuickMs, batchWindowMs, batchSlowMs } = this.config;
    if (kind === "quick") return Math.min(batchQuickMs ?? batchWindowMs, batchWindowMs);
    if (kind === "slow") return Math.max(batchSlowMs ?? batchWindowMs, batchWindowMs);
    return batchWindowMs;
  }

  // The channel saw a group member start or stop typing. Hold the waiting burst while they type.
  onTyping(groupId, typing) {
    this.batcher.hold(groupId, typing ? this.gapMs("slow") : undefined);
  }

  async flushAll() {
    await this.batcher.flushAll();
  }

  // ---------- deciding ----------

  addressedToOthers(groupId, c, m) {
    if (!m.mentions?.length) return false;
    return m.mentions.every((id) => {
      const role = c.participants?.[id]?.role || this.groupInfo(groupId).roles?.[id];
      return role && role !== "staff" && role !== "bot";
    });
  }

  mentionsBot(m) {
    const name = this.config.botName.toLowerCase();
    return (m.text || "").toLowerCase().includes(`@${name}`) || m.mentions?.includes("bot");
  }

  async handleBatch(groupId, msgs, { skipCooldown = false } = {}) {
    const c = this.store.get(groupId);
    const now = this.clock();
    const live = msgs.filter((m) => !isNoise(m));
    if (!live.length) return this.finish(c, { action: "silent", reason: "Nothing to handle." }, msgs);

    const forUs = live.filter((m) => !this.addressedToOthers(groupId, c, m));
    if (!forUs.length) return this.finish(c, { action: "silent", reason: "Members are talking to each other." }, live);

    // 1. Hard escalation rules run first, before any model call.
    for (const m of forUs) {
      const hit = hardEscalation(m.text);
      if (hit) return this.escalate(c, m, { category: hit.category, reason: hit.reason, batch: forUs });
    }

    // 2. Acknowledgements and bare documents: react, no model call (saves free-tier quota).
    if (forUs.every((m) => isAck(m.text) || (!m.text.trim() && m.attachments.length))) {
      const target = forUs[forUs.length - 1];
      const thanks = forUs.some((m) => /thank|thx|🙏/i.test(m.text));
      const docs = forUs.some((m) => m.attachments.length);
      return this.finish(
        c,
        { action: "react", reply_to: target.id, emoji: thanks ? "🙏" : "👍", reason: docs ? "Documents received." : "Acknowledgement." },
        forUs,
      );
    }

    // 3. A human expert is active: step back, but come back if the question sits unanswered.
    const staffActive = c.lastStaffAt && now - c.lastStaffAt < this.config.staffCooldownMs;
    if (!skipCooldown && staffActive && !forUs.some((m) => this.mentionsBot(m)) && !forUs.some((m) => asksIfBot(m.text))) {
      const wait = c.lastStaffAt + this.config.staffCooldownMs - now;
      this.defer(groupId, forUs, wait);
      return this.finish(c, { action: "silent", reason: `desk staff active; will step in after ${Math.round(wait / 1000)}s if unanswered.` }, forUs);
    }

    // 4. Model decision. If a question is waiting, show "typing…" while the model thinks,
    // so the thinking time counts towards the typing pause instead of adding to it.
    if (forUs.some((m) => isQuestion(m.text))) await this.channel.startTyping?.(groupId);
    try {
      const decision = await this.think(c, forUs);
      return await this.apply(c, decision, forUs);
    } finally {
      await this.channel.stopTyping?.(groupId);
    }
  }

  defer(groupId, msgs, waitMs) {
    this.cancelDeferred(groupId);
    const t = this.setTimer(() => {
      this.deferred.delete(groupId);
      return this.handleBatch(groupId, msgs, { skipCooldown: true }).catch((e) => this.log(`[agent] deferred error: ${e.message}`));
    }, Math.max(0, waitMs));
    this.deferred.set(groupId, t);
  }

  cancelDeferred(groupId) {
    const t = this.deferred.get(groupId);
    if (t) {
      this.clearTimer(t);
      this.deferred.delete(groupId);
    }
  }

  async think(c, batch) {
    const ids = new Set(batch.map((m) => m.id));
    const history = c.messages.filter((m) => !ids.has(m.id) && !m.system).slice(-this.config.historyTurns);
    const faqHints = this.kb.search(batch.map((m) => m.text).join("\n"), 3);
    const prompt = buildUserPrompt({ caseState: c, history, batch, faqHints, expert: this.expertFor(c.groupId), now: this.clock() });
    try {
      const { text, provider } = await this.llm.complete({ system: this.system, prompt, meta: { batch, caseState: c } });
      const d = this.validate(parseJsonLoose(text), batch);
      d.provider = provider;
      return d;
    } catch (err) {
      this.log(`[agent] model failure: ${err.message}`);
      return { action: "escalate", silentHandover: true, reply_to: batch[batch.length - 1].id, reason: `Model unavailable: ${err.message}` };
    }
  }

  validate(d, batch) {
    const out = { ...d };
    if (!ACTIONS.includes(out.action)) out.action = "escalate";
    if (!batch.some((m) => m.id === out.reply_to)) out.reply_to = batch[batch.length - 1].id;
    if (typeof out.text !== "string") out.text = "";
    // Never echo redaction tokens or anything that looks like a secret.
    out.text = redact(out.text.replace(/@?\[(PHONE|EMAIL|PASSPORT|PAN|AADHAAR|ACCOUNT|NUMBER|REDACTED)\]/g, "")).trim().slice(0, 1500);
    // "@Rahul Mehta" / "@your visa expert" render as broken mentions: use plain names.
    // Real mentions are added by the channel from the mentions list.
    out.text = out.text.replace(/@(?=[\p{L}])/gu, "").replace(/[ \t]{2,}/g, " ");
    if (out.action === "reply" && !out.text) {
      out.action = "escalate";
      out.reason = `Empty reply from model. ${out.reason || ""}`.trim();
    }
    const REACTIONS = ["👍", "🙏", "🎉", "👋", "❤️", "✅", "😊"];
    const pick = (e) => (typeof e === "string" ? REACTIONS.find((r) => e.includes(r.replace("️", ""))) || "" : "");
    out.emoji = pick(out.emoji);
    out.also_react = pick(out.also_react);
    // "silent" but with an emoji means "just react".
    if (out.action === "silent" && (out.emoji || out.also_react)) {
      out.action = "react";
      out.emoji ||= out.also_react;
    }
    if (out.action === "react" && !out.emoji) out.emoji = "👍";
    if (out.action === "react") out.also_react = "";
    return out;
  }

  // ---------- acting ----------

  async apply(c, d, batch) {
    if (d.action === "escalate") {
      const target = batch.find((m) => m.id === d.reply_to) || batch[batch.length - 1];
      return this.escalate(c, target, {
        category: "judgement",
        reason: d.reason || "Model chose to escalate.",
        batch,
        text: d.text,
        summary: d.expert_summary,
        silent: d.silentHandover,
        provider: d.provider,
        alsoReact: d.also_react,
      });
    }
    this.mergeCaseUpdates(c, d.case_updates);
    // Task requests ("change my designation", "book Tuesday 12 PM"): acknowledge in the group,
    // and pass the task to the expert privately. The bot can't edit forms or book slots itself.
    if (typeof d.notify_expert === "string" && d.notify_expert.trim()) {
      const target = batch.find((m) => m.id === d.reply_to) || batch[batch.length - 1];
      await this.channel.notifyExpert(c.groupId, this.expertFor(c.groupId), this.expertBrief(c, target, { title: "📝 Task for you", what: redact(d.notify_expert.trim()).slice(0, 500), batch }));
    }
    return this.finish(c, d, batch);
  }

  // The private message the expert gets: who, what they said, why it needs a human, case facts
  // (including dates and deadlines), and the last few customer messages for context.
  expertBrief(c, msg, { title, what, why = "", summary = "", batch = [msg] }) {
    const caseLine = [c.caseId, c.country, c.visaType, c.travelDates && `travel ${c.travelDates}`, c.submissionCity && `submits in ${c.submissionCity}`, c.stage && `stage: ${c.stage}`]
      .filter(Boolean)
      .join(" · ");
    const people = [...new Set(c.messages.filter((m) => m.role === "customer" || m.role === "agency").map((m) => m.senderName))].slice(0, 6).join(", ");
    const ids = new Set(batch.map((m) => m.id));
    const recent = c.messages
      .filter((m) => (m.role === "customer" || m.role === "agency") && !ids.has(m.id) && (m.text || m.attachments?.length))
      .slice(-3)
      .map((m) => `  • ${m.senderName}: ${redact(m.text || `[${m.attachments.map((a) => a.kind).join(", ")}]`).slice(0, 140)}`);
    const said = batch
      .filter((m) => m.role !== "bot")
      .map((m) => `  • ${m.senderName}: ${redact(m.text || `[${m.attachments.map((a) => a.kind).join(", ")}]`).slice(0, 300)}`);
    return [
      title,
      `From: ${msg.senderName} (${msg.role})`,
      `Message:\n${said.join("\n")}`,
      what && `What's needed: ${what}`,
      why && `Why: ${why}`,
      summary && `Summary: ${redact(summary).slice(0, 600)}`,
      caseLine && `Case: ${caseLine}`,
      people && `People in this case: ${people}`,
      c.notes?.length ? `Notes: ${c.notes.slice(-3).join(" | ")}` : "",
      recent.length ? `Earlier:\n${recent.join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  async escalate(c, msg, { category, reason, batch, text = "", summary = "", silent = false, provider, alsoReact = "" }) {
    const now = this.clock();
    const expert = this.expertFor(c.groupId);
    // Only a repeated status chase ("any update?") is handled quietly. A new complaint or a new
    // question always gets a holding message, so the customer never feels ignored.
    const repeat = category === "status" && c.openEscalation?.category === category && now - c.openEscalation.at < this.config.reEscalateMs;
    const title = repeat ? "🔁 Customer followed up again" : silent ? "⚠️ Bot could not answer (model unavailable)" : "🔔 Needs you";
    const brief = this.expertBrief(c, msg, { title, why: reason, summary, batch });

    if (repeat || silent) {
      await this.channel.notifyExpert(c.groupId, expert, brief);
      return this.finish(c, { action: "silent", reason: repeat ? `Already escalated (${category}); expert re-notified.` : reason, provider, reply_to: msg.id, also_react: alsoReact }, batch, { escalatedQuietly: true });
    }

    const holding = this.holdingMessage(category, msg, expert, text);
    await this.channel.notifyExpert(c.groupId, expert, brief);
    c.openEscalation = { category, at: now, question: redact(msg.text), msgId: msg.id };
    c.stats.escalations += 1;
    return this.finish(c, { action: "escalate", reply_to: msg.id, text: holding, reason, provider, mentions: expert.id ? [expert.id] : [], also_react: alsoReact }, batch);
  }

  holdingMessage(category, msg, expert, modelText) {
    const who = firstName(msg.senderName);
    const generic = /visa expert/i.test(expert.name);
    const tag = generic ? "your visa expert" : `${expert.id ? `@${expert.name}` : expert.name}, your visa expert,`;
    let text = modelText;
    if (!text) {
      const lead = {
        complaint: `Sorry about this${who ? `, ${who}` : ""}. I've flagged it to ${tag} on priority and they'll get back to you here shortly.`,
        status: `Let me check the latest on this with ${tag.replace(/,$/, "")}. They'll update you here shortly.`,
        human: `Sure${who ? ` ${who}` : ""}, I'm looping in ${tag.replace(/,$/, "")}.`,
        money: `I'll have ${tag} confirm the charges for you here shortly.`,
      }[category];
      text = lead || `This needs a check on your specific case${who ? `, ${who}` : ""}, so I've asked ${tag} to confirm here shortly.`;
    }
    if (!expert.contact || !text.includes(expert.contact)) {
      // The model sometimes writes its own "you can reach X directly" line, with no number or a blank one.
      // Drop it, and add the real contact line only when a contact is configured.
      text = text.replace(/\s*You can (also )?reach [^\n]*?directly[^\n]*?(\.(?=\s|$)|$)/gi, "").trim();
      if (expert.contact) text += `\nYou can also reach ${expert.name} directly on ${expert.contact}.`;
    }
    return text;
  }

  mergeCaseUpdates(c, u) {
    if (!u || typeof u !== "object") return;
    const map = { stage: "stage", country: "country", visa_type: "visaType", travel_dates: "travelDates", submission_city: "submissionCity" };
    for (const [k, field] of Object.entries(map)) {
      if (typeof u[k] === "string" && u[k].trim()) c[field] = redact(u[k].trim()).slice(0, 80);
    }
    if (typeof u.note === "string" && u.note.trim()) {
      c.notes.push(redact(u.note.trim()).slice(0, 200));
      c.notes = c.notes.slice(-30);
    }
  }

  async finish(c, d, batch, extra = {}) {
    const now = this.clock();
    if (d.action === "reply" || d.action === "escalate") {
      const quote = batch.length > 1 || (c.messages.length && c.messages[c.messages.length - 1].id !== d.reply_to) ? d.reply_to : null;
      const sentId = await this.channel.sendText(c.groupId, d.text, { quotedId: quote, mentions: d.mentions || [] });
      c.messages.push({ id: sentId || `bot-${now}`, senderName: this.config.botName, role: "bot", text: d.text, ts: now, attachments: [] });
      c.lastBotAt = now;
      if (d.action === "reply") c.stats.replies += 1;
    } else if (d.action === "react") {
      await this.channel.react(c.groupId, d.reply_to, d.emoji);
      c.stats.reactions += 1;
    } else {
      c.stats.silent += 1;
    }
    // Human touches: an extra reaction on the customer's message, and a 👍 on any file shared in
    // the batch (unless that exact message already got this action's reaction).
    const reacted = new Set(d.action === "react" ? [d.reply_to] : []);
    if (d.also_react && d.reply_to && !reacted.has(d.reply_to) && batch.some((m) => m.id === d.reply_to && m.role !== "bot")) {
      await this.safeReact(c.groupId, d.reply_to, d.also_react);
      reacted.add(d.reply_to);
    }
    for (const m of batch) {
      if (m.attachments?.length && !reacted.has(m.id) && m.role !== "bot") {
        await this.safeReact(c.groupId, m.id, "👍");
        reacted.add(m.id);
      }
    }
    this.store.save(c);
    const record = {
      at: new Date(now).toISOString(),
      groupId: c.groupId,
      action: d.action,
      reason: d.reason || "",
      provider: d.provider || "rules",
      batch: batch.map((m) => ({ id: m.id, role: m.role, text: redact(m.text).slice(0, 200) })),
      ...(d.text ? { text: d.text } : {}),
      ...(d.emoji ? { emoji: d.emoji } : {}),
      ...(d.also_react ? { also_react: d.also_react } : {}),
      ...extra,
    };
    this.store.logDecision(record);
    this.log(record);
    return record;
  }

  async safeReact(groupId, messageId, emoji) {
    try {
      await this.channel.react(groupId, messageId, emoji);
    } catch (e) {
      this.log(`[agent] reaction failed: ${e.message}`);
    }
  }
}
