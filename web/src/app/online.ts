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
  | { k: 'hello'; from: string; name: string; outfit: Outfit; target: number; answer: boolean }
  | { k: 'full'; to: string }
  | { k: 'again' }
  | { k: 'bye' }
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number }
  | Wire;
type Said = { k: 'again' } | Wire;
type Pipe = { send: (m: Message | Sent<Said> | Ack) => void; close: () => void };
/** 多久没声音算走了 */
const PATIENCE = 15;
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
  /** 几秒没听到对方的动静了；0 = 正常 */
  quiet(seconds: number): void;
}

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
  private id = newCode();
  private other: string | null = null;
  private me: Friend & { target: number };
  private on: RoomEvents;
  private heard = 0;
  private timer: number;
  private gone = false;
  private line = new Line<Said>((m) => this.pipe.send(m), ['serve', 'hit', 'point', 'again'], now);
  private again: number;
  private was = 0;
  /** 切到别的页面是什么时候；0 = 正看着 */
  private away = 0;

  constructor(code: string, host: boolean, me: Friend & { target: number }, on: RoomEvents) {
    this.code = code;
    this.host = host;
    this.me = me;
    this.on = on;
    this.pipe = connect(code, (m) => this.hear(m), () => this.hello(false), () => !this.other && on.failed());
    this.timer = window.setInterval(() => {
      if (!this.other) return this.host ? undefined : this.hello(false);
      // 切走了就不出声：画面停了，对方该知道在等人
      if (!this.away) this.pipe.send({ k: 'ping', t: now() });
      if (now() - this.heard > PATIENCE) this.lost(!navigator.onLine);
    }, 2500);
    this.again = window.setInterval(() => this.nudge(), 120);
    window.addEventListener('pagehide', this.leave);
    document.addEventListener('visibilitychange', this.look);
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
    if (still !== this.was) this.on.quiet((this.was = still));
  }

  private hello(answer: boolean) {
    this.pipe.send({ k: 'hello', from: this.id, name: this.me.name, outfit: this.me.outfit, target: this.me.target, answer });
  }

  private hear(m: Message | Ack) {
    if (this.gone || !m || typeof m !== 'object' || !finite(m)) return;
    if (m.k === 'hello') {
      if (this.other && this.other !== m.from) return this.host ? this.pipe.send({ k: 'full', to: m.from }) : undefined;
      this.heard = now();
      const first = !this.other;
      this.other = String(m.from);
      if (!m.answer) this.hello(true);
      if (first) this.on.joined({ name: String(m.name ?? '').slice(0, 20), outfit: safe(m.outfit) }, this.host ? this.me.target : [5, 11, 21].includes(m.target) ? m.target : 11);
      return;
    }
    if (m.k === 'full') return m.to === this.id ? this.on.full() : undefined;
    if (!this.other) return;
    this.heard = now();
    if (m.k === 'ping') return this.away ? undefined : this.pipe.send({ k: 'pong', t: m.t });
    if (m.k === 'pong') {
      this.line.trip = Math.max(0.01, Math.min(2, now() - m.t));
      return this.on.lag(Math.min(0.5, this.line.trip));
    }
    if (m.k === 'bye') return this.lost();
    for (const said of this.line.hear(m)) {
      if (said.k === 'again') this.on.again();
      else this.on.wire(said);
    }
  }

  private lost(me = false) {
    if (this.gone) return;
    this.close();
    this.on.left(me);
  }

  send(m: Said) {
    this.line.send(m);
  }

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
    window.clearInterval(this.timer);
    window.clearInterval(this.again);
    window.removeEventListener('pagehide', this.leave);
    document.removeEventListener('visibilitychange', this.look);
    // 等“再见”发出去
    window.setTimeout(() => this.pipe.close(), 400);
  }
}
