// 训练：教练一个接一个地喂球，打进亮着的那一块。八项，练哪项涨哪项；每项三档，过了一档才开下一档。
// 这里只管喂什么、打到哪算数、差在哪；能力涨多少由服务器说了算（supabase/migrations/…_game_drills.sql）

import type { Side, Spot } from './body.ts';
import { toLocal } from './body.ts';
import type { Coach, Feed, GameEvent, Match, Toss } from './match.ts';
import { COURT, type Vec, inside } from './physics.ts';
import { JUMP_FROM, type Ratings } from './ratings.ts';
import { type Rival, RIVALS, type Skill } from './rivals.ts';
import type { Shot } from './strokes.ts';

export type DrillId = 'smash' | 'leap' | 'net' | 'drop' | 'block' | 'hold' | 'corners' | 'rally';
/** 练的是哪项能力。顺序就是菜单里的顺序 */
export const DRILLS: { id: DrillId; trains: keyof Ratings }[] = [
  { id: 'smash', trains: 'power' },
  { id: 'net', trains: 'touch' },
  { id: 'drop', trains: 'touch' },
  { id: 'block', trains: 'defence' },
  { id: 'corners', trains: 'speed' },
  { id: 'rally', trains: 'stamina' },
  { id: 'hold', trains: 'craft' },
  { id: 'leap', trains: 'jump' },
];
export const trainsOf = (id: DrillId) => DRILLS.find((d) => d.id === id)!.trains;

/** 一次十个，进七个开下一档 */
export const REPS = 10;
export const PASS = 7;
export const TOP = 3;
/** 几颗星 */
export const starsOf = (hits: number) => (hits >= 9 ? 3 : hits >= PASS ? 2 : hits >= 5 ? 1 : 0);
/** 练这一次顶多少点数，直接记到那项能力上。数据库里的 game_drill 用同一条式子 */
export const gainOf = (level: number, hits: number) => Math.round(hits * (1 + 0.5 * (level - 1)));
/** 每一档的最好成绩 → 打得到第几档 */
export const openTo = (best: number[] = []) => Math.min(TOP, 1 + [0, 1].filter((i) => (best[i] ?? 0) >= PASS && (i === 0 || (best[0] ?? 0) >= PASS)).length);

/** 对面场上的一块地（对方的坐标） */
export interface Zone {
  r0: number;
  r1: number;
  d0: number;
  d1: number;
}
/** 差在哪 */
export type Fault = 'miss' | 'net' | 'out' | 'side' | 'line' | 'short' | 'deep' | 'jump' | 'hold' | 'smash';

interface Rep {
  zone: Zone | null;
  /** 停住以后亮的换成这一块 */
  flip?: Zone;
  toss?: Toss;
}
type Mark = { good: boolean; fault: Fault | null; at: Vec | null };

const HALF = COURT.halfSingles;
const BACK = COURT.halfLength;
/** 边线里面 w 米宽的一条 */
const lane = (s: number, w: number, d0 = 2.4): Zone => (s > 0 ? { r0: HALF - w, r1: HALF, d0, d1: BACK } : { r0: -HALF, r1: w - HALF, d0, d1: BACK });
/** s = 0 是整条，±1 是一边；edge = 离中线多远才算那一边 */
const strip = (s: number, d0: number, d1: number, edge = 0): Zone => ({ r0: s > 0 ? edge : -HALF, r1: s < 0 ? -edge : HALF, d0, d1 });

export const within = (z: Zone, p: Spot) => p.r >= z.r0 && p.r <= z.r1 && p.d >= z.d0 && p.d <= z.d1;

export class Drill implements Coach {
  readonly id: DrillId;
  readonly level: number;
  readonly serves: Side = -1;
  readonly stand: Spot;
  readonly rest: number;
  /** 多球的才有；多拍是一个球来回打 */
  toss?: () => Toss | null;
  marks: Mark[] = [];
  /** 连着进了几个 */
  streak = 0;
  private match: Match;
  private random: () => number;
  private given = 0;
  /** 教练手里的下一个；已经打过来的那个 */
  private rep: Rep | null = null;
  private hand: Rep | null = null;
  /** 打出去了、还没落地的 */
  private flying: { rep: Rep; fault: Fault | null }[] = [];
  private lit: Zone | null = null;
  private flipped = false;
  private order: number[] = [];
  private last = 0;

  constructor(match: Match, id: DrillId, level: number, random: () => number = Math.random) {
    this.match = match;
    this.id = id;
    this.level = level;
    this.random = random;
    this.stand = { r: 0, d: id === 'block' ? 4 : id === 'net' || id === 'hold' ? 2.5 : 2.9 };
    this.rest = id === 'rally' ? 0 : id === 'leap' ? 0.6 : 0.4;
    if (id !== 'rally') this.toss = () => this.next();
  }

