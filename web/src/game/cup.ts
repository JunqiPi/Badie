// 锦标赛：八个人淘汰赛，打三场。自己是没有种子的那个，越往后对手越强。
// 别的场不用真打：按两个人差几级算谁赢、比分多少，同一个 seed 每次算出来都一样，关掉网页再回来对阵图不变

import { OPPONENTS } from './roster.ts';
import type { Rival } from './rivals.ts';

export type CupId = 'city' | 'national' | 'masters';
export interface Cup {
  id: CupId;
  /** 从哪几级的人里抽七个：最强的两位一定来 */
  from: number;
  to: number;
  /** 拿冠军、亚军、进四强另外给的点数，打 11 分的时候 */
  purse: [number, number, number];
}
/** 三站，一站比一站难。上一站进过决赛，下一站就开 */
export const CUPS: Cup[] = [
  { id: 'city', from: 1, to: 8, purse: [200, 80, 30] },
  { id: 'national', from: 4, to: 12, purse: [420, 170, 60] },
  { id: 'masters', from: 8, to: 15, purse: [900, 360, 120] },
];
export const cupOf = (id: CupId) => CUPS.find((c) => c.id === id) ?? CUPS[0];
/** 八强、四强、决赛 */
export const ROUNDS = 3;
export const SEATS = 8;

/** 一场的结果：上面那位几分、下面那位几分 */
export type Result = [number, number];
export interface Run {
  cup: CupId;
  seed: number;
  /** 打到几分，报名时定下来，三场一样 */
  target: number;
  /** 从上到下八个位置坐的是第几级的对手，0 是自己 */
  draw: number[];
  /** 打完的每一轮，从上到下 */
  results: Result[][];
}

/** 32 位的随机数，C# 那边一位不差 */
export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 抽签。一号种子在另外半区，决赛才碰得到；二号种子在自己这半区，四强碰；
 * 第一场从剩下的人里挑偏弱的，一上来不会撞上最强的
 */
export function enter(cup: Cup, target: number, seed: number): Run {
  const roll = dice(seed);
  const levels = Array.from({ length: cup.to - cup.from + 1 }, (_, i) => cup.from + i);
  const [top, second] = [levels.pop()!, levels.pop()!];
  while (levels.length > SEATS - 3) levels.splice(Math.floor(roll() * levels.length), 1);
  // 剩下五个：最弱的两个里挑一个打第一场
  const first = levels.splice(Math.floor(roll() * 2), 1)[0];
  const shuffled = levels.map((l) => [roll(), l]).sort((a, b) => a[0] - b[0]).map(([, l]) => l);
  const flip = <T>(pair: T[]) => (roll() < 0.5 ? pair : pair.reverse());
  const mine = flip([flip([0, first]), flip([second, shuffled[0]])]);
  const theirs = flip([flip([top, shuffled[1]]), flip([shuffled[2], shuffled[3]])]);
  return { cup: cup.id, seed, target, draw: flip([mine, theirs]).flat(2), results: [] };
}

/** 这一轮还剩谁，从上到下：两个两个打 */
export function field(run: Run, round = run.results.length): number[] {
  let now = run.draw;
  for (const r of run.results.slice(0, round)) now = r.map(([a, b], i) => now[i * 2 + (a > b ? 0 : 1)]);
  return now;
}

/** 出局了，或者拿了冠军 */
export const ended = (run: Run) => run.results.length === ROUNDS || !field(run).includes(0);
/** 拿了第几：1 冠军，2 亚军，4 四强，8 八强；还没打完是空 */
export function place(run: Run) {
  if (!ended(run)) return null;
  return field(run).includes(0) ? 1 : 2 ** (ROUNDS - run.results.length + 1);
}

/** 下一场打谁；打完了是空 */
export function foe(run: Run): Rival | null {
  if (ended(run)) return null;
  const now = field(run);
  const at = now.indexOf(0);
  return OPPONENTS[now[at ^ 1] - 1];
}

/** 两个电脑对手打一场：差一级大约六成对四成。强的赢得轻松，差不多的打得紧 */
function sim(a: number, b: number, target: number, roll: () => number): Result {
  const odds = 1 / (1 + Math.exp((b - a) * 0.45));
  const wins = roll() < odds;
  const edge = wins ? odds : 1 - odds;
  // 赢的那个越被看好，输的分越少
  const share = 0.92 - edge * 0.45 - roll() * 0.25;
  const less = Math.max(0, Math.min(target - 2, Math.round(target * share)));
  return wins ? [target, less] : [less, target];
}

/** 自己这一场打完了：同一轮的另外几场也有了结果 */
export function played(run: Run, mine: number, theirs: number): Run {
  if (ended(run)) return run;
  const now = field(run);
  const round = run.results.length;
  const results = Array.from({ length: now.length / 2 }, (_, i): Result => {
    const [a, b] = [now[i * 2], now[i * 2 + 1]];
    if (a === 0) return [mine, theirs];
    if (b === 0) return [theirs, mine];
    return sim(a, b, run.target, dice(run.seed + round * 101 + i * 7 + 1));
  });
  return { ...run, results: [...run.results, results] };
}

/** 名次能换多少点数：和打一场一样，分数越长给得越多 */
export function purseOf(cup: Cup, at: number, target: number) {
  const base = at === 1 ? cup.purse[0] : at === 2 ? cup.purse[1] : at === 4 ? cup.purse[2] : 0;
  return Math.round(base * (target / 11) ** 0.8);
}

/** 存下来的可能是旧的、坏的：对不上就当没报过名 */
export function sound(run: unknown): Run | null {
  const r = run as Run | null;
  if (!r || typeof r !== 'object' || !CUPS.some((c) => c.id === r.cup) || !Number.isFinite(r.seed) || ![5, 11, 21].includes(r.target)) return null;
  if (!Array.isArray(r.draw) || r.draw.length !== SEATS || r.draw.filter((l) => l === 0).length !== 1 || new Set(r.draw).size !== SEATS) return null;
  if (!r.draw.every((l) => Number.isInteger(l) && l >= 0 && l <= OPPONENTS.length) || !Array.isArray(r.results) || r.results.length > ROUNDS) return null;
  if (!r.results.every((x, i) => Array.isArray(x) && x.length === SEATS >> (i + 1) && x.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] !== p[1]))) return null;
  return r;
}

/** 每一站拿过几次冠军、最好第几 */
export type Shelf = Partial<Record<CupId, { wins: number; best: number }>>;
/** 浏览器里的和账号里的，取好的那份 */
export function shelfOf(...all: (Shelf | undefined)[]): Shelf {
  const out: Shelf = {};
  for (const { id } of CUPS) {
    const has = all.map((s) => s?.[id]).filter((x) => x !== undefined);
    if (has.length) out[id] = { wins: Math.max(...has.map((x) => x.wins)), best: Math.min(...has.map((x) => x.best)) };
  }
  return out;
}
/** 上一站进过决赛，这一站才开 */
export function unlocked(id: CupId, shelf: Shelf) {
  const before = CUPS[CUPS.findIndex((c) => c.id === id) - 1];
  return !before || (shelf[before.id]?.best ?? SEATS) <= 2;
}
/** 打完一站：记名次 */
export function shelve(shelf: Shelf, run: Run): Shelf {
  const at = place(run);
  if (!at) return shelf;
  const old = shelf[run.cup] ?? { wins: 0, best: SEATS };
  return { ...shelf, [run.cup]: { wins: old.wins + (at === 1 ? 1 : 0), best: Math.min(old.best, at) } };
}
