// Parses a WhatsApp "Export chat" .txt (iOS format: "[dd/mm/yy, h:mm:ss AM] Name: text").
const LINE = /^‎?\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?\]\s([^:]+?):\s?([\s\S]*)$/;

export function parseChat(raw) {
  const msgs = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.replace(/^‎/, "");
    const m = line.match(LINE);
    if (!m) {
      if (msgs.length) msgs[msgs.length - 1].text += `\n${line}`;
      continue;
    }
    const [, d, mo, y, h, mi, s = "0", ap, name, text] = m;
    let hour = Number(h) % 12;
    if (ap === "PM") hour += 12;
    if (!ap) hour = Number(h);
    const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
    msgs.push({
      ts: new Date(year, Number(mo) - 1, Number(d), hour, Number(mi), Number(s)).getTime(),
      senderName: name.replace(/^~\s*/, "").replace(/⁨|⁩/g, "").trim(),
      text: text,
    });
  }
  return msgs.map((m, i) => {
    let text = m.text.replace(/‎/g, "").replace(/<This message was edited>/g, "").trim();
    const attachments = [...text.matchAll(/<attached:\s*([^>]+)>/g)].map((a) => ({ name: a[1].trim(), kind: /STICKER/i.test(a[1]) ? "sticker" : "document" }));
    text = text.replace(/<attached:[^>]+>/g, "").replace(/\S+\s•\s\d+\s(?:page|sheet)s?/g, "").trim();
    if (attachments.length && attachments.every((a) => text.includes(a.name.replace(/\.[^.]+$/, "")))) text = "";
    const system = /end-to-end encrypted|created (the )?group|added |changed their phone number|changed the group|left$|removed /i.test(m.text) && !attachments.length && m.text.length < 160;
    return { id: `c${i + 1}`, ts: m.ts, senderId: m.senderName, senderName: m.senderName, text, attachments, system };
  });
}
