// 排位没人的时候，和别的玩家的“克隆体”打：他的人物和加点、他平时的打法，由电脑来操作。
// 打法是每场打完记下来的（Habit），存在他的存档里；实力看他的排位分，和球馆里那一串电脑对手用同一把尺子

import type { GameEvent } from './match.ts';
import type { Outfit } from './kit.ts';
import { level, skillOf } from './ratings.ts';
import type { Rival, Skill, Taste } from './rivals.ts';
import { lookOf, OPPONENTS, playerOf, ratingsOf, skillFor, type Trained } from './roster.ts';

/** 排位里两边的总评都拉到这么高：谁的球员贵不算数 */
export const EVEN = 82;

/** 都是 0 到 1。高球、低球各分三种，三种加起来是 1 */
export interface Habit {
  /** 高球：打高远、吊下去、杀 */
  clear: number;
  drop: number;
  smash: number;
  /** 低球：挑起来、放网或挡、平推 */
  lift: number;
  soft: number;
  drive: number;
  /** 杀球里跳起来的 */
  jump: number;
  cross: number;
  body: number;
  /** 停一下再打的 */
  hold: number;
  /** 打得多正：击球质量的平均 */
  good: number;
}

/** 边打边记自己这边每一拍 */
export class HabitLog {
  private n = { high: 0, clear: 0, drop: 0, smash: 0, low: 0, lift: 0, soft: 0, drive: 0, jump: 0, aimed: 0, cross: 0, body: 0, hold: 0, good: 0 };

  add(e: GameEvent) {
    if (e.type !== 'hit' || e.side !== 1 || e.shot.stroke.startsWith('serve')) return;
    const { n } = this;
    const { stroke, intent, target } = e.shot;
    if (e.p.y >= 1.9 && Math.abs(e.p.z) > 2.3) {
      n.high++;
      n[intent === 'deep' ? 'clear' : intent === 'soft' ? 'drop' : 'smash']++;
      if (stroke === 'jump-smash') n.jump++;
    } else {
      n.low++;
      n[intent === 'deep' ? 'lift' : intent === 'soft' ? 'soft' : 'drive']++;
    }
    n.aimed++;
    // 自己的右边是对方的左边：两个数同号就是打到了对角
    if (Math.abs(target.r) < 0.7) n.body++;
    else if (Math.sign(target.r) === Math.sign(e.p.x)) n.cross++;
    if (e.held) n.hold++;
    n.good += e.quality;
  }

  /** 拍数太少看不出打法，返回空；没碰到过的那几项不写 */
  get habit(): Partial<Habit> | null {
    const { n } = this;
    if (n.aimed < 12) return null;
    const part = (a: number, b: number) => Math.round((a / b) * 1000) / 1000;
    return {
      ...(n.high > 3 ? { clear: part(n.clear, n.high), drop: part(n.drop, n.high), smash: part(n.smash, n.high) } : {}),
      ...(n.low > 3 ? { lift: part(n.lift, n.low), soft: part(n.soft, n.low), drive: part(n.drive, n.low) } : {}),
      ...(n.smash > 2 ? { jump: part(n.jump, n.smash) } : {}),
      cross: part(n.cross, n.aimed), body: part(n.body, n.aimed), hold: part(n.hold, n.aimed), good: part(n.good, n.aimed),
    };
  }
}

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** 三选一平均是三分之一：用得越多越偏爱，从来不用的也留一点 */
const lean = (share: number | undefined) => (share === undefined ? 1 : clamp((share * 3) ** 1.5, 0.06, 4.5));

/** 打法 → 电脑选球时的偏好 */
export function tasteOf(h: Partial<Habit>): Taste {
  return {
    clear: lean(h.clear), drop: lean(h.drop), smash: lean(h.smash), 'jump-smash': h.jump === undefined ? lean(h.smash) : clamp(h.jump * 2, 0, 2.2),
    lift: lean(h.lift), net: lean(h.soft), block: lean(h.soft), drive: lean(h.drive), push: lean(h.drive), kill: Math.max(1, lean(h.drive)),
    cross: h.cross === undefined ? 1 : clamp(0.4 + h.cross * 2, 0.4, 2), body: h.body === undefined ? 1 : clamp(0.4 + h.body * 2.5, 0.4, 2.5),
  };
}

const KEYS = ['agility', 'stamina', 'reaction', 'spread', 'touch', 'smash', 'strength', 'jump', 'defence', 'eager', 'sense', 'reads', 'hold'] as const;
/** 排位分 → 实力：0 分是一级的对手，每 100 分往上一位，1400 分是最后一位 */
export function strengthOf(rating: number): Skill {
  const at = clamp(rating / 100, 0, OPPONENTS.length - 1);
  const [a, b] = [OPPONENTS[Math.floor(at)].skill, OPPONENTS[Math.ceil(at)].skill];
  return Object.fromEntries(KEYS.map((k) => [k, a[k] + (b[k] - a[k]) * (at % 1)])) as unknown as Skill;
}

export interface Twin {
  name: string;
  rating: number;
  /** 1–9 */
  level: number;
  outfit: Outfit;
  trained: Trained;
  habit: Partial<Habit>;
}

/** 他的分数决定有多强，他的人物和加点决定强在哪、弱在哪，他的打法决定打什么球 */
export function cloneOf(t: Twin): Rival {
  const p = playerOf(t.outfit.player);
  const own = skillFor(t.outfit, level(ratingsOf(t.outfit, t.trained), EVEN));
  const flat = skillOf({ power: EVEN, speed: EVEN, stamina: EVEN, touch: EVEN, defence: EVEN, craft: EVEN, jump: EVEN });
  const base = strengthOf(t.rating);
  const skill = Object.fromEntries(KEYS.map((k) => {
    const all = OPPONENTS.map((r) => r.skill[k]);
    return [k, clamp(base[k] + own[k] - flat[k], Math.min(...all), Math.max(...all))];
  })) as unknown as Skill;
  if (t.habit.hold !== undefined) skill.hold = clamp((skill.hold + t.habit.hold) / 2, 0, 0.4);
  if (t.habit.good !== undefined) skill.touch = clamp(skill.touch + (t.habit.good - 0.8) * 0.1, 0.6, 0.95);
  return {
    level: t.level, name: t.name, city: '', at: [0, 0], country: '', path: '', hand: p.hand, line: 'A clone of another player. The computer is playing.',
    skill: { ...skill, backhand: p.backhand, bed: own.bed }, taste: tasteOf(t.habit), look: lookOf(t.outfit), style: p.style, racket: t.outfit.racket, string: t.outfit.string, tension: t.outfit.tension, win: t.outfit.win, clone: true,
  };
}
