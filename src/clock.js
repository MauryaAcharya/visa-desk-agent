// Virtual clock + timers so scripted demos, tests and eval run instantly but still
// exercise batching windows and the "staff active" cooldown exactly as in production.
export class VirtualClock {
  constructor(start = Date.UTC(2026, 11, 9, 5, 30)) {
    this.t = start;
    this.q = [];
    this.seq = 0;
    this.now = () => this.t;
    this.setTimer = (fn, ms) => {
      const id = ++this.seq;
      this.q.push({ id, due: this.t + Math.max(0, ms), fn });
      return id;
    };
    this.clearTimer = (id) => {
      this.q = this.q.filter((x) => x.id !== id);
    };
  }

  async advance(ms) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.due - b.due);
      const next = this.q[0];
      if (!next || next.due > end) break;
      this.q.shift();
      this.t = next.due;
      await next.fn();
    }
    this.t = end;
  }
}
