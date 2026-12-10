// Masks secrets and personal identifiers before anything is stored, logged or sent to an LLM.
// Free LLM tiers may use prompts for training, so the model only ever sees redacted text.

const RULES = [
  // "password: abc123", "Password to open bank statement: 0+91...", "284348 - Password - ..."
  { re: /(pass(?:word|code)?|pwd|otp|pin)\b[^\n]{0,30}?[:\-–]\s*[^\n]+/gi, to: "$1: [REDACTED]" },
  // "password is Pass@1234", "otp = 482913", "pin hai 4821"
  { re: /\b(pass(?:word|code)?|pwd|otp|pin)\s+(?:is|=|hai|was)\s+\S+/gi, to: "$1: [REDACTED]" },
  // Bounded so a long unbroken string can't make this pattern backtrack for seconds.
  { re: /(?<!\S)\S{4,40}\s*[-–]\s*password\b/gi, to: "[REDACTED] - password" },
  // Indian / international phone numbers
  { re: /(?:\+|\b0{0,2})9[1]\s?[6-9]\d{4}\s?\d{5}\b/g, to: "[PHONE]" },
  { re: /\+\d{1,3}[\s-]?\d{3,5}[\s-]?\d{3,5}[\s-]?\d{0,5}/g, to: "[PHONE]" },
  { re: /\b[6-9]\d{9}\b/g, to: "[PHONE]" },
  { re: /\b[6-9]\d{4}\s\d{5}\b/g, to: "[PHONE]" },
  // Email addresses
  // Bounded and anchored to a word start: an unbounded version took ~0.5 s on long pasted text.
  { re: /(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{2,63}/g, to: "[EMAIL]" },
  // Aadhaar (12 digits, optionally grouped 4-4-4)
  { re: /\b\d{4}\s?\d{4}\s?\d{4}\b/g, to: "[AADHAAR]" },
  // PAN
  { re: /\b[A-Z]{5}\d{4}[A-Z]\b/g, to: "[PAN]" },
  // Indian passport numbers (1 letter + 7 digits) and 2 letters + 6-7 digits
  { re: /\b[A-Z]{1,2}\d{6,7}\b/g, to: "[PASSPORT]" },
  // Bank account numbers (9-18 digits, possibly masked like 13XXXXX656)
  { re: /\b\d{2,4}X{3,}\d{2,4}\b/g, to: "[ACCOUNT]" },
  { re: /\b\d{11,18}\b/g, to: "[NUMBER]" },
];

export function redact(text) {
  if (!text) return text;
  let out = String(text);
  for (const { re, to } of RULES) out = out.replace(re, to);
  return out;
}

export function containsSecret(text) {
  return redact(text) !== text;
}
