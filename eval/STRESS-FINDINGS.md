# Stress test findings — 10 Dec 2026

How these were found: `node eval/stress.js` (agent: 49 checks) and `node eval/stress-console.js` (console API: 21 checks). Both run against fake AI providers and a fake WhatsApp, with no network and no real messages.

## Errors found

| # | Area | What went wrong | Why it matters |
|---|------|-----------------|----------------|
| 1 | Privacy | When the AI's reply says "password is Pass@1234", the password reaches the group. The redactor only catches `password:` and `password -`. | A secret a client shared could be repeated back to the whole group. |
| 2 | Safety | When the AI echoes parts of its own instructions ("=== PLAYBOOK", "Hard rules"), the text is posted. | A prompt-injection message could make the bot reveal internal instructions. |
| 3 | Reliability | An AI call that never answers (network stall) is never timed out by the chain. That group stays stuck and the expert is never told. | One stalled call silently drops a customer's message. |
| 4 | Reliability | If WhatsApp delivers the same message again after the bot has replied (this happens after reconnects), the bot answers it a second time. | Duplicate replies in the group. |
| 5 | Speed | The redactor takes about 600 ms on a 37k-character message: one pattern backtracks quadratically on long unbroken text. | A spam or pasted message slows down every group. |
| 6 | Console | Invalid JSON returns 500 with an internal parser message instead of a clean 400. | The page shows a confusing error. |
| 7 | Console | After a too-large request the connection is cut while the browser is still sending, and the next request on that connection fails. | The page can show a random network error. |
| 8 | Console | Clicking "Create group" two or three times quickly creates two or three WhatsApp groups. | Duplicate groups with the client in each. |
| 9 | Console | "Send as assistant" and "Save facts" accept any chat id, including private chats and made-up ids, and create junk case files. | The console could message a private number, and case memory fills with junk. |
| 10 | Console | The same phone number can be added as two clients. | Two groups for one client. |
| 11 | Console | No length limit on a message sent from the console (5,000 characters is accepted). | Long accidental pastes go to the client. |
| 13 | Memory | Each new message from a person overwrote their entry in the people list, erasing the real name and relation the bot had learned ("Priya, his wife"). Found while reading the code for #4. | The bot forgets who people are after their next message and asks again. |
| 12 | Console | Names are title-cased by a regex that also capitalises letters after symbols ("&lt;Img Src=X…", "D'souza" → "D'Souza", "McDonald" stays but "o'brien" becomes "O'Brien"). | Small, but changes names the team typed. |

Tested and fine: 60 groups × 15-message bursts (one reply and one AI call per group, under 5 s), all 15 kinds of broken AI output except #1 and #2, all providers down (expert alerted, no error text in group), messages arriving while the AI is thinking, empty / emoji-only / 20k-character / control-character / RTL messages, memory limits after 1,500 messages, 3,000 random `/newgroup` commands (no crash), 7 tricky `/newgroup` formats, tag spam (batched), odd group ids in the file store, cross-site and look-alike origins blocked, prototype pollution, 40 parallel client adds, 300 parallel status calls.
