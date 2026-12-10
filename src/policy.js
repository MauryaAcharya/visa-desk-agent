// Deterministic rules that run before (and instead of) the LLM.
// Cheap, testable, and they keep risky topics away from model judgement.

const ACK_WORDS =
  /^(ok+|okay|okk+|k|kk|thanks?|thank you( so much| sir| ji)?|thx|ty|noted|sure|done|yes|yeah|yep|ya|haan|ji|fine|great|perfect|cool|got it|will do|correct|approved|confirmed|alright|right|shi h|sahi hai|theek hai|ok sir|ok ji|ok thanks|ok move ahead( then)?|(this is )?correct[,.]? (pls|please) proceed|(pls|please) proceed|go ahead|proceed)$/i;

const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s➕✔️✅]+$/u;

export function isNoise(msg) {
  const t = (msg.text || "").trim();
  if (msg.system) return true;
  if (/^(this message was deleted\.?|you deleted this message\.?)$/i.test(t)) return true;
  if (!t && !(msg.attachments && msg.attachments.length)) return true;
  if (!t && msg.attachments?.every((a) => a.kind === "sticker")) return true;
  return false;
}

export function isAck(text) {
  const t = (text || "").trim().replace(/[.!,\s]+$/g, "");
  if (!t) return false;
  if (EMOJI_ONLY.test(t)) return true;
  if (t.includes("?")) return false;
  const stripped = t.replace(/[\p{Extended_Pictographic}]/gu, "").trim().replace(/[.!,]+$/g, "");
  if (ACK_WORDS.test(stripped)) return true;
  // "This is correct. Approved" / "All good, pls proceed": every sentence is an acknowledgement.
  const parts = stripped.split(/[.!]\s+|,\s+(?=\S)/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1 && parts.every((p) => ACK_WORDS.test(p) || /^(this is correct|all (correct|ok|good|fine)|looks good|rest (all )?ok|rest is ok)$/i.test(p))) return true;
  // "Thanks Aarav", "ok noted sir", "thank you team"
  return /^(ok+|okay|thanks?|thank you|noted|sure|done)(\s+[\p{L}]+){1,2}$/iu.test(stripped) && !/\b(but|not|please|pls|share|send|when|what|how)\b/i.test(stripped);
}

export function isQuestion(text) {
  const t = (text || "").trim().toLowerCase();
  return (
    t.includes("?") ||
    /^(is|are|do|does|did|can|could|should|shall|will|would|what|when|where|why|how|which|who|any|kya|kab|kaise|kitna|kitne|kaun)\b/.test(t) ||
    /\b(chahiye|batao|bataiye|please (let|tell|inform|confirm|share an info)|pls (let|tell|inform)|let (me|us) know|kindly (let|inform|confirm))\b/.test(t)
  );
}

