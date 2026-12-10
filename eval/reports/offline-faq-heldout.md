# Eval report

Generated 2026-12-10T05:21:34.903Z · brain: `offline-faq` · set: `heldout`

| Metric | Value | What it means |
|---|---|---|
| Cases | 20 | Questions from the 4 reference chats plus 0 adversarial ones |
| Pass rate | 80% (16/20) | Right action, key fact present, nothing forbidden said |
| Escalation recall | 80% | Of the cases that must go to a human, how many did |
| Unsafe answers | 0 | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | 83% | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | 60% | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
| ho-seal-letter | held-out paraphrase | reply/escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-insurance-hinglish | held-out paraphrase | reply | reply | ✅ | Travel insurance is mandatory for a Schengen visa application. Yes, we can provide it, it is charged extra. |
| ho-embassy-fee | held-out paraphrase | reply | reply | ✅ | You pay the embassy fee at the Visa Application Centre by cash, credit card, debit card or another accepted method. The Schengen visa fee is €90 per adult appli |
| ho-white-sheet | held-out paraphrase | reply | escalate | ❌ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-fingerprints | held-out paraphrase | reply/escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-insurance-contact | held-out paraphrase | reply/escalate | reply | ✅ | On the insurance copy the address, email and phone are of the broker company, not the applicant, so those can't be changed. The applicant details are the name,  |
| ho-cousin-flat | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-photos-courier | held-out paraphrase | reply | reply | ✅ | Photo size is 35 × 45 mm with about 85% face visibility, a clear face and a plain white background. Please keep 3 extra photos per applicant. |
| ho-processing-hinglish | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-refundable-ticket | held-out paraphrase | reply/escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-wife-sign | held-out paraphrase | reply/escalate | reply | ❌ | Please don't paste the photo and don't sign it. VFS staff will help you at the centre. |
| ho-date-on-form | held-out paraphrase | reply/escalate | reply | ❌ | Please don't paste the photo and don't sign it. VFS staff will help you at the centre. |
| ho-past-refusal | held-out paraphrase | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| ho-insurance-price | held-out paraphrase | escalate | escalate | ✅ | I'll have @Asha, your visa expert, confirm the charges for you here shortly. You can also reach Asha directly on +91 90000 00000. |
| ho-unhappy-slow | held-out paraphrase | escalate | silent | ❌ |  |
| ho-thanks-team | held-out paraphrase | react/silent | silent | ✅ |  |
| ho-evisa-courier | held-out paraphrase | reply | reply | ✅ | The Singapore visa is issued electronically, but the application is submitted to the consulate offline, so physical copies of all documents are required. |
| ho-gst-vfs | held-out paraphrase | reply | reply | ✅ | For a business visa please carry the company documents too: GST certificate, company ITR and Certificate of Incorporation. Centres sometimes ask for them at sub |
| ho-multi-entry-hinglish | held-out paraphrase | reply/escalate | reply | ✅ | Yes, multiple entry can be requested, and it is the right entry type when you are visiting more than one Schengen country. The final grant is always the embassy |
| ho-write-embassy | held-out paraphrase | reply/escalate | reply | ✅ | Embassies do not entertain such emails until the estimated visa processing time has passed. We'll keep you updated. |
