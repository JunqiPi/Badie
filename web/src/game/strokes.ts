// 击球：先看球在哪能打到（够得着、来得及、越早越高越好），再按“想打什么 + 打得怎么样”算出球飞出去的速度。
//
// 玩家只说三件事里的一件：deep（打到后场）、attack（往下压）、soft（放到网前），加一个左右。
// 具体是高远还是挑球、是杀还是平抽，由球当时的高度和位置决定，和真打球一样

import { type Body, type Side, type Spot, power, timeTo, toLocal, toWorld, wobble } from './body.ts';
import { COURT, type Flight, type Vec, at, flattest, fly, lob, netHeight, speed } from './physics.ts';

export type Intent = 'deep' | 'attack' | 'soft';

export type Stroke =
  | 'serve-low' | 'serve-high' | 'clear' | 'smash' | 'jump-smash' | 'drop' | 'drive' | 'push' | 'kill' | 'lift' | 'net' | 'block';

/** 用哪一面、什么姿势够到球 */
export type Grip = 'over' | 'round' | 'back-over' | 'fore' | 'back' | 'fore-net' | 'back-net' | 'under';

/** 每种姿势：髋要转到多少度；人站在球的哪儿（右手球员，lr = 人在球左边多少，ld = 人在球后面多少） */
export const POSE: Record<Grip, { yaw: number; lr: number; ld: number; reach: number }> = {
  over: { yaw: 72, lr: 0.36, ld: 0.32, reach: 0.4 },
  round: { yaw: 48, lr: -0.24, ld: 0.3, reach: 0.34 },
  'back-over': { yaw: -118, lr: -0.6, ld: -0.12, reach: 0.4 },
  fore: { yaw: 34, lr: 0.86, ld: 0.42, reach: 0.62 },
  back: { yaw: -42, lr: -0.8, ld: 0.44, reach: 0.62 },
  'fore-net': { yaw: 30, lr: 0.62, ld: 1.12, reach: 0.55 },
  'back-net': { yaw: -40, lr: -0.52, ld: 1.14, reach: 0.55 },
  under: { yaw: 0, lr: 0.12, ld: 0.6, reach: 0.4 },
};

export interface Contact {
  /** 从对方出手算起的时刻 */
  t: number;
  p: Vec;
  /** 来球速度 */
  incoming: number;
  grip: Grip;
  /** 人要站到哪 */
  spot: Spot;
  /** 有多勉强：0 = 早早站好，1 = 刚好够到 */
  stretch: number;
  /** 有富余时间，可以起跳 */
  spare: number;
}

export const REACH_TOP = 2.72;
const JUMP = 0.34;

export const spotFor = (hand: 1 | -1, side: Side, p: Vec, grip: Grip): Spot => {
  const s = toLocal(side, p);
  const o = POSE[grip];
  return { r: s.r - hand * o.lr, d: Math.max(0.42, s.d + o.ld) };
};

function grips(b: Body, p: Vec): Grip[] {
  const s = toLocal(b.side, p);
  const lateral = (s.r - b.r) * b.hand;
  if (p.y > 1.95) return s.r * b.hand < -0.5 ? ['round', 'back-over'] : ['over'];
  if (s.d < 2.35) return lateral >= -0.1 ? ['fore-net'] : ['back-net'];
  // 胸前这一块反手好打（真打球接追身也是反手为主）
  return lateral > 0.24 ? ['fore'] : ['back'];
}

/**
 * 在这条来球上选一个打球的时刻：来得及的里面，越早、越高越好。
 * now = 已经过了多久（从对方出手算起），delay = 还要多久才能动（反应）。
 * eager 越大越抢点（等级高的对手）；玩家自己用小一点，多留一点看球的时间
 */
