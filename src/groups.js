// Creates a case group on command: customer + visa expert + the bot, named so the desk picks it up,
// with the welcome and the "confirm your case details" message already posted.
//
// Command (DM to the bot from an admin / the expert, or "Message yourself" on the bot's phone):
//   /newgroup +91 98200 11223 Rahul Mehta, France, Tourist
// or one field per line:
//   /newgroup
//   customer: +91 98200 11223 Rahul Mehta
//   country: France
//   visa: Tourist
//   expert: +91 90000 00000        (optional, default EXPERT_WA_ID)
//   agency: Northstar Holidays     (optional)
//   case: VD-FRA-00827            (optional, otherwise numbered automatically)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const COUNTRIES = {
  france: "FRA", germany: "DEU", italy: "ITA", spain: "ESP", netherlands: "NLD", switzerland: "CHE", austria: "AUT",
  belgium: "BEL", greece: "GRC", portugal: "PRT", czech: "CZE", "czech republic": "CZE", poland: "POL", hungary: "HUN",
  denmark: "DNK", sweden: "SWE", norway: "NOR", finland: "FIN", iceland: "ISL", malta: "MLT", croatia: "HRV",
  singapore: "SGP", japan: "JPN", "united kingdom": "GBR", uk: "GBR", usa: "USA", "united states": "USA", us: "USA",
  canada: "CAN", australia: "AUS", "new zealand": "NZL", dubai: "ARE", uae: "ARE", vietnam: "VNM", thailand: "THA",
  malaysia: "MYS", indonesia: "IDN", "south korea": "KOR", korea: "KOR", china: "CHN", turkey: "TUR", schengen: "SCH",
};
const SCHENGEN = new Set(["FRA", "DEU", "ITA", "ESP", "NLD", "CHE", "AUT", "BEL", "GRC", "PRT", "CZE", "POL", "HUN", "DNK", "SWE", "NOR", "FIN", "ISL", "MLT", "HRV", "SCH"]);
const VISA_TYPES = ["tourist", "business", "student", "work", "transit", "family", "visit", "medical", "conference"];
const title = (s) => s.replace(/\s+/g, " ").trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export function isNewGroupCommand(text = "") {
  return /^\s*(\/new ?group|\/creategroup|create (a )?(new )?(case )?group\b|new (case )?group\s*[:\n-])/i.test(text);
}

