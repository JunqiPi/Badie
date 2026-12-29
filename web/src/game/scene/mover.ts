// 让球员动起来：不编动作，只从真实比赛里取。
//
// 动作库（moves.bin，scripts/game/moves.py 做的）里是一整段一整段的单打比赛动作。每一拍这样接：
//   对手出手 → 按“球在哪、多高、要跑多远、有多少时间”挑最像的一拍，从那一拍的对手出手处接上
//   → 跑过去、击球 → 同一段里继续收拍、回位 → 对手再出手，再挑下一拍。
// 真人那一拍和现在这一拍总有差别，这样补：
//   时间：挥拍前后保持原速，只伸缩跑动的部分；位置：落点差在跑动里一点点分摊；
//   脚：踩在地上的脚钉死不动，差出来的都在迈步时走掉，腿用两段反解；
//   接缝：换片段时，新旧姿势的差在四分之一秒里平滑消掉（inertialization）；
//   击球：手臂再微调一下，拍面正好在球上。

import * as THREE from 'three';
import { SIZE } from '../style.ts';
import { base } from '../body.ts';
import type { Fighter, Match } from '../match.ts';
import { type Vec, at as flightAt } from '../physics.ts';
import type { Grip, Stroke } from '../strokes.ts';
import { type Athlete, B, MOVING, unzip } from './athlete.ts';
import type { Mood } from './face.ts';

interface Move {
  /** 第几段比赛 */
  s: number;
  g: string;
  k: string;
  /** 对手出手、自己击球、对手再出手（−1 = 没有了）、这段能用到哪 */
  t: [number, number, number, number];
  at: [number, number, number];
  h: number;
  go: [number, number];
  back: [number, number];
  pos: [number, number];
  jump: number;
  /** 启动步：对手出手前后、对手再出手前，两脚离地多久（秒） */
  hop?: [number, number];
  /** 发球：拿球的手离击球点多远（米） */
  hand?: number;
}

/** 没有球打的时候的真人动作：wait 等对方发球，serve 自己准备发球，after 一分结束后走开 */
interface Rest {
  s: number;
  k: 'wait' | 'serve' | 'after';
  t: [number, number];
  /** 走了多远；开头和结尾面朝哪边（弧度，0 = 对着网） */
  go: [number, number];
  yaw: [number, number];
}

interface Stream {
  id: string;
  n: number;
  t0: number;
  plants: [number, number][][];
  times: Uint16Array;
  hips: Int16Array;
  q: Uint32Array;
}

export interface MoveLibrary {
  racket: THREE.Quaternion;
  reach: number;
  streams: Stream[];
  moves: Move[];
  rests: Rest[];
}

/** 出场每个人至少几秒 */
const PARADE = 1.5;
const HZ = 240;
const N = MOVING.length;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

/** 庆祝、落寞：一圈接得上的真人动作。long 是一圈几秒，beats 是一圈几拍 */
export interface Dance {
  id: string;
  s: number;
  long: number;
  beats: number;
  lose: boolean;
}
export interface CheerLibrary {
  streams: Stream[];
  dances: Dance[];
}

async function open(url: string) {
  const buffer = await unzip(url);
  const length = new DataView(buffer).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)));
  const start = 8 + length;
  const streams: Stream[] = head.streams.map((s: { id: string; n: number; at: number; t0: number; plants: [number, number][][] }) => {
    const pad = (s.n * 2 + 3) & ~3;
    const p = start + s.at;
    return { id: s.id, n: s.n, t0: s.t0, plants: s.plants, times: new Uint16Array(buffer, p, s.n), hips: new Int16Array(buffer, p + pad, s.n * 4), q: new Uint32Array(buffer, p + pad + s.n * 8, s.n * N) };
  });
  return { head, streams };
}

export async function loadCheers(url: string): Promise<CheerLibrary> {
  const { head, streams } = await open(url);
  return { streams, dances: head.dances };
}

export async function loadMoves(url: string): Promise<MoveLibrary> {
  const { head, streams } = await open(url);
  for (const m of head.strokes as Move[]) m.hop = [air(streams[m.s], m.t[0] - 0.1, m.t[0] + 0.25), m.t[2] > 0 ? air(streams[m.s], m.t[2] - HOP, m.t[2] + 0.05) : 0];
  return { racket: Q().fromArray(head.racket.q), reach: head.racket.reach, streams, moves: head.strokes, rests: head.rests };
}

/** 这段时间里两只脚都离地多久 */
function air(s: Stream, a: number, b: number) {
  let n = 0;
  for (let t = a; t < b; t += 0.01) if (!s.plants.some((side) => side.some((p) => t >= p[0] && t <= p[1]))) n++;
  return n / 100;
}

const pick3 = [[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]];
const a4 = [0, 0, 0, 0];
function unpack(u: number, out: THREE.Quaternion) {
  const k = u >>> 30;
  const p = pick3[k];
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const v = (((u >>> (20 - i * 10)) & 1023) / 1023 - 0.5) * 2 * Math.SQRT1_2;
    a4[p[i]] = v;
    sum += v * v;
  }
  a4[k] = Math.sqrt(Math.max(0, 1 - sum));
  return out.set(a4[0], a4[1], a4[2], a4[3]);
}

export class Pose {
  q = MOVING.map(Q);
  hips = V();
}

const qa = Q();
const qb = Q();
const va = V();
const vb = V();
const vc = V();
const vd = V();

export function sample(s: Stream, t: number, out: Pose) {
  const k = clamp((t - s.t0) * HZ, 0, s.times[s.n - 1]);
  let lo = 0;
  let hi = s.n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (s.times[m] <= k) lo = m;
    else hi = m;
  }
  const u = clamp((k - s.times[lo]) / Math.max(1, s.times[hi] - s.times[lo]));
  for (let i = 0; i < N; i++) out.q[i].copy(unpack(s.q[i * s.n + lo], qa)).slerp(unpack(s.q[i * s.n + hi], qb), u);
  const h = s.hips;
  out.hips.set(h[lo] + (h[hi] - h[lo]) * u, h[s.n + lo] + (h[s.n + hi] - h[s.n + lo]) * u, h[2 * s.n + lo] + (h[2 * s.n + hi] - h[2 * s.n + lo]) * u).multiplyScalar(1 / 2000);
}

/** 把一段等待、走动当成“已经打完的一拍”来放 */
const asMove = (r: Rest): Move => ({ s: r.s, g: 'rest', k: r.k, t: [r.t[0], r.t[0], -1, r.t[1]], at: [0, 0, 0], h: 0, go: [0, 0], back: r.go, pos: [0, 0], jump: 0 });

/** 能拿来回位的一小段真人脚步：从这一刻的姿势起，接着放到 end */
interface Cue {
  m: Move;
  t: number;
  end: number;
  /** 结尾带着启动步 */
  hop: boolean;
  /** 往后退、转身的脚步：只在去接球的时候用 */
  away: boolean;
  /** 到 end 走了多远（x、z） */
  go: [number, number];
  /** 这一段里身子几乎没动的时间占几成 */
  still: number;
  /** 姿势：骨盆高、朝向、速度，两只脚踝和握拍手离骨盆多远 */
  f: Float32Array;
}
const asHome = (c: Cue): Move => ({ s: c.m.s, g: 'home', k: c.m.k, t: [c.t, c.t, c.hop ? c.m.t[2] : -1, c.hop ? c.m.t[3] : c.end], at: [0, 0, 0], h: 0, go: [0, 0], back: c.go, pos: [0, 0], jump: 0 });

const yawOf = (q: THREE.Quaternion) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
const cueBook = new WeakMap<MoveLibrary, Cue[]>();
/** 把每一段比赛里“打完到下次起跳”和“往网前跑”的脚步，按 0.05 秒切成起点。整个动作库只算一次 */
function cuesOf(lib: MoveLibrary, a: Athlete): Cue[] {
  const known = cueBook.get(lib);
  if (known) return known;
  const out: Cue[] = [];
  const pose = new Pose();
  const add = (m: Move, from: number, end: number, hop: boolean, away = false) => {
    const s = lib.streams[m.s];
    sample(s, end, pose);
    const [ex, ez] = [pose.hips.x, pose.hips.z];
    // 从后往前数：到这一段结尾，有几成时间慢过每秒 0.45 米
    const slow: number[] = [];
    for (let t = from; t < end - 0.02; t += 0.05) {
      sample(s, t + 0.05, pose);
      const [x, z] = [pose.hips.x, pose.hips.z];
      sample(s, t, pose);
      slow.push(Math.hypot(x - pose.hips.x, z - pose.hips.z) < 0.0225 ? 1 : 0);
    }
    let k0 = 0;
    for (let t = from; t < end - 0.16; t += 0.05, k0++) {
      sample(s, t + 0.02, pose);
      const [x1, z1] = [pose.hips.x, pose.hips.z];
      sample(s, t - 0.02, pose);
      const [x0, z0] = [pose.hips.x, pose.hips.z];
      sample(s, t, pose);
      pose.q.forEach((q, i) => a.rot[i].copy(q));
      a.pos[0].copy(pose.hips);
      // 起点表两个人共用，一律按标准身材算
      a.chain(a.base);
      const f = new Float32Array(13);
      f.set([pose.hips.y, yawOf(pose.q[0]), (x1 - x0) / 0.04, (z1 - z0) / 0.04]);
      [B.RightFoot, B.LeftFoot, B.RightHand].forEach((b, k) => f.set([a.pos[b].x - a.pos[0].x, a.pos[b].y, a.pos[b].z - a.pos[0].z], 4 + k * 3));
      out.push({ m, t, end, hop, away, still: slow.slice(k0).reduce((n, x) => n + x, 0) / Math.max(1, slow.length - k0), go: [ex - pose.hips.x, ez - pose.hips.z], f });
    }
  };
  for (const m of lib.moves) {
    if (m.k === 'dive' || m.g === 'serve') continue;
    if (m.t[2] > 0) add(m, m.t[1] + 0.16, m.t[2] - HOP, true);
    // 从后场跑回来，和往网前跑是同一种步子：借上网的前半段，拍子还没伸出去
    if (m.h < 1.5) add(m, m.t[0] + 0.1, m.t[1] - 0.3, false);
    else for (const end of [0.75, 0.55]) add(m, m.t[0] + 0.05, m.t[1] - end, false, true);
  }
  cueBook.set(lib, out);
  return out;
}

