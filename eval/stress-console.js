#!/usr/bin/env node
// Console API stress test against a FAKE WhatsApp (no real groups): node eval/stress-console.js
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startConsole } from "../src/admin/server.js";
import { MemoryStore } from "../src/store.js";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  → ${detail}`}`);
};
const dataDir = mkdtempSync(join(tmpdir(), "console-"));
let groupsCreated = 0;
const sent = [];
const channel = {
  connected: true,
  me: "919999999999@s.whatsapp.net",
  subjects: new Map(),
  isAllowedGroup: () => true,
  async createCaseGroup(cmd) {
    groupsCreated++;
    await new Promise((r) => setTimeout(r, 150)); // WhatsApp is slow
    return { ok: true, groupId: `${100 + groupsCreated}@g.us`, subject: `Visa Desk @ ${cmd.country} || ${cmd.customerName} || the desk-X-9000${groupsCreated}`, caseId: `the desk-X-9000${groupsCreated}`, added: true, message: "ok" };
  },
  async sendText(gid, text) {
    sent.push([gid, text]);
    return "sent1";
  },
};
const store = new MemoryStore();
const agent = { llm: { name: "fake" }, seedCase: (gid, f) => Object.assign(store.get(gid), f), mergeCaseUpdates: (c, u) => Object.assign(c, u) };
const port = 4699;
const server = startConsole({ agent, store, channel, dataDir, port, defaultExpert: { id: "919000000000@s.whatsapp.net", name: "Test Expert" }, log: () => {} });
await new Promise((r) => setTimeout(r, 200));
const base = `http://127.0.0.1:${port}`;
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined }).catch((e) => ({ status: `network error: ${e.cause?.code || e.message}`, json: async () => null }));
  let data = null;
  try {
    data = await r.json();
  } catch {}
  return { status: r.status, data };
};
const _unused = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined });
  let data = null;
  try {
    data = await r.json();
  } catch {}
  return { status: r.status, data };
};

// Bad input
let r = await call("POST", "/api/clients", "{not json");
check("invalid JSON → 400", r.status === 400, `got ${r.status} ${JSON.stringify(r.data)}`);
r = await call("POST", "/api/clients", JSON.stringify({ name: "x".repeat(200000) })).catch(() => ({ status: "reset" }));
check("huge body refused (413 or connection cut)", r.status === 413 || r.status === "reset", `got ${r.status}`);
r = await call("GET", "/api/status");
check("server still up after huge body", r.status === 200, `got ${r.status}`);
r = await call("POST", "/api/clients", { name: "", phone: "1", country: "" });
check("missing fields → 400 with message", r.status === 400 && /name/i.test(r.data?.error || ""), JSON.stringify(r));
r = await call("POST", "/api/clients", { name: "A", phone: "9820011223", country: "France", visaType: 123, notes: { evil: true } });
check("wrong field types don't crash", r.status === 200 || r.status === 400, `got ${r.status} ${JSON.stringify(r.data)}`);
r = await call("POST", "/api/clients", { name: "<img src=x onerror=alert(1)>", phone: "9820011224", country: "France" });
check("script-like name stored as plain text", r.status === 200 && r.data.name.includes("<img"), JSON.stringify(r.data));
r = await call("POST", "/api/clients", { name: "B", phone: "9820011225", country: "France", __proto__: { admin: true }, constructor: { prototype: { polluted: 1 } } });
check("prototype pollution ignored", !({}).polluted && !({}).admin, "Object.prototype was modified");
r = await call("GET", "/api/nope");
check("unknown route → 404", r.status === 404, `got ${r.status}`);
r = await call("DELETE", "/api/clients");
check("wrong method → 404/405", r.status === 404 || r.status === 405, `got ${r.status}`);
r = await call("POST", "/api/clients", {}, { origin: "https://evil.example" });
check("other website blocked", r.status === 403, `got ${r.status}`);
r = await call("POST", "/api/clients", {}, { origin: "http://localhost.evil.example" });
check("look-alike origin blocked", r.status === 403, `got ${r.status}`);

// Unknown case ids must not create junk cases or message random chats
r = await call("POST", "/api/cases/919812345678%40s.whatsapp.net/message", { text: "hi" });
check("can't message a chat that isn't a case group", r.status === 404 && !sent.length, `got ${r.status}, sent ${sent.length}`);
r = await call("POST", "/api/cases/random-id/facts", { country: "France" });
check("can't write facts to an unknown case", r.status === 404, `got ${r.status}`);
r = await call("GET", "/api/cases/..%2F..%2Fetc%2Fpasswd");
check("path-like case id → 404", r.status === 404, `got ${r.status}`);

// Concurrency: 40 clients at once
const many = await Promise.all(Array.from({ length: 40 }, (_, i) => call("POST", "/api/clients", { name: `Client ${i}`, phone: `98200${String(10000 + i)}`, country: "Italy" })));
const list = await call("GET", "/api/clients");
check("40 parallel adds all saved", many.every((x) => x.status === 200) && list.data.filter((c) => c.name.startsWith("Client ")).length === 40, `${list.data.length} clients`);

// Double-click on "Create group" must not create two groups
const target = many[0].data.id;
const before = groupsCreated;
const twice = await Promise.all([call("POST", `/api/clients/${target}/group`), call("POST", `/api/clients/${target}/group`), call("POST", `/api/clients/${target}/group`)]);
check("triple-click creates ONE group", groupsCreated - before === 1, `${groupsCreated - before} groups created; statuses ${twice.map((x) => x.status).join(",")}`);

// Same phone added twice
const d1 = await call("POST", "/api/clients", { name: "Dup", phone: "+91 77777 77777", country: "Spain" });
const d2 = await call("POST", "/api/clients", { name: "Dup again", phone: "7777777777", country: "Spain" });
check("same number twice is flagged", d2.status === 409 || /already/i.test(d2.data?.error || ""), `first ${d1.status}, second ${d2.status}`);

// Messaging a real case group works; empty / huge messages are refused
const gid = encodeURIComponent(twice.find((x) => x.status === 200)?.data?.groupId || "");
r = await call("POST", `/api/cases/${gid}/message`, { text: "" });
check("empty message refused", r.status === 400, `got ${r.status}`);
r = await call("POST", `/api/cases/${gid}/message`, { text: "x".repeat(5000) });
check("over-long message refused", r.status === 400, `got ${r.status}`);
r = await call("POST", `/api/cases/${gid}/message`, { text: "Hello from the team" });
check("message to a case group sent", r.status === 200 && sent.length === 1, `got ${r.status}`);

// Load: 300 status calls
const t0 = Date.now();
await Promise.all(Array.from({ length: 300 }, () => call("GET", "/api/status")));
check("300 parallel status calls fast", Date.now() - t0 < 3000, `${Date.now() - t0} ms`);

server.close();
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} console checks passed`);
for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
process.exit(0);