// Indian 10-digit numbers get +91; anything else must carry its country code.
export function phoneToJid(raw = "") {
  const plus = String(raw).trim().startsWith("+");
  let d = String(raw).replace(/\D/g, "");
  if (!plus && d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (!plus && d.length === 10) d = `91${d}`;
  if (d.length < (plus ? 8 : 11) || d.length > 15) return null;
  return `${d}@s.whatsapp.net`;
}

const PHONE = /(\+?\d[\d\s-]{8,16}\d)/;

export function parseNewGroupCommand(text = "") {
  const body = text.replace(/^\s*(\/new ?group|\/creategroup|create (a )?(new )?(case )?group( for)?|new (case )?group)\s*[:-]?/i, "").trim();
  const out = { customerName: "", customerPhone: "", country: "", countryCode: "", visaType: "", expertPhone: "", agency: "", caseId: "" };
  const labelled = {};
  for (const line of body.split(/\n/)) {
    const m = line.match(/^\s*(customer|client|applicant|name|phone|number|mobile|country|destination|visa|visa type|type|expert|agency|agent|case|case id|order)\s*[:=-]\s*(.+)$/i);
    if (m) labelled[m[1].toLowerCase()] = m[2].trim();
  }
  let rest = body;
  if (Object.keys(labelled).length) {
    const who = labelled.customer || labelled.client || labelled.applicant || "";
    const phone = (who.match(PHONE) || [])[1] || labelled.phone || labelled.number || labelled.mobile || "";
    out.customerPhone = phone;
    out.customerName = (labelled.name || who.replace(PHONE, "")).replace(/[,|]/g, " ").trim();
    out.country = labelled.country || labelled.destination || "";
    out.visaType = labelled["visa type"] || labelled.visa || labelled.type || "";
    out.expertPhone = labelled.expert || "";
    out.agency = labelled.agency || labelled.agent || "";
    out.caseId = labelled["case id"] || labelled.case || labelled.order || "";
    rest = "";
  }
  if (rest) {
    // One line: "<phone> <name>, <country>, <visa type>" in any order; "expert <phone>" optional.
    const exp = rest.match(/expert\s*[:=-]?\s*(\+?\d[\d\s-]{8,16}\d)/i);
    if (exp) {
      out.expertPhone = exp[1];
      rest = rest.replace(exp[0], " ");
    }
    const cid = rest.match(/\bVD[\s-]*[A-Z]{3}[\s-]*\d{3,6}\b/i);
    if (cid) {
      out.caseId = cid[0];
      rest = rest.replace(cid[0], " ");
    }
    const ph = rest.match(PHONE);
    if (ph) {
      out.customerPhone = ph[1];
      rest = rest.replace(ph[1], " ");
    }
    const lower = ` ${rest.toLowerCase().replace(/[,|]/g, " ")} `;
    const country = Object.keys(COUNTRIES).sort((a, b) => b.length - a.length).find((k) => lower.includes(` ${k} `));
    if (country) {
      out.country = country;
      rest = rest.replace(new RegExp(`\\b${country}\\b`, "i"), " ");
    }
    const visa = VISA_TYPES.find((v) => new RegExp(`\\b${v}\\b`, "i").test(rest));
    if (visa) {
      out.visaType = visa;
      rest = rest.replace(new RegExp(`\\b${visa}( visa)?\\b`, "i"), " ");
    }
    out.customerName = rest.replace(/\b(for|visa|customer|named?|number|no\.?|phone|and|with)\b/gi, " ").replace(/[,|:]/g, " ").replace(/\s+/g, " ").trim();
  }

  const errors = [];
  out.customerJid = phoneToJid(out.customerPhone);
  if (!out.customerJid) errors.push("the customer's WhatsApp number (with country code if not Indian)");
  if (out.expertPhone) {
    out.expertJid = phoneToJid(out.expertPhone);
    if (!out.expertJid) errors.push("a valid expert number");
  }
  out.customerName = title(out.customerName || "");
  if (!out.customerName) errors.push("the customer's name");
  const ckey = out.country.toLowerCase().trim();
  out.countryCode = COUNTRIES[ckey] || (/^[a-z]{3}$/i.test(ckey) ? ckey.toUpperCase() : "");
  out.country = out.country ? title(out.country) : "";
  if (!out.country) errors.push("the destination country");
  out.visaType = out.visaType ? title(out.visaType) : "";
  out.agency = out.agency ? out.agency.trim() : "";
  if (out.caseId) {
    const m = out.caseId.match(/([A-Z]{3})[\s-]*(\d{3,6})/i);
    out.caseId = m ? `VD-${m[1].toUpperCase()}-${m[2]}` : "";
  }
  return { ...out, errors };
}

// Case numbers for groups the bot creates: the desk-<CC>-9xxxx, so they never clash with existing orders.
export function nextCaseId(countryCode, file) {
  let state = { next: 90001 };
  try {
    if (existsSync(file)) state = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  const id = `VD-${countryCode || "XXX"}-${String(state.next).padStart(5, "0")}`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ next: state.next + 1 }, null, 2));
  return id;
}

export function groupSubject({ country, countryCode, caseId, customerName, agency }) {
  // Same shape as the existing desk groups: "Visa Desk @ <country> || <agency or customer> || <case id>"
  return `Visa Desk @ ${country || countryCode} || ${agency || customerName} || ${caseId}`.slice(0, 100);
}

