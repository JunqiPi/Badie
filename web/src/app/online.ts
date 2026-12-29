// 联机：和朋友打是一个人开房间、把链接发过去；排位是服务器配好对手、给两边同一个房间号（src/app/standings.ts）。
// 不用登录；消息走 Supabase Realtime 的广播，不进数据库。球怎么算见 src/game/match.ts 的 Wire

import { pack, unpack } from '../game/features';
import { type Ack, Line, type Sent } from '../game/line';
import type { Wire } from '../game/match';
import { playerOf } from '../game/roster';
import { OUTFIT, racketOf, shirtOf, cheerOf, shoesOf, type Outfit } from '../game/kit';
import { cordOf, pounds } from '../game/strings';
import { supabase } from './supabase';

export interface Friend {
  name: string;
  outfit: Outfit;
}
type Message =
  /** v：说得来哪一版的话；back：刚刷新过网页，想接着打（每次刷新换一个号） */
  | { k: 'hello'; from: string; name: string; outfit: Outfit; target: number; answer: boolean; v?: number; back?: string }
  /** 回答刷新回来的人：打到哪了。分数是说话的人在前 */
  | { k: 'state'; from: string; name: string; outfit: Outfit; target: number; score: [number, number]; mine: boolean; n?: number }
  /** 网页关了或者在刷新 */
  | { k: 'away' }
  | { k: 'full'; to: string }
  | { k: 'again' }
  | { k: 'bye' }
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number }
  | Wire;
type Said = { k: 'again' } | { k: 'say'; line: number } | Wire;
type Pipe = { send: (m: Message | Sent<Said> | Ack) => void; close: () => void };
/** 说到第几版：对方没刷新网页、还是旧的，就别说他听不懂的话 */
const VERSION = 2;
/** 断了线等多久，秒。一场加起来最多等 75 秒，拖着不打的人占不到便宜 */
const PATIENCE = 30;
const BUDGET = 75;
/** 等了这么久，就可以自己决定不等了 */
export const ENOUGH = 10;
const now = () => performance.now() / 1000;

export interface RoomEvents {
  /** 对方进来了。target：打到几分，听开房间的人的 */
  joined(friend: Friend, target: number): void;
  /** 连着的断了。me：是自己这边走开太久或者断了网 */
  left(me: boolean): void;
  /** 房间里已经有两个人了 */
  full(): void;
  failed(): void;
  again(): void;
  wire(w: Wire): void;
  lag(seconds: number): void;
  /** 对方说了第几句 */
  say(n: number): void;
  /** 对方刷新完回来了，要接着打。fresh：刚回来（不是同一次又问一遍）。返回现在的比分；这边没在打就返回空 */
  back(fresh: boolean): Going | null;
  /** 自己刷新完回来了，对方告诉我打到哪 */
  resumed(friend: Friend, target: number, now: Going): void;
  /** 几秒没听到对方的动静了；0 = 正常 */
  quiet(seconds: number): void;
}

/** 打到哪了：自己几分、对方几分、该不该自己发球 */
export interface Going {
  score: [number, number];
  mine: boolean;
  /** 和这个朋友打到第几场了：一场换一个人先发球 */
  n?: number;
}

/** 正在打的这一场，记在这个标签页里：刷新了还能回来 */
export interface Seat {
  code: string;
  host: boolean;
  id: string;
  /** 最后一次还在的时候 */
  at: number;
  /** 排位、普通对战的那一场 */
  duel?: { duel: string; name: string; level: number; casual?: boolean };
}
const SEAT = 'badie-seat';
const sit = (s: Seat | null) => {
  try {
    if (s) sessionStorage.setItem(SEAT, JSON.stringify(s));
    else sessionStorage.removeItem(SEAT);
  } catch {
    // 存不了就只是刷新以后回不来
  }
};
/** 刚才有没有一场没打完的。对方只等那么久，过了就算了 */
export function lastSeat(): Seat | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SEAT) ?? 'null') as Seat | null;
    return s && /^[a-z2-9]{8}$/.test(s.code) && Date.now() - s.at < PATIENCE * 1000 ? s : null;
  } catch {
    return null;
  }
}
export const leaveSeat = () => sit(null);

/** 报给朋友的名字：登录的用昵称，没登录的用以前在球馆名单上写过的 */
export async function myName(): Promise<string> {
  try {
    const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
    if (data.session) {
      const { data: me } = await supabase!.from('profiles').select('nickname').eq('id', data.session.user.id).maybeSingle();
      if (me?.nickname) return me.nickname as string;
    }
    return localStorage.getItem('badie.guestName') ?? '';
  } catch {
    return '';
  }
}