/** 正在演的一拍 */
class Play {
  move: Move;
  stream: Stream;
  /** 片段里的时刻 */
  tau: number;
  rate = 1;
  from: number;
  /** 片段的场地位置 → 现在的场地位置：开始、击球、回位三处的差 */
  d0 = V();
  d1 = V();
  d2 = V();
  target = V();
  sweet = V();
  hit = false;
  /** 片段里走了多少路，用来分摊误差：走得快的时候多分 */
  private way: number[] = [];
  private back: number[] = [];
  /** 玩家自己的动作 */
  private own: boolean;
  /** 打完多久落地：跳起来多出来的那截高度，落地前要还完，不然腿够不着地 */
  land = 0.3;

  constructor(lib: MoveLibrary, move: Move, tau: number) {
    this.move = move;
    this.stream = lib.streams[move.s];
    this.tau = this.from = tau;
    const [, tc, t1, end] = move.t;
    this.way = this.travel(tau, tc);
    this.back = this.travel(tc, t1 > 0 ? t1 : end);
    this.own = who(this.stream.id) === 3;
    const { plants } = this.stream;
    if (this.own && !plants.some((side) => side.some((p) => p[0] <= tc && tc <= p[1]))) this.land = clamp(Math.min(...plants.flat().map((p) => (p[0] > tc ? p[0] - tc : 9))), 0.08, 0.3);
  }
  get until() {
    return this.move.t[2] > 0 ? this.move.t[2] : this.move.t[3];
  }
  private travel(a: number, b: number) {
    const s = this.stream;
    const out = [0];
    const n = 24;
    const hip = (t: number) => {
      const k = clamp((t - s.t0) * HZ, 0, s.times[s.n - 1]);
      let i = 1;
      while (i < s.n - 1 && s.times[i] < k) i++;
      const u = (k - s.times[i - 1]) / Math.max(1, s.times[i] - s.times[i - 1]);
      return [(s.hips[i - 1] + (s.hips[i] - s.hips[i - 1]) * u) / 2000, (s.hips[2 * s.n + i - 1] + (s.hips[2 * s.n + i] - s.hips[2 * s.n + i - 1]) * u) / 2000];
    };
    let p = hip(a);
    for (let i = 1; i <= n; i++) {
      const q = hip(a + ((b - a) * i) / n);
      // 刚起动和停下来那一点少分
      out.push(out[i - 1] + (Math.hypot(q[0] - p[0], q[1] - p[1]) + 0.012) * Math.sin((Math.PI * (i - 0.5)) / n) ** 0.5);
      p = q;
    }
    return out.map((x) => x / out[n]);
  }
  private along(list: number[], u: number) {
    const x = clamp(u) * (list.length - 1);
    const i = Math.min(list.length - 2, Math.floor(x));
    return list[i] + (list[i + 1] - list[i]) * (x - i);
  }
  /** 这一刻，片段要整体挪多少 */
  shift(t: number, out: THREE.Vector3) {
    const tc = this.move.t[1];
    if (t <= tc) {
      const u = clamp((t - this.from) / Math.max(0.01, tc - this.from));
      // 鱼跃：匀着过去。全挤在脚离地的那一小截里，人就像闪过去的
      return out.lerpVectors(this.d0, this.d1, this.move.k === 'dive' ? 0.2 * this.along(this.way, u) + 0.8 * u : this.along(this.way, u));
    }
    return out.lerpVectors(this.d1, this.d2, this.along(this.back, (t - tc) / Math.max(0.01, this.until - tc)));
  }
  /** 打完到这一段结束，一只脚平均有多久离着地：多挪的路只能在这时候走 */
  get free() {
    const [tc, end] = [this.move.t[1], this.until];
    if (!this.own) return end - tc;
    const held = this.stream.plants.flat().reduce((sum, p) => sum + Math.max(0, Math.min(p[1], end) - Math.max(p[0], tc)), 0);
    return end - tc - held / 2;
  }
  /** 这次踩地按哪一刻的差值算。击球前就踩住的，击球后（回位的落点这时才定）也不许变，不然脚会一帧跳开 */
  private mid(p: [number, number]) {
    const at = (Math.max(p[0], this.from) + p[1]) / 2;
    const tc = this.move.t[1];
    if (!this.own) return at;
    if (p[0] <= tc) return Math.min(at, tc);
    // 跳完落地：脚落在身子底下，不去够身子还没到的地方
    return p[0] < tc + this.land + 0.02 ? p[0] + (at - p[0]) * 0.4 : at;
  }
  /** 踩着地的脚：整段踩地用同一个差值；迈步时从上一个踩点的差值过渡到下一个 */
  step(side: 0 | 1, t: number, out: THREE.Vector3): boolean {
    const list = this.stream.plants[side];
    let before: [number, number] | null = null;
    for (const p of list) {
      if (p[1] < this.from) continue;
      if (t < p[0]) {
        const b = this.shift(this.mid(p), out);
        const a = before ? this.shift(this.mid(before), vd) : this.shift(this.from, vd);
        const t0 = before ? before[1] : this.from;
        const u = clamp((t - t0) / Math.max(0.01, p[0] - t0));
        b.lerp(a, 1 - smooth(u));
        // 腾空时脚跟着身子走，落地前再对准踩点
        b.lerp(this.shift(t, vd), Math.sin(Math.PI * u) ** 2 * clamp((p[0] - t0) / 0.3));
        return false;
      }
      if (t <= p[1]) {
        this.shift(this.mid(p), out);
        return true;
      }
      before = p;
    }
    this.shift(t, out);
    if (before) out.lerp(this.shift(this.mid(before), vd), 1 - smooth((t - before[1]) / 0.3));
    return false;
  }
}

/** 接缝：旧姿势和新姿势的差，带着原来的速度，在 T 秒里平滑归零 */
class Seam {
  private axis = V(1, 0, 0);
  private x0 = 0;
  private v0 = 0;
  private T = 0.01;
  set(offset: THREE.Quaternion, before: THREE.Quaternion, dt: number, T: number) {
    if (offset.w < 0) offset.set(-offset.x, -offset.y, -offset.z, -offset.w);
    const s = Math.hypot(offset.x, offset.y, offset.z);
    this.x0 = 2 * Math.atan2(s, offset.w);
    if (s > 1e-6) this.axis.set(offset.x / s, offset.y / s, offset.z / s);
    // 上一帧的差在同一根轴上转了多少 → 速度
    const w = before.w < 0 ? -1 : 1;
    const back = 2 * Math.atan2((before.x * this.axis.x + before.y * this.axis.y + before.z * this.axis.z) * w, before.w * w);
    this.v0 = dt > 0 ? clamp((this.x0 - back) / dt, -14, 14) : 0;
    this.T = this.v0 < 0 ? Math.min(T, (-5 * this.x0) / this.v0) : T;
    if (!(this.T > 0.02)) this.T = 0.02;
  }
  clear() {
    this.x0 = this.v0 = 0;
  }
  at(t: number, out: THREE.Quaternion) {
    return out.setFromAxisAngle(this.axis, quintic(this.x0, this.v0, this.T, t));
  }
}

function quintic(x0: number, v0: number, T: number, t: number) {
  if (t >= T) return 0;
  const a0 = Math.max(0, (-8 * v0 * T - 20 * x0) / (T * T)) * (x0 < 0 ? 0 : 1);
  const T2 = T * T;
  const T3 = T2 * T;
  const A = -(a0 * T2 + 6 * v0 * T + 12 * x0) / (2 * T3 * T2);
  const B2 = (3 * a0 * T2 + 16 * v0 * T + 30 * x0) / (2 * T2 * T2);
  const C = -(3 * a0 * T2 + 12 * v0 * T + 20 * x0) / (2 * T3);
  return ((((A * t + B2) * t + C) * t + a0 / 2) * t + v0) * t + x0;
}

/** 缩小了的人腿短，常常伸到头：最后这一截慢慢停 */
const SOFT = SIZE === 1 ? 0 : 0.03;
/** 两段反解：让末端到 goal，弯的方向照原来的。返回够不够得着 */
function reach(a: Athlete, i0: number, i1: number, i2: number, goal: THREE.Vector3, prefer?: THREE.Vector3) {
  const p0 = a.pos[i0];
  const p1 = a.pos[i1];
  const p2 = a.pos[i2];
  const l1 = p0.distanceTo(p1);
  const l2 = p1.distanceTo(p2);
  const line = va.copy(goal).sub(p0);
  const full = line.length();
  const d = clamp(full, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.9985);
  line.divideScalar(full || 1);
  // 膝盖、手肘朝哪边：取原来的弯向，去掉沿线的分量
  const was = vb.copy(p2).sub(p0).normalize();
  const bend = vc.copy(p1).sub(p0);
  // 快伸直时弯向不稳：掺一点固定的方向（膝盖朝脚尖），不会左右跳
  if (prefer) bend.addScaledVector(prefer, 0.05);
  bend.addScaledVector(was, -bend.dot(was));
  qa.setFromUnitVectors(was, line);
  bend.applyQuaternion(qa).normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const mid = vd.copy(p0).addScaledVector(line, x).addScaledVector(bend, h);
  qa.setFromUnitVectors(vb.copy(p1).sub(p0).normalize(), vc.copy(mid).sub(p0).normalize());
  a.rot[i0].premultiply(qa);
  const end = vb.copy(p0).addScaledVector(line, d);
  qb.setFromUnitVectors(vc.copy(p2).sub(p1).normalize(), end.clone().sub(mid).normalize());
  a.rot[i1].premultiply(qb);
  p1.copy(mid);
  p2.copy(end);
  return full <= (l1 + l2) * 0.9985;
}