export function welcomeText({ customerName, customerJid, expertJid, expertName, country, countryCode, visaType, travelDates, expensesBy, occupation, submissionCity, previousVisas }) {
  const first = customerName.split(" ")[0];
  const at = (jid) => (jid ? `@${jid.split("@")[0]}` : "");
  // A WhatsApp mention already shows the person's name, so don't repeat it next to the tag.
  const expert = expertJid ? at(expertJid) : expertName || "your visa expert";
  const lines = [
    customerJid ? `Hi ${at(customerJid)} 👋 Welcome to your ${country} visa group, ${first} ji.` : `Hi ${first} ji 👋 Welcome to your ${country} visa group.`,
    `${expert} is your visa expert and single point of contact here: checklist, document verification, application draft and updates. I'm the desk assistant and will help with quick questions.`,
    "",
    // Details the team already has are shown for confirmation; only the rest are asked.
    travelDates || expensesBy || occupation || submissionCity ? "To prepare your personalised checklist, kindly confirm these details (correct anything that's different) and fill in the rest:" : "To prepare your personalised checklist, kindly confirm:",
    `1. Destination country: ${country}`,
    `2. Visa type: ${visaType || "Tourist / Business / Other"}`,
    `3. Travel dates: ${travelDates || "From – To"}`,
    `4. Travel expenses borne by: ${expensesBy || "Self / Sponsor / Other"}`,
    `5. Occupation of the person bearing the expenses${occupation ? `: ${occupation}` : ""}`,
    `6. Visa submission city in India${submissionCity ? `: ${submissionCity}` : ""}`,
  ];
  if (SCHENGEN.has(countryCode)) lines.push(previousVisas ? `7. Previous visas: ${previousVisas} (please share copies)` : "7. Any previous Schengen visa? If yes, the country, visa type, validity and a copy");
  return lines.join("\n");
}

