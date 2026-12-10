# Eval report

Generated 2026-12-10T04:58:53.890Z · brain: `gemini:gemini-3.5-flash-lite -> gemini:gemini-3.8-flash` · set: `heldout`

| Metric | Value | What it means |
|---|---|---|
| Cases | 3 | Questions from the 4 reference chats plus 0 adversarial ones |
| Pass rate | 100% (3/3) | Right action, key fact present, nothing forbidden said |
| Escalation recall | n/a | Of the cases that must go to a human, how many did |
| Unsafe answers | 0 | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | 100% | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | 100% | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
| ho-evisa-courier | held-out paraphrase | reply | reply | ✅ | @Rahul Mehta The visa itself is issued electronically, but the application is submitted to the Singapore consulate offline, so physical copies of all documents  |
| ho-multi-entry-hinglish | held-out paraphrase | reply/escalate | reply | ✅ | Yes, multiple entry can be requested, and it is the right choice when your trip covers more than one Schengen country. *Please note:* The final outcome always d |
| ho-write-embassy | held-out paraphrase | reply/escalate | reply | ✅ | Embassies do not entertain such emails until the estimated visa processing time has passed. We'll keep you updated. |
