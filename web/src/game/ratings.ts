// 能力值：每个人七项，40–99。规则只认换算出来的 Skill，不认名字；电脑和玩家、谁和谁打都用同一套换算。
// 40 上下是刚会打，55–70 是球馆里 3–5 级，80 上下是国家一级，90 以上是世界冠军

import type { Skill } from './rivals.ts';

export interface Ratings {
  /** 杀球和后场的力气 */
  power: number;
  speed: number;
  stamina: number;
  /** 控球：指哪打哪的准头 */
  touch: number;
  /** 反应：多快看清来球，接杀全靠它 */
  defence: number;
  /** 球路：看穿对手、停顿、假动作 */
  craft: number;
  jump: number;
}

export const RATINGS = ['power', 'speed', 'stamina', 'touch', 'defence', 'craft', 'jump'] as const;

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const u = (rating: number) => (clamp(rating, 20, 99) - 40) / 59;

/** eager、sense 只有电脑用 */
export function skillOf(r: Ratings): Skill {
  const craft = Math.max(0, u(r.craft));
  return {
    agility: 0.62 + 0.58 * u(r.speed),
    stamina: 0.76 + 1.14 * u(r.stamina),
    reaction: 0.345 - 0.17 * u(r.defence),
    spread: Math.max(0.28, 1.5 - 1.22 * u(r.touch)),
    touch: 0.7 + 0.21 * u(r.touch),
    smash: 36 + 78 * u(r.power),
    strength: 0.65 + 0.43 * u(r.power),
    jump: Math.max(0, ((r.jump - 45) / 54) * 0.55),
    defence: clamp(0.05 + 0.92 * u(r.defence), 0, 1),
    eager: clamp(0.2 + 0.7 * u(r.speed), 0.05, 0.95),
    sense: craft > 0 ? 0.2 + 0.68 * craft : 0,
    reads: 0.82 * craft,
    hold: 0.36 * craft,
  };
}

const WEIGHT: Record<keyof Ratings, number> = { power: 0.17, speed: 0.2, stamina: 0.11, touch: 0.18, defence: 0.17, craft: 0.11, jump: 0.06 };
export const overall = (r: Ratings) => Math.round(RATINGS.reduce((sum, k) => sum + r[k] * WEIGHT[k], 0));

export const plus = (r: Ratings, add: Partial<Ratings>): Ratings =>
  Object.fromEntries(RATINGS.map((k) => [k, clamp(r[k] + (add[k] ?? 0), 20, 99)])) as unknown as Ratings;

/** 联机时把两个人拉到同一个总评：长处和短处都还在，但谁也不能靠球员贵来赢 */
export function level(r: Ratings, to: number): Ratings {
  const gap = to - overall(r);
  return Object.fromEntries(RATINGS.map((k) => [k, clamp(Math.round(r[k] + gap), 20, 99)])) as unknown as Ratings;
}
