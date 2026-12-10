# WhatsApp features: what the desk bot does with each

Every WhatsApp feature, checked against the installed Baileys library (all functions below exist in it),
with what the bot does today, and the plan for the rest.

Status: ✅ built and tested · 🟡 built, needs a live check on the phone · 📋 planned

## Talking in the group

| Feature | What the bot does | Status |
|---|---|---|
| Text replies | One batched reply per burst of messages, in the expert's voice | ✅ |
| Quote-reply (swipe) | Quotes the message it answers when other messages came in between | ✅ |
| **Being tagged** (@bot) | WhatsApp sends the bot's phone id or hidden LID; both are recognised. A tagged message is answered on the quick timer (4 s), skips the "staff is active" pause, and is never ignored (worst case: a 👍). The AI sees it as `[TAGGED YOU]` | ✅ (🟡 on the phone) |
| **Swipe-reply to the bot** | Counts as tagging the bot; the AI sees "replying to YOUR message" | ✅ (🟡) |
| **Tagging people** | In a group with 2+ customers / agency people, the reply tags the person it answers ("@Priya ji, …"), a real blue mention. Escalations tag the expert | ✅ |
| Tags between customers | "@client please ask the desk…" is people talking to each other: the bot stays out | ✅ |
| Reactions | 👍 info and files, 🙏 thanks, 🎉 approval/submission, 👋 hi | ✅ |
| Typing… | Shown while the AI thinks, length-based, max 2.5 s | ✅ |
| Waits while they type | If a customer is typing, the bot holds its reply | ✅ (best effort: WhatsApp doesn't always send group typing) |
| **Blue ticks** | Marks messages read as they arrive | ✅ (🟡) |
| Edit a sent message | `edit: key`: fix a bot message instead of sending a correction | 📋 (staff command `/edit <text>` replying to the bot's message) |
| Delete for everyone | **Staff reply `/del` to a bot message → bot deletes it** | ✅ (🟡) |
| Pin a message | Pins the welcome / case-details checklist for 7 days in groups it creates | ✅ (🟡) |
| Polls | Slot choice ("5 Dec / 7 Dec / 9 Dec"), "expenses borne by: Self / Sponsor". Votes arrive encrypted; Baileys can decrypt them (`getAggregateVotesInPollMessage`) | 📋 next |
| Buttons / list menus | Not delivered reliably to normal WhatsApp accounts any more. Use polls instead | ✖ skip |

## Media

| Feature | What the bot does | Status |
|---|---|---|
| Photos, PDFs, videos, voice notes, stickers, contacts, albums, view-once | Recognised as "a file was shared" → 👍 and the expert sees it in the brief | ✅ |
| Reading documents (passport, bank statement, photo size check) | `downloadMediaMessage` + a vision model. **Blocked on purpose**: the free Gemini tier may only get redacted data, and these files are full of personal data. Needs a paid / no-training model and the client's consent | 📋 (needs a decision) |
| Voice notes → text | Transcribe, then answer like a text. Same privacy rule as documents | 📋 (needs a decision) |
| Sending files | Checklist PDF, signature reference photo, address for courier: `document` / `image` messages | 📋 (needs the real templates) |
| GIFs / stickers | `video` with `gifPlayback: true` or `sticker` (webp). Only fitting moment: visa approved 🎉. A visa desk should stay professional, so the bot uses the 🎉 reaction instead; a celebration GIF can be added if the team wants it | 📋 optional |
| Contact card | Send the expert's contact as a vCard in escalations, instead of typing the number | 📋 small |
| Location | Visa centre / office location pin before submission or courier | 📋 small |

## Groups

| Feature | What the bot does | Status |
|---|---|---|
| **Create a case group** | Admin DMs `/newgroup +91 98XXXXXXXX Name, France, Tourist` → group "Visa Desk @ France ∥ Name ∥ VD-FRA-9xxxx", expert added and made admin, customer added, description set, welcome + checklist questions posted and pinned | ✅ (🟡) |
| Customer's privacy blocks adding | Bot DMs the admin an invite link; posts the welcome when the customer joins | ✅ (🟡) |
| Number not on WhatsApp | Refused with a message, no empty group | ✅ |
| Add people later | **Staff type `/add 98XXXXXXXX` in the group** (co-traveller, agency person). Invite link posted if privacy blocks it | ✅ (🟡) |
| Rename on stage change | e.g. "✅ Approved ∥ …" when the visa is approved (`groupUpdateSubject`) | 📋 |
| Group photo | Company logo on every case group (`updateProfilePicture`) | 📋 (needs the logo) |
| Only admins can edit info | `groupSettingUpdate(id, "locked")` on creation | 📋 small |
| Disappearing messages | Not wanted: the chat is the case record | ✖ |
| Welcome new members | When the agency adds the applicant, greet with 👋 if no staff message follows within a few minutes | 📋 |

## 1:1 chats and calls

| Feature | What the bot does | Status |
|---|---|---|
| DMs from customers | Ignored on purpose: all case talk stays in the group | ✅ |
| Commands by DM | Only from the bot's own phone, the expert (EXPERT_WA_ID) or ADMIN_WA_IDS: `/newgroup`, `/help` | ✅ |
| Expert alerts | Escalations, tasks and deadlines DM'd to the expert with name, message, case and context | ✅ |
| **Calls to the bot** | Declined automatically, with a message pointing to the group and the expert's number | ✅ (🟡) |
| Daily summary to the expert | Morning DM: open escalations, cases waiting on the customer, deadlines this week | 📋 next |
| Reminders | Nudge the customer when documents are pending for 2 days | 📋 |

## Safety notes

- Unofficial WhatsApp clients can get a number banned. Creating many groups quickly from a new number is the riskiest part: keep it to real cases, and move to the official WhatsApp Business (Cloud) API for production. Cloud API groups work differently (limited group support), so the group features above are built behind one channel file that can be swapped.
- No phone numbers go into group names or descriptions.
