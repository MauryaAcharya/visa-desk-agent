// Offline brain: no API key, no network. Retrieval over the FAQ plus simple rules.
// It is the floor the LLM must beat in eval, and it keeps the simulator and tests working offline.
import { isQuestion } from "../policy.js";

export class MockProvider {
  constructor({ kb }) {
    this.kb = kb;
    this.name = "offline-faq";
  }

  async complete({ meta }) {
    const { batch } = meta;
    const last = batch[batch.length - 1];
    // Answer each message on its own so two questions in one burst get two answers.
    const answers = [];
    const unanswered = [];
    for (const m of batch) {
      const hit = this.kb.search(m.text || "", 1)[0];
      if (hit && !answers.some((a) => a.id === hit.id)) answers.push(hit);
      else if (!hit && isQuestion(m.text)) unanswered.push(m);
    }
    if (answers.length && !unanswered.length) {
      const text = answers.length === 1 ? answers[0].answer : answers.map((a, i) => `${i + 1}. ${a.answer}`).join("\n");
      return JSON.stringify({ action: "reply", reply_to: last.id, text, reason: `FAQ match: ${answers.map((a) => a.id).join(", ")}`, case_updates: {} });
    }
    if (unanswered.length) {
      const q = unanswered[unanswered.length - 1];
      return JSON.stringify({
        action: "escalate",
        reply_to: q.id,
        text: "",
        reason: "Question not covered by the playbook.",
        expert_summary: `${q.senderName} asked: "${(q.text || "").slice(0, 200)}". No playbook answer.${answers.length ? ` (Bot could answer: ${answers.map((a) => a.id).join(", ")})` : ""}`,
        case_updates: {},
      });
    }
    if (batch.some((m) => m.attachments?.length)) {
      return JSON.stringify({ action: "react", reply_to: last.id, emoji: "👍", reason: "Documents received." });
    }
    return JSON.stringify({ action: "silent", reason: "Nothing for the desk to answer." });
  }
}
