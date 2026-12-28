// 小游戏每天的次数：什么时候该往哪一格加一。浏览器只记得第一次开打是哪天，送出去的只有“某一天、某件事、加一”

/** 和迁移 …_game_counts.sql 里的一样 */
export type Tick = 'seen' | 'player' | 'new' | 'start' | 'done' | 'half' | 'first_done' | 'back1' | 'back7';
export type Hit = [event: Tick, day: string];

export interface Memory {
  /** 第一次开打是哪天；'old' = 有这个统计之前就打过了，不知道哪天 */
  first: string;
  /** 最近一次开打、最近一次看到游戏 */
  last: string;
  seen: string;
  /** 打完过第一局、一周内回来过：各只算一次 */
  done: boolean;
  back: boolean;
}

export const blank: Memory = { first: '', last: '', seen: '', done: false, back: false };

/** 两个本地日期差几天 */
export const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const since = (m: Memory, today: string) => (m.first && m.first !== 'old' ? between(m.first, today) : -1);

export function saw(m: Memory, today: string): [Memory, Hit[]] {
  return m.seen === today ? [m, []] : [{ ...m, seen: today }, [['seen', today]]];
}

/** 开打。veteran = 这个浏览器早就打过，只是当时还没有统计 */
export function began(m: Memory, today: string, veteran: boolean): [Memory, Hit[]] {
  const hits: Hit[] = [['start', today]];
  if (m.last === today) return [m, hits];
  hits.push(['player', today]);
  const next = { ...m, last: today };
  if (!m.first) {
    next.first = veteran ? 'old' : today;
    if (!veteran) hits.push(['new', today]);
    return [next, hits];
  }
  const gap = since(m, today);
  if (gap === 1) hits.push(['back1', m.first]);
  if (gap >= 1 && gap <= 7 && !m.back) {
    hits.push(['back7', m.first]);
    next.back = true;
  }
  return [next, hits];
}

export function ended(m: Memory, today: string): [Memory, Hit[]] {
  const gap = since(m, today);
  if (m.done || gap < 0 || gap > 7) return [m, [['done', today]]];
  return [{ ...m, done: true }, [['done', today], ['first_done', m.first]]];
}

// ———— 管理员页上的数

export interface DayRow { day: string; phone: boolean; n: Partial<Record<Tick, number>> }
/** 多少人里的多少人 */
export interface Share { n: number; of: number }

export const total = (rows: DayRow[], event: Tick) => rows.reduce((sum, r) => sum + (r.n[event] ?? 0), 0);

/** 比例只用已经过完的日子算：昨天才来的人，“第二天回没回来”今天还说不准 */
export function summary(rows: DayRow[], today: string) {
  const ago = (from: number, to: number) => rows.filter((r) => {
    const age = between(r.day, today);
    return age >= from && age <= to;
  });
  const share = (event: Tick, of: Tick, days: DayRow[]): Share => ({ n: total(days, event), of: total(days, of) });
  const week = ago(-1, 6);
  return {
    fresh: total(week, 'new'),
    started: share('player', 'seen', week),
    finished: share('first_done', 'new', week),
    nextDay: share('back1', 'new', ago(2, 8)),
    week: share('back7', 'new', ago(8, 21)),
    /** 每人每天打几分钟 */
    minutes: { n: total(week, 'half') / 2, of: total(week, 'player') },
  };
}