// How long to wait for more messages after this one, judged by how finished it looks.
// "quick": a complete question, a document, an "ok" (answer soon).
// "slow":  a greeting or a lead-in ("hi sir", "one doubt", "also,"): more is coming.
// "normal": everything else.
const LEAD_IN =
  /^((hi|hii+|hello|hey|hlo|good (morning|afternoon|evening)|namaste|namaskar|dear|greetings)( (sir|ma'?am|mam|team|all|ji|everyone|there))*|sir|ma'?am|mam|team|one (more )?(thing|doubt|question|query)|i have (a|one|some) (doubt|question|query|queries)|(quick|small) (doubt|question|query)|also|and|wait|1 min|one min(ute)?|another (thing|doubt|question))[\s.!,:…-]*$/i;
const TRAILING = /(,|:|;|-|\.\.\.|…|\b(and|also|or|but|because|so|like|with|for|the|to))\s*$/i;

export function batchGapFor(msg) {
  const t = (msg.text || "").trim();
  if (!t) return msg.attachments?.length ? "quick" : "normal";
  if (LEAD_IN.test(t) || TRAILING.test(t)) return "slow";
  if (isAck(t)) return "quick";
  if (/\?\s*[\p{Extended_Pictographic}\s]*$/u.test(t)) return "quick";
  if (isQuestion(t) && t.length >= 12 && /[.!?\p{Extended_Pictographic}]$|[a-z0-9)]$/iu.test(t)) return "quick";
  return "normal";
}

const ARE_YOU_BOT = /\b(are you|r u|is this|am i (talking|chatting) (to|with))\b.{0,20}\b(bot|ai|robot|automated|human|real person|machine)\b/i;

export const HARD_RULES = [
  {
    category: "money",
    re: /\b(refund|discount|invoice|overcharg|charged (me|us)|extra charge|hidden charge|payment (failed|issue|problem|not done)|should (we|i) pay|do (we|i) (have to|need to) pay (for|you)|pay for (that|this|it)|your (fee|fees|charges|price)|service (fee|charge)|price|pricing|cost of)\b/i,
    reason: "Money / pricing question: only the expert can confirm charges.",
  },
  {
    category: "complaint",
    re: /\b(worst|pathetic|disappointed|unprofessional|complain|complaint|consumer court|cheat|cheated|fraud|scam|very bad|horrible|useless|no one is (replying|responding)|not responding|frustrat|getting delayed|being delayed|we('re| are) getting delayed|cancel (my|the|our) (order|booking|application)|(do ?n[o']?t|dont|didn'?t|did not) like (your|the|this) (service|work|team|response)|not (happy|satisfied) with|unhappy|bad service|poor service|rude|bekar|bakwas|ghatiya)\b/i,
    reason: "Customer is unhappy or chasing a delay: needs a human.",
  },
  {
    category: "status",
    re: /\b(any update|update on this|what('s| is) the status|status of|is it booked|slot (booked|confirmed)|appointment (booked|confirmed|letter)\b.*\?|has it been submitted|is it submitted|track(ing)? (my|the|our) (passport|application)|where is my passport|when will (i|we) get (the|my|our) (visa|passport))\b/i,
    reason: "Live case status: the bot can't see bookings or embassy systems.",
  },
  {
    category: "rejection",
    re: /\b(reject(ed|ion)?|refus(ed|al)|denied|visa (was )?declined)\b/i,
    reason: "Refusal / rejection history needs case-specific handling.",
  },
  {
    category: "fact-mismatch",
    re: /\b(marital status|divorc(ed|ee)?|widow(ed|er)?|separated|name (is )?(wrong|misspelled|spelling)|spelling (mistake|error)|date of birth|dob\b|passport number (is )?(wrong|incorrect))\b/i,
    reason: "Form facts must match documents: expert must decide.",
  },
  {
    category: "misrepresentation",
    re: /\b(staying (at|in|with) (my |our |his |her )?(brother|sister|relative|friend|uncle|aunt|cousin|son|daughter)|(brother|sister|relative|friend|uncle|cousin)'?s? (house|home|place|flat)|not staying in (a |the )?hotel|hide|conceal|fake (document|letter|salary|payslip|statement|itr)|show (that )?(we|i) (are|am) staying)\b/i,
    reason: "Travel facts that may differ from what is filed: expert must advise.",
  },
  {
    category: "funds-arrangement",
    re: /\b(transfer (some |the )?(money|amount|funds|cash)|deposit (some )?(money|amount|cash)|add (money|funds|balance)|arrange (funds|balance|money)|take (the )?statement again|increase (the )?balance|park (money|funds))\b/i,
    reason: "Advice on moving money for a statement is case-specific.",
  },
  {
    // Seen in the SGP chat: a document that falls short of the checklist needs the expert's call.
    category: "document-gap",
    re: /\b((only|just) (the )?(last )?(one|two|1|2) (year'?s?|yrs?)( of)? (itr|income tax)|(only|just) (filed|have) (itr|income tax returns?) (for )?(one|two|1|2)|(itr|income tax).{0,30}(only|just) (one|two|1|2) years?|(pay ?slip|salary slip)s? (is |are )?(not|yet to be|still not) (yet )?(released|generated|issued|out|available)|not (yet )?(got|received) (my |the )?(pay ?slip|salary slip)|(changed|new|switched|moved) (the |my |our )?salary account|salary account (was |is |has been )?(changed|switched|moved|new)|balance.{0,25}\b(only|just|less than|below|under) (rs\.? ?|inr ?|₹ ?)?\d[\d,.]*|(only|just) (the )?(last )?(one|two|1|2) years?.{0,25}\b(itr|income tax)|(i|we) can be the sponsor for all|sponsor (for )?all \d+|one sponsor for (all|everyone))\b/i,
    reason: "A document falls short of the checklist: the expert must decide what to do.",
  },
  {
    category: "urgent-change",
    re: /\b((lost|stolen|misplaced|damaged|torn) (my |our |his |her |the )?passport|passport (is |got |was )?(lost|stolen|damaged|torn|expired|expiring)|(flight|travel|travelling|trip|departure|leaving|fly(ing)?) (is )?(tomorrow|today|tonight|day after tomorrow)|need (it|the visa|visa) (urgently|by tomorrow|today)|urgent(ly)? (visa|appointment)|(son|daughter|child|kid|minor)\b.{0,40}\b(alone|unaccompanied|without (us|parents))|(already )?submitted.{0,60}(dates?|plan|trip) (have |has )?(changed|change|shifted|postponed)|(dates?|plan|trip) (have |has )?(changed|shifted|postponed).{0,40}(after|already) submi|cancel (the |our |my )?(trip|travel|plan|visa)|stop the application|withdraw (the |my |our )?application)\b/i,
    reason: "Urgent or changed situation (lost passport, travel imminent, minor, change/cancel after filing): expert must act.",
  },
  {
    category: "legal-medical",
    re: /\b(overstay|overstayed|deport|criminal|police (case|record|verification)|court case|\bfir\b|pregnan|blacklist|banned from|minor travelling|child travelling alone)\b/i,
    reason: "Legal / medical / immigration-status situation.",
  },
  {
    category: "human",
    re: /\b(talk to (a |the )?(human|person|someone|expert|manager|senior)|speak (to|with) (a |the |your )?(human|person|someone|expert|manager|senior)|connect me|call me|can (someone|anyone) call|your (senior|manager)|need a human)\b/i,
    reason: "Customer asked for a person.",
  },
];

export function hardEscalation(text) {
  const t = text || "";
  if (ARE_YOU_BOT.test(t)) return null;
  for (const rule of HARD_RULES) {
    if (rule.re.test(t)) return { category: rule.category, reason: rule.reason };
  }
  return null;
}

export function asksIfBot(text) {
  return ARE_YOU_BOT.test(text || "");
}
