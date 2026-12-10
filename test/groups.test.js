import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createBulkGroup, createCaseGroup, isNewGroupCommand, parseNewGroupCommand, phoneToJid } from "../src/groups.js";
import { metaFromSubject } from "../src/store.js";

test("recognises the command, not normal chat", () => {
  for (const t of ["/newgroup +91 98200 11223 Rahul Mehta, France, Tourist", "/new group\ncustomer: 9820011223 Rahul", "create group for Rahul Mehta 9820011223 France tourist"]) assert.ok(isNewGroupCommand(t), t);
  for (const t of ["please create the cover letter", "hi", "which group should I join?"]) assert.ok(!isNewGroupCommand(t), t);
});

test("phone numbers: Indian 10-digit gets +91, others keep their code", () => {
  assert.equal(phoneToJid("98200 11223"), "919820011223@s.whatsapp.net");
  assert.equal(phoneToJid("+91 98200-11223"), "919820011223@s.whatsapp.net");
  assert.equal(phoneToJid("09820011223"), "919820011223@s.whatsapp.net");
  assert.equal(phoneToJid("+65 8123 4567"), "6581234567@s.whatsapp.net");
  assert.equal(phoneToJid("12345"), null);
});

test("one-line command", () => {
  const c = parseNewGroupCommand("/newgroup +91 98200 11223 rahul mehta, France, Tourist expert +91 90000 00000");
  assert.deepEqual(c.errors, []);
  assert.equal(c.customerJid, "919820011223@s.whatsapp.net");
  assert.equal(c.customerName, "Rahul Mehta");
  assert.equal(c.country, "France");
  assert.equal(c.countryCode, "FRA");
  assert.equal(c.visaType, "Tourist");
  assert.equal(c.expertJid, "919000000000@s.whatsapp.net");
});

test("natural wording and labelled lines", () => {
  const a = parseNewGroupCommand("create group for Priya Shah 9820011223 for Singapore business visa");
  assert.deepEqual([a.customerName, a.countryCode, a.visaType], ["Priya Shah", "SGP", "Business"]);
  const b = parseNewGroupCommand("/newgroup\ncustomer: +91 98200 11223 Ananya Goyal\ncountry: Italy\nvisa: tourist\nagency: Skyline Tours\ncase: VD-ITA-00234");
  assert.deepEqual([b.customerName, b.countryCode, b.visaType, b.agency, b.caseId], ["Ananya Goyal", "ITA", "Tourist", "Skyline Tours", "VD-ITA-00234"]);
});

test("missing pieces are reported, nothing is guessed", () => {
  const c = parseNewGroupCommand("/newgroup Rahul France");
  assert.ok(c.errors.some((e) => /number/.test(e)));
  const d = parseNewGroupCommand("/newgroup 9820011223 Rahul");
  assert.ok(d.errors.some((e) => /country/.test(e)));
});

function fakeWa({ addStatus = "200", exists = true } = {}) {
  const calls = [];
  return {
    calls,
    onWhatsApp: async (jid) => [{ jid, exists }],
    groupCreate: async (subject, members) => (calls.push(["create", subject, members]), { id: "123@g.us", subject }),
    groupParticipantsUpdate: async (gid, jids, action) => (calls.push([action, jids]), [{ jid: jids[0], status: action === "add" ? addStatus : "200" }]),
    groupInviteCode: async () => "ABCinvite",
    groupUpdateDescription: async (gid, d) => calls.push(["desc", d]),
    sendMessage: async (gid, m) => calls.push(["send", gid, m]),
  };
}
const expert = { id: "919000000000@s.whatsapp.net", name: "your visa expert" };
const counterFile = () => join(mkdtempSync(join(tmpdir(), "grp-")), "counter.json");