export function plan(b: Body, flight: Flight, now: number, delay: number, eager = 1): Contact | null {
  let best: Contact | null = null;
  let top = -Infinity;
  const last = flight.end - 0.07;
  for (let t = Math.max(now + 0.2, (flight.crossing ?? 0) + 0.01); t <= last; t += 0.025) {
    const { p, v } = at(flight, t);
    const s = toLocal(b.side, p);
    if (s.d < 0.12 || p.y > REACH_TOP || p.y < 0.18) continue;
    if (Math.abs(s.r) > 4.4 || s.d > 8.3) continue;
    for (const grip of grips(b, p)) {
      const pose = POSE[grip];
      const spot = spotFor(b.hand, b.side, p, grip);
      const have = t - now - delay;
      // 先问“舒服地到位”要多久；不行再问“伸长了刚好够到”
      const need = timeTo(b, spot, pose.yaw, have + 0.6);
      let stretch = 0;
      let spare = have - need;
      if (need > have) {
        const least = timeTo(b, spot, pose.yaw, have, pose.reach + 0.28);
        if (least > have) continue;
        stretch = Math.min(1, Math.max(0.12, (need - have) / 0.34));
        spare = 0;
      }
      const height = Math.min(1, Math.max(0, (p.y - 0.3) / 2.3));
      const score = height * 1.7 - (t - now) * (0.55 + 0.75 * eager) - stretch * 1.15 - (grip === 'back-over' ? 0.55 : 0) - (grip === 'round' ? 0.05 : 0);
      if (score > top) {
        top = score;
        best = { t, p, incoming: speed(v), grip, spot, stretch, spare };
      }
    }
  }
  return best;
}

export interface Request {
  intent: Intent;
  /** −1 最左 … 1 最右（自己的左右） */
  aim: number;
  /** 打得多干净，0–1 */
  quality: number;
  /** 这个人能打多快的杀球（米/秒） */
  smash: number;
  /** 手有多稳：1 = 普通，越小越稳 */
  spread: number;
  /** 0–1 的随机数 */
  random: () => number;
}

export interface Shot {
  stroke: Stroke;
  intent: Intent;
  v: Vec;
  flight: Flight;
  /** 本来想打的落点（对方的坐标） */
  target: Spot;
}

