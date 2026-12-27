// 打到第几级、最好成绩、开关设置：只存在这个浏览器里

export interface Progress {
  /** 打得到的最高一级对手，1–9 */
  open: number;
  /** 赢过的对手 */
  beaten: number[];
  /** 杀球最快，公里/时 */
  smash: number;
  /** 最长一个回合，拍 */
  rally: number;
  /** 三种打法都教过了 */
  taught: boolean;
  view: 'behind' | 'first';
  muted: boolean;
}

const key = 'badie-game';
const fresh: Progress = { open: 1, beaten: [], smash: 0, rally: 0, taught: false, view: 'behind', muted: false };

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

/** 赢了一场：开下一级。赢得很轻松就多开一级，会打球的人不用从头一级一级磨 */
export function won(p: Progress, level: number, mine: number, theirs: number): Progress {
  const jump = mine - theirs >= 4 ? 2 : 1;
  return { ...p, open: Math.max(p.open, Math.min(9, level + jump)), beaten: p.beaten.includes(level) ? p.beaten : [...p.beaten, level] };
}
