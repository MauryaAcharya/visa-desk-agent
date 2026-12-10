// Per-group debounce. Messages that arrive close together are handled as one batch,
// so a customer typing three lines gets one answer, not three.
export class Batcher {
  constructor({ windowMs, maxWaitMs = windowMs * 3, onFlush, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
    this.now = now;
    this.windowMs = windowMs;
    this.maxWaitMs = maxWaitMs;
    this.onFlush = onFlush;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.pending = new Map(); // groupId -> { msgs, timer, firstAt }
  }

  push(groupId, msg) {
    let p = this.pending.get(groupId);
    const now = this.now();
    if (!p) {
      p = { msgs: [], timer: null, firstAt: now };
      this.pending.set(groupId, p);
    }
    p.msgs.push(msg);
    if (p.timer) this.clearTimer(p.timer);
    const waited = now - p.firstAt;
    const delay = Math.max(0, Math.min(this.windowMs, this.maxWaitMs - waited));
    p.timer = this.setTimer(() => this.flush(groupId), delay);
  }

  async flush(groupId) {
    const p = this.pending.get(groupId);
    if (!p) return;
    if (p.timer) this.clearTimer(p.timer);
    this.pending.delete(groupId);
    await this.onFlush(groupId, p.msgs);
  }

  async flushAll() {
    for (const id of [...this.pending.keys()]) await this.flush(id);
  }

  size(groupId) {
    return this.pending.get(groupId)?.msgs.length || 0;
  }
}
