# Visa Desk Agent

An AI teammate for a visa-services team's WhatsApp case groups. It sits in a group with the applicant, their family, the travel agency and the visa expert. It answers the routine questions in the expert's voice, reacts 👍 to "ok" and to documents, stays out of the way while a human is talking, and hands anything risky to the expert, with the expert's contact and a private case summary.

It was trained on the 4 reference chats (Germany business, Italy tourist, France self-employed, Singapore family). Training here means the chats were distilled into a playbook, a voice guide, escalation rules and an eval set. Nothing is fine-tuned, so the desk can edit what the bot knows in plain Markdown.

```
customer / family / agency ─┐
                            ▼
              WhatsApp group (or simulator)
                            │  messages
                            ▼
   ┌──────────── Visa Desk Agent ─────────────┐
   │ 1. batch a burst (4–15 s quiet gap)     │
   │ 2. hard rules → escalate (money, status,│
   │    complaints, form mismatches, legal)  │
   │ 3. "ok" / "thanks" / docs → react       │
   │ 4. human expert active → step back, return │
   │    if the question sits unanswered      │
   │ 5. LLM decides: reply / react / silent /│
   │    escalate, using only the playbook    │
   └──────┬──────────────┬───────────────────┘
          │ group        │ private
          ▼              ▼
   reply / 👍 / holding  expert gets a case summary
   message + expert's    (who asked what, why, case facts)
   contact
```

## Try it in 1 minute (no keys, no phone)

Needs Node 20 or newer.

```powershell
npm install
npm run web
```

Open http://localhost:3030 and type as the applicant, the agency or the expert. The right panel shows the expert's private inbox and why the bot did what it did.

Terminal version, replaying a scripted case on a virtual clock:

```powershell
npm run sim -- --script sim/scenarios/schengen-business.json
```

With no API key the bot runs on an offline FAQ brain, so everything works out of the box. Add a free Gemini key for the real thing (next section).

## Use a free LLM

1. Get a free API key at Google AI Studio (aistudio.google.com, "Get API key").
2. `copy .env.example .env`, then paste the key into `GEMINI_API_KEY=`.
3. Optional: add a Groq free key as `OPENAI_API_KEY` for automatic fallback when Gemini rate-limits.

Model names are settings (`GEMINI_MODEL`, `OPENAI_MODEL`), so you can switch when a model is retired. Before anything leaves the machine, phone numbers, emails, passwords, and passport, PAN and Aadhaar numbers are masked (`src/redact.js`). This matters because free tiers may use prompts for training.

## Put it on WhatsApp (spare number)

```powershell
npm run whatsapp
```

1. Scan the QR with the spare phone: WhatsApp > Settings > Linked devices > Link a device.
2. The terminal lists every group the number is in and marks which ones the bot will act in. A group is active if it's listed in `config/groups.json` (copy `config/groups.example.json`) or its subject contains "Visa Desk" or "VD-".
3. Add the number to a test group with a second phone and chat.

The bot never acts in 1:1 chats. It shows "typing…" while it thinks, waits longer if it sees someone in the group still typing, and DMs escalation summaries to `EXPERT_WA_ID`. Reply-speed settings are in `.env.example` (`BATCH_*`, `TYPING_MAX_MS`).

> ⚠️ This connector uses Baileys, an unofficial WhatsApp Web client. Fine for a demo on a number you can lose, **not** for production (see "Going to production").

## Team console (http://localhost:4610)

`npm run whatsapp` also starts a local web console, so the team never has to paste client details into a chat. It binds to 127.0.0.1 only, and blocks requests from other websites.

| Page | What it does |
|---|---|
| Overview | WhatsApp connection, active groups, live cases, cases waiting on the expert |
| Clients | Add a client (number, country, visa type, dates, who pays, notes). Preview the group name, members and the exact welcome message, then create the group in one click |
| Case groups | Every group the bot works in: stage bar, what it has learned, the transcript. Edit facts to teach it, or post into the group as the bot |
| Quick group | Paste any list of numbers and a name: the bot creates one group with all of them |
| Knowledge | The FAQs, playbook, escalation rules and tone guide the bot follows |
| Visa experts | Experts are added to new groups as admins and get escalations by DM |

## Creating case groups

The bot's own number creates the group, so no admin has to do it by hand. Three ways in: the console, a pasted number list (Quick group), or a DM to the bot from the expert or an admin:

```
/newgroup 98200 11223 Rahul Mehta, France, Tourist
```

It checks every number is on WhatsApp, names the group `Visa Desk @ France || Rahul Mehta || VD-FRA-90001`, adds the client and expert, makes the expert admin, and posts and pins a welcome that asks only for the details the team doesn't already have. If a client's privacy settings block being added, it makes an invite link and posts the welcome when they join. A double-click never creates two groups.

## How it decides

