// 普通对战和排位：我的分数、找对手、报比分、排行榜。规则都在数据库（supabase/migrations/…_game_ladder.sql、…_game_casual.sql），这里只负责问

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Habit } from '../game/clone';
import type { Outfit } from '../game/kit';
import type { Trained } from '../game/roster';
import { problem, supabase } from './supabase';

export interface Standing {
  rating: number;
  /** 1–9 */
  level: number;
  peak: number;
  wins: number;
  losses: number;
  /** 第几名；还没有分数是空 */
  rank: number | null;
}
/** 和生人打：casual 普通对战，不算分；ranked 排位。分开配对 */
export type Way = 'casual' | 'ranked';
/** 配上的真人：两边进同一个房间 */
export interface Duel {
  duel: string;
  room: string;
  host: boolean;
  name: string;
  theirs: Standing;
  /** 普通对战 */
  casual?: boolean;
}
/** 没有真人：别的玩家的克隆体，或者球馆里的电脑对手（house 是几级，1–15） */
export type Stand = { duel: string; house: number; casual?: boolean } | { duel: string; casual?: boolean; name: string; theirs: Standing; clone: { outfit: Partial<Outfit>; trained: Trained; habit: Partial<Habit> } };
export type BoardKind = 'week' | 'all' | 'friends';
export interface Row {
  rank: number;
  name: string;
  level: number;
  rating: number;
  /** 这周赢了多少分 */
  week: number;
  /** 拿它去要名片 */
  card: string;
  me: boolean;
  /** 上周第几名（前三才有） */
  medal: 1 | 2 | 3 | null;
}
export interface Board {
  rows: Row[];
  /** 我在 50 名以外：我和前后各一位 */
  near: Row[];
  /** 什么时候换周 */
  ends: string;
}
export interface Card extends Standing {
  name: string;
  me: boolean;
  outfit: Partial<Outfit>;
  trained: Trained;
  habit: Partial<Habit>;
  medals: number;
  /** 最近五场，旧的在前 */
  form: boolean[];
}
/** 打过的一场排位。house：电脑对手几级；clone：和克隆体打的 */
export interface Past {
  at: string;
  name: string | null;
  house: number | null;
  clone: boolean;
  won: boolean;
  mine: number | null;
  theirs: number | null;
  change: number;
}
export interface Prize {
  week: string;
  place: 1 | 2 | 3;
  points: number;
}
export type Ending = 'done' | 'they_left' | 'i_left';

/** 一级 100 分；9 级以上不封顶 */
export const STEP = 100;
export const toNext = (s: Standing) => (s.level >= 9 ? 1 : (s.rating % STEP) / STEP);

/** 没登录也能看这周和总榜；拿不到是空的 */
export const loadBoard = async (kind: BoardKind) => ((await supabase?.rpc('game_board', { p_kind: kind }))?.data as Board | null) ?? null;
export const loadCard = async (card: string) => ((await supabase?.rpc('game_card', { p_card: card }))?.data as Card | null) ?? null;
export const loadHistory = async () => ((await supabase?.rpc('game_history'))?.data as Past[] | null) ?? [];

/** 和刚打完的真人再来一场：每隔一会儿问一次，对方也点了就给新的一场。stop 返回 true 就不问了；没等到是空 */
export async function duelAgain(duel: string, stop: () => boolean): Promise<Duel | null> {
  for (let i = 0; i < 24 && !stop(); i++) {
    const { data, error } = (await supabase?.rpc('game_again', { p_duel: duel })) ?? {};
    if (data?.duel) return data as Duel;
    // 比分还没报上去的时候也会说没有这一场，头几次接着问
    if (error?.code && i > 3) return null;
    await new Promise((r) => window.setTimeout(r, 1500));
  }
  return null;
}
const PRIZE = 'badie-prize';