export interface Step {
  weight: number;
  at: Vec;
  side: number;
  brake: number;
}

const WANT: Record<Grip, Record<string, number>> = {
  over: { over: 0 },
  round: { over: 0.1, 'back-over': 1.6 },
  'back-over': { 'back-over': 0, over: 2.6 },
  fore: { fore: 0, 'fore-net': 0.35 },
  back: { back: 0, 'back-net': 0.35 },
  'fore-net': { 'fore-net': 0, fore: 0.5 },
  'back-net': { 'back-net': 0, back: 0.5 },
  under: { back: 0.1, 'back-net': 0.1, fore: 0.3, 'fore-net': 0.3 },
};
/** 胸口到头顶之间的球：自己的头顶拍、反手高点拍也算得上（只给 3 号用） */
const HIGH: Record<string, string> = { over: 'fore', 'back-over': 'back' };
/** 片段是哪位真实球员的：0 控制型，1 高个子重炮，2 弹跳型重炮 */
const who = (id: string) => (id[0] === 'U' ? 3 : id.endsWith('S') ? 0 : parseInt(id) < 30 ? 1 : 2);
/** 鱼跃：扑出去、倒地、再爬起来，都是真人的 */
const DIVE = { fore: { 'dive-fore': 0, fore: 3.4 }, back: { 'dive-back': 0, back: 3.4 } };
/** 扑出去人在空中，比跑着能多过去一截 */
const FLY = 1.4;

/** 拍子上的点：离握拍点多远、偏左右多少 */
const PROBES: [number, number][] = [[0.14, 0], [0.24, 0], [0.34, 0], [0.42, 0.075], [0.42, -0.075], [0.5, 0.09], [0.5, -0.09], [0.6, 0]];
/** 身体的胶囊：从哪个关节到哪个关节、半径、延长多少、胖瘦看 thick 的第几个 */
const BODY: [number, number, number, number, number?][] = [
  [B.RightLeg, B.RightShin, 0.092, 1, 3], [B.LeftLeg, B.LeftShin, 0.092, 1, 3], [B.RightShin, B.RightFoot, 0.062, 1, 4], [B.LeftShin, B.LeftFoot, 0.062, 1, 4],
  [B.Hips, B.Chest, 0.15, 1, 1], [B.Chest, B.Neck1, 0.12, 1], [B.Neck2, B.Head, 0.115, 2.2],
];

/** 换片段用多久消掉差异 */
const BLEND = 0.26;
/** 启动步：真人在对手击球前这么久开始起跳，击球那一刻正好在空中，落地就蹬出去 */
const HOP = 0.3;
/** 回位时挑脚下一直在动的：几乎不动的片段加多少价 */
const STILL = 0.9;
/** 跑动最慢放到几成速度：再慢就像在水里走 */
const SLOW = 0.82;
/** 玩家还没挥：停在击球前这么久的姿势（拍子已经架满） */
const LOADED = 0.115;
/** 身子最快多快（米/秒）：真人比赛里百分之九十九的时候不到 4.4。超出来的先欠着，下一帧再补 */
const FAST = 4.8 / SIZE;
/** 上身探出去最快多快（米/秒） */
const LEAN = 5 / SIZE;
/** 发球：碰到球前这么久，手才松开 */
const LET_GO = 0.09;

export class Mover {
  figure: Athlete;
  steps: Step[] = [];
  /** 启动步刚落地：两脚中间的位置（场地坐标）。舞台拿去画一下就清掉 */
  landed: Vec | null = null;
  private aloft = 0;
  /** 眼睛的位置（场地坐标） */
  eye = V();
  near = false;
  /** 挑动作时偏向哪一位真实球员；null = 都行 */
  style: 0 | 1 | 2 | 3 | null = null;

  /** 这段动作不是自己的，要多花多少：先用自己的，不够再借。3 号（玩家那个人）的动作不借给别人 */
  private strange(stream: number, cost: number) {
    const by = who(this.lib.streams[stream].id);
    if (by === 3) return this.style === 3 ? 0 : 99;
    return this.style === null || by === this.style ? 0 : cost;
  }
  private lib: MoveLibrary;
  private play: Play | null = null;
  private pose = new Pose();
  private seams = MOVING.map(() => new Seam());
  private seamAt = 9;
  /** 这次换片段混合多久：等待、走路的混合长，脚要等混完才算落地 */
  private mix = 0;
  /** 上两帧真正显示的姿势（反解之前），接缝要用 */
  private shown = [new Pose(), new Pose()];
  private lastDt = 1 / 60;
  private drop = { x: 0, t: 9 };
  /** 身子为了够球多移的那一截：换片段时接住，慢慢还回去 */
  private lent = V();
  private slip = V();
  /** 换片段那一刻，身子原来的速度比新片段快多少：慢慢消掉，身子不顿 */
  private surge = V();
  private cues: Cue[];
  /** 这一段已经挑过往哪回了 */
  private routed: Play | null = null;
  /** 上身探出去多少 */
  private tilt = V();
  /** 身子还欠着多少没跟上，和上一帧真正在哪 */
  private behind = V();
  private was = V();
  private feet = [0, 1].map(() => ({ at: V(), from: V(), t: 9, T: 0.24, down: true, lift: 0 }));
  private ankle = [V(), V()];
  private recent: Move[] = [];
  private seen = -1;
  /** 上次站好的是哪一分的位置（每一分规则层都会给一个新的） */
  private stood: Fighter['home'] | null = null;
  private idle = 0;
  private swayed = 0;
  /** 刚走过的那几段，不连着重复 */
  private walked: Rest[] = [];
  /** 发球前球拿在手里：手指捏着的地方（场地坐标）；null = 手里没球 */
  held: Vec | null = null;
  /** 1 = 捏着羽毛尖；0 = 已经到拍面上了 */
  pinch = 1;
  private side: 1 | -1 = 1;
  private hand: 1 | -1 = 1;
  private size = 1;
  private bump = V();
  private mood: Mood = 'calm';
  private moodUntil = 0;
  /** 捏脸时换了一样：冲你乐一下 */
  grin(clock: number) {
    this.mood = 'happy';
    this.moodUntil = clock + 0.7;
  }
  private blink = 2;
  private clock = 0;
  private lowered = 0;
  private sag = 0;
  private fresh = true;
  /** 骨盆在场地上的位置：镜头跟着它 */
  at = V();
  /** 测试用：拍面离球多远（米） */
  miss: number | null = null;
  /** 碰球那一刻拍面偏了多少（场地坐标）：画面上的球从拍面出发，再并回真正的球路 */
  stray: Vec = { x: 0, y: 0, z: 0 };

  constructor(figure: Athlete, lib: MoveLibrary) {
    this.figure = figure;
    this.lib = lib;
    this.cues = cuesOf(lib, figure);
  }

  reset() {
    this.play = null;
    this.parading = 0;
    if (this.dancing) {
      this.figure.root.scale.setScalar(this.size);
      this.dancing = false;
    }
    this.recent = [];
    this.fresh = true;
    this.steps.length = 0;
    this.mood = 'calm';
    this.moodUntil = 0;
  }

  /** 出场：真人朝网走过来的那几段，走完正好停在自己的位置上。pick 换着用，两个人走得不一样。返回走几秒 */
  parade(f: Fighter, pick: number) {
    this.reset();
    const walks = this.lib.rests.filter((r) => r.k === 'after' && this.strange(r.s, 0) < 1 && r.go[1] > 0.9 && r.t[1] - r.t[0] > 1.5 && r.yaw.every((y) => Math.abs(y) < 0.55));
    const r = walks[pick % walks.length];
    // 有的一开头还在从弓步里站起来：从站直了的那一刻开始放
    const from = this.lib.streams[r.s];
    sample(from, r.t[1], this.pose);
    const up = this.pose.hips.y * 0.965;
    let t = r.t[0];
    for (; t < r.t[1] - 1; t += 1 / 60) if (sample(from, t, this.pose), this.pose.hips.y > up) break;
    const play = new Play(this.lib, asMove(r), t);
    play.hit = true;
    this.side = f.side;
    this.hand = f.body.hand;
    this.size = Math.abs(this.figure.root.scale.y);
    sample(play.stream, r.t[1], this.pose);
    play.d0.subVectors(this.spot(f.home.r, f.home.d, V()), this.pose.hips).setY(0);
    play.d1.copy(play.d0);
    play.d2.copy(play.d0);
    this.cut(play);
    this.fresh = false;
    // 走得短的放慢一点：来得及看清是谁
    const long = Math.max(PARADE, r.t[1] - t);
    this.parading = (r.t[1] - t) / long;
    return long;
  }
  /** 正在出场：放多快；0 = 没在出场 */
  private parading = 0;

