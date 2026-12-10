import assert from "node:assert/strict";
import { test } from "node:test";
import { hardEscalation, isAck, isNoise, isQuestion } from "../src/policy.js";
import { redact } from "../src/redact.js";

test("acknowledgements are recognised", () => {
  for (const t of ["Ok", "ok sir", "Thanks", "Thank you so much", "Noted 👍", "👍", "Sure", "Approved.", "Correct, pls proceed", "Thanks Asha", "➕", "This is correct. Approved", "Rest is ok. Thanks"]) {
    assert.equal(isAck(t), true, t);
  }
  for (const t of ["Ok but when will you share it?", "Is insurance mandatory?", "Thanks, please share the checklist", "Inviting person ka ID proof bhi chahiye?"]) {
    assert.equal(isAck(t), false, t);
  }
});

test("questions are recognised, including Hinglish", () => {
  assert.equal(isQuestion("Inviting person ka ID proof bhi chahiye"), true);
  assert.equal(isQuestion("Please let us know about this insurance part"), true);
  assert.equal(isQuestion("Bank statement attached"), false);
});

test("noise is ignored", () => {
  assert.equal(isNoise({ text: "This message was deleted." }), true);
  assert.equal(isNoise({ text: "", attachments: [{ kind: "sticker" }] }), true);
  assert.equal(isNoise({ text: "", attachments: [{ kind: "document", name: "a.pdf" }] }), false);
});

test("hard escalation catches risky topics from the reference chats", () => {
  const cases = {
    "My marital status is dovorced, it is written single. Is that OK?": "fact-mismatch",
    "So what's the solution? Should we transfer some money to the account and take statment again?": "funds-arrangement",
    "Also we are not staying in a hotel, we are staying in brothers house": "misrepresentation",
    "Should we pay for that?": "money",
    "Do we've positive update? We're getting delayed, please consider it on priority.": "complaint",
    "Any update on this?": "status",
    "My previous visa was rejected": "rejection",
    "Can someone call me please": "human",
  };
  for (const [text, category] of Object.entries(cases)) {
    assert.equal(hardEscalation(text)?.category, category, text);
  }
});

test("routine questions are not hard-escalated", () => {
  for (const t of [
    "Do we have to make any payment at the centre?",
    "Is travel insurance mandatory?",
    "Is it possible and safe to use dummy flights tickets?",
    "Are you a bot?",
    "Should we sign on the covering letter or no?",
  ]) {
    assert.equal(hardEscalation(t), null, t);
  }
});

test("redaction masks secrets and identifiers", () => {
  const out = redact("Password to open bank statement: FAKE-PW-0000. Mail someone@example.com, passport Z1234567, PAN ABCDE1234F, call +91 90000 11111 or 90000 22222");
  assert.doesNotMatch(out, /FAKE-PW|example\.com|Z1234567|ABCDE1234F|11111|22222/);
  assert.match(redact("000000 - Password - Bank Statement"), /\[REDACTED\]/);
  assert.equal(redact("Schengen visa fee is €90, closing balance INR 1 lakh"), "Schengen visa fee is €90, closing balance INR 1 lakh");
});