export function useLadder(signedIn: boolean) {
  const [standing, setStanding] = useState<Standing | null>(null);
  /** 这一场加减了多少；null = 还没定 */
  const [change, setChange] = useState<number | null>(null);
  const [seeking, setSeeking] = useState<number | null>(null);
  /** 这一场升了一级 */
  const [rose, setRose] = useState(false);
  /** 上周的奖，说过一次就不再说 */
  const [prize, setPrize] = useState<Prize | null>(null);
  const ask = useRef(0);
  const last = useRef<Standing | null>(null);
  const put = useCallback((s: Standing) => {
    last.current = s;
    setStanding(s);
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('game_standing');
    if (!data) return;
    put(data as Standing);
    const won = (data as { prize?: Prize | null }).prize;
    try {
      if (won && localStorage.getItem(PRIZE) !== won.week) {
        localStorage.setItem(PRIZE, won.week);
        setPrize(won);
      }
    } catch {
      // 记不住就不说，点数已经到了
    }
  }, [put]);
  useEffect(() => {
    if (signedIn) void refresh();
    else setStanding(null);
  }, [signedIn, refresh]);

  /** 跟电脑打赢了：最高升到 5 级 */
  const climb = useCallback(async (f: { level: number; mine: number; theirs: number; target: number }) => {
    if (!supabase || !last.current) return;
    const before = last.current.rating;
    const { level } = last.current;
    setChange(null);
    setRose(false);
    const { data } = await supabase.rpc('game_climb', { p_level: f.level, p_mine: f.mine, p_theirs: f.theirs, p_target: f.target });
    if (!data) return;
    put(data as Standing);
    setChange((data as Standing).rating - before);
    setRose((data as Standing).level > level);
  }, [put]);

  const stop = useCallback(() => {
    if (!ask.current) return;
    ask.current = 0;
    setSeeking(null);
    // 不接 then 就不会真的发出去
    void supabase?.rpc('game_unseek').then(() => {});
  }, []);
  /** 每 2 秒问一次有没有人，满 8 秒就给一个克隆体或电脑对手。找到了就回调一次；出错返回错误文字 */
  const seek = useCallback((way: Way, found: (d: Duel | Stand) => void, wrong: (text: string) => void) => {
    if (!supabase) return wrong(problem({ message: '' }));
    const client = supabase;
    const mine = (ask.current = performance.now());
    const from = Date.now();
    setSeeking(0);
    let missed = 0;
    const next = async () => {
      if (ask.current !== mine) return;
      const { data, error } = await client.rpc('game_seek', way === 'casual' ? { p_bot: true, p_casual: true } : { p_bot: true });
      if (ask.current !== mine) {
        // 刚按了取消就配上了：马上退掉，不算输赢，也不让对方干等
        if (data?.duel) void client.rpc('game_duel_end', { p_duel: data.duel, p_how: 'i_left', p_mine: 0, p_theirs: 0 }).then(() => {});
        return;
      }
      if (error && ++missed > 3) {
        ask.current = 0;
        setSeeking(null);
        return wrong(problem(error));
      }
      if (data?.duel) {
        ask.current = 0;
        setSeeking(null);
        setChange(null);
        setRose(false);
        return found(data as Duel | Stand);
      }
      setSeeking(Math.floor((Date.now() - from) / 1000));
      window.setTimeout(next, 2000);
    };
    void next();
  }, []);
  useEffect(() => stop, [stop]);

  /** 报这一场。对方还没报就先不知道加多少，过一会儿再问 */
  const end = useCallback(async (duel: string, how: Ending, mine: number, theirs: number) => {
    if (!supabase) return;
    const before = last.current?.rating ?? 0;
    const level = last.current?.level ?? 1;
    const now = (n: number) => {
      setChange(n);
      setRose(n > 0 && (last.current?.level ?? 1) > level);
    };
    setChange(null);
    setRose(false);
    // 断网了隔一会儿再报：没报上去的，服务器会当成走了
    let data: unknown = null;
    for (const wait of [2, 6, 20, 60, 0]) {
      const answer = await supabase.rpc('game_duel_end', { p_duel: duel, p_how: how, p_mine: mine, p_theirs: theirs });
      data = answer.data;
      if (data || (answer.error && answer.error.code) || !wait) break;
      await new Promise((r) => window.setTimeout(r, wait * 1000));
    }
    if (data) {
      put(data as Standing);
      if (typeof (data as { change: number | null }).change === 'number') return now((data as { change: number }).change);
    }
    for (const wait of [2, 6, 54, 8]) {
      await new Promise((r) => window.setTimeout(r, wait * 1000));
      await refresh();
      if (last.current && last.current.rating !== before) return now(last.current.rating - before);
    }
    setChange(0);
  }, [put, refresh]);

  /** 只报一声，不等结果：对方一直没连上，或者自己中途走了 */
  const drop = useCallback((duel: string, how: Ending) => void supabase?.rpc('game_duel_end', { p_duel: duel, p_how: how, p_mine: 0, p_theirs: 0 }).then(refresh), [refresh]);

  return { standing, change, rose, prize, seeking, refresh, climb, seek, stop, end, drop };
}