const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => letters[n % letters.length]).join('');
export const roomOf = (search: string) => new URLSearchParams(search).get('room')?.match(/^[a-z2-9]{8}$/)?.[0] ?? null;
export const roomLink = (code: string) => `${location.origin}/arena/?room=${code}`;

/** 对方发来的东西不能全信：名字截短，没有的球员和装备换成起步的 */
const safe = (o: Partial<Outfit> | undefined): Outfit => ({
  player: playerOf(String(o?.player ?? OUTFIT.player)).id,
  racket: racketOf(String(o?.racket ?? '')).id,
  string: cordOf(String(o?.string ?? '')).id,
  tension: pounds(o?.tension),
  shoes: shoesOf(String(o?.shoes ?? '')).id,
  shirt: shirtOf(String(o?.shirt ?? '')).id,
  win: cheerOf(String(o?.win ?? '')).id,
  face: o?.face ? pack(unpack(String(o.face))) : '',
});
const finite = (o: unknown): boolean => (typeof o === 'number' ? Number.isFinite(o) && Math.abs(o) < 1e10 : o && typeof o === 'object' ? Object.values(o).every(finite) : true);

function connect(code: string, on: (m: Message) => void, up: () => void, down: () => void): Pipe {
  // 端到端测试没有 Realtime：同一个浏览器里的两个页面直接传
  if (!supabase) {
    const bus = new BroadcastChannel(`arena-${code}`);
    bus.onmessage = (e) => on(e.data as Message);
    queueMicrotask(up);
    return { send: (m) => bus.postMessage(m), close: () => bus.close() };
  }
  const client = supabase;
  const channel = client.channel(`arena:${code}`, { config: { broadcast: { self: false, ack: false } } });
  channel.on('broadcast', { event: 'm' }, ({ payload }) => on(payload as Message)).subscribe((status) => {
    if (status === 'SUBSCRIBED') up();
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') down();
  });
  return { send: (m) => void channel.send({ type: 'broadcast', event: 'm', payload: m }), close: () => void client.removeChannel(channel) };
}

export class Room {
  readonly code: string;
  readonly host: boolean;
  private pipe: Pipe;
  private id: string;
  private other: string | null = null;
  private me: Friend & { target: number };
  private on: RoomEvents;
  private heard = 0;
  private timer: number;
  private gone = false;
  private line = this.fresh();
  private fresh() {
    return new Line<Said>((m) => this.pipe.send(m), ['serve', 'hit', 'point', 'again', 'say'], now);
  }
  private again: number;
  private was = 0;
  /** 切到别的页面是什么时候；0 = 正看着 */
  private away = 0;
  /** 对方说到第几版 */
  private theirs = 1;
  /** 这一场已经等了对方多少秒；这一次从几秒算起 */
  private waited = 0;
  /** 刷新回来的：这一次的号。对方答了就空 */
  private back: string | null;
  private lastBack = '';
  private duel: Seat['duel'];
  private said = 0;

  constructor(code: string, host: boolean, me: Friend & { target: number }, on: RoomEvents, more: { seat?: Seat; duel?: Seat['duel'] } = {}) {
    this.code = code;
    this.host = host;
    this.id = more.seat?.id ?? newCode();
    this.back = more.seat ? newCode() : null;
    this.duel = more.duel ?? more.seat?.duel;
    this.me = me;
    this.on = on;
    this.pipe = connect(code, (m) => this.hear(m), () => this.hello(false), () => !this.other && on.failed());
    this.timer = window.setInterval(() => {
      if (!this.other) return this.host && !this.back ? undefined : this.hello(false);
      this.mark();
      // 切走了就不出声：画面停了，对方该知道在等人
      if (!this.away) this.pipe.send({ k: 'ping', t: now() });
      if (now() - this.heard > this.patience) this.lost(!navigator.onLine);
    }, 2500);
    this.again = window.setInterval(() => this.nudge(), 120);
    window.addEventListener('pagehide', this.hide);
    document.addEventListener('visibilitychange', this.look);
  }

  private get patience() {
    return Math.max(6, Math.min(PATIENCE, BUDGET - this.waited));
  }

  /** 这一场还在打：打完了再刷新，就不用回来了 */
  playing = false;
  private mark() {
    if (!this.playing) return sit(null);
    sit({ code: this.code, host: this.host, id: this.id, at: Date.now(), duel: this.duel });
  }

  /** 走开得比对方肯等的还久，回来时这一场已经没了 */
  private look = () => {
    if (document.hidden) return void (this.away = now());
    if (this.other && this.away && now() - this.away > PATIENCE) this.lost(true);
    this.away = 0;
  };

