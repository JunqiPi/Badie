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
import { type Spot, base } from '../body.ts';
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
  /** 头顶球：人到位、拍子举好、两脚踩稳的那一刻；身子还动得多厉害、手举得够不够（越小越像在等球，9 = 不是头顶球） */
  hold?: number;
  loose?: number;
  /** 发球：收完拍到下次起跳，拍子举着多久（秒） */
  wave?: number;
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
/**
 * 真人最快：从对手出手起，骨盆最多挪了多远（米），每 0.2 秒一个数。动作库里顶尖男单最快的几拍：
 * 往网前一条、往后退一条，横着走在两者中间；表以外照最后的速度接着走
 */
const REAL_FRONT = [0, 0.61, 1.2, 1.98, 2.73, 3.35];
const REAL_BACK = [0, 0.44, 0.97, 1.44, 1.99, 2.58, 3, 3.39];
const real = (line: number[], t: number, more: number) => {
  const i = t / 0.2;
  const n = line.length - 1;
  if (i >= n) return line[n] + (t - n * 0.2) * more;
  const k = Math.floor(i);
  return line[k] + (line[k + 1] - line[k]) * (i - k);
};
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

/** 这一刻骨盆在片段里的哪儿（x、z） */
function hipAt(s: Stream, t: number): [number, number] {
  const k = clamp((t - s.t0) * HZ, 0, s.times[s.n - 1]);
  let lo = 0;
  let i = s.n - 1;
  while (i - lo > 1) {
    const m = (lo + i) >> 1;
    if (s.times[m] < k) lo = m;
    else i = m;
  }
  const u = (k - s.times[i - 1]) / Math.max(1, s.times[i] - s.times[i - 1]);
  return [(s.hips[i - 1] + (s.hips[i] - s.hips[i - 1]) * u) / 2000, (s.hips[2 * s.n + i - 1] + (s.hips[2 * s.n + i] - s.hips[2 * s.n + i - 1]) * u) / 2000];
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
  /** 从这里到这一段结束，拍子举着多久（秒） */
  wave: number;
  /** 姿势：骨盆高、朝向、速度，两只脚踝和握拍手离骨盆多远 */
  f: Float32Array;
}
const asHome = (c: Cue): Move => ({ s: c.m.s, g: 'home', k: c.m.k, t: [c.t, c.t, c.hop ? c.m.t[2] : -1, c.hop ? c.m.t[3] : c.end], at: [0, 0, 0], h: 0, go: [0, 0], back: c.go, pos: [0, 0], jump: 0 });