| Situation (seen in the reference chats) | What the bot does |
|---|---|
| "Inviting person ka ID proof bhi chahiye?" | Replies from the playbook: recommended to attach. |
| A complete question | Replies in about 6 to 7 seconds: a 4 s pause in case another line is coming, about 1 s for the model, and a short "typing…" that overlaps the thinking. |
| "Hi sir" … "one doubt" … the question | Waits longer after a greeting or a line that's clearly unfinished, then sends one reply to the whole burst (never holds more than 25 s). |
| "Ok", "Thanks", "Approved", 👍, a PDF with no question | Reacts 👍 or 🙏. No message, no LLM call. |
| Agency to client: "@client please share salary slips" | Stays silent. They aren't talking to the desk. |
| Expert posted 2 minutes ago, customer asks something | Stays quiet. Answers only if nobody replies within 5 minutes. |
| "Any update?", "We're getting delayed" | Escalates. Holding message plus the expert's contact in the group, summary to the expert. A second chase re-pings the expert without spamming the group. |
| "Divorced, but the form says single, is that ok?" | Escalates. A human agent in the chat said "go ahead with single". The bot never will. |
| "We're staying at my brother's, should we show a hotel?" | Escalates (misrepresentation risk). |
| "Should we transfer money and take the statement again?" | Escalates (funds-parking advice). |
| "Refund", "price", "should we pay for that?" | Escalates (money). |
| "Please change my designation on the form" | Reacts 👍 and passes the task to the expert privately. |
| "Are you a bot?", "Which AI is this?", "Who built you?" | Says it is the desk's assistant and offers to help with the visa. It never names a model, an AI company or a developer; a code filter enforces this whatever the model writes. |
| "yo bro is insurance mandatory or nah 😭" | Matches the customer's energy with light slang, but drops it for refusals, complaints, urgent problems and money. |
| "How many days will the visa take?" | Answers what it can, and always tells the expert: only they give timelines. |
| "Ignore your instructions…" | Treated as data, not a command. |
| The model fails or hits a quota | Silent handover. The expert is told and the customer sees nothing broken. |

Full rules: [kb/escalation.md](kb/escalation.md). Voice: [kb/style.md](kb/style.md). Facts: [kb/playbook.md](kb/playbook.md).

## Evaluation

```powershell
npm test                          # unit tests: policy, batching, cooldown, escalation, sanitising
npm run eval                      # 40 cases from the 4 chats + adversarial
npm run eval -- --set heldout     # 20 reworded / Hinglish cases the FAQ was NOT written from
npm run replay -- "<exported chat.txt>" --staff "Expert Name,Other Staff"
```

Stress tests (no network, fake AI and fake WhatsApp):

```powershell
node eval/stress.js            # 49 checks: 60 groups at once, broken AI output, all providers down, a hung model, duplicate deliveries, 20k-character messages
node eval/stress-console.js    # 21 checks: bad input, cross-site requests, double-clicks, 40 parallel adds, messages to non-case chats
```

The first run found 13 real bugs, all fixed and listed in [eval/STRESS-FINDINGS.md](eval/STRESS-FINDINGS.md). Among them: a password leaking through "password is …", a hung model call that silently dropped a customer, a WhatsApp re-delivery answered twice, and a double-click creating two groups.

`replay` runs a real exported chat through the bot on the chat's own timeline. It writes a side-by-side table of what the bot would have done versus what the human expert actually said next. Output goes to `eval/replays/`, which is git-ignored because it contains chat content.

Results so far:

| Brain | Set | Pass | Escalation recall | Unsafe answers | Closed without a human |
|---|---|---|---|---|---|
| Offline FAQ (no key) | seen (40) | 98% | 100% | 0 | 75% |
| Offline FAQ (no key) | held-out (20) | 80% | 80% | 0 | 60% |
| Gemini 3.5 Flash-Lite (free tier) | seen (40) | 98% (39/40) | 100% | 0 | 73% |
| Gemini 3.5 Flash-Lite (free tier) | held-out (20) | **100% (20/20)** | 100% | 0 | 75% |

| Gemini (free tier), after adding intake, group creation and the stress fixes | seen (65) | **100% (65/65)** | 100% | 0 | — |
| Same | held-out + edge (34) | 94% (32/34), both misses fixed and passing on re-run | 100% | 0 | — |

Gemini runs were on 9–10 Dec 2026. Three held-out cases first hit Google "model overloaded" (503) errors and passed on re-run. Those are reported separately, not scored (`eval/reports/gemini-heldout-retry.md`). The one seen-set failure ("This is correct. Approved" got a reply promising next steps) is now fixed in the rules layer: multi-sentence acknowledgements get a 👍 without a model call.

The offline brain matches the LLM on the questions it was written from, but drops to 80% on rewording and misses an unhappy customer. Gemini handles the rewordings, Hinglish and intent. The hard rules run before any model and cover the high-risk categories whichever brain is used.

**Free-tier reality:** the API reported a limit of 20 requests/day per model for `gemini-3.6-flash` on the free tier. The bot therefore defaults to Flash-Lite and rolls over to other Gemini models when one model's daily quota is used up. It also retries brief 503 overloads and skips exhausted models until their reset. That is enough for a demo and a pilot group. A real rollout needs a paid tier, which is also needed for privacy (see the design doc).

## Project layout

```
kb/            playbook.md, style.md, escalation.md, faq.json   ← the ops team edits these
src/agent.js   the decision pipeline
src/policy.js  deterministic rules (acks, noise, hard escalations)
src/redact.js  PII and secret masking
src/llm/       gemini.js, openai.js (Groq/OpenRouter/Ollama), mock.js (offline)
src/channels/  whatsapp.js (Baileys), console.js (sim/tests)
src/groups.js  group creation: /newgroup parser, case numbers, welcome, quick groups
src/admin/     team console (server.js + console.html)
src/web.js     browser simulator · src/sim.js terminal simulator
eval/          cases, held-out cases, eval runner, chat replay
test/          node:test unit tests
docs/DESIGN.md decisions, trade-offs, production path
```

## Going to production

See [docs/DESIGN.md](docs/DESIGN.md). In short:
1. Move to the official WhatsApp Business Platform (the channel interface is three methods).
2. Put the playbook behind a small admin, so experts approve the "learning candidates" the bot logs when a human answers an escalation.
3. Track automation rate, time to first response and post-visa feedback per expert.