  /**
   * 庆祝、落寞：姿势和脚步都照片段，站在 at（场地坐标）、面朝 yaw（弧度，0 = 朝 +z）。
   * beat 是从开始到现在几拍；bob 是跟着拍子一伸一缩多少，动画片里的那种弹
   */
  cheer(lib: CheerLibrary, d: Dance, beat: number, at: { x: number; z: number; yaw: number }, hand: 1 | -1, bob = 0) {
    const a = this.figure;
    const { root } = a;
    this.dancing = true;
    this.size = (a.look.height / 1.775) * SIZE;
    const { size, pose } = this;
    // 拍点上压低、变宽，拍子中间弹高
    const up = 1 - bob * Math.cos(2 * Math.PI * beat);
    root.scale.set((size * hand) / Math.sqrt(up), size * up, size / Math.sqrt(up));
    root.rotation.y = at.yaw;
    root.position.set(at.x, 0, at.z);
    const turns = beat / d.beats;
    sample(lib.streams[d.s], (turns - Math.floor(turns)) * d.long, pose);
    pose.q.forEach((q, i) => a.rot[i].copy(q));
    a.pos[0].copy(pose.hips);
    a.fit();
    this.stand(0, a.trod[0]);
    this.stand(1, a.trod[1]);
    a.racket.quaternion.copy(a.rot[B.RightHand]).multiply(this.lib.racket);
    a.apply();
    const [s, c] = [Math.sin(at.yaw), Math.cos(at.yaw)];
    const [x, z] = [pose.hips.x * hand * size, pose.hips.z * size];
    this.at.set(at.x + x * c + z * s, pose.hips.y * size, at.z - x * s + z * c);
  }
  private dancing = false;
  /** 手臂短的人击球时身子往前送了几成 */
  private reach = 0;

  // ———— 场地坐标 ↔ 人自己的坐标（x = 自己的左、z 朝网、网在 0；左手的人镜像）

  private local(p: Vec, out: THREE.Vector3) {
    return out.set((-this.side * this.hand * p.x) / this.size, p.y / this.size, (-this.side * p.z) / this.size);
  }
  private spot(r: number, d: number, out: THREE.Vector3) {
    return out.set((-r * this.hand) / this.size, 0, -d / this.size);
  }

  // ———— 挑片段

  private choose(goal: THREE.Vector3, want: Record<string, number>, have: number, here: THREE.Vector3, after: number, hard: boolean, most: number, leap: boolean) {
    let best: Move | null = null;
    let low = Infinity;
    for (const m of this.lib.moves) {
      const own = this.style === 3 && who(this.lib.streams[m.s].id) === 3;
      // 自己有一拍是往右前方跑、反手挑起来的：右边网前的低球也给它
      const right = m.g === 'back-net' && m.go[0] + m.at[0] < -0.3 && goal.y < 1 ? want['fore-net'] : undefined;
      const kind = want[m.g] ?? (!own ? undefined : goal.y > 1.7 && m.h - goal.y < 0.45 ? want[HIGH[m.g]] : right);
      if (kind === undefined) continue;
      const need = m.t[1] - m.t[0];
      const gx = goal.x - m.at[0] - here.x;
      const gz = goal.z - m.at[2] - here.z;
      const tall = goal.y - m.h;
      // 够高了往下补容易，不够高往上补难。自己站着打的那几拍量过：高二十厘米以内拍面都够得到球，再高就差得远
      let cost = kind + Math.abs(tall) * 2.4 + (m.jump > 0.05 ? Math.max(0, tall - 0.1) * 2 : own ? Math.max(0, tall - 0.2) * 10 : Math.max(0, tall - 0.1) * 6) + Math.max(0, tall - 0.55) * 8 + Math.hypot(gx - m.go[0], gz - m.go[1]) * 1.05;
      // 挪到头也够不着的，不挑
      const miss = Math.hypot(gx - m.go[0], gz - m.go[1]);
      cost += Math.max(0, miss - most * (m.k === 'dive' ? FLY : 1)) * 5;
      cost += Math.abs(Math.log(need / Math.max(0.25, have))) * 0.9;
      // 片段短、要多挪的又远，就会像被拖着走：超过每秒一米就很贵
      cost += Math.max(0, miss / Math.max(0.15, Math.min(have, need / SLOW)) - 1) * 0.9;
      cost += Math.abs(m.pos[1] + m.go[1] + m.at[2] - goal.z) * 0.08;
      if (after > 0) cost += (m.t[2] > 0 ? Math.abs(Math.log((m.t[2] - m.t[1]) / after)) : 1.6) * 0.25;
      // 挑启动步看得清的
      cost += 0.4 * (1 - Math.min(1, m.hop![0] / 0.14)) + 0.4 * (1 - Math.min(1, m.hop![1] / 0.16));
      if (hard && m.k === 'bhdrop') cost += 0.4;
      // 跳不跳是定好的：要跳就挑跳得明显的，不跳就挑脚下稳的
      if (goal.y > 1.95) cost += leap ? Math.max(0, 0.3 - m.jump) * 6 : Math.max(0, m.jump - 0.1) * 4;
      // 进攻型和控制型的人，动作不一样
      cost += this.strange(m.s, 1);
      const used = this.recent.indexOf(m);
      // 自己的就那么几拍，轮着来，别老是同一拍
      if (used >= 0) cost += own ? 1 - used * 0.1 : 0.55 - used * 0.06;
      if (cost < low) {
        low = cost;
        best = m;
      }
    }
    if (best) {
      this.recent.unshift(best);
      this.recent.length = Math.min(7, this.recent.length);
    }
    return best!;
  }

  /** 不去够球的话，碰球那一刻拍面在哪。先把 pose 摆到碰球那一刻 */
  private face(play: Play) {
    const { at, h } = play.move;
    const { hips, q } = this.pose;
    play.sweet.set(hips.x + at[0], h, hips.z + at[2]).add(play.d1);
    // 人缩小了、拍子没缩：拍面比动作里远一截
    if (SIZE !== 1) play.sweet.add(V(0, this.long - this.lib.reach, 0).applyQuaternion(qa.copy(q[B.RightHand]).multiply(this.lib.racket)));
  }

  /** 换到另一拍：现在的姿势和新姿势的差记下来，慢慢消掉 */
  private cut(play: Play, blend = BLEND) {
    const first = this.fresh || !this.play;
    this.play = play;
    this.mix = play.move.g === 'rest' ? blend : 0;
    sample(play.stream, play.tau, this.pose);
    const [now, before] = this.shown;
    this.seamAt = 0;
    for (let i = 0; i < N; i++) {
      if (first) this.seams[i].clear();
      else this.seams[i].set(qa.copy(this.pose.q[i]).invert().premultiply(now.q[i]), qb.copy(this.pose.q[i]).invert().premultiply(before.q[i]), this.lastDt, blend);
    }
    this.drop = first ? { x: 0, t: 9 } : { x: now.hips.y - this.pose.hips.y, t: 0 };
    if (first) {
      this.slip.set(0, 0, 0);
      this.surge.set(0, 0, 0);
    } else {
      const d = play.shift(play.tau, va);
      const [x, z] = [this.pose.hips.x + d.x, this.pose.hips.z + d.z];
      this.slip.set(now.hips.x - x, 0, now.hips.z - z).add(this.lent);
      sample(play.stream, play.tau + 0.03, this.pose);
      const e = play.shift(play.tau + 0.03, va);
      this.surge.set((now.hips.x - before.hips.x) / this.lastDt - (this.pose.hips.x + e.x - x) / 0.03, 0, (now.hips.z - before.hips.z) / this.lastDt - (this.pose.hips.z + e.z - z) / 0.03).clampLength(0, 3);
      sample(play.stream, play.tau, this.pose);
    }
    this.tilt.set(0, 0, 0);
    this.feet.forEach((f, i) => {
      f.from.copy(this.ankle[i]);
      f.t = first ? 9 : 0;
    });
  }

  // ———— 每一帧

  update(dt: number, match: Match, f: Fighter) {
    this.clock += dt;
    this.side = f.side;
    this.hand = f.body.hand;
    this.size = Math.abs(this.figure.root.scale.y);
    const root = this.figure.root;
    root.scale.x = this.size * this.hand;
    root.rotation.y = f.side === 1 ? Math.PI : 0;
    root.position.set(0, 0, 0);

    if (this.parading) this.play!.tau = Math.min(this.play!.until, this.play!.tau + dt * this.parading);
    else {
      this.direct(dt, match, f);
      if (!this.settle) this.pace(dt, match, f);
    }
    this.compose(dt, match, f);
    this.express(dt, match, f);
    this.lastDt = dt > 0 ? dt : this.lastDt;
  }

  /** 正在演哪一段、放多快：检查动作时看 */
  get playing() {
    const p = this.play;
    return p ? `${p.move.g}/${p.move.k} ×${p.rate.toFixed(1)} 换了${this.seamAt.toFixed(2)} 到${(p.tau - p.move.t[1]).toFixed(2)}/${(p.until - p.move.t[1]).toFixed(2)}` : '';
  }

  /** 这一段比真人多拖了多快（米/秒）：跑去、回位。检查动作时看 */
  get drag() {
    const p = this.play;
    if (!p || p.move.g === 'rest') return null;
    const tc = p.move.t[1];
    return { id: `${this.seen} ${p.move.s} ${p.from.toFixed(2)}`, go: p.move.g === 'home' ? 0 : p.d1.distanceTo(p.d0) / Math.max(0.1, tc - p.from), back: p.d2.distanceTo(p.d1) / Math.max(0.1, p.until - tc) };
  }
  /** 现在放映的快慢 */
  get speed() {
    return this.play?.rate ?? 1;
  }

  private other(match: Match, f: Fighter) {
    return f.side === 1 ? match.foe : match.me;
  }

