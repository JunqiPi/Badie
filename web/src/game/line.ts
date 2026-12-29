// 联机的传话筒：广播不保证送到，也不保证先后。丢了就打不下去的消息带上序号，对方没回“收到”就再发，收的一边按序号一条条处理；
// 只管这一拍的小消息（要往哪跑、什么时候挥）丢了不补，但迟到的不能算到下一拍头上

/** n：第几条；a：这条小消息之前已经发过几条带序号的 */
export type Sent<M> = M & { n?: number; a?: number };
export interface Ack {
  k: 'ack';
  n: number;
}

/** n 和 a 是编号用的：消息自己不能有这两个字段，不然会被盖掉 */
export class Line<M extends { k: string; n?: never; a?: never }> {
  private sent = 0;
  private waiting = new Map<number, { m: Sent<M>; at: number; once: boolean }>();
  /** 对方的处理到第几条了；先到的后几条在 early 里等 */
  private done = 0;
  private early = new Map<number, M>();
  /** 最近十二次一来一回各几秒。看中间的数：开局加载卡一帧、偶尔堵一下，不会让后面的球都变慢 */
  private trips: number[] = [];
  private usual = 0.1;
  private worse = 0.12;
  private out: (m: Sent<M> | Ack) => void;
  private must: string[];
  private now: () => number;

  /** now：几秒 */
  constructor(out: (m: Sent<M> | Ack) => void, must: M['k'][], now: () => number) {
    this.out = out;
    this.must = must;
    this.now = now;
  }

  send(m: M) {
    if (!this.must.includes(m.k)) return this.out({ ...m, a: this.sent });
    const w = { ...m, n: ++this.sent };
    this.waiting.set(this.sent, { m: w as Sent<M>, at: this.now(), once: true });
    this.out(w as Sent<M>);
  }

  /** 量到一次来回 */
  time(s: number) {
    this.trips.push(Math.max(0.01, Math.min(2, s)));
    if (this.trips.length > 12) this.trips.shift();
    const sorted = [...this.trips].sort((a, b) => a - b);
    const at = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
    this.usual = at(0.5);
    this.worse = at(0.8);
  }
  /** 平常一来一回几秒 */
  get trip() {
    return this.usual;
  }
  /** 该留多少秒给网络：平常的，再往慢的那头靠一点 */
  get lag() {
    return Math.min(0.6, (this.usual + this.worse) / 2);
  }

  /** 隔一会儿叫一次：等了一个来回还没说收到的，再发一遍 */
  nudge() {
    const patience = Math.max(0.2, this.trip * 1.6 + 0.06);
    for (const w of this.waiting.values()) {
      if (this.now() - w.at < patience) continue;
      w.at = this.now();
      w.once = false;
      this.out(w.m);
    }
  }

  /** 收到一条，返回现在可以处理的（可能没有，也可能连着几条） */
  hear(m: Sent<M> | Ack): M[] {
    if (m.k === 'ack') {
      const w = this.waiting.get((m as Ack).n);
      // 只发过一遍的才知道这声“收到”是回哪一遍的
      if (w?.once) this.time(this.now() - w.at);
      this.waiting.delete((m as Ack).n);
      return [];
    }
    const { n, a } = m as Sent<M>;
    if (typeof n !== 'number') return typeof a === 'number' && a < this.done ? [] : [m as M];
    this.out({ k: 'ack', n });
    if (n <= this.done || n > this.done + 50) return [];
    this.early.set(n, m as M);
    const ready: M[] = [];
    for (let next; (next = this.early.get(this.done + 1)); ) {
      this.early.delete(++this.done);
      ready.push(next);
    }
    return ready;
  }
}
