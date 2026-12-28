// 打到第几级、最好成绩、开关设置：只存在这个浏览器里

import type { Rival } from './rivals.ts';

export interface Progress {
  /** 打得到的最高一级对手，1–9 */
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
  view: 'behind' | 'first';
  muted: boolean;
}

const key = 'badie-game';
const fresh: Progress = { open: 1, beaten: [], smash: 0, rally: 0, wins: 0, losses: 0, days: 0, last: '', taught: false, view: 'behind', muted: false };

export function loadProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Progress>;
    return { ...fresh, ...saved, open: Math.max(1, Math.min(9, Number(saved.open) || 1)), beaten: Array.isArray(saved.beaten) ? saved.beaten : [] };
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

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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
  const jump = mine - theirs >= 4 ? 2 : 1;
  return { ...p, open: Math.max(p.open, Math.min(9, level + jump)), beaten: p.beaten.includes(level) ? p.beaten : [...p.beaten, level] };
}