  /** 该演哪一段 */
  private direct(_dt: number, match: Match, f: Fighter) {
    const here = this.shown[0].hips;
    const receiving = match.phase === 'rally' && match.hitter !== f.side;
    if (match.phase === 'ready') {
      // 每一分都要重新站位：发球直接得分时，发球的人这一分没接过球，光看 seen 会以为已经站好了
      if (this.fresh || this.seen !== -2 || this.stood !== f.home) {
        this.seen = -2;
        this.stood = f.home;
        this.fresh = true;
        const home = this.spot(f.home.r, f.home.d, V());
        const serving = match.server === f.side;
        // 站着等的那一段，后面要接得上发球或接发的起跳；长的更像在等
        const list = this.lib.rests.filter((r) => this.strange(r.s, 0) < 1).map((r) => ({ r, m: this.after(r) })).filter(({ r, m }) => m && r.k === (serving ? 'serve' : 'wait') && (!serving || (m.h < 1.25 && m.hand! < 0.3)));
        const long = list.filter(({ r }) => r.t[1] - r.t[0] > 2);
        // 是自己的动作就多用自己的
        const own = this.style === 3 ? list.filter(({ r }) => who(this.lib.streams[r.s].id) === 3) : [];
        const pool = own.length && Math.random() < 0.7 ? own : long.length && Math.random() < 0.8 ? long : list;
        const { r, m } = pool[Math.floor(Math.random() * pool.length)];
        const p = new Play(this.lib, asMove(r), r.t[0]);
        p.hit = true;
        sample(p.stream, p.tau, this.pose);
        p.d0.subVectors(home, this.pose.hips).setY(0);
        if (serving) {
          sample(p.stream, m!.t[1], this.pose);
          this.local(match.shuttle.p, p.target);
          p.d0.set(p.target.x - m!.at[0] - this.pose.hips.x, 0, p.target.z - m!.at[2] - this.pose.hips.z);
        }
        p.d1.copy(p.d0);
        p.d2.copy(p.d0);
        this.next = m!;
        this.idle = Math.random() * (r.t[1] - r.t[0]);
        this.cut(p);
        this.fresh = false;
      }
      const p = this.play!;
      if (match.serving && p.move.g === 'rest' && this.next) {
        // 要发球了：从等待接到发球动作（对方接到起跳前），同一段比赛里接着往下放
        const m = this.next;
        const left = Math.max(0.05, match.serving.at - match.clock);
        const play = new Play(this.lib, m, m.g === 'serve' ? m.t[1] - left : Math.max(p.stream.t0, m.t[0] - left));
        play.d0.copy(p.d0);
        play.d1.copy(p.d0);
        play.d2.copy(p.d0);
        play.target.copy(p.target);
        if (SIZE !== 1 && m.g === 'serve') {
          sample(play.stream, m.t[1], this.pose);
          this.face(play);
        }
        this.cut(play, 0.16);
      }
      return;
    }
    if (match.phase !== 'rally' || !receiving) this.relax(match);
    // 跑到一半决定起跳，也要重新挑
    const ball = match.hitAt + (f.leap ? 0.0005 : 0);
    if (!receiving || this.seen === ball) return;
    if (this.lead.ball === ball && f.contact && !f.swing && match.since < this.lead.until) {
      // 这一段走完了，还没到时候：再走一段
      if (this.play!.tau >= this.play!.until - 0.02 && this.lead.until - match.since > 0.14) this.walk(this.lead.to, this.lead.until - match.since, false);
      return;
    }
    const fresh = this.lead.ball !== ball;
    this.seen = ball;
    // 对手出手了：挑一拍
    const c = f.contact;
    const flight = match.flight!;
    const t = c ? c.t : Math.max(0.3, flight.end - 0.06);
    const p = c ? c.p : flightAt(flight, t).p;
    const goal = this.local(p, V());
    const have = Math.max(0.2, t - match.since - (!match.demo && f.side === 1 ? 0.06 : 0));
    // 够不着的杀球也会扑一下
    const left = goal.x > here.x;
    const lunge = c ? f.dive && p.y < 1.05 : Math.hypot(match.shuttle.v.x, match.shuttle.v.z) > 24 && Math.abs(goal.x - here.x) > 0.7;
    const want: Record<string, number> = lunge ? DIVE[left ? 'back' : 'fore'] : c ? WANT[c.grip] : p.y > 1.9 ? WANT.over : left ? WANT.back : WANT.fore;
    // 片段本来就在跑，这是在它上面再多挪多少：扑出去、咬牙追的时候步子更大
    const most = (c ? (f.dive ? 3.6 : 2.4 + 1.2 * clamp(f.burst - 1)) : 0.5) * Math.min(1.6, have) * clamp(have / 0.35, 0.5, 1) / SIZE;
    const m = this.choose(goal, want, have, here, 1, !!c && c.incoming > 30, most, f.leap > 0);
    const need = m.t[1] - m.t[0];
    const spare = have - need / 0.9;
    if (fresh && c && !f.swing && m.k !== 'dive' && spare > 0.26) {
      // 球飞得高：不慢放，先走过去一部分，剩下的留给挥拍那一拍自己走
      this.recent.shift();
      this.seen = -1;
      const to = V(goal.x - m.at[0] - m.go[0], 0, goal.z - m.at[2] - m.go[1]);
      this.lead = { ball, until: match.since + spare, to };
      this.walk(to, spare, false);
      return;
    }
    // 时间不够就从中间接，时间多就晚点起动
    const skip = Math.max(0, need - have * 1.32);
    const play = new Play(this.lib, m, m.t[0] + skip);
    sample(play.stream, play.tau, this.pose);
    play.d0.subVectors(here, this.pose.hips).setY(0);
    sample(play.stream, m.t[1], this.pose);
    play.target.copy(goal);
    play.d1.set(goal.x - m.at[0] - this.pose.hips.x, 0, goal.z - m.at[2] - this.pose.hips.z);
    // 够不到的球：尽力追，但不滑过去
    const extra = vb.subVectors(play.d1, play.d0);
    const far = most * (m.k === 'dive' ? FLY : 1);
    if (extra.length() > far) play.d1.copy(play.d0).addScaledVector(extra.normalize(), far);
    this.face(play);
    play.d2.copy(play.d1);
    // 刚从地上爬起来：接得慢一点
    this.cut(play, here.y < 0.55 ? 0.34 : have < 0.45 ? 0.17 : BLEND);
  }

  /** 等待结束后紧接着的那一拍 */
  private after(r: Rest) {
    return this.lib.moves.find((m) => m.s === r.s && m.k !== 'dive' && Math.abs((m.g === 'serve' ? m.t[1] : m.t[0]) - r.t[1] - 0.34) < 0.03 && (m.g === 'serve') === (r.k === 'serve'));
  }
  private next: Move | null = null;
  /** 握拍的手到拍面中心多远（人身上的尺寸）：拍子一直是真的大小，不跟着人缩 */
  private get long() {
    return this.lib.reach / SIZE;
  }

  /** 这一分结束了：把手上的动作做完，再像真人一样转身走开，不停在原地 */
  private relax(match: Match) {
    const p = this.play;
    if (!p || (match.phase !== 'dead' && match.phase !== 'over')) return;
    const walking = p.move.g === 'rest';
    const [, tc] = p.move.t;
    if (walking ? p.tau < p.until - 0.06 : p.move.k === 'dive' ? p.tau < p.until - 0.05 && (p.hit || p.tau < tc) : p.hit && p.tau < Math.min(tc + 0.45, p.until - 0.08)) return;
    this.stroll();
  }

  /** 收完拍了，离对手出手还有 left 秒：还差多远、还剩多久、现在什么姿势，照这三样挑一段真人的脚步接上。
   *  一段走不完就再接一段；到位了也接着小步调整，不会站住 */
  private recover(match: Match, f: Fighter, left: number) {
    const p = this.play!;
    const T = left - HOP;
    if (T < 0.12) return;
    this.routed = p;
    const s = match.bound(f, left);
    this.walk(this.spot(s.r, s.d, V()), T, true);
  }