const yawOf = (q: THREE.Quaternion) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
const cueBook = new WeakMap<MoveLibrary, Cue[]>();
/** 头顶球在哪一刻等：击球前 0.38 到 0.8 秒里，身子最慢、脚踩得最稳、拍子已经举起来的那一刻 */
function poise(lib: MoveLibrary, a: Athlete, pose: Pose, m: Move) {
  m.hold = m.t[1] - 0.4;
  m.loose = 9;
  if (m.h < 1.5 || m.k === 'dive' || m.g === 'serve') return;
  const s = lib.streams[m.s];
  const [ex, ez] = hipAt(s, m.t[1]);
  const down = (side: 0 | 1, t: number) => s.plants[side].some((p) => t >= p[0] && t <= p[1]);
  for (let k = 19; k <= 40; k++) {
    const t = m.t[1] - k * 0.02;
    if (t < m.t[0] + 0.2) break;
    const [x0, z0] = hipAt(s, t - 0.04);
    const [x1, z1] = hipAt(s, t + 0.04);
    sample(s, t, pose);
    pose.q.forEach((q, i) => a.rot[i].copy(q));
    a.pos[0].copy(pose.hips);
    a.chain(a.base);
    const loose = Math.hypot(x1 - x0, z1 - z0) / 0.08 + Math.max(0, Math.hypot(ex - (x0 + x1) / 2, ez - (z0 + z1) / 2) - 0.2) * 3 + (down(0, t) ? 0 : 0.6) + (down(1, t) ? 0 : 0.6) + Math.max(0, a.pos[B.Chest].y + 0.05 - a.pos[B.RightHand].y) * 6;
    if (loose >= m.loose) continue;
    m.loose = loose;
    m.hold = t;
  }
}
/** 把每一段比赛里“打完到下次起跳”和“往网前跑”的脚步，按 0.05 秒切成起点。整个动作库只算一次 */
function cuesOf(lib: MoveLibrary, a: Athlete): Cue[] {
  const known = cueBook.get(lib);
  if (known) return known;
  const out: Cue[] = [];
  const pose = new Pose();
  // 这一刻拍子是不是举着：握拍的手高过胸口，或者拍头竖到下巴以上。真人打完回位从来不这样
  const raised = (s: Stream, t: number) => {
    sample(s, t, pose);
    pose.q.forEach((q, i) => a.rot[i].copy(q));
    a.pos[0].copy(pose.hips);
    a.chain(a.base);
    const [hand, chest] = [a.pos[B.RightHand].y, a.pos[B.Chest].y];
    return hand > chest || hand + va.set(0, lib.reach, 0).applyQuaternion(qa.copy(a.rot[B.RightHand]).multiply(lib.racket)).y > chest + 0.3 ? 1 : 0;
  };
  const add = (m: Move, from: number, end: number, hop: boolean, away = false) => {
    const s = lib.streams[m.s];
    const high: number[] = [];
    sample(s, end, pose);
    const [ex, ez] = [pose.hips.x, pose.hips.z];
    // 从后往前数：到这一段结尾，有几成时间慢过每秒 0.45 米
    const slow: number[] = [];
    for (let t = from; t < end - 0.02; t += 0.05) {
      sample(s, t + 0.05, pose);
      const [x, z] = [pose.hips.x, pose.hips.z];
      sample(s, t, pose);
      slow.push(Math.hypot(x - pose.hips.x, z - pose.hips.z) < 0.0225 ? 1 : 0);
      high.push(raised(s, t));
    }
    // 启动步那一截也不举
    if (hop) for (let k = 0; k < 6; k++) high.push(raised(s, end + k * 0.05));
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
      out.push({ m, t, end, hop, away, still: slow.slice(k0).reduce((n, x) => n + x, 0) / Math.max(1, slow.length - k0), wave: high.slice(k0).reduce((n, x) => n + x, 0) * 0.05, go: [ex - pose.hips.x, ez - pose.hips.z], f });
    }
  };
  for (const m of lib.moves) {
    poise(lib, a, pose, m);
    if (m.g === 'serve' && m.t[2] > 0) {
      let up = 0;
      for (let t = m.t[1] + 0.2; t < m.t[2]; t += 0.05) up += raised(lib.streams[m.s], t);
      m.wave = up * 0.05;
    }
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
  /** 多挪的那段路到这一刻走完：高球是举好拍等球的时候，别的球是碰球的时候 */
  set: number;
  /** 举好拍等球那一刻，比碰球时少挪多少：等的地方离击球的地方最多 NEAR 这么远，不会等完了又跑一大步 */
  private press = V();
  private there = V();
  hit = false;
  /** 离得远，一直跑到对手快出手 */
  run = false;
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
    this.set = (move.loose ?? 9) < 9 && move.hold! > tau + 0.05 ? move.hold! : tc;
    if (this.set < tc) {
      const [ax, az] = hipAt(this.stream, this.set);
      const [bx, bz] = hipAt(this.stream, tc);
      this.press.set(bx - ax, 0, bz - az).multiplyScalar(Math.max(0, 1 - NEAR / Math.max(0.01, Math.hypot(bx - ax, bz - az))));
    }
    this.way = this.travel(tau, this.set);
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
    let p = hipAt(s, a);
    for (let i = 1; i <= n; i++) {
      const q = hipAt(s, a + ((b - a) * i) / n);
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
      const u = clamp((t - this.from) / Math.max(0.01, this.set - this.from));
      if (t > this.set) return out.copy(this.d1).addScaledVector(this.press, 1 - smooth((t - this.set) / Math.max(0.01, tc - this.set)));
      // 鱼跃：匀着过去。全挤在脚离地的那一小截里，人就像闪过去的
      return out.lerpVectors(this.d0, this.there.copy(this.d1).add(this.press), this.move.k === 'dive' ? 0.2 * this.along(this.way, u) + 0.8 * u : this.along(this.way, u));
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
  /** 脚离踩地有多近：踩着是 1，刚离地、快落地是中间，腾在空中是 0 */
  close(side: 0 | 1, t: number, lead: number) {
    let most = 0;
    for (const p of this.stream.plants[side]) {
      if (p[1] < this.from) continue;
      most = Math.max(most, 1 - smooth(Math.max(p[0] - t, t - p[1]) / lead));
    }
    return most;
  }
  /** 从 t 起至少过 least 秒，这只脚下一次落地还有多久（录像里的秒）。正踩着、还要踩一阵：0；后面没有了：-1 */
  next(side: 0 | 1, t: number, least: number) {
    for (const p of this.stream.plants[side]) if (p[1] >= t + least + 0.05) return Math.max(0, p[0] - t);
    return -1;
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
  /** 录像里马上就有一只脚要落地 */
  lands() {
    for (let t = 0.05; t < 0.21; t += 0.05) if (this.step(0, this.tau + t * this.rate, vb) || this.step(1, this.tau + t * this.rate, vb)) return true;
    return false;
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

/** 一个转动写成“绕哪根轴转多少弧度”的一根向量 */
function turned(q: THREE.Quaternion, out: THREE.Vector3) {
  const s = Math.hypot(q.x, q.y, q.z);
  const k = s > 1e-9 ? ((2 * Math.atan2(s, Math.abs(q.w))) / s) * (q.w < 0 ? -1 : 1) : 2;
  return out.set(q.x * k, q.y * k, q.z * k);
}
/** 接的时候最多多猛，弧度/秒² */
const HARD = 80;
/** 接缝：旧姿势和新姿势的差，带着原来的速度，在 T 秒里平滑归零。三个方向的速度都接得上 */
class Seam {
  private x0 = V();
  private v0 = V();
  private T = 0.01;
  set(offset: THREE.Quaternion, before: THREE.Quaternion, dt: number, T: number, most: number) {
    turned(offset, this.x0);
    if (dt > 0) turned(before, this.v0).negate().add(this.x0).multiplyScalar(1 / dt).clampLength(0, 14);
    else this.v0.set(0, 0, 0);
    // 差得多、转得快就多用一点时间，最多 most：真人的骨头一下子转不了那么猛
    this.T = Math.min(most, Math.max(T, Math.max(Math.sqrt((5.8 * this.x0.length()) / HARD), (4.5 * this.v0.length()) / HARD)));
  }
  clear() {
    this.x0.set(0, 0, 0);
    this.v0.set(0, 0, 0);
  }
  at(t: number, out: THREE.Quaternion) {
    if (t >= this.T) return out.identity();
    const { x0, v0, T } = this;
    const v = va.set(quintic(x0.x, v0.x, T, t), quintic(x0.y, v0.y, T, t), quintic(x0.z, v0.z, T, t));
    const a = v.length();
    return a > 1e-9 ? out.setFromAxisAngle(v.multiplyScalar(1 / a), a) : out.identity();
  }
}

function quintic(x0: number, v0: number, T: number, t: number): number {
  if (t >= T) return 0;
  if (x0 < 0) return -quintic(-x0, -v0, T, t);
  const a0 = Math.max(0, (-8 * v0 * T - 20 * x0) / (T * T));
  const T2 = T * T;
  const T3 = T2 * T;
  const A = -(a0 * T2 + 6 * v0 * T + 12 * x0) / (2 * T3 * T2);
  const B2 = (3 * a0 * T2 + 16 * v0 * T + 30 * x0) / (2 * T2 * T2);
  const C = -(3 * a0 * T2 + 12 * v0 * T + 20 * x0) / (2 * T3);
  return ((((A * t + B2) * t + C) * t + a0 / 2) * t + v0) * t + x0;
}

/**
 * 两段反解：让末端到 goal，弯的方向照原来的。返回够不够得着。
 * ahead：膝盖只能往前弯，最多往两边偏六十度。脚的目标离录像里很远时，照原来的弯向会弯到背后去
 */
function reach(a: Athlete, i0: number, i1: number, i2: number, goal: THREE.Vector3, prefer?: THREE.Vector3, ahead?: THREE.Vector3) {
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
  if (ahead) {
    ahead.addScaledVector(line, -ahead.dot(line)).normalize();
    const c = bend.dot(ahead);
    if (c < 0.5) bend.addScaledVector(ahead, 2 * (0.5 - c)).normalize();
  }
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
/** 后场来不及、在身侧打：真人是蹬跨出去、手臂在肩到头的高度抡过去（库里归在头顶那一组，击球点在身侧）；左边是转身背对网的高位反手 */
const REAR_FORE: Record<string, number> = { side: 0, fore: 0.3, 'fore-net': 0.8 };
const REAR_BACK: Record<string, number> = { 'back-over': 0, back: 0.2, 'back-net': 0.6 };
/** 胸口到头顶之间的球：自己的头顶拍、反手高点拍也算得上（只给 3 号用） */
const HIGH: Record<string, string> = { over: 'fore', 'back-over': 'back' };
/** 片段是哪位真实球员的：0 控制型，1 高个子重炮，2 弹跳型重炮，3 玩家本人，4 女选手，5 后来补的男子单打（三位男选手都当自己的用） */
const who = (id: string) => (id[0] === 'U' ? 3 : id[0] === 'W' ? 4 : id[0] === 'M' ? 5 : id.endsWith('S') ? 0 : parseInt(id) < 30 ? 1 : 2);
/** 鱼跃：扑出去、倒地、再爬起来，都是真人的 */
const DIVE = { fore: { 'dive-fore': 0, fore: 3.4, 'fore-net': 3.4 }, back: { 'dive-back': 0, back: 3.4, 'back-net': 3.4 } };
/** 扑出去人在空中，比跑着能多过去一截 */
const FLY = 1.4;
/** 挑片段：骨盆要挪到的地方，比真人从对手出手起挪得到的远一米，算多贵 */
const BEYOND = 4;

/** 拍子上的点：离握拍点多远、偏左右多少 */
const PROBES: [number, number][] = [[0.14, 0], [0.24, 0], [0.34, 0], [0.42, 0.075], [0.42, -0.075], [0.5, 0.09], [0.5, -0.09], [0.6, 0]];
/** 身体的胶囊：从哪个关节到哪个关节、半径、延长多少、胖瘦看 thick 的第几个 */
const BODY: [number, number, number, number, number?][] = [
  [B.RightLeg, B.RightShin, 0.092, 1, 3], [B.LeftLeg, B.LeftShin, 0.092, 1, 3], [B.RightShin, B.RightFoot, 0.062, 1, 4], [B.LeftShin, B.LeftFoot, 0.062, 1, 4],
  [B.Hips, B.Chest, 0.15, 1, 1], [B.Chest, B.Neck1, 0.12, 1], [B.Neck2, B.Head, 0.115, 2.2],
];

/** 两条腿 */
const LOWER = new Set<number>([B.RightLeg, B.RightShin, B.RightFoot, B.RightToeBase, B.LeftLeg, B.LeftShin, B.LeftFoot, B.LeftToeBase]);
/** 换片段用多久消掉差异 */
const BLEND = 0.26;
/** 启动步：真人在对手击球前这么久开始起跳，击球那一刻正好在空中，落地就蹬出去 */
const HOP = 0.3;
/** 回位时挑脚下一直在动的：几乎不动的片段加多少价 */
const STILL = 0.9;
/** 去接球的脚步：一段真人动作至少要这么长（秒），短了每秒加多少价；刚用过的那段再用一遍加多少价——免得同一小截来回放，步子迈不开、人却在平移 */
const WHOLE = 0.8;
const CHOP = 6;
const LOOP = 3;
/** 离该回的地方这么近就算到了；到了还在动的片段加多少价；往回跑多快（米/秒） */
const HOME = 0.5;
const CALM = 1.5;
const HOMING = 3.6;
/** 跑动最慢放到几成速度：再慢就像在水里走 */
const SLOW = 0.82;
/** 高球：人到位、拍子举好了，多出来的时间都用在这一刻，放这么慢 */
const CREEP = 0.12;
/** 举着拍等到只多出这么一点时间（秒）就放开：放开到原速要零点零几秒，正好用掉 */
const RELEASE = 0.06;
/** 打完回位，拍子放在身前：举着拍子的脚步，每秒加多少价 */
const WAVE = 10;
/** 高球：举着拍等的地方，离击球的地方最多这么远（米） */
const NEAR = 0.25;
/** 跑到位以后，从“举好拍”之前这么久接上（秒） */
const READY = 0.14;
/** 高球：小跑多快（米/秒）；照自己的步子跑，快过这么多、一步迈成原来的几倍就嫌贵；等着的时候身子不稳，每秒多贵；先跑一段要赶得很，多贵；刚用过的片段多贵 */
const JOG = 2.4;
const TROT = 3.4;
const WIDE = 1.3;
const LOOSE = 0.2;
const RUSH = 4;
const AGAIN = 1.8;
/** 玩家还没挥：停在击球前这么久的姿势（拍子已经架满） */
const LOADED = 0.115;
/** 玩家按下去到拍子碰到球（秒），和规则里的一样 */
const PRESS = 0.05;
/** 上身探出去最快多快（米/秒） */
const LEAN = 5 / SIZE;
/** 最近踩过地的那只脚跑起来要补步子：跑得比这快（人身上的米/秒）才补；一步迈多久；身子过去多远就抬脚 */
const RUNNING = 3;
const SWING = 0.18;
const TRAIL = 0.3;
/** 脚钉在地上，身子已经多走了这么远：补一步（人身上的尺寸，米） */
const DRIFT = 0.22;
/** 赶远路：最后这么久留给挥拍那一段；每秒要多拖多少米才值得先跑 */
const LAST = 0.45;
/** 先跑的那一段走完了，离接挥拍不到这么久（秒）：不再塞一小段脚步 */
const SHRED = 0.45;
/** 擦网以后接着用手上这一拍：剩下的动作至少有等球时间的这么多，不然要慢放得像定住 */
const KEEP = 0.45;
/** 身子和这一拍开头差这么多（弧度）以上，才从半路接 */
const ASKEW = 0.4;
/** 去接球的脚步，起点的朝向和身子差一弧度算多贵（回位的脚步是 0.6） */
const FACING = 1.6;
/** 离网这么远（米）以后不放鱼跃：后场真人几乎不扑，跨一大步去救 */
const DEEP = 4.4;
const DRAGGED = 1;
/** 还在赶路的，对手出手前这么久才收脚：和规则层一样 */
const BRAKE = 0.13;
/** 手最多离开原来的动作多远去够球：贴身的球把手臂收回来打，远的球伸直 */
const STRETCH = 0.8;
/** 手腕最多再弯多少（弧度） */
const WRIST = 0.7;
/** 扑出去以后，骨盆回到这么高就算站起来了 */
const RISEN = 0.74;
/** 蹲着的身子撑起来：最快每秒多少米、多久撑到这么快（米/秒²）。片段自己跳得更快就照片段 */
const CLIMB = 1.3;
const HEAVE = 20;
/** 落脚点最多比录像里再往前多少 */
const AHEAD = 0.22;
/** 一步最快多久迈完 */
const SOON = 0.14;
/** 身子往下最快多快（米/秒）、多猛（米/秒²），落地屈膝多猛；起跳最快多快、蹬得多猛。往下的是动作库里真人的上限；往上的比库里最快的 2.97、38 高一点，再低高球就够不着了 */
const PLUNGE = 2.75;
const WEIGHT = 30;
const CUSHION = 38;
const LEAP = 3.4;
const THRUST = 45;
/** 脚跟最多抬多少（弧度）；离伸直还有几成就开始抬；抬得多快 */
const TIPTOE = 0.9;
const RISE = 0.06;
/** 腾空的脚离大腿根最近到腿长的几成：再近真人的腿折不过去，膝盖朝哪边也定不住；从多远开始让 */
const TUCK = 0.42;
const GIVE = 0.1;
const HEEL = 70;
/** 玩家等球：提前多久开始往前送、送掉几成 */
const COIL = 0.2;
const BRINK = 0.5;
/** 离地、落地前后多久（秒）开始对准踩点 */
const ALOFT = 0.24;
/** 抬起来的脚往新的落点挪得多快 */
const SETTLE = 14;
/** 迈出去的脚最多多猛（米/秒²）；换片段时一步最多多久 */
const FLING = 120;
const WAIT = 0.28;
/** 借别人的脚步走，每秒最多多迈多少米 */
const HAUL = 2;
/** 发球：碰到球前这么久，手才松开 */
const LET_GO = 0.09;

/** 先走一段走到哪：在人和击球站位的直线上，离站位还剩 rest。本来就这么近就原地等，不为了凑那一拍自己的跑动先往反方向走 */
function toward(here: THREE.Vector3, x: number, z: number, rest: number) {
  const [dx, dz] = [here.x - x, here.z - z];
  const far = Math.hypot(dx, dz);
  // 离得远就不能干站着：再怎么也先走掉一截
  const k = Math.min(far > 0.7 ? 0.55 : 1, rest / Math.max(1e-6, far));
  return V(x + dx * k, 0, z + dz * k);
}
/** 借这一段从 a 到 b 的步子走 way 米：跑得最急的那一截有多快（米/秒）；一步要迈成原来的几倍 */
function pacing(s: Stream, a: number, b: number, way: number): [number, number] {
  const n = 20;
  let [px, pz] = hipAt(s, a);
  let [all, most, p1, p2, p3] = [0, 0, 0, 0, 0];
  for (let i = 1; i <= n; i++) {
    const [x, z] = hipAt(s, a + ((b - a) * i) / n);
    const d = Math.hypot(x - px, z - pz);
    [px, pz] = [x, z];
    all += d;
    most = Math.max(most, d + p1 + p2 + p3);
    [p3, p2, p1] = [p2, p1, d];
  }
  return [((most / Math.max(0.01, all)) * way) / Math.max(0.01, ((b - a) * 4) / n), way / Math.max(0.35, all)];
}
const same = (a: Spot | null, b: Spot | null) => (a === null || b === null ? a === b : a.r === b.r && a.d === b.d);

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
  style: 0 | 1 | 2 | 3 | 4 | null = null;

  /** 这段动作不是自己的，要多花多少：先用自己的，不够再借。3 号（玩家那个人）和 4 号（女选手）的动作不借给别人 */
  private strange(stream: number, cost: number) {
    const by = who(this.lib.streams[stream].id);
    if (by === 3 || by === 4) return this.style === by ? 0 : 99;
    if (by === 5) return this.style === 3 || this.style === 4 ? cost : 0;
    return this.style === null || by === this.style ? 0 : cost;
  }
  private lib: MoveLibrary;
  private play: Play | null = null;
  private pose = new Pose();
  private seams = MOVING.map(() => new Seam());
  private seamAt = 9;
  /** 这一格刚换了片段，姿势还没摆：新片段放多快这时候才定，定了再算接缝 */
  private open = false;
  private openFrom = 0;
  private openBlend = 0;
  private openRate = 1;
  private openFirst = true;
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
  /** 这一段已经挑过往哪回了，当时玩家选的站位 */
  private routed: Play | null = null;
  private wish: Spot | null = null;
  /** 上身探出去多少 */
  private tilt = V();
  /** 身子最快多快（米/秒）、起动刹车最猛多猛（米/秒²）：动作库里的真人最快 5.5、最猛 40，再留一点余地 */
  private get fast() {
    return 5.2 / this.size;
  }
  private get spring() {
    return 34 / this.size;
  }
  /** 身子还欠着多少没跟上；真正在哪、多快；上一帧该在哪 */
  private behind = V();
  private was = V();
  private gait = V();
  private meant = V();
  /**
   * again、extra：补了一步，踩在哪；是哪一段里补的。
   * pin、pinned：跑起来补的那一步，钉在场地上的这一点；flat、laid：脚掌放平朝哪，放平了几成
   */
  private feet = [0, 1].map(() => ({
    at: V(), t: 9, T: 0.24, down: true, lift: 0, again: V(), extra: null as Play | null, pin: V(), pinned: false, flat: Q(), laid: 0,
    // 换目标那一刻：脚离新目标多远、带着多快的速度；上一帧的目标；刚换了目标；还没算出新目标自己走多快；上一帧踩实了没有
    from: V(), speed: V(), was: V(), anew: false, wait: false, firm: false,
    // 半路改了主意，落脚的地方跟着变了：先记着差多少，踩着的脚不动，抬起来再慢慢还；落脚的目标自己走得多快
    loan: V(), repay: V(), pace: V(),
    // 脚走得多快；片段原本的脚印；离伸直几成开始收；脚跟抬了多少、多快
    stride: V(), base: V(), print: V(), raw: Q(), soften: 0.03, heel: 0, hoist: 0,
  }));
  /** 上一帧脚是照哪一段、哪个计划踩的 */
  private plan = [V(), V(), V()];
  private planned: Play | null = null;
  private prior = new Pose();
  /** 最近踩过地的是哪只脚 */
  private trodden = 0;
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
  /** 骨盆上一帧画在多高、往上走得多快；片段自己上一帧多高、是哪一段 */
  private stands = 0;
  private climbs = 0;
  private hangs = 0;
  private loose = 0;
  /** 身子还没掉到该在的地方，差多高 */
  private hover = 0;
  private hung: Play | null = null;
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
    this.stand(0, a.trod[0], 0);
    this.stand(1, a.trod[1], 0);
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

  private choose(goal: THREE.Vector3, want: Record<string, number>, have: number, here: THREE.Vector3, after: number, hard: boolean, most: number, leap: boolean, glide: boolean, from?: THREE.Vector3, whole = 0) {
    this.leading = false;
    let best: Move | null = null;
    let low = Infinity;
    for (const m of this.lib.moves) {
      const own = this.style === 3 && who(this.lib.streams[m.s].id) === 3;
      // 自己有一拍是往右前方跑、反手挑起来的：右边网前的低球也给它
      const right = m.g === 'back-net' && m.go[0] + m.at[0] < -0.3 && goal.y < 1 ? want['fore-net'] : undefined;
      const aside = want.side !== undefined && m.g === 'over' && m.h <= 2.3 && m.at[0] < -0.55 ? want.side : undefined;
      const kind = want[m.g] ?? aside ?? (!own ? undefined : goal.y > 1.7 && m.h - goal.y < 0.45 ? want[HIGH[m.g]] : right);
      if (kind === undefined) continue;
      const need = m.t[1] - m.t[0];
      const gx = goal.x - m.at[0] - here.x;
      const gz = goal.z - m.at[2] - here.z;
      const tall = goal.y - m.h;
      // 够高了往下补容易，不够高往上补难。自己站着打的那几拍量过：高二十厘米以内拍面都够得到球，再高就差得远
      let cost = kind + Math.abs(tall) * 2.4 + (m.jump > 0.05 ? Math.max(0, tall - 0.1) * 2 : own ? Math.max(0, tall - 0.2) * 10 : Math.max(0, tall - 0.1) * 6) + Math.max(0, tall - 0.55) * 8;
      const miss = Math.hypot(gx - m.go[0], gz - m.go[1]);
      const loose = m.loose ?? 9;
      // 一段放到底：要多挪多远（挪到头也够不着的，不挑）、时间合不合适。片段短、要多挪的又远，就会像被拖着走：超过每秒一米就很贵
      let chase = miss * 1.05 + Math.max(0, miss - most * (m.k === 'dive' ? FLY : 1)) * 5 + Math.max(0, miss / Math.max(0.15, Math.min(have, need / SLOW)) - 1) * 0.9;
      chase += loose < 9 && have > need ? (have - need) * loose * LOOSE : Math.abs(Math.log(need / Math.max(0.25, have))) * 0.9;
      let ahead = false;
      if (glide && loose < 9) {
        // 高球：先借别人的脚步跑到球底下，再接这一段举着拍等。只看等得稳不稳，不看它自己跑了多远
        const way = Math.hypot(gx, gz);
        const time = have - (m.t[1] - m.hold! + READY);
        if (time > 0.3) {
          const walk = 0.45 + Math.max(0, time - way / JOG - 0.2) * loose * LOOSE + Math.max(0, way / time - 2.6) * RUSH;
          // 自己的步子要跑得很赶、迈得很大才到得了，也算贵
          const [quick, wide] = pacing(this.lib.streams[m.s], Math.max(m.t[0], m.t[1] - have * 1.32), m.hold!, way);
          chase += Math.max(0, wide - WIDE) * 2 + Math.max(0, quick - Math.max(TROT, way / time)) * 0.6;
          ahead = walk < chase;
          if (ahead) chase = walk;
        }
      }
      cost += chase;
      if (from && whole > 0) {
        // 从对手出手那一刻算，真人这点时间挪不了这么远：这一拍够得不够长，宁可换够得长的
        const ax = goal.x - m.at[0] - from.x;
        const az = goal.z - m.at[2] - from.z;
        const all = Math.hypot(ax, az);
        cost += Math.max(0, all - this.ground(whole, all > 0.01 ? az / all : 0)) * BEYOND;
      }
      cost += Math.abs(m.pos[1] + m.go[1] + m.at[2] - goal.z) * 0.08;
      if (after > 0) cost += (m.t[2] > 0 ? Math.abs(Math.log((m.t[2] - m.t[1]) / after)) : 1.6) * 0.25;
      // 挑启动步看得清的
      cost += 0.4 * (1 - Math.min(1, m.hop![0] / 0.14)) + 0.4 * (1 - Math.min(1, m.hop![1] / 0.16));
      if (hard && m.k === 'bhdrop') cost += 0.4;
      // 跳不跳是定好的：要跳就挑跳得明显的，不跳就挑脚下稳的
      if (goal.y > 1.95) cost += leap ? Math.max(0, 0.25 - m.jump) * 6 : Math.max(0, m.jump - 0.1) * 4;
      // 进攻型和控制型的人，动作不一样
      cost += this.strange(m.s, 1);
      const used = this.recent.indexOf(m);
      // 自己的就那么几拍，轮着来，别老是同一拍
      if (used >= 0) cost += own || loose < 9 ? AGAIN - used * AGAIN * 0.1 : 0.55 - used * 0.06;
      if (cost < low) {
        low = cost;
        best = m;
        this.leading = ahead;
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

  /** 换片段的这一格才知道新片段要放多快（赶时间就快、到位等就慢）：速度差按定下来的快慢重算。
   *  以前新片段先照原速接上，再在零点零几秒里变到该有的快慢，每回换片段都一顿 */
  private rejoin(p: Play) {
    const [now, before] = this.shown;
    const from = this.openFrom;
    const blend = this.openBlend;
    sample(p.stream, from - this.lastDt * p.rate, this.prior);
    sample(p.stream, from, this.pose);
    for (let i = 0; i < N; i++) this.seams[i].set(qa.copy(this.pose.q[i]).invert().premultiply(now.q[i]), qb.copy(this.prior.q[i]).invert().premultiply(before.q[i]), this.lastDt, blend, LOWER.has(i) ? blend : Math.max(blend, 0.45));
    const d = p.shift(from, va);
    const [x, z] = [this.pose.hips.x + d.x, this.pose.hips.z + d.z];
    sample(p.stream, from + 0.03, this.pose);
    const e = p.shift(from + 0.03, va);
    this.surge.set((now.hips.x - before.hips.x) / this.lastDt - ((this.pose.hips.x + e.x - x) / 0.03) * p.rate, 0, (now.hips.z - before.hips.z) / this.lastDt - ((this.pose.hips.z + e.z - z) / 0.03) * p.rate).clampLength(0, 3);
  }

  /** 换到另一拍：现在的姿势和新姿势的差记下来，慢慢消掉 */
  private cut(play: Play, blend = BLEND) {
    const first = this.fresh || !this.play;
    this.play = play;
    this.mix = play.move.g === 'rest' ? blend : 0;
    // 新片段在这一格之前是什么样：两边的速度都要算进去，接上那一刻才不会顿
    sample(play.stream, play.tau - this.lastDt * play.rate, this.prior);
    sample(play.stream, play.tau, this.pose);
    const [now, before] = this.shown;
    this.seamAt = 0;
    this.open = true;
    this.openFrom = play.tau;
    this.openBlend = blend;
    this.openRate = play.rate;
    this.openFirst = first;
    for (let i = 0; i < N; i++) {
      if (first) this.seams[i].clear();
      else this.seams[i].set(qa.copy(this.pose.q[i]).invert().premultiply(now.q[i]), qb.copy(this.prior.q[i]).invert().premultiply(before.q[i]), this.lastDt, blend, LOWER.has(i) ? blend : Math.max(blend, 0.45));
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
    this.feet.forEach((f) => {
      f.t = first ? 9 : 0;
      f.anew = !first;
      if (first) {
        f.pinned = false;
        f.extra = null;
        f.laid = 0;
      }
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
    return p ? `${p.move.g}/${p.move.k}-${p.stream.id} ×${p.rate.toFixed(1)} 换了${this.seamAt.toFixed(2)} 到${(p.tau - p.move.t[1]).toFixed(2)}/${(p.until - p.move.t[1]).toFixed(2)}` : '';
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
    // 电脑一起跑就想好了怎么打，那不算在挥：离碰球还早，接着跑
    const free = !f.swing || f.swing.t - match.since > LAST;
    if (this.lead.ball === ball && f.contact && free && match.since < this.lead.until) {
      if (this.play!.tau < this.play!.until - 0.02) return;
      // 这一段走完了，还没到时候：再走一段。只差一点就不塞碎步了，直接接挥拍，多出来的时间在举拍等球里用掉
      const more = this.lead.until - match.since;
      if (more > SHRED) {
        this.walk(this.lead.to, more, false);
        return;
      }
      this.lead.until = match.since;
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
    // 发球和接发不鱼跃
    const lunge = match.shots.length <= 2 || Math.abs(p.z) > DEEP ? false : c ? f.dive && p.y < 1.05 : Math.hypot(match.shuttle.v.x, match.shuttle.v.z) > 24 && Math.abs(goal.x - here.x) > 0.7;
    const rear = !!c && Math.abs(p.z) > DEEP && p.y < 1.95;
    const want: Record<string, number> = lunge ? DIVE[left ? 'back' : 'fore'] : rear && c!.grip === 'fore' && p.y >= 1.2 ? REAR_FORE : rear && c!.grip === 'back' && p.y >= 1.5 ? REAR_BACK : c ? WANT[c.grip] : p.y > 1.9 ? WANT.over : left ? WANT.back : WANT.fore;
    // 片段本来就在跑，这是在它上面再多挪多少：扑出去、咬牙追的时候步子更大
    const most = (c ? (f.dive ? 3.6 : 2.4 + 1.2 * clamp(f.burst - 1)) : 0.5) * Math.min(1.6, have) * clamp(have / 0.35, 0.5, 1) / SIZE;
    const ready = fresh ? undefined : this.lead.move;
    // 擦网：球换了路线，可人已经在挥了。接着用手上这一拍去够，不从头换一个动作
    const old = this.play;
    const same = match.tumbling && c && old && !old.hit && old.move.k !== 'dive' && old.move.g !== 'rest' && old.move.g !== 'home' && old.move.g !== 'serve' && old.move.t[1] - old.tau > have * KEEP ? old : undefined;
    if (same) this.leading = false;
    if (this.fromBall !== match.hitAt) {
      this.fromBall = match.hitAt;
      this.fromSpot.copy(here).setY(0);
    }
    const from = this.fromSpot;
    const whole = match.since + have;
    const m = ready ?? same?.move ?? this.choose(goal, want, have, here, 1, !!c && c.incoming > 30, most, f.leap > 0, fresh && !!c && free, from, c ? whole : 0);
    const high = m.loose! < 9 && !!c;
    this.lead.move = undefined;
    // 骨盆要到哪：球减去这一拍的击球点。从对手出手那一刻算，真人挪不了那么远的，就停在真人到得了的地方，手去够
    let [gx, gz] = [goal.x - m.at[0], goal.z - m.at[2]];
    if (c) {
      const ax = gx - from.x;
      const az = gz - from.z;
      const all = Math.hypot(ax, az);
      const reach = this.ground(whole, all > 0.01 ? az / all : 0);
      if (all > reach) {
        gx = from.x + ax * (reach / all);
        gz = from.z + az * (reach / all);
      }
    }
    // 要跑一段的球，不放录像里站着没动的那个开头。先跑过一段的，直接接举拍等球
    const set = ready ? m.hold! - READY : same ? same.tau : this.turned(m, Math.hypot(gx - here.x, gz - here.z) > 0.7 ? this.stir(m) : m.t[0]);
    const need = m.t[1] - set;
    const spare = have - need / 0.9;
    if (this.leading && free) {
      // 高球：一口气跑到球底下，剩下的时间举着拍等
      const [hx, hz] = hipAt(this.lib.streams[m.s], m.hold!);
      const [tx, tz] = hipAt(this.lib.streams[m.s], m.t[1]);
      const under = V(gx, 0, gz).sub(V(tx - hx, 0, tz - hz).clampLength(0, NEAR));
      const way = vb.copy(under).sub(here).setY(0).length();
      const tail = m.t[1] - m.hold! + READY;
      // 已经跑到了：时间不多就直接架拍等，不再垂着拍子倒脚步。还要等很久的也只接一段，不一小段一小段地换
      const wait = have - tail;
      const there = !fresh && way <= 0.35;
      if (wait > (fresh ? 0.3 : there ? 0.9 : 0.6)) {
        const run = there ? wait - 0.5 : clamp(way / JOG + 0.2, 0.3, wait);
        if (this.walk(under, run, false)) {
          this.seen = -1;
          this.lead = { ball, until: match.since + run, to: under, move: m };
          return;
        }
      }
    }
    // 离得远：这一段自己走得太少，全靠拖就成了一步滑过去。先借真人跑动的步子赶一段，最后这点时间再接挥拍
    if (fresh && !same && c && free && m.k !== 'dive' && have > LAST + 0.3 && Math.hypot(gx - here.x - m.go[0], gz - here.z - m.go[1]) > DRAGGED * have) {
      const s = this.lib.streams[m.s];
      const a = hipAt(s, Math.max(set, m.t[1] - LAST));
      const b = hipAt(s, m.t[1]);
      const to = toward(here, gx, gz, Math.hypot(b[0] - a[0], b[1] - a[1]));
      if (this.walk(to, have - LAST, false)) {
        this.recent.shift();
        this.seen = -1;
        this.lead = { ball, until: match.since + have - LAST, to };
        return;
      }
    }
    if (fresh && !same && c && free && m.k !== 'dive' && !high && spare > 0.26) {
      // 球飞得高：不慢放，先走过去一部分，剩下的留给挥拍那一拍自己走
      this.recent.shift();
      this.seen = -1;
      const to = toward(here, gx, gz, Math.hypot(m.go[0], m.go[1]));
      this.lead = { ball, until: match.since + spare, to };
      this.walk(to, spare, false);
      return;
    }
    // 时间不够就从中间接，时间多就晚点起动
    const skip = Math.max(0, need - have * 1.32);
    const play = new Play(this.lib, m, set + skip);
    sample(play.stream, play.tau, this.pose);
    play.d0.subVectors(here, this.pose.hips).setY(0);
    sample(play.stream, m.t[1], this.pose);
    play.target.copy(goal);
    play.d1.set(gx - this.pose.hips.x, 0, gz - this.pose.hips.z);
    // 够不到的球：尽力追，但不滑过去。这么点时间里真人最多能挪多远，就挪多远
    const go = vb.copy(this.pose.hips).add(play.d1).sub(here).setY(0);
    const long = go.length();
    const far = this.ground(match.since + have, long > 0.01 ? go.z / long : 0) * (c ? 1 : 0.8);
    if (long > far) play.d1.addScaledVector(go, far / long - 1);
    this.face(play);
    play.d2.copy(play.d1);
    // 刚从地上爬起来：接得慢一点
    this.cut(play, here.y < 0.55 ? 0.34 : have < 0.45 ? 0.17 : BLEND);
  }

  /** 人已经侧过身了（比如接发球的站姿）：这一拍开头那段“从正面转成侧身”不放，从朝向对得上的那一刻接。不然会先转回正面、再转一次 */
  private turned(m: Move, set: number) {
    const end = m.hold! - READY;
    if ((m.loose ?? 9) >= 9 || end < set + 0.1) return set;
    const s = this.lib.streams[m.s];
    const yaw = yawOf(this.shown[0].q[0]);
    sample(s, set, this.pose);
    const y0 = yawOf(this.pose.q[0]);
    const off = Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0));
    if (Math.abs(off) < ASKEW) return set;
    for (let t = set + 0.05; t < end; t += 0.05) {
      sample(s, t, this.pose);
      const y = yawOf(this.pose.q[0]);
      const d = Math.atan2(Math.sin(yaw - y), Math.cos(yaw - y));
      if (d * off <= 0 || Math.abs(d) < 0.15) return t;
    }
    return set;
  }

  /** 这一拍录像里的人从什么时候开始真的动了 */
  private stir(m: Move) {
    const s = this.lib.streams[m.s];
    const [x, z] = hipAt(s, m.t[0]);
    let t = m.t[0];
    for (; t < m.t[1] - 0.6; t += 1 / 30) {
      const [ax, az] = hipAt(s, t + 0.1);
      if (Math.hypot(ax - x, az - z) > 0.12) break;
    }
    return t;
  }
  /** 对手出手后 t 秒碰球，这一路身子最多挪多远：真人最快挪多远，就是多远。way = 1 往网前，−1 往后退 */
  private ground(t: number, way: number) {
    const front = real(REAL_FRONT, t, 3.6);
    const back = real(REAL_BACK, t, 2.4);
    return (back + (front - back) * (0.5 + 0.5 * way)) / this.size;
  }

  /** 等待结束后紧接着的那一拍 */
  private after(r: Rest) {
    return this.lib.moves.find((m) => m.s === r.s && m.k !== 'dive' && Math.abs((m.g === 'serve' ? m.t[1] : m.t[0]) - r.t[1] - 0.34) < 0.03 && (m.g === 'serve') === (r.k === 'serve'));
  }
  private next: Move | null = null;
  /** 对手出手那一刻人在哪（是哪一拍的）：这一拍总共能挪多远，从这里量 */
  private fromBall = -1;
  private fromSpot = new THREE.Vector3();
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
    const s = match.bound(f, left);
    const to = this.spot(s.r, s.d, V());
    const T = left - HOP;
    // 离得远：先赶路，一直跑到对手快出手，不站住等启动步
    const run = left > BRAKE + 0.12 && vb.subVectors(to, this.shown[0].hips).setY(0).length() > 2.4 * Math.max(0, T);
    if (!run && T < 0.12) return;
    this.routed = this.play!;
    this.wish = f.wish;
    this.walk(to, run ? left - BRAKE : T, true, run);
  }

  /** 用真人的脚步走到 to，一共有 T 秒。home = 回位：最后要接上启动步；run = 离得远，来不及做启动步，一直跑 */
  private walk(to: THREE.Vector3, T: number, home: boolean, run = false) {
    const p = this.play!;
    const [now, before] = this.shown;
    const here = now.hips;
    const need = V().copy(to).sub(here).setY(0);
    const a = this.figure;
    const dt = Math.max(1e-3, this.lastDt);
    const [hy, yaw, vx, vz] = [here.y, yawOf(now.q[0]), (here.x - before.hips.x) / dt, (here.z - before.hips.z) / dt];
    const limbs = [B.RightFoot, B.LeftFoot, B.RightHand].map((b) => V(a.pos[b].x - a.pos[0].x, a.pos[b].y, a.pos[b].z - a.pos[0].z));
    // 真人打完是马上跑回去，不会匀着时间慢慢挪
    const distance = need.length();
    const quick = home ? Math.min(T, Math.max(0.3, distance / HOMING)) : T;
    const fit = (go: [number, number], long: number, hop: boolean) => {
      const last = (hop || !home || run) && T - long < 0.2;
      const time = last ? T : long;
      const rate = long / time;
      const part = Math.min(1, time / quick);
      const drag = Math.hypot(need.x * part - go[0], need.z * part - go[1]) / time;
      if ((!last && T - long < 0.14) || rate > 1.35) return Infinity;
      return drag * 1.1 + Math.max(0, drag - 0.7) * 4 + Math.abs(Math.log(rate)) * 0.9 + (last ? (home && !run ? 0 : Math.max(0, Math.min(T, WHOLE) - long) * CHOP) : 0.12 + (home && !run ? Math.max(0, 0.45 - long) * 1.2 : Math.max(0, WHOLE - long) * CHOP));
    };
    let best: Cue | null = null;
    let low = Infinity;
    if (home && !run && p.tau < p.until - HOP - 0.1 && p.move.t[2] > 0) {
      // 就用同一段接着放，不用换
      sample(p.stream, p.until - HOP, this.pose);
      const [ex, ez] = [this.pose.hips.x, this.pose.hips.z];
      sample(p.stream, p.tau, this.pose);
      const go: [number, number] = [ex - this.pose.hips.x, ez - this.pose.hips.z];
      const near = this.cues.find((c) => c.m === p.move && c.hop && c.t >= p.tau - 0.03);
      const still = near ? near.still : 0;
      const wave = near ? near.wave : p.move.g === 'serve' ? p.move.wave! : 0;
      low = fit(go, p.until - HOP - p.tau, true) - 0.15 + (distance > HOME ? still * STILL : (1 - still) * CALM) + wave * WAVE;
      best = { m: p.move, t: p.tau, end: p.until - HOP, hop: true, away: false, still, wave, go, f: new Float32Array(0) };
    }
    for (const c of this.cues) {
      // 跑出去接球的那几步，只有要赶远路时才借
      if (home && c.away && !run && distance < 1.2) continue;
      let cost = fit(c.go, c.end - c.t, c.hop);
      if (home && c.away) cost += 0.2;
      if (cost >= low) continue;
      const { f: q } = c;
      const turn = Math.abs(Math.atan2(Math.sin(q[1] - yaw), Math.cos(q[1] - yaw)));
      // 去接球的路上身子朝哪就接朝哪的脚步：不然已经侧过身了，又被掰回正面再转一次
      cost += Math.abs(q[0] - hy) * 1.4 + turn * (home ? 0.6 : FACING) + Math.hypot(q[2] - vx, q[3] - vz) * 0.24;
      for (let k = 0; k < 3; k++) cost += Math.hypot(q[4 + k * 3] - limbs[k].x, (q[5 + k * 3] - limbs[k].y) * 1.3, q[6 + k * 3] - limbs[k].z) * (k < 2 ? 0.9 : 0.35);
      // 离得远挑脚下一直在动的；已经到了就站稳等着，不加小碎步
      if (home) cost += distance > HOME ? c.still * STILL : (1 - c.still) * CALM;
      cost += c.wave * WAVE;
      const used = this.stepped.indexOf(c.m);
      if (used >= 0) cost += home ? 0.5 - used * 0.08 : LOOP - used * 0.2 * LOOP;
      cost += this.strange(c.m.s, 0.3);
      if (cost < low) {
        low = cost;
        best = c;
      }
    }
    if (!best) return false;
    this.stepped.unshift(best.m);
    this.stepped.length = Math.min(5, this.stepped.length);
    // 一路跑的时候不带启动步：带着的话，这一段会停在起跳前等
    const hop = best.hop && home && !run;
    const play = new Play(this.lib, asHome({ ...best, hop }), best.t);
    play.hit = true;
    play.run = run;
    play.rate = !home ? 1 : run ? Math.max(1, p.rate) : p.rate;
    const go: [number, number] = [best.go[0], best.go[1]];
    if (hop) {
      // 启动步自己也会挪一点：算进去，对手出手时正好在该在的地方
      const a = hipAt(play.stream, best.end);
      const b = hipAt(play.stream, play.until);
      go[0] += b[0] - a[0];
      go[1] += b[1] - a[1];
    }
    sample(play.stream, play.tau, this.pose);
    play.d0.subVectors(here, this.pose.hips).setY(0);
    play.d1.copy(play.d0);
    const long = best.end - best.t;
    const last = (hop || !home || run) && T - long < 0.2;
    const part = Math.min(1, (last ? T : long) / quick);
    // 差的那一点分摊到步子里
    const extra = vb.set(need.x * part - go[0], 0, need.z * part - go[1]).clampLength(0, HAUL * (last ? T : long));
    play.d2.copy(play.d0).add(extra);
    this.swayed = 0;
    this.cut(play, 0.24);
    this.routed = play;
    return true;
  }
  private stepped: Move[] = [];
  /** 去接高球：时间比一拍动作长，先用真人的脚步走一段，到 until（这一球飞了多久）再接挥拍那一拍 */
  private lead: { ball: number; until: number; to: THREE.Vector3; move?: Move } = { ball: -1, until: 0, to: V() };
  /** 刚挑的这一拍要不要先跑一段 */
  private leading = false;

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
      const human = !match.demo && f.side === 1;
      // 玩家还没按：照“按得正好”排（正好的那一下比球到的点晚一点点）。这样按准了，最后这一截就是真人的原速；
      // 以前是提前冲到球跟前定住，等按下去再用四五成的速度挥完，每一拍都一顿
      // 球越快，晚碰的余地越小（和规则里算的一样）
      const slip = 0.3 / Math.max(1, c.incoming);
      const late = human ? Math.min(PRESS * 0.3, slip) : 0;
      // 停在哪儿等：头顶球停在满弓，低手球要等弓步跨到位
      const set = (p.move.h > 1.75 ? LOADED : LOADED * 0.48) * (human ? 0.8 : 1);
      const at = sw ? sw.t : Math.max(c.t + late, match.since + set * 0.75);
      const left = Math.max(dt * 0.5, at - match.since);
      const rest = tc - p.tau;
      // 动作还停在上一格：要走的时间是“剩下的”再加这一格，不然越近算得越快，最后一格会猛冲
      let k = rest / (Math.max(0, at - match.since) + dt);
      if (left > 0.4 && rest > 0.36) {
        k = clamp((rest - 0.34) / (left + dt - 0.34), SLOW, 1.7);
        // 高球：照真人的速度跑到位，多出来的时间举着拍等，到点了再原速打
        if ((p.move.loose ?? 9) < 9 && k < 1) {
          const spare = left + dt - rest;
          const way = p.move.hold! - 0.06 - p.tau;
          // 举着拍等，到点了一下子照原速挥出去：真人是从架好的姿势爆发的。以前快到点时慢慢放开，挥拍的头半截只有五到九成速度，看着像慢动作
          k = way > 0 ? clamp(way / (way + spare * 0.4), SLOW, 1) : spare > RELEASE ? CREEP : 1;
        }
      }
      // 最后这一下挥拍照真人的原速：早了晚了都在架满拍之前找回来，不把挥拍放慢放快
      // 电脑把球放一放（停顿）、碰球的时间往后挪了：拍子定住等，到点照原速挥。真人的停顿是停住，不是慢慢挥
      else if (!human) k = left + dt - rest > RELEASE * (left > 0.25 ? 1 : 0.5) ? CREEP : Math.max(0.85, rest > set + 0.02 && left > set + 0.02 ? Math.min(1.9, (rest - set) / (left + dt - set)) : k);
      else if (rest > set + 0.02 && left > set + 0.02) k = clamp((rest - set) / (left + dt - set), 0.45, 1.9);
      if (sw && !match.demo && f.side === 1) k = clamp(k, 0.3, 5);
      p.rate += (k - p.rate) * (sw || this.open ? 1 : Math.min(1, dt * Math.max(14, 5 / left)));
      let next = p.tau + p.rate * dt;
      // 还没决定挥：拍子架满，等着
      // 球越来越近，肘和身子先往前送：真按下去的时候只差最后那一截，不用一下子放完整个挥拍
      // 玩家按晚了才会停：停的地方离碰球至少留够按下去的那一点时间，按了以后还是原速
      // 停在“现在按下去，正好原速挥到球”的那一点
      if (!sw) next = Math.min(next, Math.max(p.tau, tc - (human ? Math.max(Math.max(0.02, Math.min(PRESS, c.t + slip - match.since)) + dt, set * (1 - BRINK * smooth(1 - (c.t - match.since) / COIL))) : set)));
      p.tau = Math.min(tc, next);
      // 多球的教练打的是手里的下一个，不是场上飞着的那个
      // 还没挥的时候等在说好的那一点：杀过来的球百分之几秒就是一两米，看早了身子会往前冲
      if (sw || left < 0.12) this.aimAt(match.multi && f.side === -1 ? c.p : flightAt(match.flight!, Math.min(match.flight!.end - 0.02, sw ? at : Math.max(c.t, at))).p, dt);
      return;
    }
    if (p.move.g === 'home' && match.phase === 'rally' && match.hitter !== f.side) {
      p.rate += (1 - p.rate) * (this.open ? 1 : Math.min(1, dt * 12));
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
      p.rate += (clamp((end - p.tau) / Math.max(dt, left), 0, 1.4) - p.rate) * Math.min(1, dt * 26);
      p.tau = Math.min(end, p.tau + p.rate * dt);
      this.swayed = 0;
      return;
    }
    if (match.phase === 'rally' && match.hitter === f.side) {
      const feet = this.feet[0].down || this.feet[1].down;
      // 扑完：人一站起来就走，不把录像里站着喘气的那一段放完；录像到头了人还蹲着，也得走
      let free = p.move.k === 'dive' && p.move.g !== 'home' ? p.tau > Math.min(tc + 0.5, wait - 0.02) && (this.shown[0].hips.y > RISEN || p.tau > wait - 0.02) : p.move.g === 'home' ? p.tau > wait - 0.012 : p.tau > Math.min(tc + 0.2, wait - 0.012) && this.routed !== p && (feet || p.tau > Math.min(tc + 0.3, wait - 0.012));
      // 玩家改了站位：收完拍就掉头往那边去，不等这一段走完。不然人往一边走，规则里的他早到另一边了
      if (p.tau > tc + (p.move.g === 'home' ? 0 : 0.2) && this.routed === p && !same(f.wish, this.wish) && feet) free = true;
      const time = left ?? (match.flight ? match.flight.end - match.since : 0);
      // 已经回到位了：站稳等着，不再一段接一段地倒小碎步。手上这一段不带启动步的，等对手快出手了再接一段带的
      if (free && p.move.g === 'home' && same(f.wish, this.wish) && !(p.move.t[2] > 0 ? false : left !== null && time < HOP + 0.4)) {
        const b = match.bound(f, time);
        if (this.spot(b.r, b.d, V()).sub(this.shown[0].hips).setY(0).length() < HOME) free = false;
      }
      if (free && time > BRAKE + 0.12) {
        this.recover(match, f, time);
        if (this.play !== p) return this.pace(dt, match, f);
      }
    }
    let k = 1;
    if (left !== null && (p.tau > tc + 0.22 || p.move.g === 'home')) {
      k = (wait - p.tau) / Math.max(0.05, left - (p.run ? BRAKE : HOP));
      // 这一段只是路上的一截，后面还要接着走：别放慢
      k = p.move.g === 'home' && !(p.move.t[2] > 0) && k < 0.72 ? 1 : clamp(k, 0.72, p.move.k === 'dive' ? 1.9 : 1.35);
    }
    p.rate += (k - p.rate) * (this.open ? 1 : Math.min(1, dt * 10));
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
    if (behind > 0.035) {
      this.cut(play, 0.12);
      this.open = false;
    }
    play.hit = true;
    // 挥得多快就带着多快收，慢慢回到原速：碰球那一下手臂不会突然刹住
    play.rate = clamp(play.rate, 0.6, 1.9);
    this.mood = 'effort';
    this.moodUntil = clock + 0.4;
    this.settle = true;
  }
  /** 这一帧正好是碰到球的那一刻 */
  private settle = false;

  /** 打完往哪回 */
  private homeward(match: Match, f: Fighter) {
    const p = this.play!;
    const other = this.other(match, f);
    const left = match.phase === 'rally' && match.hitter === f.side && other.contact ? (other.swing?.t ?? other.contact.t) - match.since : 9;
    const s = left < 9 ? match.bound(f, left) : base(f.last, f.shuttle);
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

  /** 片段原本的脚印在哪：混合、探身子都不动它，不然踩着的脚会跟着漂 */
  private prints() {
    const { pose, figure: a } = this;
    for (const k of [0, 1] as const) {
      const foot = k ? B.LeftFoot : B.RightFoot;
      const leg = k ? B.LeftLeg : B.RightLeg;
      const shin = k ? B.LeftShin : B.RightShin;
      const out = this.feet[k].print.copy(pose.hips);
      out.add(va.copy(a.base[leg]).sub(a.base[0]).applyQuaternion(pose.q[0]));
      out.add(va.copy(a.base[shin]).sub(a.base[leg]).applyQuaternion(pose.q[leg]));
      out.add(va.copy(a.base[foot]).sub(a.base[shin]).applyQuaternion(pose.q[shin]));
      if (a['pop']) out.y += a.rest[foot].y - a.base[foot].y;
      this.feet[k].raw.copy(pose.q[foot]);
    }
  }

  private compose(dt: number, match: Match, f: Fighter) {
    const p = this.play!;
    const a = this.figure;
    const { pose } = this;
    if (this.settle) {
      this.settle = false;
      this.settled = true;
      this.homeward(match, f);
    }
    if (this.open) {
      this.open = false;
      if (!this.openFirst && this.play === p && p.rate !== this.openRate) this.rejoin(p);
    }
    sample(p.stream, p.tau, pose);
    this.prints();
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
    a.pos[0].copy(pose.hips).add(this.lent);
    // 打完就换到别的片段时，送出去的身子也是一点点收回来的，不在一帧里弹回去
    this.reach = this.fresh ? swing : Math.max(swing, this.reach - dt * 5.5);
    a.fit(this.reach);
    this.follow(dt, V().copy(a.pos[0]).setY(0), this.fresh || match.phase === 'ready');
    for (const q of a.pos) q.add(this.behind);

    // 脚
    const goals = [V(), V()];
    let sag = 0;
    for (const k of [0, 1] as const) {
      const foot = k ? B.LeftFoot : B.RightFoot;
      const leg = k ? B.LeftLeg : B.RightLeg;
      const toe = k ? B.LeftToeBase : B.RightToeBase;
      const shin = k ? B.LeftShin : B.RightShin;
      const state = this.feet[k];
      const other = this.feet[1 - k];
      const shift = V();
      let down = p.step(k, p.tau, shift);
      const moved = p.shift(p.tau, V());
      // 真的踩实了：不是正在换目标的那一步
      const firm = down && state.down && state.t >= state.T && !state.anew;
      const [p0, p1, p2] = this.plan;
      if (firm && this.planned === p && !state.extra && !state.pinned && p.d0.distanceToSquared(p0) + p.d1.distanceToSquared(p1) + p.d2.distanceToSquared(p2) > 0) {
        const { d0, d1, d2 } = p;
        [p.d0, p.d1, p.d2] = this.plan;
        const old = V();
        p.step(k, p.tau, old);
        [p.d0, p.d1, p.d2] = [d0, d1, d2];
        old.sub(shift);
        state.loan.add(old);
        state.was.sub(old);
      }
      if (state.extra) {
        if (down && state.extra === p) shift.copy(state.again);
        else {
          // 该迈的那一步到了：从补的那个地方接着走
          if (state.extra === p) {
            const gap = va.copy(state.again).sub(shift);
            state.loan.add(gap);
            state.was.sub(gap);
          }
          state.extra = null;
        }
      }
      const { gait } = this;
      // 身子跑得比录像里快，录像里的落脚点会远到够不着：落在身子跟前
      const front = V().copy(shift).sub(moved).setY(0);
      if (!state.extra && (!down || !state.down || this.planned !== p) && front.dot(gait) > 0 && front.length() > AHEAD) {
        shift.add(front.multiplyScalar(AHEAD / front.length() - 1));
        if (down) {
          state.extra = p;
          state.again.copy(shift);
        }
      }
      // 身子超过这只脚多远了：跑着的时候只看往前的那一截，脚还在身子前面的不算
      const late = V().copy(moved).sub(shift).sub(state.loan).setY(0);
      const trail = gait.lengthSq() > 0.25 ? late.dot(gait) / gait.length() : late.length();
      // 身子要比录像里多走一大截，这只脚还钉在后面：补一步跟上，不拖着滑过去。两只脚轮着来
      if (down && state.t >= state.T && other.t >= other.T && Math.abs(p.tau - tc) > 0.08 && trail > DRIFT && p.step(k, Math.min(p.until, p.tau + 0.1 * p.rate), V())) {
        state.extra = p;
        p.shift(Math.min(p.until, p.tau + 0.3 * p.rate), state.again);
        shift.copy(state.again);
        state.anew = true;
        state.t = 0;
      }
      // 钉在地上的是前掌，不是脚踝：换片段时脚掌还在慢慢转，脚踝绕着前掌让
      const ball = V().copy(a.rest[toe]).sub(a.rest[foot]);
      const g = goals[k].copy(state.print).add(va.copy(ball).applyQuaternion(state.raw).sub(ball.applyQuaternion(a.rot[foot]))).add(shift);
      down = this.stride(k, p, dt, moved, down);
      if (state.pinned) g.copy(state.pin);
      // 腾在空中的腿照录像自己摆，只有刚离地、快落地才对准踩点
      else if (!down && SIZE !== 1) {
        const free = va.copy(a.pos[foot]);
        free.y -= this.sag;
        g.copy(free.lerp(g, p.close(k, p.tau, ALOFT)));
      }
      // 跳得比录像里高：腾空的脚跟着身子上去
      if (!state.pinned && !down && this.lent.y > 0 && p.move.jump > 0.05) g.y += this.lent.y;
      const ankle = this.ankle[k];
      // 接到等待、走路的片段：混合还没完，脚就还没落地
      if (state.anew) {
        state.loan.set(0, 0, 0);
        state.repay.set(0, 0, 0);
        if (!state.pinned) {
          state.T = Math.max(this.mix, clamp(Math.hypot(ankle.x - g.x, ankle.z - g.z) / 3.4, 0.22, 0.36));
          // 迈这一步的时间对准录像里下一次落地，不然脚还在半空，该踩的那一下已经过去了
          if (this.mix === 0) {
            const next = p.next(k, p.tau, SOON * p.rate) / Math.max(0.3, p.rate);
            if (next >= 0 && next < state.T) state.T = Math.max(SOON, next);
          }
        }
        // 摆到一半的脚接着往前摆，不会一帧停住再从头走
        state.from.copy(ankle).addScaledVector(state.stride, dt).sub(g);
        state.speed.copy(state.stride);
        state.anew = false;
        state.wait = true;
      } else if (state.wait && dt > 0) {
        state.pace.copy(g).sub(state.was).multiplyScalar(1 / dt);
        state.speed.sub(state.pace);
        state.wait = false;
        // 脚摆得快、离得远，就多给一点时间收住
        if (!state.pinned) state.T = Math.max(state.T, Math.min(WAIT, Math.max(Math.sqrt((5.8 * state.from.length()) / FLING), (4.5 * state.speed.length()) / FLING)));
      } else if (this.fresh || this.planned !== p) {
        // 新的一分重新站好：以前欠的都不算
        state.loan.set(0, 0, 0);
        state.repay.set(0, 0, 0);
        state.pace.set(0, 0, 0);
      } else if (dt > 0) {
        // 落点一帧挪开的：脚跟不了那么猛，先欠着
        const now = va.copy(g).sub(state.was).multiplyScalar(1 / dt);
        const jolt = vb.copy(now).sub(state.pace);
        const over = jolt.length();
        if (over > FLING * dt) {
          jolt.multiplyScalar(1 - (FLING * dt) / over);
          state.loan.addScaledVector(jolt, -dt);
          state.pace.copy(now).sub(jolt);
        } else state.pace.copy(now);
        // 刚踩实、刚抬起来：从脚真正在的地方算
        if (firm !== state.firm && SIZE !== 1) {
          const real = va.copy(state.base).sub(state.was);
          state.loan.set(real.x, firm ? state.loan.y : real.y, real.z);
        }
        // 踩着的脚不动，抬起来再慢慢还
        if (firm) state.repay.set(0, 0, 0);
        else {
          const t = va.copy(state.loan).multiplyScalar(SETTLE).add(state.repay).multiplyScalar(dt);
          const e = Math.exp(-SETTLE * dt);
          state.loan.add(t).multiplyScalar(e);
          state.repay.sub(t.multiplyScalar(SETTLE)).multiplyScalar(e);
        }
      }
      state.was.copy(g);
      state.firm = firm;
      g.add(state.loan);
      state.t += dt;
      if (state.t < state.T) {
        // 换片段时脚的位置不一样：抬起来挪过去，不在地上蹭
        const u = smooth(state.t / state.T);
        const t = Math.max(0, state.t - this.lastDt);
        const whole = Math.max(0.02, state.T - this.lastDt);
        const { from } = state;
        const v = state.wait ? va.set(0, 0, 0) : state.speed;
        g.add(vb.set(quintic(from.x, v.x, whole, t), quintic(from.y, v.y, whole, t), quintic(from.z, v.z, whole, t)));
        g.y += Math.min(0.09, Math.hypot(from.x, from.z) * 0.4) * Math.sin(Math.PI * u);
      }
      // 身子还没落下来，脚够不着地：跟着身子在空中
      if (this.hover > 0.02 && SIZE !== 1) {
        const all = a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot]);
        const up = a.pos[leg].y + this.hover - this.sag - all - g.y;
        if (up > 0) {
          g.y += up;
          down = false;
        }
      }
      // 脚掌不进地
      const sole = this.sole(k, g);
      if (sole < 0) g.y -= sole;
      if (down && dt > 0 && (!state.down || (state.extra && state.t >= state.T && state.t - dt < state.T))) this.step(k, g);
      state.down = down;
      const most = (a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot])) * 0.995;
      const flat = Math.hypot(a.pos[leg].x - g.x, a.pos[leg].z - g.z);
      const high = Math.sqrt(Math.max(0, most * most - flat * flat));
      // 踩着地的脚才把重心往下拉；腾空的脚够不着就算了
      if (down) sag = Math.max(sag, (a.pos[leg].y - g.y - high) * smooth(state.t / state.T));
    }
    this.planned = p;
    [p.d0, p.d1, p.d2].forEach((d, i) => this.plan[i].copy(d));
    // 启动步：对手出手前后两脚都离过地，再一落地
    if (this.feet[0].down || this.feet[1].down) {
      if (this.aloft > 0.09 && dt > 0) {
        const at = V().copy(this.ankle[0]).add(this.ankle[1]).multiplyScalar(0.5);
        this.landed = { x: at.x * -this.side * this.hand * this.size, y: 0, z: at.z * -this.side * this.size };
      }
      this.aloft = 0;
    } else this.aloft += dt;
    // 腿不够长：重心低一点，慢慢低、慢慢起
    const sunk = this.sag;
    this.sag += (Math.min(sag, 0.2) - this.sag) * (dt > 0 ? 1 - Math.exp(-dt * 22) : 0);
    // 脚一松、低球一打完，身子是腿撑起来的，不是弹起来的
    const film = pose.hips.y - this.drop.x * (1 - smooth(this.drop.t / 0.24));
    const hipped = a.pos[0].y;
    let own = p === this.hung ? Math.max(0, (film - this.hangs) / Math.max(1, p.rate)) : 0;
    this.hover = 0;
    if (dt > 0 && !this.fresh) {
      own /= dt;
      let rise: number;
      if (p.move.jump > 0.05 && p.tau < p.move.t[1]) {
        // 起跳时身子照录像上去，只有往下拽的那一截慢慢松；为了够球多跳的，也不超过真人能蹬出来的
        this.loose = Math.min(CLIMB, this.loose + HEAVE * dt);
        this.sag = Math.max(this.sag, sunk - this.loose * dt);
        rise = Math.max(own, Math.min(LEAP, Math.max(0, this.climbs) + THRUST * dt));
      } else {
        // 正往上蹬着的，慢下来也得一点点慢
        this.loose = 0;
        rise = Math.max(own, Math.max(this.climbs - HEAVE * dt, Math.min(CLIMB, Math.max(0, this.climbs) + HEAVE * dt)));
      }
      // 正往下掉的，先屈膝把劲吃掉，才能往上
      if (this.climbs < 0) rise = Math.min(rise, this.climbs + CUSHION * dt);
      this.sag = Math.max(this.sag, hipped - this.stands - rise * dt);
      // 人是掉下来的，不是被拽下来的；快到底了一点点停住
      const due = hipped - this.sag;
      this.hover = Math.max(0, this.stands + Math.max(Math.max(-PLUNGE, -Math.sqrt(2 * CUSHION * Math.max(0, this.stands - due))), this.climbs - WEIGHT * dt) * dt - due);
      this.climbs = (due + this.hover - this.stands) / dt;
    } else this.climbs = this.loose = 0;
    this.stands = hipped - this.sag + this.hover;
    this.hangs = film;
    this.hung = p;
    for (const q of a.pos) q.y += this.hover - this.sag;
    for (const k of [0, 1] as const) this.stand(k, goals[k], dt);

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
      if (l > STRETCH) move.multiplyScalar(STRETCH / l);
      if (this.settled) {
        this.last.copy(move).sub(vb.copy(off).add(a.gap).multiplyScalar(arm).sub(vc.set(this.tilt.x, this.lowered, this.tilt.z)));
        this.owed = 1;
      }
    }
    if (!this.settled) this.clear(move, dt);
    if (move.lengthSq() > 1e-8) {
      const want = V().copy(a.pos[B.RightHand]).add(move);
      reach(a, B.RightArm, B.RightForeArm, B.RightHand, want, V(-0.5, -0.7, -0.4).multiplyScalar(this.sent && !w ? this.sent : 1).applyQuaternion(a.rot[B.Chest]));
      // 手臂伸到头了还差一截：手腕带着拍子往球那边送
      const lack = want.sub(a.pos[B.RightHand]);
      if (arm > 0 && lack.lengthSq() >= 1e-6) {
        const shaft = V(0, 1, 0).applyQuaternion(a.racket.quaternion);
        const tip = V().copy(shaft).multiplyScalar(this.long).add(lack).normalize();
        const angle = Math.acos(clamp(shaft.dot(tip), -1, 1));
        if (angle >= 1e-4) {
          qa.identity().slerp(qb.setFromUnitVectors(shaft, tip), Math.min(1, WRIST / angle));
          a.rot[B.RightHand].premultiply(qa);
          a.racket.quaternion.premultiply(qa);
        }
      }
    }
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
  private stand(k: 0 | 1, at: THREE.Vector3, dt: number) {
    const state = this.feet[k];
    // 踩实的脚尽量不挪；迈在空中的脚离伸直远一点就开始收，膝盖不会一下子弹直
    const held = state.firm;
    state.soften = this.fresh || held ? 0.03 : Math.min(0.1, state.soften + dt * 0.6);
    const a = this.figure;
    const foot = k ? B.LeftFoot : B.RightFoot;
    const toe = k ? B.LeftToeBase : B.RightToeBase;
    const leg = k ? B.LeftLeg : B.RightLeg;
    const shin = k ? B.LeftShin : B.RightShin;
    const level = V().copy(a.rest[toe]).sub(a.rest[foot]).applyQuaternion(a.rot[foot]);
    if (SIZE !== 1) {
      // 缩小了的人腿短，常常伸到头：最后这一截慢慢停，不然膝盖一帧弹直、下一帧又弯
      const all = a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot]);
      const soft = all * state.soften;
      const from = all - soft;
      // 踩着又够不到：脚尖不动，脚跟抬起来
      let lift = 0;
      const tip = V().copy(a.rest[toe]).sub(a.rest[foot]).applyQuaternion(a.rot[foot]).add(at);
      const heel = V().copy(at).sub(tip);
      const up = V().copy(a.pos[leg]).sub(tip);
      const axis = V().crossVectors(heel, up);
      const sharp = axis.length();
      const far = at.distanceTo(a.pos[leg]);
      const ease = all * RISE;
      if (held && sharp > 1e-6 && far > all - ease) {
        // 快伸直就开始抬，一点点来，不等到够不着
        const want = all - ease * Math.exp((all - ease - far) / ease);
        const [long1, long2] = [heel.length(), up.length()];
        const open = Math.atan2(sharp, heel.dot(up));
        lift = clamp(open - Math.acos(clamp((long1 * long1 + long2 * long2 - want * want) / (2 * long1 * long2), -1, 1)), 0, TIPTOE);
      }
      if (this.fresh) state.heel = state.hoist = 0;
      else if (dt > 0) {
        const gap = state.heel - lift;
        const t = (state.hoist + gap * HEEL) * dt;
        const e = Math.exp(-HEEL * dt);
        state.heel = lift + (gap + t) * e;
        state.hoist = (state.hoist - t * HEEL) * e;
      }
      if (state.heel > 1e-4 && sharp > 1e-6) {
        const q = qa.setFromAxisAngle(axis.multiplyScalar(1 / sharp), state.heel);
        a.rot[foot].premultiply(q);
        if (held) at.copy(heel.applyQuaternion(q)).add(tip);
      }
      const line = vb.copy(at).sub(a.pos[leg]);
      const d = line.length();
      if (d > from) at.copy(line.multiplyScalar((all - soft * Math.exp((from - d) / soft)) / d)).add(a.pos[leg]);
      else if (!held && d < all * (TUCK + GIVE)) {
        // 换片段的那一下，腾空的脚会贴到大腿根：往下让，跟着胯走
        const want = all * (TUCK + GIVE * Math.exp((d / all - TUCK - GIVE) / GIVE));
        const floor = Math.min(at.y, a.rest[foot].y);
        line.y -= (want - d) * 2;
        at.copy(line.multiplyScalar(want / line.length())).add(a.pos[leg]);
        if (at.y < floor) at.y = floor;
      }
    }
    // 骨盆朝前、腿往哪边迈，膝盖就跟着朝那边
    const hips = a.rot[B.Hips];
    qb.setFromUnitVectors(va.set(0, -1, 0).applyQuaternion(hips), vb.subVectors(at, a.pos[leg]).normalize());
    reach(a, leg, shin, foot, at, V(0, 0, 1).applyQuaternion(a.rot[foot]), V(0, 0, 1).applyQuaternion(hips).applyQuaternion(qb));
    a.pos[toe].copy(a.rest[toe]).sub(a.rest[foot]).applyQuaternion(a.rot[foot]).add(a.pos[foot]);
    if (this.fresh) state.stride.set(0, 0, 0);
    else if (dt > 0) state.stride.copy(a.pos[foot]).sub(this.ankle[k]).multiplyScalar(1 / dt).clampLength(0, 9);
    this.ankle[k].copy(a.pos[foot]);
    state.base.copy(a.pos[toe]).sub(level);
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

  /**
   * 人有重量：该去 to，真正能到哪，看现在多快、蹬得多猛。跟得上就一步不差，跟不上先欠着，再像真人那样加速追回来。
   * 欠多少记在 behind 里
   */
  private follow(dt: number, to: THREE.Vector3, jump: boolean) {
    const { was, gait, meant, fast, spring } = this;
    if (jump || dt <= 0) {
      if (jump) {
        if (dt > 0) gait.subVectors(to, was).multiplyScalar(1 / dt).clampLength(0, fast);
        else gait.set(0, 0, 0);
        was.copy(to);
      }
    } else {
      const v = V().subVectors(to, was).multiplyScalar(1 / dt);
      if (v.length() > fast || va.subVectors(v, gait).length() > spring * dt) {
        // 追：本来该多快，再加上补欠账的那一份，追上时正好能收住
        const owes = vb.subVectors(meant, was);
        const gap = owes.length();
        v.subVectors(to, meant).multiplyScalar(1 / dt);
        if (gap > 1e-6) v.addScaledVector(owes, Math.min(gap / 0.05, Math.sqrt(spring * gap)) / gap);
        v.clampLength(0, fast).sub(gait).clampLength(0, spring * dt).add(gait);
      }
      gait.copy(v);
      was.addScaledVector(v, dt);
    }
    meant.copy(to);
    this.behind.subVectors(was, to);
  }

  /** 跑得比录像里快，两只脚又都离着地：没有人能这样飘着跑，落一步、蹬一步。返回这只脚现在算不算踩着 */
  private stride(k: 0 | 1, p: Play, dt: number, moved: THREE.Vector3, down: boolean) {
    const a = this.figure;
    const state = this.feet[k];
    const { gait } = this;
    const foot = k ? B.LeftFoot : B.RightFoot;
    const toe = k ? B.LeftToeBase : B.RightToeBase;
    const leg = k ? B.LeftLeg : B.RightLeg;
    const shin = k ? B.LeftShin : B.RightShin;
    const pace = gait.length();
    const rest = p.move.t[1] - p.tau;
    if (state.pinned) {
      const past = ((a.pos[0].x - state.pin.x) * gait.x + (a.pos[0].z - state.pin.z) * gait.z) / Math.max(0.1, pace);
      // 腿伸到头了就得抬脚，不拖着走
      const tall = a.pos[leg].y - this.sag - state.pin.y;
      const all = (a.rest[leg].distanceTo(a.rest[shin]) + a.rest[shin].distanceTo(a.rest[foot])) * 0.96;
      if (down || (past > 0 && Math.hypot(a.pos[leg].x - state.pin.x, a.pos[leg].z - state.pin.z) > Math.sqrt(Math.max(0, all * all - tall * tall))) || past > TRAIL || state.t > state.T + 0.3 || pace < 1) {
        state.pinned = false;
        state.anew = true;
        state.t = 0;
      }
    } else if (!down && SIZE !== 1 && pace > RUNNING && this.aloft > 0.03 && this.trodden !== k && !this.feet[1 - k].pinned && p.move.k !== 'dive' && (rest < 0 || rest > 0.22) && p.shift(p.tau + 0.1, va).distanceTo(moved) > 0.1 * RUNNING * 0.35 && !p.lands()) {
      const ahead = va.copy(gait).multiplyScalar(1 / pace);
      const aside = vb.copy(a.trod[k]).sub(a.pos[0]).setY(0);
      aside.addScaledVector(ahead, -aside.dot(ahead)).clampLength(0, 0.14);
      state.pinned = true;
      state.pin.copy(a.pos[0]).setY(0).addScaledVector(gait, SWING + 0.05).add(aside).setY(a.rest[foot].y);
      state.anew = true;
      state.t = 0;
      state.T = SWING;
      const toes = vc.set(0, 0, 1).applyQuaternion(a.rot[foot]);
      state.flat.setFromAxisAngle(va.set(0, 1, 0), Math.atan2(toes.x, toes.z));
    }
    // 落地前把脚掌放平，踩着的时候不转；抬起来再慢慢跟回录像
    state.laid = this.fresh ? 0 : state.pinned ? Math.max(state.laid, smooth(Math.min(1, (state.t + dt) / state.T))) : Math.max(0, state.laid - dt * 9);
    if (state.laid > 0) {
      a.rot[foot].slerp(state.flat, smooth(state.laid));
      a.rot[toe].slerp(state.flat, smooth(state.laid));
    }
    if (state.pinned) down = state.t + dt >= state.T;
    if (down) this.trodden = k;
    return down;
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
