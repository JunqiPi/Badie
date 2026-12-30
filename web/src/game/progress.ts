// 打到第几级、最好成绩、开关设置：只存在这个浏览器里

import type { Steer } from './course.ts';
import { type CupId, CUPS, type Run, type Shelf, sound } from './cup.ts';
import type { DrillId } from './drills.ts';
import { OUTFIT, type Outfit } from './kit.ts';
import type { Rival } from './rivals.ts';

export interface Progress {
  /** 一级一级打，打到哪一级了：1–9 是各地球馆的人，10–15 是世界巡回赛。谁都可以直接挑来打，这个只管“下一个”是谁 */
  open: number;
  /** 赢过的对手 */
  beaten: number[];
  /** 杀球最快，公里/时 */
  smash: number;
  /** 最长一个回合，拍 */
  rally: number;
  /** 连赢几场 */
  wins: number;
  /** 对同一个对手连输几场：输多了对手会松一点 */
  losses: number;
  /** 连着几天打过，和最近一次是哪天（本地日期） */
  days: number;
  last: string;
  /** 三种打法都教过了 */
  taught: boolean;
  /** 看过几条进阶提示 */
  tips: number;
  /** 手机上用小球场选过几次落点：会用了就不再写着说明 */
  aimed: number;
  /** 新手关走过了（或者跳过了） */
  drilled: boolean;
  /** 手机上怎么选落点：斜着滑、按小球场、两种都行 */
  steer: Steer;
  /** 训练：每一项三档的最好成绩 */
  drills: Partial<Record<DrillId, number[]>>;
  /** 每一站正在打的（或者刚打完的）那次，打到一半关掉网页也在 */
  runs: Partial<Record<CupId, Run>>;
  /** 每一站拿过几次冠军、最好第几 */
  cups: Shelf;
  /** 学的是哪一版操作：操作改了就重新教一遍 */
  guide: number;
  view: 'behind' | 'first';
  /** 打到几分：5、11、21 */
  target: number;
  outfit: Outfit;
  /** 没登录时攒的点数：登录后并到账号里 */
  points: number;
  muted: boolean;
  /** 只关了背景音乐，别的声音照响 */
  quiet: boolean;
  /** 得分后那一条、打球中间的提示。菜单里能关 */
  hints: boolean;
  /** 打完一拍蹦出来的字：完美、太早、太晚。菜单里能关 */
  feedback: boolean;
}

/** 打到几分。21 分是正式比赛，11 分是平时球馆里常打的 */
export const TARGETS = [5, 11, 21] as const;
/** 最后一个对手 */
export const LAST = 15;

const GUIDE = 3;
const key = 'badie-game';
const fresh: Progress = { open: 1, beaten: [], smash: 0, rally: 0, wins: 0, losses: 0, days: 0, last: '', taught: false, tips: 0, aimed: 0, drilled: false, steer: 'both', drills: {}, runs: {}, cups: {}, guide: GUIDE, view: 'behind', target: 11, outfit: OUTFIT, points: 0, muted: false, quiet: false, hints: true, feedback: true };

export function loadProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Progress>;
    return {
      ...fresh, ...saved,
      ...(saved.guide === GUIDE ? {} : { taught: false, tips: 0, guide: GUIDE }),
      open: Math.max(1, Math.min(LAST, Number(saved.open) || 1)),
      beaten: Array.isArray(saved.beaten) ? saved.beaten : [],
      drills: saved.drills && typeof saved.drills === 'object' ? saved.drills : {},
      runs: Object.fromEntries(CUPS.map((c) => [c.id, sound(saved.runs?.[c.id])]).filter(([, r]) => r)),
      cups: saved.cups && typeof saved.cups === 'object' ? saved.cups : {},
      target: TARGETS.includes(saved.target as 11) ? saved.target! : 11,
      outfit: { ...OUTFIT, ...(saved.outfit ?? {}) },
      points: Math.max(0, Number(saved.points) || 0),
    };
  } catch {
    return { ...fresh };
  }
}

export function saveProgress(p: Progress) {
  try {
    localStorage.setItem(key, JSON.stringify(p));
  } catch {
    // 存不了就只在这次打开时有效
  }
}

export const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 打完一场，不管输赢：记连胜、连输、连着打了几天 */
export function finished(p: Progress, level: number, victory: boolean, now = new Date()): Progress {
  const today = day(now);
  const yesterday = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  return {
    ...p,
    wins: victory ? p.wins + 1 : 0,
    losses: victory ? 0 : p.losses + 1,
    days: p.last === today ? Math.max(1, p.days) : p.last === yesterday ? p.days + 1 : 1,
    last: today,
  };
}

/** 连输两场以后，对手失误多一点、反应慢一点，最多松三档。打法不变，赢了就恢复 */
export function ease(rival: Rival, losses: number): Rival {
  const k = Math.min(3, Math.max(0, losses - 1));
  if (!k) return rival;
  const s = rival.skill;
  return { ...rival, skill: { ...s, touch: s.touch - 0.02 * k, spread: s.spread * (1 + 0.08 * k), reaction: s.reaction + 0.012 * k, sense: s.sense * (1 - 0.1 * k) } };
}

/** 赢了一场：开下一级。赢得很轻松就多开一级，会打球的人不用从头一级一级磨 */
export function won(p: Progress, level: number, mine: number, theirs: number): Progress {
  const jump = level < 8 && theirs <= mine * 0.35 ? 2 : 1;
  return { ...p, open: Math.max(p.open, Math.min(LAST, level + jump)), beaten: p.beaten.includes(level) ? p.beaten : [...p.beaten, level] };
}
