// Per-group debounce. Messages that arrive close together are handled as one batch,
// so a customer typing three lines gets one answer, not three.
// Each push can set its own quiet gap (short after a complete question, long after "hi"),
// and the whole burst is never held longer than maxWaitMs.
export class Batcher {
  constructor({ windowMs, maxWaitMs = windowMs * 3, onFlush, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
    this.now = now;
    this.windowMs = windowMs;
    this.maxWaitMs = maxWaitMs;
    this.onFlush = onFlush;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.pending = new Map(); // groupId -> { msgs, timer, firstAt, gapMs }
  }

  push(groupId, msg, gapMs = this.windowMs) {
    let p = this.pending.get(groupId);
    if (!p) {
      p = { msgs: [], timer: null, firstAt: this.now(), gapMs };
      this.pending.set(groupId, p);
    }
    p.msgs.push(msg);
    p.gapMs = gapMs;
    this.schedule(groupId, p, gapMs);
  }

  // Someone in the group is typing (hold a little longer) or stopped (go back to the last gap).
  // Only affects a burst that is already waiting.
  hold(groupId, gapMs) {
    const p = this.pending.get(groupId);
    if (p) this.schedule(groupId, p, gapMs ?? p.gapMs);
  }

  schedule(groupId, p, gapMs) {
    if (p.timer) this.clearTimer(p.timer);
    const waited = this.now() - p.firstAt;
    const delay = Math.max(0, Math.min(gapMs, this.maxWaitMs - waited));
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
