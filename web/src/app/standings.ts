// 排位：我的分数、找对手、报比分、排行榜。规则都在数据库（supabase/migrations/…_game_ladder.sql），这里只负责问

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
/** 配上的真人：两边进同一个房间 */
export interface Duel {
  duel: string;
  room: string;
  host: boolean;
  name: string;
  theirs: Standing;
}
/** 没有真人：别的玩家的克隆体，或者球馆里的电脑对手（house 是几级，1–15） */
export type Stand = { duel: string; house: number } | { duel: string; name: string; theirs: Standing; clone: { outfit: Partial<Outfit>; trained: Trained; habit: Partial<Habit> } };
export interface Row {
  rank: number;
  name: string;
  level: number;
  rating: number;
  wins: number;
  face: string | null;
  me: boolean;
}
export type Ending = 'done' | 'they_left' | 'i_left';

/** 一级 100 分；9 级以上不封顶 */
export const STEP = 100;
export const toNext = (s: Standing) => (s.level >= 9 ? 1 : (s.rating % STEP) / STEP);

/** 前 50 名。没登录也能看；拿不到就是空的 */
export const topPlayers = async (): Promise<Row[]> => ((await supabase?.rpc('game_top'))?.data as Row[] | null) ?? [];

export function useLadder(signedIn: boolean) {
  const [standing, setStanding] = useState<Standing | null>(null);
  /** 这一场加减了多少；null = 还没定 */
  const [change, setChange] = useState<number | null>(null);
  const [seeking, setSeeking] = useState<number | null>(null);
  const ask = useRef(0);
  const last = useRef<Standing | null>(null);
  const put = useCallback((s: Standing) => {
    last.current = s;
    setStanding(s);
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('game_standing');
    if (data) put(data as Standing);
  }, [put]);
  useEffect(() => {
    if (signedIn) void refresh();
    else setStanding(null);
  }, [signedIn, refresh]);

  /** 跟电脑打赢了：最高升到 5 级 */
  const climb = useCallback(async (f: { level: number; mine: number; theirs: number; target: number }) => {
    if (!supabase || !last.current) return;
    const before = last.current.rating;
    setChange(null);
    const { data } = await supabase.rpc('game_climb', { p_level: f.level, p_mine: f.mine, p_theirs: f.theirs, p_target: f.target });
    if (!data) return;
    put(data as Standing);
    setChange((data as Standing).rating - before);
  }, [put]);

  const stop = useCallback(() => {
    if (!ask.current) return;
    ask.current = 0;
    setSeeking(null);
    // 不接 then 就不会真的发出去
    void supabase?.rpc('game_unseek').then(() => {});
  }, []);
  /** 每 2 秒问一次有没有人，满 8 秒就给一个克隆体或电脑对手。找到了就回调一次；出错返回错误文字 */
  const seek = useCallback((found: (d: Duel | Stand) => void, wrong: (text: string) => void) => {
    if (!supabase) return wrong(problem({ message: '' }));
    const client = supabase;
    const mine = (ask.current = performance.now());
    const from = Date.now();
    setSeeking(0);
    let missed = 0;
    const next = async () => {
      if (ask.current !== mine) return;
      const { data, error } = await client.rpc('game_seek', { p_bot: true });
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
    setChange(null);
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
      if (typeof (data as { change: number | null }).change === 'number') return setChange((data as { change: number }).change);
    }
    for (const wait of [2, 6, 54, 8]) {
      await new Promise((r) => window.setTimeout(r, wait * 1000));
      await refresh();
      if (last.current && last.current.rating !== before) return setChange(last.current.rating - before);
    }
    setChange(0);
  }, [put, refresh]);

  /** 只报一声，不等结果：对方一直没连上，或者自己中途走了 */
  const drop = useCallback((duel: string, how: Ending) => void supabase?.rpc('game_duel_end', { p_duel: duel, p_how: how, p_mine: 0, p_theirs: 0 }).then(refresh), [refresh]);

  return { standing, change, seeking, refresh, climb, seek, stop, end, drop };
}
