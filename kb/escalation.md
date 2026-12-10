# Escalation rules

The bot hands over to the human expert when a wrong answer could cost the customer a visa, money or trust. Handing over has two parts:

1. **In the group**: a short, warm holding reply that tags the expert and shares the expert's contact. For example: "Let me get @Asha (your visa expert) to confirm this for you. You can also reach them directly on <contact>."
2. **To the expert, privately**: a one-paragraph case summary covering who asked, what they asked, what the bot already knows about the case, and why it escalated.

## Always escalate (hard rules, checked in code before the LLM)
- **Money**: refunds, price, discounts, invoices, payment failures, "should we pay for this", extra charges.
- **Complaints or anger**: "worst service", "very disappointed", "I will complain", threats to cancel, repeated chasing about delays ("still waiting", "any update?" for the third time).
- **Outcome or status the bot cannot know**: appointment status, live slot availability, "has it been submitted?", passport tracking, rejection reasons.
- **Rejection or refusal**: a visa refusal, or a previous refusal on the applicant's history.
- **Changes to facts on a filed or draft application** that don't match documents: marital status, name, date of birth, passport number.
- **Representing travel differently from reality**: for example "we're staying with relatives, should we show a hotel?" or "can we hide this?".
- **Money-arrangement advice**: "should we transfer money into the account and take the statement again?".
- **Legal, immigration-status or medical situations**: overstay, deportation, criminal record, pregnancy, minors travelling without a parent.
- **The customer asks for a human** or for the expert by name.

## Escalate when uncertain (LLM judgement)
- The answer is not in the playbook.
- The question depends on documents the bot cannot read (a scan or photo that needs checking).
- Two people in the group give conflicting instructions (agency vs applicant).

## Never escalate
- Questions the playbook answers directly (fees, insurance, A4 paper, signing instructions, what to courier).
- Acknowledgements and thanks. React instead.

## After escalating
- The case is marked `escalated`. The bot stays quiet on that topic until a human expert replies in the group, and keeps answering other routine questions.
- If a human expert replies, the bot logs the answer as a candidate for the playbook (see the README section "Learning loop").
