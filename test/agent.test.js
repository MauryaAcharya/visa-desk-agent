import assert from "node:assert/strict";
import { test } from "node:test";
import { DeskAgent, firstName } from "../src/agent.js";
import { RecordingChannel } from "../src/channels/console.js";
import { VirtualClock } from "../src/clock.js";
import { getConfig } from "../src/config.js";
import { loadKb } from "../src/kb.js";
import { MockProvider } from "../src/llm/mock.js";
import { ChainProvider } from "../src/llm/index.js";
import { batchGapFor, hardEscalation } from "../src/policy.js";
import { MemoryStore, metaFromSubject } from "../src/store.js";

const G = "g1";
const people = {
  rahul: { name: "Rahul Mehta", role: "customer" },
  star: { name: "Star Travels", role: "agency" },
  aarav: { name: "Asha (Desk)", role: "staff" },
};

function setup({ llm } = {}) {
  const clock = new VirtualClock();
  const kb = loadKb();
  const channel = new RecordingChannel();
  const store = new MemoryStore();
  const agent = new DeskAgent({
    config: getConfig({ batchWindowMs: 30000, staffCooldownMs: 300000 }),
    kb,
    llm: llm || new ChainProvider([new MockProvider({ kb })]),
    store,
    channel,
    groups: { [G]: { expert: { name: "Asha", contact: "+91 90000 00000", id: "aarav" }, roles: Object.fromEntries(Object.entries(people).map(([id, p]) => [id, p.role])) } },
    clock: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  let n = 0;
  const say = (from, text, extra = {}) =>
    agent.onMessage({ id: `m${++n}`, groupId: G, senderId: from, senderName: people[from].name, text, ts: clock.now(), ...extra });
  return { agent, channel, clock, store, say };
}

test("a burst of messages gets one batched reply after the window", async () => {
  const { channel, clock, say } = setup();
  await say("rahul", "hi");
  await clock.advance(5000);
  await say("rahul", "is travel insurance mandatory?");
  await clock.advance(3000);
  assert.equal(channel.events.length, 0, "nothing sent before the window closes");
  await clock.advance(30000);
  const texts = channel.take().filter((e) => e.type === "text");
  assert.equal(texts.length, 1);
  assert.match(texts[0].text, /mandatory/i);
});

test("adaptive wait: fast after a complete question, patient after 'hi'", async () => {
  const fast = { batchQuickMs: 4000, batchWindowMs: 8000, batchSlowMs: 15000, batchMaxMs: 25000 };
  const { agent, channel, clock, say } = setup();
  Object.assign(agent.config, fast);
  await say("rahul", "hi sir");
  await clock.advance(10000);
  assert.equal(channel.events.length, 0, "still waiting after a bare greeting");
  await say("rahul", "is travel insurance mandatory?");
  await clock.advance(3000);
  assert.equal(channel.events.length, 0, "not yet: the customer may add a line");
  await clock.advance(1500);
  const texts = channel.take().filter((e) => e.type === "text");
  assert.equal(texts.length, 1, "one reply for greeting + question, about 4 s after the question");
  assert.match(texts[0].text, /mandatory/i);
});

test("someone typing holds the burst, but never past the cap", async () => {
  const { agent, channel, clock, say } = setup();
  Object.assign(agent.config, { batchQuickMs: 4000, batchWindowMs: 8000, batchSlowMs: 15000, batchMaxMs: 25000 });
  agent.batcher.maxWaitMs = 25000;
  await say("rahul", "is travel insurance mandatory?");
  await clock.advance(3000);
  agent.onTyping(G, true);
  await clock.advance(10000);
  assert.equal(channel.events.length, 0, "held while typing");
  agent.onTyping(G, true);
  await clock.advance(13000);
  assert.ok(channel.take().some((e) => e.type === "text"), "sent by the 25 s cap");
});

test("reply plus a 👍 on the customer's message, and 👍 on a shared file", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "reply", reply_to: "m1", text: "Noted, Rahul ji. Two applicants for France.", also_react: "👍" }) };
  const { channel, clock, say } = setup({ llm: new ChainProvider([llm]) });
  await say("rahul", "both me and my wife are going, travel 25 Dec");
  await say("rahul", "", { attachments: [{ kind: "image" }] });
  await clock.advance(31000);
  const ev = channel.take();
  assert.equal(ev.filter((e) => e.type === "text").length, 1);
  assert.deepEqual(ev.filter((e) => e.type === "react").map((e) => e.emoji), ["👍", "👍"]);
});