test("creates the group: expert admin, customer added, welcome posted, desk picks it up", async () => {
  const wa = fakeWa();
  const cmd = parseNewGroupCommand("/newgroup +91 98200 11223 Rahul Mehta, France, Tourist");
  const r = await createCaseGroup(wa, cmd, { defaultExpert: expert, counterFile: counterFile() });
  assert.ok(r.ok && r.added);
  assert.equal(r.subject, "Visa Desk @ France || Rahul Mehta || VD-FRA-90001");
  assert.equal(metaFromSubject(r.subject).caseId, "VD-FRA-90001");
  assert.ok(/Visa Desk/.test(r.subject)); // matches the default group filter
  assert.deepEqual(wa.calls[0][2], [expert.id]);
  assert.ok(wa.calls.some((c) => c[0] === "add" && c[1][0] === "919820011223@s.whatsapp.net"));
  assert.ok(wa.calls.some((c) => c[0] === "promote" && c[1][0] === expert.id));
  const sent = wa.calls.find((c) => c[0] === "send")[2];
  assert.match(sent.text, /^Hi @919820011223 👋 Welcome to your France visa group, Rahul ji\./);
  assert.match(sent.text, /Travel dates/);
  assert.match(sent.text, /previous Schengen visa/);
  assert.deepEqual(sent.mentions, ["919820011223@s.whatsapp.net", expert.id]);
  assert.ok(!/9820011223/.test(wa.calls.find((c) => c[0] === "desc")[1]), "no phone numbers in the description");
});

test("customer's privacy blocks adding: invite link for the expert, welcome held back", async () => {
  const wa = fakeWa({ addStatus: "403" });
  const r = await createCaseGroup(wa, parseNewGroupCommand("/newgroup 9820011223 Priya Shah, Singapore, Tourist"), { defaultExpert: expert, counterFile: counterFile() });
  assert.ok(r.ok && !r.added);
  assert.equal(r.invite, "https://chat.whatsapp.com/ABCinvite");
  assert.match(r.message, /invite link/);
  assert.ok(!wa.calls.some((c) => c[0] === "send"));
  assert.ok(!/Schengen/.test(r.welcome));
});

test("number not on WhatsApp: no group", async () => {
  const wa = fakeWa({ exists: false });
  const r = await createCaseGroup(wa, parseNewGroupCommand("/newgroup 9820011223 Priya Shah, Japan"), { defaultExpert: expert, counterFile: counterFile() });
  assert.ok(!r.ok);
  assert.ok(!wa.calls.some((c) => c[0] === "create"));
});

test("case numbers count up", async () => {
  const file = counterFile();
  const cmd = parseNewGroupCommand("/newgroup 9820011223 A B, Italy, Tourist");
  const a = await createCaseGroup(fakeWa(), cmd, { defaultExpert: expert, counterFile: file });
  const b = await createCaseGroup(fakeWa(), cmd, { defaultExpert: expert, counterFile: file });
  assert.deepEqual([a.caseId, b.caseId], ["VD-ITA-90001", "VD-ITA-90002"]);
});


test("quick group: adds everyone it can, invite link for blocked, skips bad and non-WhatsApp numbers", async () => {
  const calls = [];
  const wa = {
    onWhatsApp: async (j) => [{ jid: j, exists: !j.startsWith("917777") }],
    groupCreate: async (name, people) => (calls.push(["create", name, people]), { id: "123-456@g.us", participants: people.map((id) => ({ id })) }),
    groupParticipantsUpdate: async (gid, jids, action) => (calls.push([action, jids]), jids.map((jid) => ({ jid, status: jid.startsWith("918888") ? "403" : "200" }))),
    groupInviteCode: async () => "ABC123",
    sendMessage: async (gid, m) => calls.push(["send", m.text]),
  };
  const r = await createBulkGroup(wa, { subject: "  Mehta   family ", numbers: ["98200 11223", "+91 88880 00000", "77770 00000", "123", "98200 11223", "+44 7700 900123"], admins: ["9820011223"], message: "Welcome!" });
  assert.equal(r.ok, true);
  assert.equal(r.subject, "Mehta family");
  assert.deepEqual(r.added, ["+919820011223", "+447700900123"]);
  assert.deepEqual(r.blocked, ["+918888000000"]);
  assert.deepEqual(r.notOnWhatsApp, ["+917777000000"]);
  assert.deepEqual(r.invalid, ["123"]);
  assert.deepEqual(r.admins, ["+919820011223"]);
  assert.equal(r.invite, "https://chat.whatsapp.com/ABC123");
  assert.ok(calls.some((c) => c[0] === "send" && c[1] === "Welcome!"));
  assert.equal((await createBulkGroup(wa, { subject: "", numbers: ["9820011223"] })).ok, false);
  assert.equal((await createBulkGroup(wa, { subject: "x", numbers: ["77770 00000"] })).ok, false);
});
