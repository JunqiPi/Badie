// 能力值：每个人七项，基础值 40–100。规则只认换算出来的 Skill，不认名字；电脑和玩家、谁和谁打都用同一套换算。
// 装备可突破 100。40 上下是刚会打，55–70 是球馆里 3–5 级，80 上下是国家一级，90 以上是世界冠军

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
const u = (rating: number) => (clamp(rating, 20, 100) - 40 + 0.4 * clamp(rating - 100, 0, 35)) / 59;

/** eager、sense 只有电脑用 */
export function skillOf(r: Ratings): Skill {
  const craft = Math.max(0, u(r.craft));
  return {
    // 真人世界级从看到球算起，退两米半杀球要 1.1 到 1.3 秒；球馆里的人要多半秒
    agility: 0.5 + 0.62 * u(r.speed),
    stamina: 0.76 + 1.14 * u(r.stamina),
    reaction: 0.345 - 0.17 * u(r.defence),
    spread: Math.max(0.17, 1.5 - 1.22 * u(r.touch)),
    touch: 0.7 + 0.21 * u(r.touch),
    // 新手站好了杀 250 公里上下，力气 99 的人站着杀 440、跳起来 490；再加运气见 strokes.ts 的 lucky
    smash: 60 + 63.5 * u(r.power),
    strength: 0.65 + 0.43 * u(r.power),
    jump: Math.max(0, ((Math.min(r.jump, 100) - 45 + 0.4 * clamp(r.jump - 100, 0, 35)) / 54) * 0.55),
    defence: clamp(0.05 + 0.92 * u(r.defence), 0, 1),
    eager: clamp(0.2 + 0.7 * u(r.speed), 0.05, 0.95),
    sense: craft > 0 ? 0.2 + 0.68 * craft : 0,
    reads: 0.82 * craft,
    hold: 0.36 * craft,
  };
}

/** 弹跳到这个数才会跳杀。五级以下的人跳起来杀，和站着杀没有区别，还落地慢 */
export const JUMP_FROM = 65;
export const canLeap = (s: Pick<Skill, 'jump'>) => s.jump >= ((JUMP_FROM - 45) / 54) * 0.55 - 1e-6;

/** 自己的人最多练到这么高：再往上是世界冠军的本事，只能换球员 */
export const TRAIN_MAX = 90;
/** 从 from 往上加 add 点要多少点数：越往上越贵。数据库里的 game_train 用同一张表 */
export const trainCost = (from: number, add: number) =>
  Array.from({ length: Math.max(0, add) }, (_, i) => (from + i < 60 ? 10 : from + i < 70 ? 20 : from + i < 80 ? 40 : 80)).reduce((a, b) => a + b, 0);

const WEIGHT: Record<keyof Ratings, number> = { power: 0.17, speed: 0.2, stamina: 0.11, touch: 0.18, defence: 0.17, craft: 0.11, jump: 0.06 };
export const overall = (r: Ratings) => Math.round(RATINGS.reduce((sum, k) => sum + r[k] * WEIGHT[k], 0));

export const plus = (r: Ratings, add: Partial<Ratings>): Ratings =>
  Object.fromEntries(RATINGS.map((k) => [k, Math.max(20, r[k] + (add[k] ?? 0))])) as unknown as Ratings;

/** 联机时把两个人拉到同一个总评：长处和短处都还在，但谁也不能靠球员贵来赢 */
export function level(r: Ratings, to: number): Ratings {
  const result = { ...r };
  for (let pass = 0; pass < RATINGS.length; pass++) {
    const gap = to - overall(result);
    if (pass > 0 && !gap) break;
    for (const k of RATINGS) result[k] = clamp(Math.round(result[k] + gap), 20, 99);
  }
  return result;
}
