// Desk console: a small local web app (http://localhost:4610) for the team to add clients and
// experts, create case groups, see live cases and give the bot facts, without typing client data
// into a chat. Binds to 127.0.0.1 only; client numbers never leave this machine.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES, groupSubject, phoneToJid, welcomeText } from "../groups.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const id = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();
// Capitalise the first letter of each word only; leave the rest as typed ("D'souza", "McDonald").
const title = (s = "") => String(s).replace(/\s+/g, " ").trim().replace(/(^|\s)(\p{Ll})/gu, (m, sp, c) => sp + c.toUpperCase());
const digits = (p = "") => String(p).replace(/\D/g, "").slice(-10);
const MAX_MESSAGE = 2000;

function jsonFile(file, fallback) {
  return {
    read: () => {
      try {
        return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
      } catch {
        return fallback;
      }
    },
    write: (v) => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(v, null, 2));
    },
  };
}

const CASE_FIELDS = ["country", "visa_type", "travel_dates", "submission_city", "travellers", "expenses_by", "occupation", "previous_visas", "appointment", "stage", "note"];

export function startConsole({ agent, store, channel, dataDir, port = 4610, defaultExpert = {}, log = console.log }) {
  const clients = jsonFile(join(dataDir, "clients.json"), []);
  const experts = jsonFile(join(dataDir, "experts.json"), []);
  if (!experts.read().length && defaultExpert.id) {
    experts.write([{ id: id(), name: defaultExpert.name && !/your visa expert/i.test(defaultExpert.name) ? defaultExpert.name : "Visa expert", phone: `+${defaultExpert.id.split("@")[0]}`, isDefault: true, createdAt: now() }]);
  }
  const html = () => readFileSync(join(HERE, "console.html"), "utf8");
  const creating = new Set(); // client ids whose group is being created right now
  let creatingQuick = false;

  // Only real case groups can be read, messaged or given facts: never a private chat or a made-up id.
  const knownGroup = (raw) => {
    let gid;
    try {
      gid = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (!/^[\d-]+@g\.us$/.test(gid)) return null;
    const live = channel.subjects?.has?.(gid) && channel.isAllowedGroup?.(gid, channel.subjects.get(gid));
    const saved = store.cases?.has?.(gid) || clients.read().some((x) => x.groupId === gid) || existsSync(join(dataDir, "cases", `${gid.replace(/[^\w.-]+/g, "_")}.json`));
    return live || saved ? gid : null;
  };

  const expertFor = (client) => {
    const list = experts.read();
    const e = list.find((x) => x.id === client.expertId) || list.find((x) => x.isDefault) || list[0];
    return e ? { name: e.name, jid: phoneToJid(e.phone), phone: e.phone } : { name: "your visa expert", jid: null, phone: "" };
  };

  const toCmd = (c) => {
    const ckey = (c.country || "").toLowerCase().trim();
    return {
      customerName: title(c.name),
      customerJid: phoneToJid(c.phone),
      country: title(c.country),
      countryCode: COUNTRIES[ckey] || (/^[a-z]{3}$/i.test(ckey) ? ckey.toUpperCase() : ckey.slice(0, 3).toUpperCase()),
      visaType: title(c.visaType || ""),
      agency: (c.agency || "").trim(),
      caseId: c.caseId || "",
      travelDates: c.travelDates || "",
      expensesBy: c.expensesBy || "",
      occupation: c.occupation || "",
      submissionCity: c.submissionCity || "",
      previousVisas: c.previousVisas || "",
    };
  };

  const validate = (c) => {
    const errors = [];
    if (!c.name?.trim()) errors.push("Client name is required.");
    if (!phoneToJid(c.phone || "")) errors.push("Enter a valid WhatsApp number (10 digits for India, or with + and country code).");
    if (!c.country?.trim()) errors.push("Destination country is required.");
    return errors;
  };

  const caseSummary = (gid) => {
    const c = store.get(gid);
    const last = c.messages[c.messages.length - 1];
    return {
      groupId: gid,
      subject: channel.subjects?.get(gid) || c.subject || "",
      caseId: c.caseId,
      country: c.country,
      visaType: c.visaType,
      stage: c.stage,
      travelDates: c.travelDates,
      travellers: c.travellers,
      openEscalation: c.openEscalation?.category || null,
      stats: c.stats,
      messages: c.messages.length,
      lastAt: last?.ts || 0,
      lastText: last ? `${last.senderName}: ${last.text || (last.attachments?.length ? "[file]" : "")}`.slice(0, 120) : "",
    };
  };

  const listCases = () => {
    const dir = join(dataDir, "cases");
    const ids = new Set([...(store.cases?.keys?.() || [])]);
    if (existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        if (!f.endsWith(".json")) continue;
        try {
          ids.add(JSON.parse(readFileSync(join(dir, f), "utf8")).groupId);
        } catch {}
      }
    }
    return [...ids].filter(Boolean).map(caseSummary).sort((a, b) => b.lastAt - a.lastAt);
  };

  const routes = [
    ["GET", /^\/$/, (req, res) => send(res, 200, html(), "text/html; charset=utf-8")],
    [
      "GET",
      /^\/api\/status$/,
      () => ({
        connected: !!channel.connected,
        number: channel.me ? `+${channel.me.split("@")[0]}` : null,
        brain: agent.llm?.name?.split(" ->")[0] || "",
        activeGroups: [...(channel.subjects?.entries?.() || [])].filter(([gid, s]) => channel.isAllowedGroup?.(gid, s)).length,
        cases: listCases().length,
        clients: clients.read().length,
        experts: experts.read().length,
      }),
    ],
    ["GET", /^\/api\/experts$/, () => experts.read()],
    [
      "POST",
      /^\/api\/experts$/,
      (req, res, body) => {
        if (!body.name?.trim() || !phoneToJid(body.phone || "")) return [400, { error: "Expert name and a valid WhatsApp number are required." }];
        const list = experts.read();
        const e = { id: id(), name: title(body.name), phone: `+${phoneToJid(body.phone).split("@")[0]}`, isDefault: !list.length || !!body.isDefault, createdAt: now() };
        if (e.isDefault) list.forEach((x) => (x.isDefault = false));
        experts.write([...list, e]);
        return e;
      },
    ],
    [
      "POST",
      /^\/api\/experts\/(\w+)\/default$/,
      (req, res, body, [, eid]) => {
        const list = experts.read().map((x) => ({ ...x, isDefault: x.id === eid }));
        experts.write(list);
        return { ok: true };
      },
    ],
    [
      "DELETE",
      /^\/api\/experts\/(\w+)$/,
      (req, res, body, [, eid]) => {
        experts.write(experts.read().filter((x) => x.id !== eid));
        return { ok: true };
      },
    ],
    ["GET", /^\/api\/clients$/, () => clients.read().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))],
    [
      "POST",
      /^\/api\/clients$/,
      (req, res, body) => {
        const errors = validate(body);
        if (errors.length) return [400, { error: errors.join(" ") }];
        const list = clients.read();
        const fields = ["name", "phone", "country", "visaType", "travelDates", "travellers", "expensesBy", "occupation", "submissionCity", "previousVisas", "agency", "expertId", "notes"];
        const clean = Object.fromEntries(fields.map((f) => [f, typeof body[f] === "string" ? body[f].trim() : ""]));
        clean.name = title(clean.name);
        clean.phone = `+${phoneToJid(clean.phone).split("@")[0]}`;
        const twin = list.find((x) => x.id !== body.id && digits(x.phone) === digits(clean.phone));
        if (twin) return [409, { error: `This number is already saved for ${twin.name}. Edit that client instead.` }];
        if (body.id) {
          const i = list.findIndex((x) => x.id === body.id);
          if (i < 0) return [404, { error: "Client not found." }];
          list[i] = { ...list[i], ...clean, updatedAt: now() };
          clients.write(list);
          if (list[i].groupId) pushFacts(list[i]);
          return list[i];
        }
        const c = { id: id(), ...clean, status: "new", createdAt: now() };
        clients.write([...list, c]);
        return c;
      },
    ],
    [
      "DELETE",
      /^\/api\/clients\/(\w+)$/,
      (req, res, body, [, cid]) => {
        clients.write(clients.read().filter((x) => x.id !== cid));
        return { ok: true };
      },
    ],
    [
      "GET",
      /^\/api\/clients\/(\w+)\/preview$/,
      (req, res, body, [, cid]) => {
        const c = clients.read().find((x) => x.id === cid);
        if (!c) return [404, { error: "Client not found." }];
        const cmd = toCmd(c);
        const ex = expertFor(c);
        const subject = groupSubject({ ...cmd, caseId: cmd.caseId || `VD-${cmd.countryCode}-9xxxx` });
        // Show mentions the way WhatsApp renders them: as the person's name.
        const welcome = welcomeText({ ...cmd, expertJid: ex.jid, expertName: ex.name })
          .replace(`@${cmd.customerJid?.split("@")[0]}`, `@${cmd.customerName}`)
          .replace(ex.jid ? `@${ex.jid.split("@")[0]}` : "§", `@${ex.name}`);
        return { subject, welcome, mentionNames: [cmd.customerName, ex.name], members: [`${cmd.customerName} (client)`, `${ex.name} (expert, admin)`, "Desk bot (admin)"], expert: ex.name, hasExpert: !!ex.jid };
      },
    ],
    [
      "POST",
      /^\/api\/clients\/(\w+)\/group$/,
      async (req, res, body, [, cid]) => {
        const c0 = clients.read().find((x) => x.id === cid);
        if (!c0) return [404, { error: "Client not found." }];
        if (c0.groupId) return [409, { error: "This client already has a group." }];
        // A double-click sends this twice while WhatsApp is still working: only the first one runs.
        if (creating.has(cid)) return [409, { error: "The group is already being created. One moment…" }];
        if (!channel.connected) return [503, { error: "WhatsApp is not connected. Check the bot terminal." }];
        const errors = validate(c0);
        if (errors.length) return [400, { error: errors.join(" ") }];
        const ex = expertFor(c0);
        creating.add(cid);
        let r;
        try {
          r = await channel.createCaseGroup(toCmd(c0), { defaultExpert: { id: ex.jid || "", name: ex.name }, counterFile: join(dataDir, "group-counter.json") });
        } finally {
          creating.delete(cid);
        }
        if (!r.ok) return [400, { error: r.message.replace(/^❌\s*/, "") }];
        // Re-read: the list may have changed while WhatsApp was working.
        const list = clients.read();
        let c = list.find((x) => x.id === cid);
        if (!c) list.push((c = c0)); // deleted while the group was being made: keep the record of the group
        agent.seedCase(r.groupId, { caseId: r.caseId, country: title(c.country), visaType: title(c.visaType), customer: c.name, agency: c.agency, subject: r.subject });
        Object.assign(c, { groupId: r.groupId, caseId: r.caseId, subject: r.subject, status: r.added ? "group created" : "invite sent", invite: r.invite || "", groupAt: now() });
        clients.write(list);
        pushFacts(c);
        log(`[console] group created for a client: ${r.subject}`);
        return { ...r, client: c };
      },
    ],
    [
      "POST",
      /^\/api\/quick-group$/,
      async (req, res, body) => {
        if (!channel.connected) return [503, { error: "WhatsApp is not connected. Check the bot terminal." }];
        if (creatingQuick) return [409, { error: "A group is already being created. One moment…" }];
        const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[\n,;]+/)).map((s) => String(s).trim()).filter(Boolean);
        const numbers = list(body.numbers);
        if (typeof body.subject !== "string" || !body.subject.trim()) return [400, { error: "Give the group a name." }];
        if (!numbers.length) return [400, { error: "Add at least one number." }];
        creatingQuick = true;
        try {
          const r = await channel.createBulkGroup({ subject: body.subject, numbers, admins: list(body.admins), message: typeof body.message === "string" ? body.message : "" });
          if (!r.ok) return [400, { error: r.message }];
          log(`[console] quick group created: ${r.subject} (${r.added.length} added)`);
          return r;
        } finally {
          creatingQuick = false;
        }
      },
    ],
    [
      "GET",
      /^\/api\/knowledge$/,
      () => {
        const kb = join(HERE, "..", "..", "kb");
        const read = (f) => (existsSync(join(kb, f)) ? readFileSync(join(kb, f), "utf8") : "");
        let faqs = [];
        try {
          faqs = JSON.parse(read("faq.json") || "[]").map((f) => ({ id: f.id, keywords: (f.match || []).map((g) => g.join(" / ")), answer: f.answer }));
        } catch {}
        return { references: read("reference-cases.md"), playbook: read("playbook.md"), escalation: read("escalation.md"), style: read("style.md"), faqs };
      },
    ],
    ["GET", /^\/api\/cases$/, () => listCases()],
    [
      "GET",
      /^\/api\/cases\/([^/]+)$/,
      (req, res, body, [, raw]) => {
        const gid = knownGroup(raw);
        if (!gid) return [404, { error: "Case group not found." }];
        const c = store.get(gid);
        return { ...caseSummary(c.groupId), notes: c.notes, submissionCity: c.submissionCity, expensesBy: c.expensesBy, occupation: c.occupation, previousVisas: c.previousVisas, appointment: c.appointment, messages: c.messages.slice(-40) };
      },
    ],
    [
      "POST",
      /^\/api\/cases\/([^/]+)\/facts$/,
      (req, res, body, [, raw]) => {
        const gid = knownGroup(raw);
        if (!gid) return [404, { error: "Case group not found." }];
        const c = store.get(gid);
        const u = Object.fromEntries(CASE_FIELDS.filter((k) => typeof body[k] === "string" && body[k].trim()).map((k) => [k, body[k]]));
        agent.mergeCaseUpdates(c, u);
        store.save(c);
        return caseSummary(c.groupId);
      },
    ],
    [
      "POST",
      /^\/api\/cases\/([^/]+)\/message$/,
      async (req, res, body, [, raw]) => {
        const g = knownGroup(raw);
        if (!g) return [404, { error: "Case group not found." }];
        const text = (typeof body.text === "string" ? body.text : "").trim();
        if (!text) return [400, { error: "Message is empty." }];
        if (text.length > MAX_MESSAGE) return [400, { error: `Message is too long (${text.length} characters, limit ${MAX_MESSAGE}).` }];
        if (!channel.connected) return [503, { error: "WhatsApp is not connected." }];
        const sentId = await channel.sendText(g, text);
        const c = store.get(g);
        c.messages.push({ id: sentId || `console-${Date.now()}`, senderName: "Desk (console)", role: "bot", text, ts: Date.now(), attachments: [] });
        store.save(c);
        return { ok: true };
      },
    ],
  ];

  // Client details typed in the console become case memory, so the bot doesn't ask for them again.
  function pushFacts(c) {
    const cs = store.get(c.groupId);
    agent.mergeCaseUpdates(cs, {
      travel_dates: c.travelDates,
      travellers: c.travellers || `${c.name} (main applicant)`,
      expenses_by: c.expensesBy,
      occupation: c.occupation,
      submission_city: c.submissionCity,
      previous_visas: c.previousVisas,
      note: c.notes ? `From the team: ${c.notes}` : "",
    });
    store.save(cs);
  }

  function send(res, code, body, type = "application/json") {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(type === "application/json" ? JSON.stringify(body) : body);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      // Only same-origin browser calls: blocks other websites from driving the console.
      if (req.method !== "GET" && req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin)) return send(res, 403, { error: "Forbidden" });
      for (const [method, re, fn] of routes) {
        const m = url.pathname.match(re);
        if (!m || method !== req.method) continue;
        let body = {};
        if (method !== "GET") {
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 100_000) {
              // Answer, then close this connection so the browser's next request starts clean.
              res.setHeader("connection", "close");
              send(res, 413, { error: "That's too much data for one request." });
              req.resume();
              return;
            }
          }
          try {
            body = raw ? JSON.parse(raw) : {};
          } catch {
            return send(res, 400, { error: "The request wasn't valid JSON." });
          }
          if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "Expected a JSON object." });
        }
        const out = await fn(req, res, body, m);
        if (res.writableEnded) return;
        return Array.isArray(out) && typeof out[0] === "number" ? send(res, out[0], out[1]) : send(res, 200, out);
      }
      send(res, 404, { error: "Not found" });
    } catch (e) {
      log(`[console] error: ${e.message}`);
      if (!res.headersSent) send(res, 500, { error: "Something went wrong. Check the bot terminal for details." });
    }
  });
  server.listen(port, "127.0.0.1", () => log(`[console] desk console on http://localhost:${port}`));
  return server;
}