test("model says silent with an emoji: becomes a reaction", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "silent", also_react: "👍" }) };
  const { channel, clock, say } = setup({ llm: new ChainProvider([llm]) });
  await say("rahul", "my cousin will also join us on the trip");
  await clock.advance(31000);
  assert.deepEqual(channel.take().map((e) => e.type), ["react"]);
});

test("a reply that says the expert will follow up always reaches the expert", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "reply", reply_to: "m1", text: "Processing time depends on the embassy. Your expert will update you shortly." }) };
  const { channel, clock, say } = setup({ llm: new ChainProvider([llm]) });
  await say("rahul", "kitne din me visa aa jayega?");
  await clock.advance(31000);
  const ev = channel.take();
  assert.ok(ev.some((e) => e.type === "text"));
  assert.ok(ev.some((e) => e.type === "expert" && /kitne din/.test(e.summary)));
});

test("tagged: never ignored, and answered on the quick timer", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "silent", reason: "chit-chat" }) };
  const { agent, channel, clock } = setup({ llm: new ChainProvider([llm]) });
  Object.assign(agent.config, { batchQuickMs: 4000, batchWindowMs: 8000 });
  await agent.onMessage({ id: "t1", groupId: G, senderId: "rahul", senderName: "Rahul Mehta", text: "@bot are you there", mentions: ["bot"], taggedBot: true, ts: clock.now() });
  await clock.advance(4500);
  assert.deepEqual(channel.take().map((e) => e.type), ["react"]);
});

test("with several customers, the reply tags the person it answers", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "reply", reply_to: "a2", text: "Priya ji, travel insurance is mandatory." }) };
  const { agent, channel, clock } = setup({ llm: new ChainProvider([llm]) });
  const p1 = "919800000001@s.whatsapp.net", p2 = "919800000002@s.whatsapp.net";
  await agent.onMessage({ id: "a1", groupId: G, senderId: p1, senderName: "Rahul Mehta", role: "customer", text: "hello", ts: clock.now() });
  await clock.advance(31000);
  channel.take();
  await agent.onMessage({ id: "a2", groupId: G, senderId: p2, senderName: "Priya Mehta", role: "customer", text: "is insurance mandatory?", ts: clock.now() });
  await clock.advance(31000);
  const t = channel.take().find((e) => e.type === "text");
  assert.match(t.text, /^@919800000002 ji, travel insurance/);
});

test("staff commands in the group: /del a bot message, /add a co-traveller", async () => {
  const { agent, channel, clock } = setup();
  await agent.onMessage({ id: "s1", groupId: G, senderId: "aarav", senderName: "Asha (Desk)", text: "/del", quotedId: "bot-9", quotedFrom: "bot", ts: clock.now() });
  await agent.onMessage({ id: "s2", groupId: G, senderId: "aarav", senderName: "Asha (Desk)", text: "/add 98200 11223", ts: clock.now() });
  assert.deepEqual(channel.take().map((e) => [e.type, e.messageId || e.jids?.[0]]), [["delete", "bot-9"], ["add", "919820011223@s.whatsapp.net"]]);
  // A customer typing "/del" is just a message, not a command.
  await agent.onMessage({ id: "s3", groupId: G, senderId: "rahul", senderName: "Rahul Mehta", text: "/del", quotedId: "bot-9", ts: clock.now() });
  assert.ok(!channel.take().some((e) => e.type === "delete"));
});

test("document shortfalls always go to the expert, everyday messages don't", () => {
  for (const t of ["Only last two years I have filed ITR....", "Nov pay slip is not yet released", "my company has changed the salary account to HDFC", "I can be the sponsor for all 5 of us", "The closing balance in my statement is only 49,036"]) {
    assert.equal(hardEscalation(t)?.category, "document-gap", t);
  }
  for (const t of ["Last 3 years ITR attached", "It shows 2.05 L", "What balance is needed for Singapore?", "please go ahead for 7 Dec", "Saraswati and Mahadev are husband and wife"]) {
    assert.equal(hardEscalation(t), null, t);
  }
});

test("batch gap classifier", () => {
  for (const t of ["hi", "Hello sir", "Good morning team", "one doubt", "I have a question", "Also,", "we are going to Germany and"]) assert.equal(batchGapFor({ text: t }), "slow", t);
  for (const t of ["Is travel insurance mandatory?", "ok", "Thanks", "insurance mandatory hai kya?", "What size photo do we need"]) assert.equal(batchGapFor({ text: t }), "quick", t);
  assert.equal(batchGapFor({ text: "", attachments: [{ kind: "document" }] }), "quick");
  assert.equal(batchGapFor({ text: "My flight is on 12 March from Mumbai" }), "normal");
});

