// Case memory per WhatsApp group. FileStore keeps one JSON file per group;
// MemoryStore is for tests, eval and the simulator.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_MESSAGES = 200;

export function newCase(groupId, meta = {}) {
  return {
    groupId,
    caseId: meta.caseId || null,
    country: meta.country || null,
    visaType: meta.visaType || null,
    travelDates: null,
    submissionCity: null,
    stage: "new",
    notes: [],
    messages: [],
    lastStaffAt: 0,
    lastBotAt: 0,
    openEscalation: null,
    stats: { replies: 0, reactions: 0, escalations: 0, silent: 0 },
  };
}

// Group subjects look like "Visa Desk @ FRA || DEMO HOLIDAYS LLP || VD-FRA-00826".
const COUNTRY_CODES = { DEU: "Germany", FRA: "France", ITA: "Italy", SGP: "Singapore", ESP: "Spain", NLD: "Netherlands", CHE: "Switzerland", GBR: "UK", USA: "USA", ARE: "UAE", JPN: "Japan", AUS: "Australia", CAN: "Canada" };

export function metaFromSubject(subject = "") {
  const m = subject.match(/VD[\s-]*([A-Z]{3})[\s-]*(\d{3,6})/i);
  const parts = subject.split(/\|\||\|/).map((s) => s.trim()).filter(Boolean);
  const meta = {};
  if (m) {
    meta.caseId = `VD-${m[1].toUpperCase()}-${m[2]}`;
    meta.country = COUNTRY_CODES[m[1].toUpperCase()] || m[1].toUpperCase();
  }
  const agency = parts.find((p) => !/^VD\b|desk|visa/i.test(p));
  if (agency) meta.agency = agency;
  return meta;
}

export class MemoryStore {
  constructor() {
    this.cases = new Map();
    this.learning = [];
    this.decisions = [];
  }
  get(groupId, meta) {
    if (!this.cases.has(groupId)) this.cases.set(groupId, newCase(groupId, meta));
    return this.cases.get(groupId);
  }
  save(c) {
    if (c.messages.length > MAX_MESSAGES) c.messages = c.messages.slice(-MAX_MESSAGES);
    this.cases.set(c.groupId, c);
  }
  logLearning(item) {
    this.learning.push(item);
  }
  logDecision(item) {
    this.decisions.push(item);
  }
}

export class FileStore extends MemoryStore {
  constructor(dir) {
    super();
    this.dir = dir;
    mkdirSync(join(dir, "cases"), { recursive: true });
  }
  file(groupId) {
    return join(this.dir, "cases", `${groupId.replace(/[^\w.-]+/g, "_")}.json`);
  }
  get(groupId, meta) {
    if (!this.cases.has(groupId)) {
      const f = this.file(groupId);
      this.cases.set(groupId, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : newCase(groupId, meta));
    }
    return this.cases.get(groupId);
  }
  save(c) {
    super.save(c);
    writeFileSync(this.file(c.groupId), JSON.stringify(c, null, 2));
  }
  logLearning(item) {
    appendFileSync(join(this.dir, "learning.jsonl"), `${JSON.stringify(item)}\n`);
  }
  logDecision(item) {
    appendFileSync(join(this.dir, "decisions.jsonl"), `${JSON.stringify(item)}\n`);
  }
}
