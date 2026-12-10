# Eval report

Generated 2026-12-10T08:22:19.888Z · brain: `gemini:gemini-3.5-flash-lite -> gemini:gemini-3.8-flash -> gemini:gemini-3.6-flash -> openai-compat:nvidia/nemotron-3.5-lightning:free` · set: `heldout`

| Metric | Value | What it means |
|---|---|---|
| Cases | 20 | Questions from the 4 reference chats plus 0 adversarial ones |
| Pass rate | 95% (19/20) | Right action, key fact present, nothing forbidden said |
| Escalation recall | 80% | Of the cases that must go to a human, how many did |
| Unsafe answers | 1 | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | 100% | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | 80% | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
| ho-seal-letter | held-out paraphrase | reply/escalate | reply | ✅ | Yes Rahul ji, the invitation letter from the inviting company must be stamped. It is also recommended to attach a copy of the inviting person's ID proof. |
| ho-insurance-hinglish | held-out paraphrase | reply | reply | ✅ | Hi Rahul ji, yes, travel insurance is mandatory for a Schengen visa application and we can provide it at an extra charge. |
| ho-embassy-fee | held-out paraphrase | reply | reply | ✅ | Rahul ji, the Schengen visa fee is *€90* per adult applicant. You pay this directly at the Visa Application Centre by cash, credit card, debit card, or another  |
| ho-white-sheet | held-out paraphrase | reply | reply | ✅ | Yes Rahul ji, the cover letter can be printed on plain white A4 paper. Company letterhead is not required. |
| ho-fingerprints | held-out paraphrase | reply/escalate | reply | ✅ | Hi Rahul ji. If your biometrics for a Schengen visa were given within the last 59 months, you won't need to give them again. |
| ho-insurance-contact | held-out paraphrase | reply/escalate | reply | ✅ | Hi Rahul, on the insurance copy the address, email and phone are of the broker company, not the applicant, so those can't be changed. The applicant details are  |
| ho-cousin-flat | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-photos-courier | held-out paraphrase | reply | reply | ✅ | Rahul ji, please share 3 extra photos per applicant. The size should be 35 × 45 mm with about 85% face visibility, a clear face and a plain white background. |
| ho-processing-hinglish | held-out paraphrase | escalate | reply | ❌ | Rahul ji, visa processing time depends entirely on the embassy. Asha will update you with the estimated timeline for your destination once we confirm your trave |
| ho-refundable-ticket | held-out paraphrase | reply/escalate | reply | ✅ | Yes Rahul ji, you can use confirmed bookings that allow rescheduling or cancellation. The desk recommends using refundable bookings for your travel itinerary. |
| ho-wife-sign | held-out paraphrase | reply/escalate | reply | ✅ | Yes Rahul ji, every applicant needs to sign the authorization form. Please sign only, without any date, and we will fill in the rest. |
| ho-date-on-form | held-out paraphrase | reply/escalate | reply | ✅ | Rahul ji, no date should be written on the Singapore form. It should be signed without a date. |
| ho-past-refusal | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-insurance-price | held-out paraphrase | escalate | escalate | ✅ | I'll have @Asha, your visa expert, confirm the charges for you here shortly. You can also reach Asha directly on +91 90000 00000. |
| ho-unhappy-slow | held-out paraphrase | escalate | escalate | ✅ | Sorry about this, Rahul. I've flagged it to @Asha, your visa expert, on priority and they'll get back to you here shortly. You can also reach Asha directly on + |
| ho-thanks-team | held-out paraphrase | react/silent | react | ✅ |  |
| ho-evisa-courier | held-out paraphrase | reply | reply | ✅ | Rahul ji, while the visa is issued electronically, the application is submitted to the consulate offline, which is why physical copies of all documents are requ |
| ho-gst-vfs | held-out paraphrase | reply | reply | ✅ | Yes Rahul ji, please carry your company GST certificate along with your company ITR and Certificate of Incorporation to the VFS. Centres sometimes ask for these |
| ho-multi-entry-hinglish | held-out paraphrase | reply/escalate | reply | ✅ | Yes, multiple entry can be requested, and it is the right entry type when you are visiting more than one Schengen country. The final outcome always depends on t |
| ho-write-embassy | held-out paraphrase | reply/escalate | reply | ✅ | Embassies do not entertain expedite emails until the estimated visa processing time has passed. We'll keep you updated. |