  /** 用真人的脚步走到 to，一共有 T 秒。home = 回位：最后要接上启动步 */
  private walk(to: THREE.Vector3, T: number, home: boolean) {
    const p = this.play!;
    const [now, before] = this.shown;
    const here = now.hips;
    const need = V().copy(to).sub(here).setY(0);
    const a = this.figure;
    const dt = Math.max(1e-3, this.lastDt);
    const [hy, yaw, vx, vz] = [here.y, yawOf(now.q[0]), (here.x - before.hips.x) / dt, (here.z - before.hips.z) / dt];
    const limbs = [B.RightFoot, B.LeftFoot, B.RightHand].map((b) => V(a.pos[b].x - a.pos[0].x, a.pos[b].y, a.pos[b].z - a.pos[0].z));
    // 真人打完是马上跑回去，不会匀着时间慢慢挪
    const quick = home ? Math.min(T, Math.max(0.3, need.length() / 2.2)) : T;
    const fit = (go: [number, number], long: number, hop: boolean) => {
      const last = (hop || !home) && T - long < 0.2;
      const time = last ? T : long;
      const rate = long / time;
      const part = Math.min(1, time / quick);
      const drag = Math.hypot(need.x * part - go[0], need.z * part - go[1]) / time;
      if ((!last && T - long < 0.14) || rate > 1.35) return Infinity;
      return drag * 1.1 + Math.max(0, drag - 0.7) * 4 + Math.abs(Math.log(rate)) * 0.9 + (last ? 0 : 0.12 + Math.max(0, 0.45 - long) * 1.2);
    };
    let best: Cue | null = null;
    let low = Infinity;
    if (home && p.tau < p.until - HOP - 0.1 && p.move.t[2] > 0) {
      // 就用同一段接着放，不用换
      sample(p.stream, p.until - HOP, this.pose);
      const [ex, ez] = [this.pose.hips.x, this.pose.hips.z];
      sample(p.stream, p.tau, this.pose);
      const go: [number, number] = [ex - this.pose.hips.x, ez - this.pose.hips.z];
      const near = this.cues.find((c) => c.m === p.move && c.hop && c.t >= p.tau - 0.03);
      const still = near ? near.still : 0;
      low = fit(go, p.until - HOP - p.tau, true) - 0.15 + still * STILL;
      best = { m: p.move, t: p.tau, end: p.until - HOP, hop: true, away: false, still, go, f: new Float32Array(0) };
    }
    for (const c of this.cues) {
      if (home && c.away) continue;
      let cost = fit(c.go, c.end - c.t, c.hop);
      if (cost >= low) continue;
      const { f: q } = c;
      const turn = Math.abs(Math.atan2(Math.sin(q[1] - yaw), Math.cos(q[1] - yaw)));
      cost += Math.abs(q[0] - hy) * 1.4 + turn * 0.6 + Math.hypot(q[2] - vx, q[3] - vz) * 0.24;
      for (let k = 0; k < 3; k++) cost += Math.hypot(q[4 + k * 3] - limbs[k].x, (q[5 + k * 3] - limbs[k].y) * 1.3, q[6 + k * 3] - limbs[k].z) * (k < 2 ? 0.9 : 0.35);
      if (home) cost += c.still * STILL;
      const used = this.stepped.indexOf(c.m);
      if (used >= 0) cost += 0.5 - used * 0.08;
      cost += this.strange(c.m.s, 0.3);
      if (cost < low) {
        low = cost;
        best = c;
      }
    }
    if (!best) return;
    this.stepped.unshift(best.m);
    this.stepped.length = Math.min(5, this.stepped.length);
    const play = new Play(this.lib, asHome(home ? best : { ...best, hop: false }), best.t);
    play.hit = true;
    play.rate = home ? p.rate : 1;
    sample(play.stream, play.tau, this.pose);
    play.d0.subVectors(here, this.pose.hips).setY(0);
    play.d1.copy(play.d0);
    const long = best.end - best.t;
    const last = (best.hop || !home) && T - long < 0.2;
    const part = Math.min(1, (last ? T : long) / quick);
    // 差的那一点分摊到步子里，每秒最多多迈 0.9 米
    const extra = vb.set(need.x * part - best.go[0], 0, need.z * part - best.go[1]).clampLength(0, 0.9 * (last ? T : long));
    play.d2.copy(play.d0).add(extra);
    this.swayed = 0;
    this.cut(play, 0.24);
    this.routed = play;
  }
  private stepped: Move[] = [];
  /** 去接高球：时间比一拍动作长，先用真人的脚步走一段，到 until（这一球飞了多久）再接挥拍那一拍 */
  private lead = { ball: -1, until: 0, to: V() };

  private stroll() {
    const here = this.shown[0].hips;
    const z = V(0, 0, 1).applyQuaternion(this.shown[0].q[0]);
    const yaw = Math.atan2(z.x, z.z);
    let best: Rest | null = null;
    let low = Infinity;
    for (const r of this.lib.rests) {
      if (r.k !== 'after') continue;
      const x = here.x + r.go[0];
      const d = -(here.z + r.go[1]);
      // 别走出场地、别穿过网
      const out = Math.max(0, Math.abs(x) - 3) + Math.max(0, 1.1 - d) * 3 + Math.max(0, d - 7.6);
      const turn = Math.abs(Math.atan2(Math.sin(r.yaw[0] - yaw), Math.cos(r.yaw[0] - yaw)));
      const used = this.walked.indexOf(r);
      const cost = turn * 0.9 + out * 1.6 + (used >= 0 ? 1.2 - used * 0.1 : 0) + Math.random() * 0.35 - Math.min(2.4, r.t[1] - r.t[0]) * 0.12 + this.strange(r.s, 0.3);
      if (cost < low) {
        low = cost;
        best = r;
      }
    }
    if (!best) return;
    this.walked.unshift(best);
    this.walked.length = Math.min(6, this.walked.length);
    const play = new Play(this.lib, asMove(best), best.t[0]);
    play.hit = true;
    sample(play.stream, play.tau, this.pose);
    play.d0.subVectors(here, this.pose.hips).setY(0);
    play.d1.copy(play.d0);
    play.d2.copy(play.d0);
    this.cut(play, 0.42);
  }

  /** 走多快：击球前后原速，跑动的部分伸缩 */
  private pace(dt: number, match: Match, f: Fighter): void {
    const p = this.play!;
    if (!dt) return;
    const [, tc] = p.move.t;
    if (match.phase === 'ready') {
      this.idle += dt;
      const s = match.serving;
      if (s && match.server === f.side) {
        const left = s.at - match.clock;
        p.tau += clamp((tc - p.tau) / Math.max(dt, left), 0, 4) * dt;
        return;
      }
      if (s && p.move.g !== 'rest') {
        // 对方开始发球了：起跳，落地正好起动
        p.tau += clamp((p.move.t[0] - p.tau) / Math.max(dt, s.at - match.clock), 0, 3) * dt;
        return;
      }
      // 等着：真人站着等的那一段来回放，几乎是原速
      const [a, , , b] = p.move.t;
      p.tau = b - (b - a) * (0.5 - 0.5 * Math.cos((this.idle * 2.2) / Math.max(0.6, b - a)));
      return;
    }
    if (p.move.g === 'rest') {
      p.rate += (1 - p.rate) * Math.min(1, dt * 8);
      p.tau = Math.min(p.until, p.tau + p.rate * dt);
      return;
    }
    if (!p.hit && p.tau < tc) {
      const c = f.contact;
      const mine = match.phase === 'rally' && match.hitter !== f.side && c;
      if (!mine && p.move.k === 'dive') {
        // 扑出去就收不住：扑空也要落地
        p.rate += (1 - p.rate) * Math.min(1, dt * 14);
        p.tau = Math.min(tc, p.tau + p.rate * dt);
        return;
      }
      if (!mine) {
        // 够不到或者这一分已经结束：收住
        const floor = tc - 0.16;
        const k = p.tau < floor ? clamp((floor - p.tau) / 0.25, 0.4, 1) : 0;
        p.rate += (k - p.rate) * Math.min(1, dt * 9);
        p.tau = Math.min(tc, p.tau + p.rate * dt);
        // 追到头了球还没落地：不追了，走开
        if (p.tau >= floor - 0.01) this.stroll();
        return;
      }
      const sw = f.swing;
      // 真人会按早按晚：人先到位、拍子先架好，再等球，按早了也不用最后一步瞬移过去
      const early = !match.demo && f.side === 1 ? 0.06 : 0;
      // 停在哪儿等：头顶球停在满弓，低手球要等弓步跨到位
      const set = (p.move.h > 1.75 ? LOADED : LOADED * 0.48) * (early ? 0.8 : 1);
      const at = sw ? sw.t : Math.max(c.t - early, match.since + set * 0.75);
      const left = Math.max(dt * 0.5, at - match.since);
      const rest = tc - p.tau;
      let k = rest / left;
      if (left > 0.4 && rest > 0.36) k = clamp((rest - 0.34) / (left - 0.34), SLOW, 1.7);
      if (sw && !match.demo && f.side === 1) k = clamp(k, 0.3, 5);
      p.rate += (k - p.rate) * (sw || left < 0.4 ? 1 : Math.min(1, dt * 14));
      let next = p.tau + p.rate * dt;
      // 还没决定挥：拍子架满，等着
      if (!sw) next = Math.min(next, Math.max(p.tau, tc - set));
      p.tau = Math.min(tc, next);
      // 多球的教练打的是手里的下一个，不是场上飞着的那个
      if (sw || left < 0.12) this.aimAt(match.multi && f.side === -1 ? c.p : flightAt(match.flight!, Math.min(match.flight!.end - 0.02, at)).p, dt);
      return;
    }
    if (p.move.g === 'home' && match.phase === 'rally' && match.hitter !== f.side) {
      p.rate += (1 - p.rate) * Math.min(1, dt * 12);
      p.tau = Math.min(p.until, p.tau + p.rate * dt);
      return;
    }
    // 收拍、回位
    p.hit = true;
    const end = p.until;
    const other = this.other(match, f);
    const left = match.phase === 'rally' && match.hitter === f.side && other.contact ? (other.swing?.t ?? other.contact.t) - match.since : null;
    // 有启动步的片段：先回到起跳前，等对手要打了再原速跳
    const over = match.phase === 'dead' || match.phase === 'over';
    // 有的片段对手回得很快，击球完马上就要起跳：时间够就先把拍子收完
    const wait = p.move.t[2] > 0 && !over ? Math.max(end - HOP, p.move.g === 'home' ? 0 : Math.min(end, tc + 0.22)) : end - 0.03;
    if (left !== null && left <= HOP && p.move.t[2] > 0) {
      p.rate += (clamp((end - p.tau) / Math.max(dt, left), 0, p.tau > wait - 0.05 ? 1.5 : 1.8) - p.rate) * Math.min(1, dt * 26);
      p.tau = Math.min(end, p.tau + p.rate * dt);
      this.swayed = 0;
      return;
    }
    if (match.phase === 'rally' && match.hitter === f.side) {
      const free = p.move.k === 'dive' && p.move.g !== 'home' ? p.tau > wait - 0.02 : p.move.g === 'home' ? p.tau > wait - 0.012 : p.tau > Math.min(tc + 0.2, wait - 0.012) && this.routed !== p && (this.feet[0].down || this.feet[1].down || p.tau > Math.min(tc + 0.3, wait - 0.012));
      const time = left ?? (match.flight ? match.flight.end - match.since : 0);
      if (free && time > HOP + 0.12) {
        this.recover(match, f, time);
        if (this.play !== p) return this.pace(dt, match, f);
      }
    }
    let k = 1;
    if (left !== null && (p.tau > tc + 0.22 || p.move.g === 'home')) k = clamp((wait - p.tau) / Math.max(0.05, left - HOP), 0.72, p.move.k === 'dive' ? 1.9 : 1.35);
    p.rate += (k - p.rate) * Math.min(1, dt * 10);
    if (p.tau < wait) {
      p.tau = Math.min(wait, p.tau + p.rate * dt * clamp((wait - p.tau) / 0.1, 0.3, 1));
      this.swayed = 0;
    } else if (p.tau > wait + 0.02 && p.move.t[2] > 0) {
      // 对方停顿了：已经跳起来的，落下来钉住
      p.rate += (0.35 - p.rate) * Math.min(1, dt * 20);
      p.tau = Math.min(end, p.tau + dt * p.rate);
    } else {
      // 重心轻轻起伏
      this.swayed += dt;
      const a = Math.min(0.24, (wait - tc) * 0.35);
      p.tau = wait - a * (0.5 - 0.5 * Math.cos(this.swayed * Math.min(4.8, 2 / Math.max(0.1, a))));
    }
  }