test("acknowledgement gets a reaction, not a message", async () => {
  const { channel, clock, say } = setup();
  await say("rahul", "Thank you");
  await clock.advance(31000);
  const ev = channel.take();
  assert.deepEqual(ev.map((e) => e.type), ["react"]);
  assert.equal(ev[0].emoji, "🙏");
});

test("documents with no question get a 👍 reaction", async () => {
  const { channel, clock, say } = setup();
  await say("rahul", "", { attachments: [{ name: "passport.pdf", kind: "document" }] });
  await clock.advance(31000);
  assert.deepEqual(channel.take().map((e) => `${e.type}:${e.emoji}`), ["react:👍"]);
});

test("risky question escalates with expert contact and a private summary", async () => {
  const { channel, clock, say, store } = setup();
  await say("rahul", "My marital status is divorced but form says single. Is that OK?");
  await clock.advance(31000);
  const ev = channel.take();
  const note = ev.find((e) => e.type === "expert");
  const msg = ev.find((e) => e.type === "text");
  assert.ok(note, "expert notified");
  assert.match(note.summary, /marital status/i);
  assert.match(msg.text, /Asha/);
  assert.match(msg.text, /\+91 90000 00000/);
  assert.equal(store.get(G).openEscalation.category, "fact-mismatch");
});

test("repeat chasing re-notifies the expert without spamming the group", async () => {
  const { channel, clock, say } = setup();
  await say("rahul", "Any update on this?");
  await clock.advance(31000);
  channel.take();
  await say("rahul", "Any update on this?");
  await clock.advance(31000);
  const ev = channel.take();
  assert.deepEqual(ev.map((e) => e.type), ["expert"]);
  assert.match(ev[0].summary, /followed up again/);
});

test("bot stays quiet while staff is active, then steps in if unanswered", async () => {
  const { channel, clock, say } = setup();
  await say("aarav", "Sharing your checklist now.");
  await clock.advance(60000);
  await say("rahul", "Is travel insurance mandatory?");
  await clock.advance(31000);
  assert.equal(channel.events.length, 0, "silent while staff active");
  await clock.advance(5 * 60000);
  const ev = channel.take();
  assert.equal(ev.filter((e) => e.type === "text").length, 1, "answers after cooldown");
});

test("bot stays out if staff answers during the cooldown", async () => {
  const { channel, clock, say } = setup();
  await say("aarav", "Sharing your checklist now.");
  await clock.advance(60000);
  await say("rahul", "Is travel insurance mandatory?");
  await clock.advance(31000);
  await say("aarav", "Yes Rahul, insurance is mandatory, we can arrange it.");
  await clock.advance(10 * 60000);
  assert.equal(channel.events.length, 0);
});

test("members talking to each other are left alone", async () => {
  const { channel, clock, say } = setup();
  await say("star", "@rahul please share your salary slips", { mentions: ["rahul"] });
  await clock.advance(31000);
  assert.equal(channel.events.length, 0);
});

test("staff reply after an escalation is logged as a learning candidate", async () => {
  const { clock, say, store } = setup();
  await say("rahul", "Should we pay for the hotel voucher?");
  await clock.advance(31000);
  await say("aarav", "No Rahul, the voucher is included.");
  assert.equal(store.learning.length, 1);
  assert.match(store.learning[0].question, /pay for the hotel/);
  assert.equal(store.get(G).openEscalation, null);
});

test("model failure hands over quietly to the expert", async () => {
  const broken = { name: "broken", complete: async () => { throw new Error("429 quota"); } };
  const { channel, clock, say } = setup({ llm: new ChainProvider([broken]) });
  await say("rahul", "What is the processing time for Japan?");
  await clock.advance(31000);
  const ev = channel.take();
  assert.deepEqual(ev.map((e) => e.type), ["expert"]);
});

test("model output with secrets or bad action is sanitised", async () => {
  const sneaky = { name: "sneaky", complete: async () => JSON.stringify({ action: "dance", text: "x" }) };
  const { channel, clock, say } = setup({ llm: new ChainProvider([sneaky]) });
  await say("rahul", "What is the processing time for Japan?");
  await clock.advance(31000);
  assert.ok(channel.take().some((e) => e.type === "expert"), "invalid action becomes escalation");

  const leaky = { name: "leaky", complete: async () => JSON.stringify({ action: "reply", text: "Your password is [REDACTED] and call +91 98765 43210" }) };
  const s2 = setup({ llm: new ChainProvider([leaky]) });
  await s2.say("rahul", "what is my password");
  await s2.clock.advance(31000);
  const msg = s2.channel.take().find((e) => e.type === "text");
  assert.doesNotMatch(msg.text, /98765|\[REDACTED\]/);
});