const gauss = (random: () => number) => {
  const u = Math.max(1e-6, random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
};

const DEG = Math.PI / 180;

/** 在这个位置、这个高度，想打的球实际会是哪种打法 */
export function strokeFor(intent: Intent, y: number, d: number, jumped: boolean): Stroke {
  if (intent === 'attack') {
    if (d < 2.3) return y > 1.62 ? 'kill' : 'push';
    if (y >= 2.05) return jumped ? 'jump-smash' : 'smash';
    return y > 1.0 ? 'drive' : 'push';
  }
  if (intent === 'deep') return y >= 1.9 ? 'clear' : 'lift';
  if (y >= 1.9 && d > 2.3) return 'drop';
  return d < 2.9 ? 'net' : 'block';
}

/** 打得有多勉强：没打准时间、伸得太长、累了、球太快，都算 */
export const trouble = (b: Body, c: Contact, quality: number) =>
  Math.min(1.6, ((1 - quality) * 0.85 + c.stretch * 0.5 + Math.max(0, c.incoming - 22) * 0.006) * wobble(b) + (1 - b.legs) * 0.18);

/** 出手。返回的球路已经带上了误差，可能下网、可能出界 */
export function hit(b: Body, c: Contact, q: Request): Shot {
  const from = c.p;
  const me = toLocal(b.side, from);
  const far = (-b.side) as Side;
  const jumped = c.grip === 'over' && c.spare > 0.22 && q.quality > 0.72 && b.legs > 0.35;
  const stroke = strokeFor(q.intent, from.y, me.d, jumped);
  const bad = trouble(b, c, q.quality);
  // 越勉强越往里打：谁都会给自己留余地
  const margin = 0.32 + Math.min(0.5, bad * 0.55);
  const wide = COURT.halfSingles - margin;
  // aim 是自己的左右，换到对方的坐标要反过来
  const clip = (n: number) => Math.max(-1, Math.min(1, n));
  let r = -clip(q.aim) * wide;
  let d = 0;
  let cap = 60;
  let net = 0.12;
  let up: number | null = null;
  switch (stroke) {
    case 'smash':
    case 'jump-smash': {
      const lift = stroke === 'jump-smash' ? 1.1 : 1;
      cap = q.smash * lift * power(b) * (0.6 + 0.4 * q.quality) * (1 - 0.3 * c.stretch) * (c.grip === 'back-over' ? 0.62 : 1) * (0.86 + 0.14 * Math.min(1, (from.y - 2) / 0.6));
      d = me.d > 4.6 ? 5.1 : me.d > 3.4 ? 4.6 : 4.1;
      net = 0.06;
      break;
    }
    case 'kill':
      cap = Math.min(q.smash, 52);
      d = 3.7;
      net = 0.05;
      break;
    case 'drive':
      cap = Math.min(q.smash * 0.72, 40);
      d = 5.4;
      net = 0.1;
      break;
    case 'push':
      cap = Math.min(q.smash * 0.62, 34);
      d = 5.7;
      net = 0.16;
      break;
    case 'clear':
      // 有余地就打平一点，逼对方快跑；被动就打高，给自己时间
      up = 30 + 17 * Math.min(1, c.stretch + (1 - b.legs) * 0.4);
      cap = 82 * power(b) * (0.72 + 0.28 * q.quality) * (c.grip === 'back-over' ? 0.72 : 1);
      d = COURT.halfLength - 0.3 - Math.min(2.2, bad * 1.7);
      break;
    case 'lift':
      up = me.d < 2.6 ? 50 + 12 * c.stretch : 44 + 14 * c.stretch;
      cap = 70 * power(b) * (0.72 + 0.28 * q.quality);
      d = COURT.halfLength - 0.35 - Math.min(2.2, bad * 1.7);
      break;
    case 'drop':
      cap = 26;
      d = 1.75;
      net = 0.1;
      break;
    case 'net':
      d = 0.55 + bad * 0.6;
      net = 0.05;
      break;
    case 'block':
      cap = 17;
      d = 1.35 + bad * 0.6;
      net = 0.13;
      break;
    default:
      break;
  }

  // 误差：落点左右、深浅、过网高度
  const s = bad * q.spread;
  const short = stroke === 'net' || stroke === 'drop' || stroke === 'block';
  r += gauss(q.random) * (short ? 0.09 + 0.28 * s : 0.13 + 0.42 * s);
  d += gauss(q.random) * (short ? 0.06 + 0.34 * s : 0.12 + 0.46 * s);
  // 过网高度：勉强的时候本能地打高一点，但也更飘。低了下网，高了给对方机会
  net += Math.min(0.34, bad * (short ? 0.26 : 0.14));
  const over = gauss(q.random) * (0.025 + 0.13 * s);
  d = Math.max(0.2, d);
  const target = { r, d };
  const to = toWorld(far, target);

  let shot = null;
  if (up !== null) {
    // 球贴着网往下掉时，只能更陡地挑起来才过得去
    const wall = Math.hypot(to.x - from.x, to.z - from.z) * (me.d / (me.d + d));
    const steep = Math.atan2(netHeight(from.x) + 0.32 - from.y, wall) / DEG + 5;
    up = Math.min(80, Math.max(up, steep) + gauss(q.random) * 3 * s);
    shot = lob(from, to, up * DEG, cap) ?? strongest(from, to, up * DEG, cap);
  }
  else if (stroke === 'net') shot = flattest(from, to, { cap: 16, margin: net + over, lowest: 14, highest: 84 });
  else shot = flattest(from, to, { cap, margin: net + over }) ?? flattest(from, to, { cap: Math.max(cap, 30), margin: net + over });
  shot ??= lob(from, to, 60 * DEG, 60) ?? strongest(from, to, 50 * DEG, 60);

  return { stroke, intent: q.intent, v: shot.v, flight: shot.flight, target };
}

/** 力气不够打到底：用全力，能到哪算哪 */
function strongest(from: Vec, to: Vec, elevation: number, cap: number) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const h = (cap * Math.cos(elevation)) / d;
  const v = { x: dx * h, y: cap * Math.sin(elevation), z: dz * h };
  return { v, speed: cap, elevation, flight: fly(from, v) };
}

/** 发球：反手小球贴网落在前发球线后面，或者发高远球 */
export function serve(b: Body, from: Vec, high: boolean, aim: number, spread: number, random: () => number): Shot {
  const far = (-b.side) as Side;
  // 发到斜对角的发球区：自己站右边，就发到对方的右边
  const box = Math.sign(b.r) || 1;
  const near = 0.35;
  const out = COURT.halfSingles - 0.4;
  const r = box * (near + (out - near) * (0.5 + 0.5 * Math.max(-1, Math.min(1, -aim * box)))) + gauss(random) * 0.1 * spread;
  const d = (high ? 6.2 : 2.2) + gauss(random) * (high ? 0.16 : 0.06) * spread;
  const target = { r, d };
  const to = toWorld(far, target);
  const shot = high ? lob(from, to, 56 * DEG, 80) : flattest(from, to, { cap: 14, margin: 0.05 + Math.abs(gauss(random)) * 0.05 * spread });
  const used = shot ?? strongest(from, to, 45 * DEG, 30);
  return { stroke: high ? 'serve-high' : 'serve-low', intent: high ? 'deep' : 'soft', v: used.v, flight: used.flight, target };
}