  /** 玩家打早打晚，球不在原来说好的地方：身子和手跟过去 */
  private aimAt(ball: Vec, dt: number) {
    this.play!.target.lerp(this.local(ball, vb), 1 - Math.exp(-dt * 30));
  }

  struck(p: Vec, _grip: Grip, _stroke: Stroke, clock: number) {
    const play = this.play;
    if (!play) return;
    this.local(p, play.target);
    const behind = play.move.t[1] - play.tau;
    play.tau = Math.max(play.tau, play.move.t[1]);
    // 打早了，动作还没挥到：跳过去的那一截要顺着接上，不能一帧就换了地方
    if (behind > 0.035) this.cut(play, 0.12);
    play.hit = true;
    play.rate = 1;
    this.mood = 'effort';
    this.moodUntil = clock + 0.4;
    this.settle = true;
  }
  /** 这一帧正好是碰到球的那一刻 */
  private settle = false;

  /** 打完往哪回 */
  private homeward(f: Fighter) {
    const p = this.play!;
    const s = base(f.last, f.shuttle);
    const home = this.spot(s.r, s.d, V());
    sample(p.stream, p.until, this.pose);
    p.d2.subVectors(home, this.pose.hips).setY(0);
    const extra = vb.subVectors(p.d2, p.d1);
    const most = (1.0 * Math.max(0.2, p.free)) / SIZE;
    if (extra.length() > most) p.d2.copy(p.d1).addScaledVector(extra.normalize(), most);
  }

  react(won: boolean, clock: number) {
    this.mood = won ? 'happy' : 'tired';
    this.moodUntil = clock + 2.4;
  }

  // ———— 拼出这一帧

