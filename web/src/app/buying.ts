// 买点数：问价、去付款页、付完回来等到账、购买记录、退款。钱和点数都由服务器说了算（supabase/functions/game-points），
// 这里只负责问和显示。没配好收款时 shop 是空的，网页上一个买点数的入口都没有

import { useCallback, useEffect, useRef, useState } from 'react';
import { priceOf, type Shop } from '../game/price';
import { CHEERS, RACKETS, SHIRTS, SHOES } from '../game/kit';
import { RATINGS, TRAIN_MAX } from '../game/ratings';
import { ROSTER, type Trained } from '../game/roster';
import { STRINGS } from '../game/strings';
import type { Kind, useGameSave } from './gameSave';
import { currentLocale, t } from './i18n';
import { problem, supabase } from './supabase';
import { toast } from './ui';

export interface Order {
  id: string;
  points: number;
  amount: number;
  currency: string;
  paid_at: string;
  /** 已经收回多少点 */
  back: number;
  refunded: boolean;
  returnable: boolean;
}
/** 想要哪一件、走的时候有多少点。付款要离开这一页，回来还给他试着穿这一件；order = 付过款、还没看到点数 */
export interface Want {
  kind: Kind;
  id: string;
  add?: Trained;
  had: number;
  at: number;
  order?: string;
}
/** 付完回来：checking 在问，processing 银行还没确认，late 钱收到了、点数还没记上，paid 到了 */
export interface Arrival {
  state: 'checking' | 'late' | 'processing' | 'paid';
  points: number;
}

const KEY = 'badie-want';
const DAY = 86_400_000;
const ITEMS: Record<Kind, { id: string }[]> = { player: ROSTER, racket: RACKETS, string: STRINGS, shoes: SHOES, shirt: SHIRTS, win: CHEERS };
function recall(): Want | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Want | null;
    // 银行转账要等几天，付过款的多留几天。存着的那一件可能已经下架了
    if (!w || !ITEMS[w.kind]?.some((x) => x.id === w.id) || !(Date.now() - w.at < (w.order ? 5 : 1) * DAY)) return null;
    const add = RATINGS.map((k) => [k, Math.floor(Number(w.add?.[k]))] as const).filter(([, n]) => n > 0 && n <= TRAIN_MAX);
    return { ...w, add: Object.fromEntries(add) };
  } catch {
    return null;
  }
}
function remember(w: Want | null) {
  try {
    if (w) localStorage.setItem(KEY, JSON.stringify(w));
    else localStorage.removeItem(KEY);
  } catch {
    // 存不了：回来时看不到刚才那一件，点数照样会到
  }
}

/** 付款页跳回来的地址：…?locker&paid=cs_… 或 …?locker&unpaid。记下来，再把地址擦干净，刷新不会又来一遍 */
function landed(open: boolean) {
  // 首页上的小游戏：只接着问付过款的
  if (!open) {
    const want = recall();
    return { want: want?.order ? want : null, back: false };
  }
  const from = new URLSearchParams(location.search);
  const paid = from.get('paid');
  const back = from.has('unpaid');
  let want = recall();
  if (paid && /^cs_\w+$/.test(paid)) {
    want = { ...(want ?? { kind: 'player' as const, id: 'you', had: -1 }), at: Date.now(), order: paid };
    remember(want);
  }
  if (paid || back) history.replaceState(history.state, '', `${location.pathname}?locker`);
  return { want, back };
}

type Answer = { url?: string; state?: 'paid' | 'late' | 'processing' | 'open' | 'failed' | 'refunded'; points?: number; ok?: true; message?: string };
async function call(body: object): Promise<Answer> {
  const { data, error } = await supabase!.functions.invoke<Answer>('game-points', { method: 'POST', body, timeout: 25_000 }).catch((e: unknown) => ({ data: null, error: e }));
  if (!error && data) return data;
  const reply = (error as { context?: unknown } | null)?.context;
  const said = reply instanceof Response ? ((await reply.json().catch(() => null)) as Answer | null) : null;
  return { message: said?.message ?? 'failed' };
}

/** 美分 → 写出来的价钱。英文界面照浏览器的地区：美国写 $，别处写 US$，不会当成本国的钱 */
export function money(amount: number, currency: string) {
  const here = currentLocale();
  const format = new Intl.NumberFormat(here === 'en' && navigator.language.startsWith('en-') ? navigator.language : here, { style: 'currency', currency });
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}
export const count = (n: number) => n.toLocaleString(currentLocale());