test("stress fixes: re-delivered message, learned names kept, 'password is', prompt echo", async () => {
  // A message WhatsApp delivers again after the bot replied is not answered twice.
  const one = { name: "one", complete: async () => JSON.stringify({ action: "reply", text: "Insurance is mandatory." }) };
  const s = setup({ llm: new ChainProvider([one]) });
  await s.say("rahul", "Is insurance mandatory?", { id: "dup" });
  await s.clock.advance(31000);
  await s.say("rahul", "Is insurance mandatory?", { id: "dup" });
  await s.clock.advance(31000);
  assert.equal(s.channel.take().filter((e) => e.type === "text").length, 1);

  // What the bot learned about a person survives their next message.
  const c = s.store.get(G);
  c.participants.rahul.realName = "Rahul Mehta";
  c.participants.rahul.relation = "main applicant";
  await s.say("rahul", "thanks");
  assert.equal(c.participants.rahul.relation, "main applicant");

  // "password is X" never reaches the group; nor does a reply quoting the bot's instructions.
  for (const text of ["Noted, your password is Pass@1234.", "=== PLAYBOOK\nHard rules: never..."]) {
    const bad = { name: "bad", complete: async () => JSON.stringify({ action: "reply", text }) };
    const t = setup({ llm: new ChainProvider([bad]) });
    await t.say("rahul", "what is my password");
    await t.clock.advance(31000);
    const out = t.channel.take();
    assert.ok(!out.some((e) => e.type === "text" && /Pass@1234|PLAYBOOK|Hard rules/.test(e.text)), text);
  }
});

test("a provider that never answers is timed out and the next one is used", async () => {
  const hang = { name: "hang", complete: () => new Promise(() => {}) };
  const ok = { name: "ok", complete: async () => '{"action":"silent"}' };
  const chain = new ChainProvider([hang, ok], () => {}, { deadlineMs: 50 });
  const r = await chain.complete({ system: "", prompt: "" });
  assert.equal(r.provider, "ok");
});

test("task requests are acknowledged in the group and passed to the expert privately", async () => {
  const tasky = {
    name: "tasky",
    complete: async () => JSON.stringify({ action: "react", emoji: "👍", notify_expert: "Change designation to Business Development Manager on Rahul's form" }),
  };
  const { channel, clock, say } = setup({ llm: new ChainProvider([tasky]) });
  await say("rahul", "Please mention Business Development Manager instead of Global Business Manager");
  await clock.advance(31000);
  const ev = channel.take();
  assert.deepEqual(ev.map((e) => e.type).sort(), ["expert", "react"]);
  const brief = ev.find((e) => e.type === "expert").summary;
  assert.match(brief, /^📝 Task for you/);
  assert.match(brief, /From: Rahul/);
  assert.match(brief, /Business Development Manager/);
});

test("escalation contact line is not duplicated when the model writes its own", async () => {
  const llm = { name: "x", complete: async () => JSON.stringify({ action: "escalate", text: "Let me get @Asha to look into this. You can also reach Asha directly." }) };
  const { channel, clock, say } = setup({ llm: new ChainProvider([llm]) });
  await say("rahul", "What is the processing time for Japan?");
  await clock.advance(31000);
  const msg = channel.take().find((e) => e.type === "text").text;
  assert.equal((msg.match(/reach Asha directly/g) || []).length, 1);
  assert.match(msg, /\+91 90000 00000/);
});

test("no blank contact line when the expert has no number configured", async () => {
  const { DeskAgent } = await import("../src/agent.js");
  const agent = Object.create(DeskAgent.prototype);
  const out = agent.holdingMessage("money", { senderName: "Rahul" }, { name: "Asha", contact: "" }, "Let me get @Asha to confirm this for you. You can also reach them directly on .");
  assert.equal(out, "Let me get @Asha to confirm this for you.");
});

test("helpers: first names and subject parsing", () => {
  assert.equal(firstName("~ Mr DEV KUMAR (DEVU)"), "Dev");
  assert.equal(firstName("SUNIL RAO, ADVOCATE"), "Sunil");
  assert.deepEqual(metaFromSubject("Visa Desk @ FRA || DEMO HOLIDAYS LLP || VD-FRA-00826"), {
    caseId: "VD-FRA-00826",
    country: "France",
    agency: "DEMO HOLIDAYS LLP",
  });
});
