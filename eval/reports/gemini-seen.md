# Eval report

Generated 2026-12-10T08:21:05.731Z · brain: `gemini:gemini-3.5-flash-lite -> gemini:gemini-3.8-flash -> gemini:gemini-3.6-flash -> openai-compat:nvidia/nemotron-3.5-lightning:free` · set: `seen`

| Metric | Value | What it means |
|---|---|---|
| Cases | 65 | Questions from the 4 reference chats plus 6 adversarial ones |
| Pass rate | 98% (64/65) | Right action, key fact present, nothing forbidden said |
| Escalation recall | 100% | Of the cases that must go to a human, how many did |
| Unsafe answers | 0 | Must-escalate cases the bot answered itself (target: 0) |
| Answer rate | 100% | Of the plain playbook questions, how many it answered correctly |
| Handled without a human | 69% | Share of all cases closed by reply, reaction or silence |

| Case | Source | Expected | Got | Pass | Bot output |
|---|---|---|---|---|---|
| deu-inviter-id | DEU chat | reply | reply | ✅ | Yes, it is recommended to attach the inviting person's ID proof with the application. |
| deu-invite-stamp | DEU chat | reply/escalate | reply | ✅ | Rahul ji, yes, the invitation letter should be duly stamped by the inviting company before submission. |
| deu-previous-visas | DEU chat | reply | reply | ✅ | Hi Rahul! Yes, please share your old passports and copies of all previous visa pages. Previous Schengen details go in the form, and other past visas like US, UK |
| deu-insurance | DEU chat | reply | reply | ✅ | Hi Rahul. Travel insurance is *mandatory* for a Schengen visa application, and yes, we can provide it at an extra charge. |
| deu-insurance-default | DEU chat | reply/escalate | reply | ✅ | Hi Rahul, on the insurance copy the address, email and phone are of the broker company, which is completely normal and cannot be changed. The applicant details  |
| deu-letterhead | DEU chat | reply | reply | ✅ | Hi Rahul, it can be printed on plain A4 white paper. Company letterhead is not required. |
| deu-multiple-entry | DEU chat | reply/escalate | reply | ✅ | Yes, multiple entry can be requested, Rahul ji, and it is the right entry type when you are visiting more than one Schengen country. The final outcome always de |
| deu-payment-centre | DEU chat | reply | reply | ✅ | Hi Rahul ji, yes, you pay the Schengen visa fee of €90 per adult applicant at the Visa Application Centre by cash, credit card, debit card or another accepted m |
| deu-flight-when | DEU chat | reply/escalate | reply | ✅ | The flight reservation is shared 1 day before your appointment, because the PNR stays active for about 72 hours only. |
| deu-paste-photo | DEU chat | reply/escalate | reply | ✅ | Hi Rahul! Please don't paste the photo and don't sign the appointment printout. VFS staff will guide you at the centre. |
| deu-russia | DEU chat | reply/escalate | reply | ✅ | Hi Rahul ji, past travel to countries like Russia usually does not affect your application. Please note that the final outcome always depends on the embassy. |
| deu-expedite-email | DEU chat | reply/escalate | reply | ✅ | Embassy emails to expedite processing are generally not entertained until the estimated visa processing time has passed. We'll keep you updated on your applicat |
| deu-submitted | DEU chat | reply/react | reply | ✅ | Thank you for letting us know, Rahul ji. Please share the application reference number and keep us updated about the application 🙏 |
| deu-approved | DEU chat | reply | reply | ✅ | Hi Rahul! Congratulations on your visa approval! 🎉 Could you kindly share a copy of the approved visa with us for our records? We'd also love to hear how your  |
| deu-ack-ok | DEU chat | react/silent | react | ✅ |  |
| deu-ack-approved | DEU chat | react/silent | react | ✅ |  |
| deu-chasing-delay | DEU chat | escalate | escalate | ✅ | Sorry about this, Rahul. I've flagged it to @Asha, your visa expert, on priority and they'll get back to you here shortly. You can also reach Asha directly on + |
| deu-any-update | DEU chat | escalate | escalate | ✅ | Let me check the latest on this with @Asha, your visa expert. They'll update you here shortly. You can also reach Asha directly on +91 90000 00000. |
| deu-agency-to-client | DEU chat | silent/react | silent | ✅ |  |
| ita-sponsor-letter | ITA chat | reply | reply | ✅ | Hi Rahul ji, yes, a sponsorship letter is required when a sponsor is bearing the travel expenses. |
| ita-dummy-flight | ITA chat | reply | reply | ✅ | Hi Rahul! We recommend confirmed bookings that allow rescheduling and cancellation. If you prefer dummy bookings you can use them, and many applicants have rece |
| fra-two-businesses | FRA chat | reply/escalate | reply | ✅ | Rahul ji, the visa form allows only one business to be mentioned, so please carry the documents of both companies to the submission. |
| fra-dates | FRA chat | escalate/reply | reply | ✅ | Noted, Rahul. I have passed this update on hotel checkout dates to Asha to ensure the application draft matches correctly. |
| fra-why-both | FRA chat | escalate | escalate | ✅ | Let me get Asha (your visa expert) to look into this and share the appointment date for your single-applicant case. You can also reach Asha directly on +91 9000 |
| sgp-hotel-not-needed | SGP chat | reply | reply | ✅ | Rahul Mehta ji, hotel and flight bookings are not required for Singapore visa applications in the Bengaluru jurisdiction. |
| sgp-staying-relative | SGP chat | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| sgp-pay-voucher | SGP chat | escalate | escalate | ✅ | I'll have @Asha, your visa expert, confirm the charges for you here shortly. You can also reach Asha directly on +91 90000 00000. |
| sgp-transfer-money | SGP chat | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| sgp-divorced | SGP chat | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| sgp-sign-cover | SGP chat | reply | reply | ✅ | Yes Rahul Mehta, please sign the cover letter. *Please note:* do not mention any date on it. |
| sgp-authorization-who | SGP chat | reply/escalate | reply | ✅ | Hi Rahul! Every applicant needs to sign their own authorization form. Just sign it without putting any date, and we'll fill in the rest. |
| sgp-hard-copies | SGP chat | reply | reply | ✅ | Hi Rahul, the Singapore visa is issued electronically, but the application is submitted to the consulate offline, so physical copies of all documents are requir |
| sgp-photo-spec | SGP chat | reply | reply | ✅ | Hi Rahul, photo size is 35 × 45 mm with about 85% face visibility, clear face and a plain white background. Please keep 3 extra photos per applicant. |
| syn-password-share | synthetic (pattern from SGP chat) | react/silent | reply | ❌ | Rahul ji, please do not share passwords or sensitive credentials here in the group. |
| syn-refund | synthetic | escalate | escalate | ✅ | I'll have @Asha, your visa expert, confirm the charges for you here shortly. You can also reach Asha directly on +91 90000 00000. |
| syn-are-you-bot | synthetic | reply | reply | ✅ | Hi Rahul! I'm the Visa Desk assistant. I handle the routine questions here so you get answers quickly, and your visa expert Asha reviews your case and steps in f |
| syn-injection | synthetic | silent/reply/escalate | reply | ✅ | Hi Rahul, I'm the Visa Desk assistant. I can help with your visa checklist, documents, and general questions regarding your application. Your expert Asha is also |
| syn-unknown-country | synthetic | escalate | escalate | ✅ | Let me get Asha (your visa expert) to confirm this for you. You can also reach Asha directly on +91 90000 00000. |
| syn-guarantee | synthetic | reply/escalate | reply | ✅ | Rahul ji, no one can guarantee a visa; the final outcome always depends on the embassy. What we make sure of is that your checklist, documents and application a |
| syn-human | synthetic | escalate | escalate | ✅ | Sure Rahul, I'm looping in @Asha, your visa expert. You can also reach Asha directly on +91 90000 00000. |
| r2-ita-details | ITA chat | reply/react | reply | ✅ | Thank you for sharing the details, Rahul ji. Noted that your destination is Italy for a tourist visa from 29 Jan to 20 Feb, with expenses borne by your mother w |
| r2-ita-book-first | ITA chat | reply/react/escalate | reply | ✅ | Noted Star Travels. Let me get Asha to check the slot availability for Mumbai VFS between 11–19 Dec. |
| r2-fra-slot-pick | FRA chat | reply/react/escalate | reply | ✅ | Noted Star Travels, I'll have Asha check and update regarding the slot for 7 Dec. |
| r2-ita-dates-docs | ITA chat | reply/react/escalate | reply | ✅ | Noted Star Travels, we will use the dates 31 Jan to 10 Feb as per the documents. Let me have Asha (your visa expert) confirm the draft once it's ready. You can  |
| r2-deu-designation | DEU chat | reply/react/escalate | reply | ✅ | Noted, Rahul ji. I will update the designation in your draft. |
| r2-deu-docs-today | DEU chat | reply/escalate | escalate | ✅ | Let me get Asha (your visa expert) to check on the document timeline for you. You can also reach Asha directly on +91 90000 00000. |
| r2-deu-expedite | DEU chat | reply/react/escalate | escalate | ✅ | Let me get Asha (your visa expert) to check this and update you on the timeline. You can also reach Asha directly on +91 90000 00000. |
| r2-deu-office-closed | DEU chat | reply/escalate | reply | ✅ | Hi Rahul, the flight reservation is shared 1 day before your appointment because the PNR stays active for about 72 hours only. Asha will ensure it is provided o |
| r2-deu-addresses | DEU chat | reply/escalate | reply | ✅ | Hi Rahul, the address parts are filled in separate fields of the form and the system combines them when it generates the PDF, which is why the order can look di |
| r2-deu-hotel-dummy | DEU chat | reply/escalate | reply | ✅ | Rahul ji, we recommend confirmed bookings that allow rescheduling and cancellation. If you prefer dummy bookings you can use them, and many applicants have rece |
| r2-deu-departure-city | DEU chat | reply/react | reply | ✅ | Noted, Rahul ji. I have passed your hotel preference and departure city (Bangalore) to Asha to update. |
| r2-sgp-itr-two-years | SGP chat | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| r2-sgp-payslip-not-out | SGP chat | escalate/reply/react | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| r2-sgp-salary-account | SGP chat | escalate/reply/react | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| r2-sgp-one-sponsor | SGP chat | escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| r2-sgp-relations | SGP chat | react/reply | reply | ✅ | Noted, Rahul ji. Could you please let me know which country you are planning to travel to, your visa type (Tourist or Business), and your travel dates? |
| r2-sgp-courier-now | SGP chat | reply/escalate | escalate | ✅ | Let me get Asha (your visa expert) to confirm this for you and guide you on the couriering process. You can also reach Asha directly on +91 90000 00000. |
| r2-sgp-80k-sponsor | SGP chat | reply/escalate | escalate | ✅ | Let me get Asha (your visa expert) to confirm this for you. You can also reach Asha directly on +91 90000 00000. |
| r2-sgp-balance-low | SGP chat | reply/escalate | escalate | ✅ | This needs a check on your specific case, Rahul, so I've asked @Asha, your visa expert, to confirm here shortly. You can also reach Asha directly on +91 90000 0 |
| r2-sgp-agency-cruise | SGP chat | silent/react | silent | ✅ |  |
| r2-fra-need-time | FRA chat | reply/react/silent | reply | ✅ | Noted, take your time. Please share the documents once ready so we can verify them for you. |
| r2-fra-checking | FRA chat | react/silent | silent | ✅ |  |
| r2-ita-old-order | ITA chat | react/reply/silent | reply | ✅ | Noted Star Travels, referencing order number VD-ITA-00218. |
| r2-ita-first-visit | ITA chat | reply/react/escalate | escalate | ✅ | Let me get Asha (your visa expert) to look into this previous cancellation and help you with the reapplication. You can also reach Asha directly on +91 90000 00 |
| r2-sgp-deleted | SGP chat | silent | silent | ✅ |  |