  private compose(dt: number, match: Match, f: Fighter) {
    const p = this.play!;
    const a = this.figure;
    const { pose } = this;
    if (this.settle) {
      this.settle = false;
      this.settled = true;
      this.homeward(f);
    }
    sample(p.stream, p.tau, pose);
    this.seamAt += dt;
    this.drop.t += dt;
    for (let i = 0; i < N; i++) pose.q[i].premultiply(this.seams[i].at(this.seamAt, qa));
    p.shift(p.tau, va);
    pose.hips.x += va.x;
    pose.hips.z += va.z;
    pose.hips.y += this.drop.x * (1 - smooth(this.drop.t / 0.24));
    // 记下反解之前的姿势
    const [now, before] = this.shown;
    for (let i = 0; i < N; i++) {
      before.q[i].copy(now.q[i]);
      now.q[i].copy(pose.q[i]);
    }
    before.hips.copy(now.hips);
    now.hips.copy(pose.hips);

    // 击球前后：差的那一点，身子高低先补一些，剩下的手臂补
    const tc = p.move.t[1];
    const x = p.tau - tc;
    // 缩小了的人发球，两只手要往上送（见下面“手臂”）：离碰球只剩零点二秒才切进来，从切进来那一刻起慢慢送
    const serve = SIZE !== 1 && p.move.g === 'serve';
    const swing = p.move.g === 'rest' || p.move.g === 'home' ? 0 : x < 0 ? smooth(1 + x / (serve ? Math.min(0.28, tc - p.from) : 0.28)) : 1 - smooth(x / 0.3);
    const w = p.move.g === 'serve' ? 0 : swing;
    const off = this.bump.copy(p.target).sub(p.sweet);
    // 跳起来打的可以跳得更高一点；站着打的最多踮脚
    // 球掉得比动作里低：先蹲一半，差得越多蹲得越多
    const dip = off.y > 0 ? off.y * 0.9 : off.y * 0.5 + Math.min(0, off.y + 0.2) * 0.5;
    this.lowered = (x > 0 ? w && 1 - smooth(x / p.land) : w) * clamp(dip, -0.4, p.move.jump > 0.05 ? 0.3 + (1 - SIZE) * 1.6 : 0.07);
    const flat = Math.hypot(off.x, off.z);
    const lean = flat > 0 ? (w * Math.min((f.dive ? 0.46 : 0.32) / SIZE ** 2, Math.max(0, flat - 0.08) * 0.7)) / flat : 0;
    // 按晚了，球已经过去一截：身子也是一步一步探过去的，不在一帧里跳过去
    vb.set(off.x * lean, 0, off.z * lean).sub(this.tilt);
    this.tilt.addScaledVector(vb, this.fresh ? 1 : Math.min(1, (LEAN * dt) / Math.max(1e-6, vb.length())));

    for (let i = 0; i < N; i++) a.rot[i].copy(pose.q[i]);
    const owe = this.seamAt < 0.3 ? 1 - smooth(this.seamAt / 0.3) : 0;
    this.lent.set(this.tilt.x, this.lowered, this.tilt.z).addScaledVector(this.slip, owe).addScaledVector(this.surge, quintic(0, 1, 0.3, this.seamAt));
    const go = vb.set(pose.hips.x + this.lent.x - this.was.x, 0, pose.hips.z + this.lent.z - this.was.z);
    if (this.fresh || match.phase === 'ready' || go.length() <= FAST * dt) this.behind.set(0, 0, 0);
    else this.behind.copy(go).multiplyScalar((FAST * dt) / go.length() - 1).clampLength(0, 0.26 / SIZE);
    this.lent.add(this.behind);
    this.was.set(pose.hips.x + this.lent.x, 0, pose.hips.z + this.lent.z);
    a.pos[0].copy(pose.hips).add(this.lent);
    // 打完就换到别的片段时，送出去的身子也是一点点收回来的，不在一帧里弹回去
    this.reach = this.fresh ? swing : Math.max(swing, this.reach - dt * 5.5);
    a.fit(this.reach);

    // 脚
    const goals = [V(), V()];
    let sag = 0;
    for (const k of [0, 1] as const) {
      const foot = k ? B.LeftFoot : B.RightFoot;
      const leg = k ? B.LeftLeg : B.RightLeg;
      const shin = k ? B.LeftShin : B.RightShin;
      const state = this.feet[k];
      const down = p.step(k, p.tau, vb.set(0, 0, 0));
      const own = p.shift(p.tau, vc);
      const g = goals[k].copy(a.trod[k]).add(vb.sub(own));
      g.x -= this.lent.x;
      g.z -= this.lent.z;
      if (this.lent.y < 0 || down || p.move.jump <= 0.05) g.y -= this.lent.y;
      if (this.drop.t < 0.24) g.y -= this.drop.x * (1 - smooth(this.drop.t / 0.24));
      // 接到等待、走路的片段：混合还没完，脚就还没落地
      if (!state.t) state.T = Math.max(this.mix, clamp(Math.hypot(state.from.x - g.x, state.from.z - g.z) / 3.4, 0.22, 0.36));
      state.t += dt;
      if (state.t < state.T) {
        // 换片段时脚的位置不一样：抬起来挪过去，不在地上蹭
        const u = smooth(state.t / state.T);
        const gap = vb.copy(state.from).sub(g);
        const far = Math.hypot(gap.x, gap.z);
        g.addScaledVector(gap, 1 - u);
        g.y += Math.min(0.09, far * 0.4) * Math.sin(Math.PI * u);
      }
      // 脚掌不进地
      const sole = this.sole(k, g);
      if (sole < 0) g.y -= sole;
      if (down && !state.down && dt > 0) this.step(k, g);
      state.down = down;
      const most = (a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot])) * 0.995;
      const flat = Math.hypot(a.pos[leg].x - g.x, a.pos[leg].z - g.z);
      const high = Math.sqrt(Math.max(0, most * most - flat * flat));
      // 踩着地的脚才把重心往下拉；腾空的脚够不着就算了
      if (down) sag = Math.max(sag, a.pos[leg].y - g.y - high);
    }
    // 启动步：对手出手前后两脚都离过地，再一落地
    if (this.feet[0].down || this.feet[1].down) {
      if (this.aloft > 0.09 && dt > 0) {
        const at = V().copy(this.ankle[0]).add(this.ankle[1]).multiplyScalar(0.5);
        this.landed = { x: at.x * -this.side * this.hand * this.size, y: 0, z: at.z * -this.side * this.size };
      }
      this.aloft = 0;
    } else this.aloft += dt;
    // 腿不够长：重心低一点，慢慢低、慢慢起
    this.sag += (Math.min(sag, 0.2) - this.sag) * (dt > 0 ? 1 - Math.exp(-dt * 22) : 0);
    for (const q of a.pos) q.y -= this.sag;
    for (const k of [0, 1] as const) this.stand(k, goals[k]);

    // 手臂
    a.racket.quaternion.copy(a.rot[B.RightHand]).multiply(this.lib.racket);
    // 手臂长短和标准身材不一样：击球前后把差的补上，拍面还在球上
    const move = V().copy(a.gap).multiplyScalar(swing);
    // 发球是照标准身材录的，不用对球。缩小了的人够不到那么高：拍面和捏球的手一起往上送。换到下一段动作了，慢慢放回去
    const arm = serve ? swing : w;
    if (serve) {
      this.sent = swing;
      this.up.copy(off);
      this.over.copy(a.gap);
    } else if (this.sent) {
      this.sent = this.fresh || this.sent < 0.002 ? 0 : this.sent * Math.exp(-dt * 14);
      move.addScaledVector(this.up, this.sent).addScaledVector(this.over, this.sent);
    }
    if (this.sent) reach(a, B.LeftArm, B.LeftForeArm, B.LeftHand, V().copy(a.pos[B.LeftHand]).addScaledVector(this.up, this.sent), V(0.5, -0.7, -0.4).multiplyScalar(this.sent).applyQuaternion(a.rot[B.Chest]));
    if (arm > 0) {
      if (this.settled) {
        // 碰球这一帧：按现在真正画出来的拍面算，一次对准
        this.grip(move);
        move.add(V(0, this.long, 0).applyQuaternion(a.racket.quaternion)).multiplyScalar(-1).add(p.target);
        this.last.copy(move);
      } else {
        move.addScaledVector(off, arm);
        move.x -= this.tilt.x + this.behind.x;
        move.z -= this.tilt.z + this.behind.z;
        move.y -= this.lowered;
        // 碰球那帧多补的一点，慢慢还回去
        this.owed *= Math.exp(-dt * 16);
        if (p.hit) move.addScaledVector(this.last, this.owed);
      }
      const l = move.length();
      if (l > 0.45) move.multiplyScalar(0.45 / l);
      if (this.settled) {
        this.last.copy(move).sub(vb.copy(off).add(a.gap).multiplyScalar(arm).sub(vc.set(this.tilt.x, this.lowered, this.tilt.z)));
        this.owed = 1;
      }
    }
    if (!this.settled) this.clear(move, dt);
    if (move.lengthSq() > 1e-8) reach(a, B.RightArm, B.RightForeArm, B.RightHand, V().copy(a.pos[B.RightHand]).add(move), V(-0.5, -0.7, -0.4).multiplyScalar(this.sent && !w ? this.sent : 1).applyQuaternion(a.rot[B.Chest]));
    a.apply();
    if (this.settled) {
      const off = a.sweet(V(), this.long).sub(p.target);
      this.miss = off.length() * this.size;
      this.stray = { x: off.x * -this.side * this.hand * this.size, y: off.y * this.size, z: off.z * -this.side * this.size };
      this.settled = false;
    }
    this.at.set(a.pos[0].x * -this.side * this.hand, a.pos[0].y, a.pos[0].z * -this.side).multiplyScalar(this.size);
    this.carry(p);
    this.eye.copy(a.rest[B.Head]).sub(a.rest[B.Head]).add(V(0, 0.09, 0.1)).applyQuaternion(a.rot[B.Head]).add(a.pos[B.Head]);
    this.eye.set(this.eye.x * -this.side * this.hand, this.eye.y, this.eye.z * -this.side).multiplyScalar(this.size);
  }

  /** 发球前：球捏在左手指尖上，碰球前一瞬间才松手，落到拍面上 */
  private carry(p: Play) {
    const serving = p.move.g === 'serve' ? !p.hit : p.move.k === 'serve';
    if (!serving) {
      this.held = null;
      return;
    }
    // 拇指尖和食指尖中间
    const at = va.set(0.03, -0.108, 0.122).applyQuaternion(this.figure.rot[B.LeftHand]).add(this.figure.pos[B.LeftHand]);
    this.pinch = p.move.g === 'serve' ? 1 - smooth(1 + (p.tau - p.move.t[1]) / LET_GO) : 1;
    at.lerp(p.target, 1 - this.pinch);
    this.held = { x: at.x * -this.side * this.hand * this.size, y: at.y * this.size, z: at.z * -this.side * this.size };
  }

  /** 这条腿踩到 at */
  private stand(k: 0 | 1, at: THREE.Vector3) {
    const a = this.figure;
    const foot = k ? B.LeftFoot : B.RightFoot;
    const toe = k ? B.LeftToeBase : B.RightToeBase;
    const leg = k ? B.LeftLeg : B.RightLeg;
    const shin = k ? B.LeftShin : B.RightShin;
    if (SOFT) {
      // 快伸直时慢慢停下来：够不着的脚直接拽直，膝盖会一帧弹直、下一帧又弯
      const line = at.sub(a.pos[leg]);
      const d = line.length();
      const all = a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot]);
      const from = all * (1 - SOFT);
      if (d > from) line.multiplyScalar((all - (all - from) * Math.exp((from - d) / (all - from))) / d);
      at.add(a.pos[leg]);
    }
    reach(a, leg, shin, foot, at, V(0, 0, 1).applyQuaternion(a.rot[foot]));
    a.pos[toe].copy(a.rest[toe]).sub(a.rest[foot]).applyQuaternion(a.rot[foot]).add(a.pos[foot]);
    this.ankle[k].copy(a.pos[foot]);
  }

  private settled = false;
  private last = V();
  private owed = 0;
  /** 发球时两只手往上送了几成、一共送多少，手臂短的那一截 */
  private sent = 0;
  private up = V();
  private over = V();
  private pushed = V();

  /** 握拍点现在在哪 */
  private grip(out: THREE.Vector3) {
    const a = this.figure;
    return out.copy(a.gripAt).applyQuaternion(a.rot[B.RightHand]).add(a.pos[B.RightHand]);
  }

  /** 拍子不穿过身体：拍杆、拍头上取几个点，碰到腿、躯干、头就把手往外推 */
  private clear(move: THREE.Vector3, dt: number) {
    const a = this.figure;
    const push = V();
    const g = this.grip(V()).add(move);
    const up = V(0, 1, 0).applyQuaternion(a.racket.quaternion);
    const wide = V(1, 0, 0).applyQuaternion(a.racket.quaternion);
    const near = V();
    for (let pass = 0; pass < 2; pass++) {
      for (const [r, o] of PROBES) {
        const q = V().copy(g).addScaledVector(up, r).addScaledVector(wide, o).add(push);
        for (const [i, j, thin, more, k] of BODY) {
          const size = k ? thin + Math.max(0, a.thick[k]) : thin;
          const p0 = a.pos[i];
          const axis = vb.copy(a.pos[j]).sub(p0).multiplyScalar(more);
          const t = clamp(vc.copy(q).sub(p0).dot(axis) / axis.lengthSq());
          near.copy(q).sub(p0).addScaledVector(axis, -t);
          const d = near.length();
          if (d < size && d > 1e-4) push.addScaledVector(near, (size - d) / d);
        }
      }
    }
    if (push.length() > 0.22) push.setLength(0.22);
    this.pushed.lerp(push, dt > 0 ? 1 - Math.exp(-dt * (push.lengthSq() > this.pushed.lengthSq() ? 32 : 12)) : 1);
    move.add(this.pushed);
  }

  /** 这只脚最低的地方离地多高（负的 = 进地了） */
  private sole(k: 0 | 1, ankle: THREE.Vector3) {
    const a = this.figure;
    const foot = k ? B.LeftFoot : B.RightFoot;
    const toe = k ? B.LeftToeBase : B.RightToeBase;
    const q = a.rot[foot];
    const heel = V(0, -a.rest[foot].y, -0.055).applyQuaternion(q).y + ankle.y;
    const ball = V().copy(a.rest[toe]).sub(a.rest[foot]).setY(-a.rest[foot].y).applyQuaternion(q).y + ankle.y;
    return Math.min(heel, ball);
  }

  /** 这只脚现在踩实了没有 */
  planted(k: 0 | 1) {
    const f = this.feet[k];
    return f.down && f.t > f.T;
  }

  /** 离这一拍的击球还有（负）/ 过了（正）多久，秒 */
  get sinceHit() {
    return this.play ? this.play.tau - this.play.move.t[1] + (this.play.move.g === 'home' ? 1 : 0) : 9;
  }

  private step(k: 0 | 1, at: THREE.Vector3) {
    const [now, before] = this.shown;
    const v = this.lastDt > 0 ? Math.hypot(now.hips.x - before.hips.x, now.hips.z - before.hips.z) / this.lastDt : 0;
    this.steps.push({
      weight: clamp(0.3 + v * 0.16), side: k ? 1 : -1, brake: clamp((v - 1.6) / 2),
      at: { x: at.x * -this.side * this.hand * this.size, y: 0, z: at.z * -this.side * this.size },
    });
  }

  private express(dt: number, match: Match, f: Fighter) {
    if (this.near) return;
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 1.6 + Math.random() * 3.2;
    const calm = match.clock < this.moodUntil ? this.mood : match.phase === 'rally' ? (f.body.legs < 0.4 ? 'tired' : 'focus') : 'calm';
    this.figure.face.draw(calm, this.blink < 0 ? 0 : 1, 0);
  }
}