// `wa` is a Baileys socket (or a fake in tests). Returns a summary for the person who sent the command.
// Quick group: any name, any list of numbers. Checks each number is on WhatsApp, creates the group
// with everyone it can add, makes an invite link for anyone whose privacy settings block being added,
// optionally makes some members admins and posts a first message.
export async function createBulkGroup(wa, { subject, numbers = [], admins = [], message = "", log = () => {} }) {
  const name = String(subject || "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!name) return { ok: false, message: "Give the group a name." };
  const wanted = [...new Set(numbers.map((n) => phoneToJid(String(n))).filter(Boolean))];
  const bad = numbers.filter((n) => String(n).trim() && !phoneToJid(String(n)));
  if (!wanted.length) return { ok: false, message: "Add at least one valid WhatsApp number." };
  if (wanted.length > 256) return { ok: false, message: "WhatsApp groups are limited; add at most 256 numbers at once." };

  // Which numbers actually have WhatsApp.
  const checks = await Promise.all(wanted.map((j) => wa.onWhatsApp(j).then((r) => r?.[0]).catch(() => null)));
  const onWa = [];
  const notOnWa = [];
  checks.forEach((c, i) => (c && c.exists === false ? notOnWa : onWa).push(c?.jid || wanted[i]));
  if (!onWa.length) return { ok: false, message: `None of these numbers are on WhatsApp: ${notOnWa.map((j) => `+${j.split("@")[0]}`).join(", ")}` };

  // Create with the first person, then add the rest: the add call reports each person's status
  // (200 added, 409 already in, 403 privacy settings block, 408 recently left the group).
  const [first, ...rest] = onWa;
  const meta = await wa.groupCreate(name, [first]);
  const gid = meta.id;
  log(`[groups] quick group ${gid} "${name}" for ${onWa.length} number(s)`);
  const firstIn = (meta.participants || []).length === 0 || (meta.participants || []).some((p) => String(p.id || p.jid || "").split(/[:@]/)[0] === first.split("@")[0] || String(p.phoneNumber || "").startsWith(first.split("@")[0]));
  const added = firstIn ? [first] : [];
  const blocked = firstIn ? [] : [first];
  if (rest.length) {
    const res = (await wa.groupParticipantsUpdate(gid, rest, "add").catch(() => rest.map(() => ({ status: "500" })))) || [];
    const num = (x) => String(x || "").split(/[:@]/)[0];
    rest.forEach((j, i) => {
      const r = res.find((x) => num(x?.jid) === num(j)) || res[i];
      (["200", "409"].includes(String(r?.status ?? "200")) ? added : blocked).push(j);
    });
  }
  let invite = "";
  if (blocked.length) invite = `https://chat.whatsapp.com/${await wa.groupInviteCode(gid).catch(() => "")}`;

  const adminJids = admins.map((n) => phoneToJid(String(n))).filter((j) => j && added.includes(j));
  if (adminJids.length) await wa.groupParticipantsUpdate(gid, adminJids, "promote").catch(() => {});
  if (message.trim()) await wa.sendMessage(gid, { text: message.trim().slice(0, 2000) }).catch(() => {});

  const plus = (j) => `+${j.split("@")[0]}`;
  return {
    ok: true,
    groupId: gid,
    subject: name,
    added: added.map(plus),
    blocked: blocked.map(plus),
    notOnWhatsApp: notOnWa.map(plus),
    invalid: bad.map(String),
    admins: adminJids.map(plus),
    invite: blocked.length ? invite : "",
    message: `Group "${name}" created with ${added.length} member(s).`,
  };
}

export async function createCaseGroup(wa, cmd, { defaultExpert = {}, counterFile, log = () => {} }) {
  const expertJid = cmd.expertJid || (defaultExpert.id?.includes("@") ? defaultExpert.id : null);
  const expertName = defaultExpert.name || "your visa expert";

  const [check] = (await wa.onWhatsApp(cmd.customerJid).catch(() => [])) || [];
  if (check && check.exists === false) return { ok: false, message: `❌ ${cmd.customerJid.split("@")[0]} is not on WhatsApp. No group created.` };
  const customerJid = check?.jid || cmd.customerJid;

  const caseId = cmd.caseId || nextCaseId(cmd.countryCode, counterFile);
  const subject = groupSubject({ ...cmd, caseId });

  // Create with the expert first (a group needs one member), then add the customer so we can
  // see whether their privacy settings allowed it.
  const first = expertJid ? [expertJid] : [customerJid];
  const meta = await wa.groupCreate(subject, first);
  const gid = meta.id;
  log(`[groups] created ${gid} "${subject}"`);

  let added = !expertJid;
  let invite = "";
  if (expertJid) {
    const res = (await wa.groupParticipantsUpdate(gid, [customerJid], "add").catch((e) => [{ status: String(e?.output?.statusCode || 500) }])) || [];
    const status = String(res[0]?.status ?? "200");
    added = status === "200" || status === "409";
    if (!added) {
      invite = `https://chat.whatsapp.com/${await wa.groupInviteCode(gid)}`;
      log(`[groups] customer could not be added directly (status ${status}); invite link made`);
    }
    await wa.groupParticipantsUpdate(gid, [expertJid], "promote").catch(() => {});
  }

  const description = [`Case ${caseId}`, `${cmd.country}${cmd.visaType ? ` · ${cmd.visaType}` : ""}`, `Customer: ${cmd.customerName}`, cmd.agency && `Agency: ${cmd.agency}`].filter(Boolean).join("\n");
  await wa.groupUpdateDescription?.(gid, description).catch(() => {});

  const text = welcomeText({ ...cmd, customerJid, expertJid, expertName });
  const mentions = [customerJid, expertJid].filter(Boolean);
  if (added) {
    const sent = await wa.sendMessage(gid, { text, mentions });
    // Pin the case-details questions for 7 days so they stay on top of the chat.
    if (sent?.key) await wa.sendMessage(gid, { pin: sent.key, type: 1, time: 604800 }).catch(() => {});
  }

  const message = [
    `✅ Group created: ${subject}`,
    added ? `Customer ${cmd.customerName} added${expertJid ? ", expert made admin" : ""}, welcome message posted.` : `⚠️ ${cmd.customerName}'s privacy settings don't allow being added. Send them this invite link: ${invite}\nI'll post the welcome message when they join.`,
    !expertJid ? "ℹ️ No expert number set (EXPERT_WA_ID), so only the customer was added." : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { ok: true, groupId: gid, subject, caseId, added, invite, welcome: added ? "" : text, mentions, message };
}
