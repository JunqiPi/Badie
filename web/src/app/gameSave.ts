// 小游戏的点数和买到的东西。登录后存在账号里，换手机、换浏览器都在；没登录只在这个浏览器里攒着，登录时并进去。
// 价钱和每场最多挣多少都由服务器说了算（supabase/migrations/…_game_saves.sql），这里只负责问和显示

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Outfit } from '../game/kit';
import { loadProgress, saveProgress } from '../game/progress';
import type { Trained } from '../game/roster';
import { currentLocale } from './i18n';
import { problem, supabase } from './supabase';

export type Kind = 'player' | 'racket' | 'shoes' | 'shirt' | 'win';
/** 付费外观包：买了以后，标着 pack 的都能穿 */
export const PACK = 'pack:style';
export interface GameSave {
  points: number;
  /** 'player:nok'、'racket:hammer'…… */
  owned: string[];
  /** 自己的人每一项加了多少 */
  trained: Trained;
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
}

export const itemId = (kind: Kind, id: string) => `${kind}:${id}`;

export function useGameSave() {
  const [signedIn, setSignedIn] = useState(false);
  const [save, setSave] = useState<GameSave | null>(null);
  const [points, setPoints] = useState(() => loadProgress().points);
  const mine = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let gone = false;
    const enter = async (on: boolean) => {
      if (gone || on === mine.current) return;
      mine.current = on;
      setSignedIn(on);
      if (!on) return setSave(null);
      const local = loadProgress();
      // 第一次登录：这个浏览器里攒的点数和打到第几级，一起带过去
      const { data, error } = await client.rpc('game_open', { p_points: local.points, p_open: local.open, p_beaten: local.beaten });
      if (gone || error || !data) return;
      setSave(data as GameSave);
      saveProgress({ ...loadProgress(), points: 0 });
      setPoints(0);
    };
    void client.auth.getSession().then(({ data }) => enter(Boolean(data.session)));
    const { data } = client.auth.onAuthStateChange((_, session) => void enter(Boolean(session)));
    return () => {
      gone = true;
      data.subscription.unsubscribe();
    };
  }, []);

  /** 打完一场。没登录或断网：先记在这个浏览器里 */
  const finish = useCallback(async (f: Finish) => {
    if (mine.current && supabase) {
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

  const wear = useCallback((outfit: Outfit) => {
    if (mine.current) void supabase?.rpc('game_wear', { p_outfit: outfit }).then(({ data }) => data && setSave(data as GameSave));
  }, []);

  // 外观包卖多少钱。收款没配好、问不到就是空的：付费的那几件不显示
  const [price, setPrice] = useState('');
  const quote = useCallback(async () => {
    if (!supabase || price) return;
    const { data } = await supabase.functions.invoke<{ amount: number; currency: string }>('game-pack', { method: 'GET' }).catch(() => ({ data: null }));
    if (!data?.currency) return;
    const money = new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: data.currency });
    setPrice(money.format(data.amount / 10 ** (money.resolvedOptions().maximumFractionDigits ?? 2)));
  }, [price]);
  /** 去付款页。返回错误文字；成功就离开这一页了 */
  const checkout = useCallback(async () => {
    if (!supabase) return problem({ message: '' });
    const { data, error } = await supabase.functions.invoke<{ url: string }>('game-pack', { method: 'POST' });
    if (error || !data?.url) return problem(error ?? { message: '' });
    location.assign(data.url);
    return '';
  }, []);
  /** 付完款回来：Paddle 的通知可能晚几秒，等它一会儿 */
  const arrive = useCallback(async () => {
    for (let i = 0; i < 12 && supabase; i++) {
      const { data } = await supabase.rpc('game_open');
      if ((data as GameSave | null)?.owned.includes(PACK)) {
        setSave(data as GameSave);
        return true;
      }
      await new Promise((r) => window.setTimeout(r, 2500));
    }
    return false;
  }, []);

  return { signedIn, save, points: save ? save.points : points, finish, buy, train, wear, price, quote, checkout, arrive };
}
