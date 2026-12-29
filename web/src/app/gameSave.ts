// 小游戏的点数和买到的东西。登录后存在账号里，换手机、换浏览器都在；没登录只在这个浏览器里攒着，登录时并进去。
// 价钱和每场最多挣多少都由服务器说了算（supabase/migrations/…_game_saves.sql），这里只负责问和显示

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Habit } from '../game/clone';
import type { CupId, Shelf } from '../game/cup';
import type { DrillId } from '../game/drills';
import type { Outfit } from '../game/kit';
import { loadProgress, saveProgress } from '../game/progress';
import type { Trained } from '../game/roster';
import { problem, supabase } from './supabase';

export type Kind = 'player' | 'racket' | 'string' | 'shoes' | 'shirt' | 'win';
export interface GameSave {
  points: number;
  /** 退了款、点数却已经花掉的：以后进来的点数先还这个 */
  owed: number;
  /** 'player:nok'、'racket:hammer'…… */
  owned: string[];
  /** 自己的人每一项加了多少 */
  trained: Trained;
  /** 每一项练出来、还没够涨 1 的 */
  reps?: Trained;
  /** 每个训练三档的最好成绩 */
  drills?: Partial<Record<DrillId, number[]>>;
  /** 锦标赛：每一站拿过几次冠军、最好第几 */
  cups?: Shelf;
  outfit: Partial<Outfit>;
  open: number;
  beaten: number[];
}
export interface Finish {
  level: number;
  mine: number;
  theirs: number;
  target: number;
  points: number;
  /** 这一场的打法：排位没人的时候，别人会碰到照这个打的克隆体 */
  habit?: Partial<Habit> | null;
}

export const itemId = (kind: Kind, id: string) => `${kind}:${id}`;

export function useGameSave() {
  /** 登录的是谁；空的 = 没登录 */
  const [user, setUser] = useState('');
  const [save, setSave] = useState<GameSave | null>(null);
  const [points, setPoints] = useState(() => loadProgress().points);
  const mine = useRef('');

  /** 重新读一次存档：点数可能在别的窗口里花了，或者刚买的到了。读到了返回 true */
  const loaded = useRef(false);
  const refresh = useCallback(async () => {
    const who = mine.current;
    if (!who || !supabase) return false;
    // 第一次登录：这个浏览器里攒的点数和打到第几级，一起带过去
    const first = !loaded.current;
    const local = loadProgress();
    const { data, error } = await supabase.rpc('game_open', first ? { p_points: local.points, p_open: local.open, p_beaten: local.beaten } : {});
    if (error || !data || who !== mine.current) return false;
    setSave(data as GameSave);
    if (first) {
      loaded.current = true;
      saveProgress({ ...loadProgress(), points: 0 });
      setPoints(0);
    }
    return true;
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let gone = false;
    const enter = (who = '') => {
      if (gone || who === mine.current) return;
      mine.current = who;
      loaded.current = false;
      setUser(who);
      setSave(null);
      void refresh();
    };
    void supabase.auth.getSession().then(({ data }) => enter(data.session?.user.id));
    const { data } = supabase.auth.onAuthStateChange((_, session) => enter(session?.user.id));
    return () => {
      gone = true;
      data.subscription.unsubscribe();
    };
  }, [refresh]);

  /** 打完一场。没登录或断网：先记在这个浏览器里 */
  const finish = useCallback(async (f: Finish) => {
    if (mine.current && supabase) {
      if (f.habit) void supabase.rpc('game_habit', { p_habit: f.habit }).then(() => {});
      const { data, error } = await supabase.rpc('game_finish', { p_level: f.level, p_mine: f.mine, p_theirs: f.theirs, p_target: f.target, p_points: f.points });
      if (!error && data) return setSave(data as GameSave);
    }
    const local = loadProgress();
    saveProgress({ ...local, points: local.points + f.points });
    setPoints(local.points + f.points);
  }, []);

  /** 返回错误文字；成功返回空 */
  const buy = useCallback(async (kind: Kind, id: string) => {
    if (!supabase) return problem({ message: '' });
    const { data, error } = await supabase.rpc('game_buy', { p_item: itemId(kind, id) });
    if (error) return problem(error);
    setSave(data as GameSave);
    return '';
  }, []);

  /** 加点：add 是这次每一项加多少。返回错误文字；成功返回空 */
  const train = useCallback(async (add: Trained) => {
    if (!supabase) return problem({ message: '' });
    const { data, error } = await supabase.rpc('game_train', { p_add: add });
    if (error) return problem(error);
    setSave(data as GameSave);
    return '';
  }, []);

  /** 练完一次。没登录、断网就不涨能力 */
  const drill = useCallback(async (id: DrillId, level: number, hits: number) => {
    if (!mine.current || !supabase) return;
    const { data, error } = await supabase.rpc('game_drill', { p_drill: id, p_level: level, p_hits: hits });
    if (error) return problem(error);
    setSave(data as GameSave);
  }, []);

  /** 锦标赛打完了：名次和奖金。最后一场要先报过。返回错误文字；成功返回空 */
  const cup = useCallback(async (id: CupId, at: number, target: number, purse: number) => {
    if (mine.current && supabase) {
      const { data, error } = await supabase.rpc('game_cup', { p_cup: id, p_place: at, p_target: target });
      if (error) return problem(error);
      setSave(data as GameSave);
      return;
    }
    const local = loadProgress();
    saveProgress({ ...local, points: local.points + purse });
    setPoints(local.points + purse);
  }, []);

  const wear = useCallback((outfit: Outfit) => {
    if (mine.current) void supabase?.rpc('game_wear', { p_outfit: outfit }).then(({ data }) => data && setSave(data as GameSave));
  }, []);

  return { user, signedIn: user !== '', save, points: save ? save.points : points, finish, buy, train, drill, cup, wear, refresh };
}