  /** 打了几个算数的：多拍两拍算一个 */
  get hits() {
    const good = this.marks.filter((m) => m.good).length;
    return this.id === 'rally' ? Math.floor(good / 2) : good;
  }
  get total() {
    return this.id === 'rally' ? REPS * 2 : REPS;
  }
  get done() {
    return this.marks.length >= this.total;
  }
  /** 现在该打哪一块；整个场都算的不亮 */
  get zone(): Zone | null {
    if (this.done) return null;
    // 停住了：亮的换地方
    if (this.hand?.flip && !this.flipped && this.match.me.held) {
      this.flipped = true;
      this.lit = this.hand.zone = this.hand.flip;
    }
    return this.lit;
  }

  // ———— 喂球

  /** 三档各取一个数 */
  private at<T>(...by: [T, T, T]): T {
    return by[this.level - 1];
  }
  private coin() {
    return this.random() < 0.5 ? -1 : 1;
  }
  /** 左右换着来，偶尔连着两次同一边 */
  private other() {
    this.last = this.last && this.random() < 0.72 ? -this.last : this.coin();
    return this.last;
  }

  private next(): Toss | null {
    if (this.given >= REPS) return null;
    this.given++;
    this.rep = this.make();
    // 第一个还没喂出来就先亮着
    if (this.given === 1) this.lit = this.rep.zone;
    return this.rep.toss!;
  }

  private make(): Rep {
    const s = this.other();
    const c = this.coin();
    const jitter = (this.random() - 0.5) * 0.4;
    switch (this.id) {
      case 'smash':
        return { zone: lane(s, this.at(1.5, 1.05, 0.72)), toss: { intent: 'deep', target: { r: c * this.at(0.4, 0.9, 1.5) + jitter, d: this.at(4.2, 4.8, 5.4) }, flat: this.at(0, 0.3, 0.55), gap: this.at(1.05, 0.9, 0.75) } };
      case 'leap':
        return { zone: lane(s, this.at(1.5, 1.05, 0.72)), toss: { intent: 'deep', target: { r: c * this.at(0.3, 0.7, 1.2) + jitter, d: this.at(4.4, 4.8, 5.3) }, flat: this.at(0, 0, 0.2), gap: this.at(1.2, 1.05, 0.9) } };
      case 'net':
        return { zone: strip(this.at(0, s, s), 0, this.at(1.6, 1.4, 1.1), this.at(0, 0, 1)), toss: { intent: 'soft', target: { r: c * this.at(0.6, 1.2, 1.8) + jitter, d: this.at(1.5, 1.25, 1) }, gap: this.at(1, 0.8, 0.6) } };
      case 'drop': {
        const front = this.random() < 0.5;
        return { zone: front ? strip(this.at(0, s, s), 0, this.at(2.9, 2.7, 2.4), this.at(0, 0, 1.3)) : strip(this.at(0, s, s), this.at(4.8, 5.1, 5.5), BACK, this.at(0, 0, 1.3)), toss: { intent: 'deep', target: { r: c * this.at(0.7, 1.3, 1.9) + jitter, d: this.at(5.2, 5.7, 6.1) }, flat: this.at(0, 0.3, 0.5), gap: this.at(1, 0.85, 0.7) } };
      }
      case 'block':
        return { zone: strip(this.at(0, s, s), 0, this.at(2.8, 2.6, 2.1), this.at(0, 0, 0.5)), toss: { intent: 'attack', target: { r: c * this.at(0.4, 0.8, 1.4) + jitter, d: this.at(4.6, 4.5, 4.4) }, speed: this.at(36, 48, 62), gap: this.at(1.3, 1.1, 0.95) } };
      case 'hold': {
        const deep = strip(s, this.at(4.4, 4.7, 5), BACK);
        const flip = this.level === 1 ? undefined : this.level === 3 && this.random() < 0.34 ? strip(0, 0, 2.7) : strip(-s, deep.d0, BACK);
        return { zone: deep, flip, toss: { intent: 'deep', target: { r: c * this.at(0.4, 0.9, 1.4) + jitter, d: this.at(4.2, 4.6, 5) }, gap: this.at(1.15, 1, 0.85) } };
      }
      default: {
        // 六个角：都跑过一遍再重来
        if (!this.order.length) this.order = [0, 1, 2, 3, 4, 5].map((k) => [this.random(), k]).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
        const k = this.order.pop()!;
        const side = k % 2 ? 1 : -1;
        const gap = this.at(1.3, 1.05, 0.85);
        if (k < 2) return { zone: null, toss: { intent: 'soft', target: { r: side * 1.8, d: 1 }, gap } };
        if (k < 4) return { zone: null, toss: { intent: 'attack', target: { r: side * this.at(1.7, 1.9, 2.1), d: 4.4 }, speed: this.at(20, 23, 26), gap } };
        return { zone: null, toss: { intent: 'deep', target: { r: side * 1.8, d: this.at(5.6, 5.9, 6.1) }, flat: this.at(0, 0.35, 0.6), gap } };
      }
    }
  }

