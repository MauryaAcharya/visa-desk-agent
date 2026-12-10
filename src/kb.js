// Knowledge base: playbook + style + escalation rules (prompt context) and a small FAQ
// used for retrieval hints and for the offline (no-API-key) brain.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./config.js";
import { isQuestion } from "./policy.js";

export function loadKb(dir = join(ROOT, "kb")) {
  const read = (f) => readFileSync(join(dir, f), "utf8");
  const faq = JSON.parse(read("faq.json").replace(/^\uFEFF/, ""));
  return {
    playbook: read("playbook.md"),
    style: read("style.md"),
    escalation: read("escalation.md"),
    references: (() => {
      try {
        return read("reference-cases.md");
      } catch {
        return "";
      }
    })(),
    faq,
    search: (text, limit = 3) => searchFaq(faq, text, limit),
  };
}

const norm = (s) => ` ${String(s || "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ")} `;

// An FAQ entry matches when every keyword group has at least one hit.
// Score favours longer (more specific) keyword hits.
export function searchFaq(faq, text, limit = 3) {
  const t = norm(text);
  const hits = [];
  const question = isQuestion(text);
  for (const entry of faq) {
    // "We got our visa approved" is news; "will my visa be approved?" is not.
    if (entry.statementOnly && question) continue;
    let score = 0;
    let ok = true;
    for (const group of entry.match) {
      const found = group.filter((k) => t.includes(k.toLowerCase()));
      if (!found.length) {
        ok = false;
        break;
      }
      score += Math.max(...found.map((k) => k.length));
    }
    if (ok) hits.push({ ...entry, score: score + entry.match.length * 5 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