/** active：正开着更衣室；open：这一页是打开就进更衣室的 */
export function usePointShop({ user, save, points, refresh }: Pick<ReturnType<typeof useGameSave>, 'user' | 'save' | 'points' | 'refresh'>, active: boolean, open: boolean) {
  const [from] = useState(() => landed(open));
  /** 回来要接着试的那一件；玩家自己动手选了别的就不管了 */
  const wanted = useRef(from.want);
  const [shop, setShop] = useState<Shop | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [order, setOrder] = useState(from.want?.order ?? null);
  const [arrival, setArrival] = useState<Arrival | null>(null);
  /** 到账以后，更衣室开着、玩家看得见了，数字才滚上去 */
  const [seen, setSeen] = useState(false);
  const who = useRef(user);
  who.current = user;

  const quote = useCallback(async () => {
    const { data } = await supabase!.functions.invoke<Shop>('game-points', { method: 'GET', timeout: 15_000 }).catch(() => ({ data: null }));
    setShop(data?.packs?.length ? data : null);
  }, []);
  const list = useCallback(async () => {
    const asked = who.current;
    const { data } = await supabase!.rpc('game_orders_mine');
    // 问的时候换了账号：这份是别人的
    if (Array.isArray(data) && asked === who.current) setOrders(data as Order[]);
  }, []);

  useEffect(() => {
    if (from.back) toast(t('Nothing was charged.'));
    // 只接着试一次；付过款的要留到点数到了
    if (from.want && !from.want.order) remember(null);
  }, [from]);

  // 换了账号：上一个人的东西都收起来
  useEffect(() => {
    setOrders([]);
    setArrival(null);
  }, [user]);

  // 进更衣室：问价、读购买记录。切回这个窗口时再读一次，别的窗口里可能买了、花了
  useEffect(() => {
    if (!active || !user) return;
    void quote();
    void refresh();
    let last = Date.now();
    const again = (e: Event) => {
      // 从付款页按“后退”回来，没付：忘掉刚才那一件
      if ((e as PageTransitionEvent).persisted && !recall()?.order) remember(null);
      if (document.hidden || Date.now() - last < 3000) return;
      last = Date.now();
      void refresh();
      void list();
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('pageshow', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('pageshow', again);
    };
  }, [active, user, quote, list, refresh]);

  // 能不能退看点数还剩多少：花掉、到账、退款以后都重新读一遍记录
  useEffect(() => {
    if (active && user) void list();
  }, [active, user, save?.points, list]);

  // 付过款、点数还没看到：一直问到有结果。关了网页也没事，下次进来接着问，服务器那边还有 Stripe 的通知
  useEffect(() => {
    if (!order || !user) return;
    let gone = false;
    let timer = 0;
    const began = Date.now();
    const done = () => {
      setOrder(null);
      remember(null);
    };
    const look = async () => {
      const answer = await call({ check: order });
      if (gone) return;
      if (answer.state === 'paid' && (await refresh())) {
        if (gone) return;
        done();
        setArrival({ state: 'paid', points: answer.points ?? 0 });
        return void list();
      }
      const over = answer.state === 'refunded' ? 'already_refunded' : answer.message === 'other_account' ? answer.message : '';
      if (over || answer.state === 'failed' || answer.state === 'open' || answer.message === 'order_not_found' || answer.message === 'not_configured') {
        done();
        setArrival(null);
        // 根本没开卖：地址是乱写的，什么都不用说
        if (answer.message === 'not_configured') return;
        return toast(over ? problem({ message: over }) : t('The payment didn’t go through. Nothing was charged.'), 'error');
      }
      const waited = Date.now() - began;
      // 没问到（断网）就还是“正在确认”，不说收到了
      setArrival({ state: answer.state === 'processing' ? 'processing' : answer.state ? 'late' : 'checking', points: 0 });
      timer = window.setTimeout(look, waited < 15_000 ? 1500 : waited < 600_000 ? 10_000 : 60_000);
    };
    setArrival({ state: 'checking', points: 0 });
    void look();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [order, user, refresh, list]);

  const paid = arrival?.state === 'paid';
  useEffect(() => {
    if (!paid) return setSeen(false);
    // 看过了又去打球：这一条不用再出现
    if (seen) return active ? undefined : setArrival(null);
    if (!active) return;
    const timer = window.setTimeout(() => setSeen(true), 450);
    return () => window.clearTimeout(timer);
  }, [paid, seen, active]);

  /** 去付款页。返回错误文字；成功就离开这一页了 */
  const checkout = async (n: number, want: Omit<Want, 'had' | 'at'>) => {
    if (!shop) return problem({ message: 'failed' });
    remember({ ...want, had: points, at: Date.now() });
    const answer = await call({ buy: n, amount: priceOf(n, shop.packs), locale: currentLocale() });
    if (answer.url) {
      location.assign(answer.url);
      return '';
    }
    remember(null);
    if (answer.message === 'price_changed') void quote();
    if (answer.message === 'not_configured') setShop(null);
    return problem({ message: ['price_changed', 'too_many_purchases', 'not_signed_in'].includes(answer.message!) ? answer.message! : 'checkout_failed' });
  };
  /** 退款。返回错误文字；成功返回空 */
  const refund = async (id: string) => {
    const answer = await call({ refund: id });
    await Promise.all([refresh(), list()]);
    if (answer.ok) return '';
    return problem({ message: ['not_refundable', 'already_refunded', 'refund_failed'].includes(answer.message!) ? answer.message! : 'refund_unsure' });
  };

  return {
    /** 存档还没读到时先不卖：不知道他有多少点、有没有这一件 */
    shop: save ? shop : null,
    orders, arrival, wanted, checkout, refund,
    /** 付过款，还没看到点数 */
    pending: order !== null,
    /** 右上角写多少点。刚回来先停在走之前那么多，看得见了再滚上去 */
    shown: user && from.want && from.want.had >= 0 && (order ? !arrival || arrival.state === 'checking' : paid && !seen) ? Math.min(points, from.want.had) : points,
    seen,
    /** 换到了：“加了多少点”那一条收起来 */
    clear: () => {
      wanted.current = null;
      setArrival((a) => (a?.state === 'paid' ? null : a));
    },
    /** 登录回来接着看这一件 */
    keepLooking: (want: Omit<Want, 'had' | 'at'>) => remember({ ...want, had: -1, at: Date.now() }),
  };
}
export type PointShop = ReturnType<typeof usePointShop>;