  /** 没说收到的再发一遍；对方太久没动静就说一声 */
  private nudge() {
    if (!this.other) return;
    this.line.nudge();
    const still = now() - this.heard > 4 ? Math.floor(now() - this.heard) : 0;
    if (still === this.was) return;
    if (!still) this.waited += this.was;
    this.on.quiet((this.was = still));
  }

  private hello(answer: boolean) {
    this.pipe.send({ k: 'hello', from: this.id, name: this.me.name, outfit: this.me.outfit, target: this.me.target, answer, v: VERSION, ...(this.back ? { back: this.back } : {}) });
  }

  private hear(m: Message | Ack) {
    if (this.gone || !m || typeof m !== 'object' || !finite(m)) return;
    if (m.k === 'hello') {
      if (this.other && this.other !== m.from) return this.host ? this.pipe.send({ k: 'full', to: m.from }) : undefined;
      this.theirs = Number(m.v) || 1;
      if (m.back && this.other) return this.welcome(m.back);
      // 两个人同时刷新了：谁也不知道打到哪，不接
      if (m.back || this.back) return;
      this.heard = now();
      const first = !this.other;
      this.other = String(m.from);
      if (!m.answer) this.hello(true);
      if (!this.host) this.me = { ...this.me, target: [5, 11, 21].includes(m.target) ? m.target : 11 };
      if (first) this.on.joined({ name: String(m.name ?? '').slice(0, 20), outfit: safe(m.outfit) }, this.me.target);
      return;
    }
    if (m.k === 'full') return m.to === this.id ? this.on.full() : undefined;
    if (m.k === 'state') {
      if (!this.back) return;
      this.back = null;
      this.other = String(m.from);
      this.theirs = VERSION;
      this.heard = now();
      const score = [0, 1].map((i) => Math.max(0, Math.min(30, Math.floor(Number(m.score?.[1 - i]) || 0)))) as [number, number];
      return this.on.resumed({ name: String(m.name ?? '').slice(0, 20), outfit: safe(m.outfit) }, [5, 11, 21].includes(m.target) ? m.target : 11, { score, mine: !m.mine, n: Math.max(0, Math.floor(Number(m.n) || 1)) });
    }
    if (!this.other) return;
    if (m.k === 'away') {
      // 网页关了或者在刷新：马上让这边知道在等，等的时间照算
      this.heard = Math.min(this.heard, now() - 5);
      return;
    }
    this.heard = now();
    if (m.k === 'ping') return this.away ? undefined : this.pipe.send({ k: 'pong', t: m.t });
    if (m.k === 'pong') {
      this.line.time(now() - m.t);
      return this.on.lag(this.line.lag);
    }
    if (m.k === 'bye') return this.lost();
    for (const said of this.line.hear(m)) {
      if (said.k === 'again') this.on.again();
      else if (said.k === 'say') {
        // 刷屏的不理
        if (now() - this.said > 0.8) this.on.say(Math.floor(Number(said.line) || 0));
        this.said = now();
      }
      else this.on.wire(said);
    }
  }

  /** 对方刷新完回来了：把比分告诉他，两边都从下一个发球接着打。话从头编号 */
  private welcome(back: string) {
    const now_ = this.on.back(back !== this.lastBack);
    if (!now_) return;
    this.lastBack = back;
    this.heard = now();
    this.line = this.fresh();
    this.pipe.send({ k: 'state', from: this.id, name: this.me.name, outfit: this.me.outfit, target: this.me.target, score: now_.score, mine: now_.mine, n: now_.n });
  }

  /** 不等了 */
  giveUp() {
    this.lost();
  }

  /** 说一句（第几句） */
  say(n: number) {
    if (this.other && this.theirs >= 2) this.line.send({ k: 'say', line: n });
  }
  get chatty() {
    return this.theirs >= 2;
  }

  private lost(me = false) {
    if (this.gone) return;
    this.close();
    this.on.left(me);
  }

  send(m: Said) {
    this.line.send(m);
  }

  /** 关网页和刷新分不出来：说一声“不在了”，位子留着，回来还能接着打 */
  private hide = () => {
    if (this.gone) return;
    if (!this.other || this.theirs < 2) return this.leave();
    this.mark();
    this.pipe.send({ k: 'away' });
  };

  private leave = () => {
    if (this.gone) return;
    this.pipe.send({ k: 'bye' });
    this.close();
  };

  /** 自己走：告诉对方一声 */
  quit() {
    this.leave();
  }

  private close() {
    this.gone = true;
    sit(null);
    window.clearInterval(this.timer);
    window.clearInterval(this.again);
    window.removeEventListener('pagehide', this.hide);
    document.removeEventListener('visibilitychange', this.look);
    // 等“再见”发出去
    window.setTimeout(() => this.pipe.close(), 400);
  }
}