  /** 多拍：一个球来回打，前后左右调动 */
  feed(at: Vec | null): Feed | null {
    if (this.done) return null;
    const s = this.other();
    const wide = this.at(0.45, 0.75, 1);
    if (!at) return { intent: 'deep', aim: 0, target: { r: 0.4 * s, d: 4.8 }, deep: -1 };
    if (this.level > 1 && at.y > 2.1 && this.random() < this.at(0, 0.2, 0.35)) return { intent: 'attack', aim: s * wide * 0.7 };
    return this.random() < this.at(0.35, 0.45, 0.5) ? { intent: 'soft', aim: s * wide } : { intent: 'deep', aim: s * wide };
  }

  // ———— 打得怎么样

  /** 场上出了什么事。这一下有了结果就返回 */
  take(e: GameEvent): Mark | null {
    if (e.type === 'hit' && e.side === -1) {
      // 我一出手教练就拿起了下一个：他打出来了，才轮到这一个
      this.hand = this.rep;
      this.lit = this.hand?.zone ?? null;
      this.flipped = false;
      return null;
    }
    if (this.done) return null;
    if (this.id === 'rally') {
      // 来回打的不等落地：打过去是界内的就算
      if (e.type === 'hit' && e.side === 1) {
        const { flight } = e.shot;
        const fault: Fault | null = (flight.clearance ?? -1) < 0.012 && !e.shot.cord ? 'net' : inside(flight.land, -1) ? null : 'out';
        return this.mark(fault, null);
      }
      return e.type === 'bounce' && e.side === -1 && e.in ? this.mark('miss', e.p) : null;
    }
    if (e.type === 'hit') {
      this.flying.push({ rep: this.hand!, fault: this.wrong(e.shot, e.held) });
      return null;
    }
    if (e.type !== 'bounce') return null;
    if (e.side === -1) return this.mark('miss', e.p);
    const f = this.flying.shift();
    if (!f) return null;
    if (!e.in) return this.mark(e.p.z > 0 ? 'net' : 'out', e.p);
    const { zone } = f.rep;
    const p = toLocal(-1, e.p);
    if (f.fault || !zone || within(zone, p)) return this.mark(f.fault, e.p);
    const mid = zone.r0 + zone.r1;
    return this.mark(p.r < zone.r0 || p.r > zone.r1 ? (mid && Math.sign(p.r) !== Math.sign(mid) ? 'side' : 'line') : p.d > zone.d1 ? 'short' : 'deep', e.p);
  }

  private wrong(shot: Shot, held: boolean): Fault | null {
    if (this.id === 'leap' && shot.stroke !== 'jump-smash') return shot.intent === 'attack' ? 'jump' : 'smash';
    if (this.id === 'smash' && shot.intent !== 'attack') return 'smash';
    if (this.id === 'hold' && !held) return 'hold';
    return null;
  }

  private mark(fault: Fault | null, at: Vec | null): Mark {
    const m = { good: !fault, fault, at };
    this.marks.push(m);
    this.streak = fault ? 0 : this.streak + 1;
    return m;
  }
}

/** 教练：黑衣服，荧光绿的边 */
export const COACH: Rival = { ...RIVALS[5], name: 'Coach', city: '', look: { ...RIVALS[5].look, who: 'coach', shirt: '#17140f', trim: '#d4f33f', shorts: '#17140f', print: undefined, dye: undefined } };

/** 教练：多拍的时候哪儿都接得到 */
export const feeder = (rival: Rival): Rival => ({
  ...rival,
  skill: { ...rival.skill, agility: 1.5, reaction: 0.14, stamina: 6, spread: 0.3, touch: 1, defence: 1, eager: 0.9, sense: 0, reads: 0, hold: 0, jump: 0, strength: 1.05, smash: 62 },
});

/** 练的人就是自己，能力不借；只有跳杀那一项，还不会跳的先借给他跳 */
export const trainee = (s: Skill, id: DrillId): Skill => (id === 'leap' ? { ...s, jump: Math.max(s.jump, ((JUMP_FROM - 45) / 54) * 0.55 + 0.02) } : s);
