// A channel that prints to the terminal (simulator) or records into an array (tests, eval).
const C = { dim: "\x1b[2m", green: "\x1b[32m", yellow: "\x1b[33m", magenta: "\x1b[35m", reset: "\x1b[0m" };

export class RecordingChannel {
  constructor({ botName = "Visa Desk", print = false, color = !process.env.NO_COLOR } = {}) {
    this.botName = botName;
    this.print = print;
    this.color = color;
    this.events = [];
    this.n = 0;
  }
  c(code, s) {
    return this.color ? `${C[code]}${s}${C.reset}` : s;
  }
  async sendText(groupId, text, { quotedId } = {}) {
    const id = `bot-${++this.n}`;
    this.events.push({ type: "text", groupId, id, text, quotedId });
    if (this.print) console.log(this.c("green", `\n🤖 ${this.botName}${quotedId ? ` (replying to ${quotedId})` : ""}:\n${text}\n`));
    return id;
  }
  async react(groupId, messageId, emoji) {
    this.events.push({ type: "react", groupId, messageId, emoji });
    if (this.print) console.log(this.c("yellow", `   ${emoji} reacted to ${messageId}`));
  }
  async deleteMessage(groupId, messageId) {
    this.events.push({ type: "delete", groupId, messageId });
  }
  async addParticipants(groupId, jids) {
    this.events.push({ type: "add", groupId, jids });
  }
  async notifyExpert(groupId, expert, summary) {
    this.events.push({ type: "expert", groupId, expert: expert.name, summary });
    if (this.print) console.log(this.c("magenta", `   🔔 private note to ${expert.name}:\n   ${summary.replace(/\n/g, "\n   ")}`));
  }
  take() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
