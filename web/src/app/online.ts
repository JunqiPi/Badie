// 和朋友联机：一个人开房间，把链接发给另一个人，对方点开就开打。
// 不用登录；消息走 Supabase Realtime 的广播，不进数据库。球怎么算见 src/game/match.ts 的 Wire

import type { Wire } from '../game/match';
import { playerOf } from '../game/roster';
import { OUTFIT, racketOf, shirtOf, shoesOf, type Outfit } from '../game/kit';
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
type Pipe = { send: (m: Message) => void; close: () => void };

export interface RoomEvents {
  /** 对方进来了。target：打到几分，听开房间的人的 */
  joined(friend: Friend, target: number): void;
  left(): void;
  /** 房间里已经有两个人了 */
  full(): void;
  failed(): void;
  again(): void;
  wire(w: Wire): void;
  lag(seconds: number): void;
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
  shoes: shoesOf(String(o?.shoes ?? '')).id,
  shirt: shirtOf(String(o?.shirt ?? '')).id,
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

  constructor(code: string, host: boolean, me: Friend & { target: number }, on: RoomEvents) {
    this.code = code;
    this.host = host;
    this.me = me;
    this.on = on;
    this.pipe = connect(code, (m) => this.hear(m), () => this.hello(false), () => !this.other && on.failed());
    this.timer = window.setInterval(() => {
      if (!this.other) return this.host ? undefined : this.hello(false);
      this.pipe.send({ k: 'ping', t: performance.now() });
      // 十五秒没声音：对方关了网页或者断网了
      if (performance.now() - this.heard > 15000) this.lost();
    }, 2500);
    window.addEventListener('pagehide', this.leave);
  }

  private hello(answer: boolean) {
    this.pipe.send({ k: 'hello', from: this.id, name: this.me.name, outfit: this.me.outfit, target: this.me.target, answer });
  }

  private hear(m: Message) {
    if (this.gone || !m || typeof m !== 'object' || !finite(m)) return;
    if (m.k === 'hello') {
      if (this.other && this.other !== m.from) return this.host ? this.pipe.send({ k: 'full', to: m.from }) : undefined;
      this.heard = performance.now();
      const first = !this.other;
      this.other = String(m.from);
      if (!m.answer) this.hello(true);
      if (first) this.on.joined({ name: String(m.name ?? '').slice(0, 20), outfit: safe(m.outfit) }, this.host ? this.me.target : [5, 11, 21].includes(m.target) ? m.target : 11);
      return;
    }
    if (m.k === 'full') return m.to === this.id ? this.on.full() : undefined;
    if (!this.other) return;
    this.heard = performance.now();
    if (m.k === 'ping') this.pipe.send({ k: 'pong', t: m.t });
    else if (m.k === 'pong') this.on.lag(Math.max(0.01, Math.min(0.5, (performance.now() - m.t) / 1000)));
    else if (m.k === 'again') this.on.again();
    else if (m.k === 'bye') this.lost();
    else this.on.wire(m);
  }

  private lost() {
    if (this.gone) return;
    this.close();
    this.on.left();
  }

  send(m: Wire | { k: 'again' }) {
    this.pipe.send(m);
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
    window.removeEventListener('pagehide', this.leave);
    // 等“再见”发出去
    window.setTimeout(() => this.pipe.close(), 400);
  }
}
