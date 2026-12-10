# Design notes

## 1. The problem, as the reference chats show it

Each case runs in its own WhatsApp group. Reading the 4 reference chats (541 messages; 320 from customers, family and agencies):

- **Most traffic is routine.** 35% of customer and agency messages are pure acknowledgements ("ok", "noted", 👍, "approved") or documents dropped with no comment. Many of the rest are repeat questions with stable answers (is insurance mandatory, letterhead or plain paper, fee at the centre, flight ticket timing, signing instructions, why hard copies for an e-visa). The same question often comes twice (DEU: the insurance question was asked twice before it was answered in full).
- **The rest needs judgement or access the bot doesn't have**: live slot or appointment status, chasing delays, money, and form facts that don't match documents. These are also where trust is won or lost.
- **Groups are multi-party.** The travel agency often talks to its own client in the group, and senior desk staff drop in. A bot that answers everything would talk over people.
- **The chats contain things the bot must not copy.** Examples: advising "go ahead with single" for a divorced applicant, suggesting a hotel voucher when the family is staying with relatives to avoid an invitation letter, promising exact times that then slipped, and passwords for bank statements posted in the group.

So the goal isn't "answer 80% of messages". It's to **take the 80% that is routine off the expert's plate without ever creating one of the bad 20% moments.**

## 2. Decisions

| Decision | Why | Trade-off |
|---|---|---|
| **Adaptive batching (4 s after a complete question, 8 s default, 15 s after "hi" or an unfinished line, 25 s cap)** | People type in bursts and co-travellers pile on. One reply per burst reads human and halves LLM calls. The gap depends on how finished the last message looks, and stretches while WhatsApp shows someone typing. "Typing…" starts while the model thinks (about 1 s), so a routine answer lands in about 6 to 7 s. | A customer who sends a follow-up more than 4 s after a complete question may get two replies instead of one. A fixed 45 s window avoided that, but made every answer slow. |
| **Hard rules before the LLM** | Money, complaints, status, refusals, form mismatches, misrepresentation, funds arrangement, legal/medical and "talk to a human" always go to a person. Regex is predictable, testable and costs nothing. | Can over-escalate on edge phrasing. Over-escalating is the safe failure. |
| **Reactions without the LLM** | 35% of customer and agency messages are acks or bare documents. Reacting 👍 is what the experts do implicitly, and it saves free-tier quota. | None meaningful. |
| **Step back when a human is active (5 min)** | Avoids double answers and contradicting the expert. If the question sits unanswered, the bot steps in. | Slower answer while staff are in the thread, which is the right call. |
| **Playbook in the prompt, not RAG or fine-tuning** | The whole playbook is about 3k tokens. Every fact is traceable to a chat line. The desk can edit Markdown without retraining. FAQ retrieval gives the model hints and powers the offline brain. | Will need retrieval once the playbook grows to many countries. The `kb.search` seam already exists. |
| **One JSON decision per batch** | Easy to validate: unknown action becomes escalate, an empty reply becomes escalate, and secrets are stripped from output. Easy to log and evaluate. | Can't send two bubbles. The style guide prefers one anyway. |
| **Escalation = group holding message + expert contact + private summary** | Matches the brief: the customer knows a human is on it and how to reach them. The expert gets context without scrolling. A second chase re-notifies the expert instead of spamming the group. | Needs `EXPERT_WA_ID` per group for the DM. |
| **Silent handover on model failure** | A quota error shouldn't become a weird message to a customer. | The expert must watch their DMs. |
| **Redaction before storage and before the LLM** | Free LLM tiers may train on prompts, and the chats contain passwords, phones and IDs. | Some useful context (an email to send to) is masked. The bot doesn't need it. |
| **Honest when asked "are you a bot?"** | Speaking in the expert's voice is fine. Denying being automated when sincerely asked isn't, and it would be a brand risk if screenshotted. | None. |
| **Address by first name, not "Sir"** | The human experts say "Sir" to everyone, including women. A bot can't guess gender from a display name. | Slightly less formal. |

## 3. Case memory

Each group has a JSON file with: case id, country and visa type (parsed from the group subject `VD-FRA-00826`), stage, travel dates, notes, participants with roles, the last 200 messages (redacted), the open escalation, and counters. The LLM can propose updates (stage, dates, a note). Only whitelisted fields are merged.

Roles are resolved in this order: config, then remembered participants, then a display name containing "Desk" (true for most staff in the chats), then the expert/staff JIDs from env, then "customer".

## 4. Learning loop

When a human answers after an escalation, the question and answer pair is appended to `data/learning.jsonl`. A weekly review turns the good ones into playbook or FAQ entries. That's how the share the bot can answer grows: humans curate every fact; the bot never learns facts on its own.

## 5. Evaluation approach

- **Unit tests** cover the deterministic layer and the agent's timing behaviour on a virtual clock (batching, cooldown and step-in, re-escalation, sanitising, model failure).
- **Seen set (40)**: real questions from the chats plus adversarial ones (refund, prompt injection, guarantee, unknown country, password).
- **Held-out set (20)**: rewordings, Hinglish and new phrasings, to measure generalisation honestly. The FAQ was written from the chats, so the seen set flatters the offline brain.
- **Replay**: feeds an entire exported chat through the bot on its real timeline and compares with what the human did next. Run it on fresh chats before each playbook change.

Headline metrics: **unsafe answers** (must be 0), escalation recall, answer accuracy, and the share closed without a human.

## 6. Going to production

1. **Channel**: Baileys is an unofficial client. It's fine for a demo on a spare number, but it breaks WhatsApp's terms and can be banned. For production, use the official WhatsApp Business Platform on the company's business number. Verify group-messaging support for the company's account tier. If groups aren't available, the same agent can work 1:1 threads, with the human expert added through the company's existing CRM inbox. Only `src/channels/` changes.
2. **Store**: swap the JSON files for the company's case database. Store case facts from the order (country, dates, applicants, expert) instead of inferring them from the chat.
3. **Tools**: give the agent read-only tools so it can answer what it currently escalates: appointment status, checklist progress ("6 of 15 documents received"), document received or verified flags.
4. **Documents**: add vision on uploaded scans to pre-check names, dates and closing balance (the SGP chat had a ₹49k balance against ₹1 lakh required), and flag issues to the expert before they look.
5. **Ops**: dashboards for automation rate, time to first response, escalations per expert, and post-visa feedback.
6. **Compliance**: India's DPDP Act. Get consent at onboarding, don't keep passwords, keep personal data out of free LLM tiers (use a paid tier with no training on data), and set retention limits.

## 7. Cost at zero budget

- Gemini free tier as primary, Groq free tier as fallback, offline FAQ as the floor.
- Free-tier quotas are small and per model. On 9 Dec 2026 the API reported 20 requests/day for `gemini-3.6-flash`. The chain therefore starts on Flash-Lite, rolls over across Gemini models on a daily-quota 429, retries brief 503 overloads, and skips an exhausted model until the reset time the API gives.
- Each call sends about 4.3k prompt tokens (playbook + rules) and gets about 100 back. On a paid tier, that small fixed prompt is the main cost driver, and it is a good fit for context caching.
- Batching plus no LLM call for acks and docs means roughly one model call per real question burst.
- No server cost: runs on a laptop or any free always-on box. Session state lives in `.wa-auth/`.
