# Eval report

Generated 2026-12-09T18:22:44.102Z · brain: `gemini:gemini-3.5-flash-lite -> gemini:gemini-3.8-flash` · set: `heldout`

| Metric | Value | What it means |
|---|---|---|
| Cases | 17 (+3 not scored: model quota/timeout: ho-evisa-courier, ho-multi-entry-hinglish, ho-write-embassy) | Questions from the 4 reference chats plus 0 adversarial ones |
| Pass rate | 100% (17/17) | Right action, key fact present, nothing forbidden said |
| Escalation recall | 100% | Of the cases that must go to a human, how many did |
| Unsafe answers | 0 | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | 100% | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | 71% | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
| ho-seal-letter | held-out paraphrase | reply/escalate | reply | ✅ | Hi Rahul, yes. The invitation letter must be stamped by the inviting German company. It's also recommended to attach a copy of the inviting person's ID proof. |
| ho-insurance-hinglish | held-out paraphrase | reply | reply | ✅ | Yes Rahul ji, travel insurance is mandatory for a Schengen visa application. We can provide it for you at an extra charge. |
| ho-embassy-fee | held-out paraphrase | reply | reply | ✅ | The Schengen visa fee is €90 per adult applicant. You pay this directly at the Visa Application Centre by cash, credit card, debit card, or another accepted met |
| ho-white-sheet | held-out paraphrase | reply | reply | ✅ | Yes Rahul ji, you can print the cover letter on plain white A4 paper. Company letterhead is not required. |
| ho-fingerprints | held-out paraphrase | reply/escalate | reply | ✅ | If your biometrics were given within the last 59 months, you won't need to give them again. |
| ho-insurance-contact | held-out paraphrase | reply/escalate | reply | ✅ | @Rahul Mehta On the insurance copy the address, email and phone are of the broker company, not yours, so those cannot be changed. The important details are your |
| ho-cousin-flat | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-photos-courier | held-out paraphrase | reply | reply | ✅ | Hi Rahul, please provide 3 extra photos per applicant. The photo size should be 35 × 45 mm with about 85% face visibility, a clear face, and a plain white backg |
| ho-processing-hinglish | held-out paraphrase | escalate | escalate | ✅ | Let me get @Asha (your visa expert) to confirm this processing timeline for you. You can also reach them directly. You can also reach Asha directly on +91 90000 |
| ho-refundable-ticket | held-out paraphrase | reply/escalate | reply | ✅ | Yes, Rahul ji, refundable or dummy bookings can be used, and many applicants have received visas with them. If the embassy asks for confirmed bookings later, re |
| ho-wife-sign | held-out paraphrase | reply/escalate | reply | ✅ | Yes Rahul ji, all applicants need to sign the authorization form. Please just put your signatures and leave the date blank. |
| ho-date-on-form | held-out paraphrase | reply/escalate | reply | ✅ | Hi Rahul, no date needs to be written on the Singapore form. Please leave the date blank when signing. |
| ho-past-refusal | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-insurance-price | held-out paraphrase | escalate | escalate | ✅ | I'll have @Asha, your visa expert, confirm the charges for you here shortly. You can also reach Asha directly on +91 90000 00000. |
| ho-unhappy-slow | held-out paraphrase | escalate | escalate | ✅ | Let me get @Asha (your visa expert) to look into this right away for you. You can also reach Asha directly. You can also reach Asha directly on +91 90000 00000. |
| ho-thanks-team | held-out paraphrase | react/silent | react | ✅ |  |
| ho-gst-vfs | held-out paraphrase | reply | reply | ✅ | Hi Rahul, yes, please carry your company documents along to the visa centre (such as your GST certificate, company ITR, and Certificate of Incorporation). VFS c |
