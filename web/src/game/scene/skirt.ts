// 裙子：一张真的布网，一圈 16 条，每条四节，不是一圈各甩各的硬杆。
//
// 布的规矩：
//   一、腰上钉在骨盆上，越往下越松：上面跟着胯走，裙边慢半拍才到，停下来再荡一两下。
//   二、垂下来是往地上垂，不是往骨盆的下面。人往前俯，裙子还是直着往下掉。
//   三、竖着拉不长；横着拉得开（褶子打开）、也挤得拢（褶子合上）。旁边的布会被带着走。
//   四、挨着腿的地方，点上、两点中间都要查，最后一步一定查。站着时本来就贴着的地方按站着时的算。
//   五、往里陷、往外飞都有个限度，扑在地上也不会翻过去。
// 点和点中间的褶子还会往里凹，所以画的时候每个顶点再对着两条腿查一次（legs，pop.ts 里的 outside）。

import * as THREE from 'three';
import { type Athlete, B } from './athlete.ts';

/** 模型文件头里的裙子：每条几节，每条末尾（裙边）在哪 */
export interface HemData { links: number; ends: [number, number, number][] }

/** 一步最长多久，秒；一帧最多补几步；每步来回解几遍 */
const STEP = 1 / 100, MOST = 10, ROUNDS = 4;
// 下面每一行一个数，从腰到裙边
/** 想回到垂着的样子，多急（弧度/秒）；垂的方向：0 跟骨盆，1 朝地；褶子全打开，一圈能到站着时的几倍 */
const SPEED = [0, 24, 13.5, 9.5, 7.4], PLUMB = [0, 0.30, 0.55, 0.75, 0.85], OPEN = [1, 1.03, 1.14, 1.27, 1.38];
/** 离垂着的样子最多往里多少、一共多少，米 */
const DEEP = [0, 0.010, 0.026, 0.042, 0.056], FAR = [0, 0.045, 0.105, 0.160, 0.215];
/** 晃的时候收得多快；空气拖住多少；身体一下子加速，布马上跟上几成（横着、竖着） */
const DAMP = 0.34, AIR = 0.9, FLAT = 0.30, RISE = 0.45;
/** 挤到最窄剩几成；一圈抹匀、上下抹匀各用多大的劲 */
const TIGHT = 0.45, ROUND = 0.10, FALL = 0.15;
/** 两条大腿、两条小腿的粗细（标准身材，连里面的裤子）：上头、下头。大腿从胯往下一点算起；臀和胯是骨盆上两个球 */
const THIGH = [0.074, 0.072], SHIN = [0.062, 0.058], START = 0.22, SEAT = 0.084, LOW = 0.095;
/** 布离腿多远：褶子往里凹，要留出来 */
const GAP = 0.012;
const BALLS = 6, SPOTS = 4;

const m0 = new THREE.Matrix4();
const [v0, v1, v2] = Array.from({ length: 3 }, () => new THREE.Vector3());
const [q0, q1] = [new THREE.Quaternion(), new THREE.Quaternion()];
const knee = (x: number, most: number) => (x <= most * 0.6 ? x : most * (0.6 + 0.4 * (1 - 1 / (1 + (x - most * 0.6) / (most * 0.4)))));
const lerp = (a: ArrayLike<number>, b: ArrayLike<number>, t: number, out: Float64Array) => { for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t; };

/** 这一处的布跟着这条腿走几成：朝着腿抬的方向几分，在这条腿这边多少（x 往外是正的） */
function share(toward: number, x: number) {
  const a = Math.min(1, Math.max(0, (toward + 0.45) / 1.25)), b = Math.min(1, Math.max(0, (x + 0.085) / 0.15));
  return a * a * (3 - 2 * a) * b * b * (3 - 2 * b);
}

export class Skirt {
  private man: Athlete;
  private bones: THREE.Bone[];
  private many: number;
  private links: number;
  private rows: number;
  /** 站着时每个点相对骨盆在哪；现在在哪（人自己的坐标）；走多快；上一步跟着骨盆走有多快；想去哪；上一步跟着骨盆走在哪。三个数一个点 */
  private at: Float64Array;
  private p: Float64Array;
  private v: Float64Array;
  private drift: Float64Array;
  private goal: Float64Array;
  private was: Float64Array;
  /** 站着时上下、左右两点离多远；每一处离六个球（胶囊）多远 */
  private tall: Float64Array;
  private wide: Float64Array;
  private close: Float64Array;
  /** 六个球（胶囊）：两头六个数；粗细两个数 */
  private ends = new Float64Array(BALLS * 6);
  private from = new Float64Array(BALLS * 6);
  private to = new Float64Array(BALLS * 6);
  private girth = new Float64Array(BALLS * 2);
  private big = 1;
  /** 骨盆：十二个数，四列；骨盆的右边朝哪 */
  private hips = new Float64Array(12);
  private last = new Float64Array(12);
  private now = new Float64Array(12);
  private fresh = true;
  /** 站着时每个点朝外的方向（平的，x 和 z） */
  private face!: Float64Array;
  /** 大腿根相对骨盆在哪、站着时大腿朝哪；现在比站着时转了多少、平着看往哪边抬 */
  private hinge = [new THREE.Vector3(), new THREE.Vector3()];
  private shaft = [new THREE.Vector3(), new THREE.Vector3()];
  private turned = [new THREE.Quaternion(), new THREE.Quaternion()];
  private raise = [new THREE.Vector2(), new THREE.Vector2()];
  /** 站姿时裙骨在哪 */
  readonly rest: THREE.Vector3[];
  private way: THREE.Vector3[];
  private across: THREE.Vector3[];
  /** 画的时候挡着裙子的两条腿：大腿左右、小腿左右，每条上头、下头（人自己的坐标）和粗细 */
  readonly legs = Array.from({ length: 12 }, () => new THREE.Vector4());
  /** 穿着会晃的下装 */
  on = false;

  constructor(man: Athlete, bones: THREE.Bone[], data: HemData) {
    this.man = man;
    this.bones = bones;
    this.many = data.ends.length;
    this.links = data.links;
    this.rows = data.links + 1;
    const n = this.many * this.rows;
    [this.at, this.p, this.v, this.drift, this.goal, this.was] = Array.from({ length: 6 }, () => new Float64Array(n * 3));
    [this.tall, this.wide] = [new Float64Array(n), new Float64Array(n)];
    this.close = new Float64Array(n * SPOTS * BALLS);
    this.face = new Float64Array(n * 2);
    [this.rest, this.way, this.across] = Array.from({ length: 3 }, () => Array.from({ length: this.many * this.links }, () => new THREE.Vector3()));
  }

  wear(bottom?: string) {
    const on = bottom === 'skirt' || bottom === 'swing' || bottom === 'bubble';
    if (on && !this.on) this.fresh = true;
    this.on = on;
    if (!on) for (const l of this.legs) l.set(0, -9, 0, 0);
  }

  /** 第 k 条第 j 个点。条子绕一圈接回来 */
  private n(k: number, j: number) { return ((k + this.many) % this.many) * this.rows + j; }
  /** 第 s 处夹在 (k,j) 和哪个点中间：自己；上面一格；旁边；斜上 */
  private pair(k: number, j: number, s: number) { return s === 0 ? this.n(k, j) : s === 1 ? this.n(k, j - 1) : s === 2 ? this.n(k + 1, j) : this.n(k + 1, j - 1); }

  /** 身材变了：裙子套到新的胯上，腿重新量一遍。hem：一条一条，每条从腰到裙边 */
  fit(hem: Float64Array, thick: number) {
    const { at, many, links, rows } = this;
    const hips = this.man.rest[B.Hips];
    this.big = thick / 0.070;
    for (let i = 0; i < at.length; i++) at[i] = hem[i] - hips.getComponent(i % 3);
    const get = (n: number, out: THREE.Vector3) => out.fromArray(at, n * 3);
    for (let k = 0; k < many; k++) for (let j = 0; j < rows; j++) {
      this.wide[this.n(k, j)] = get(this.n(k, j), v0).distanceTo(get(this.n(k + 1, j), v1));
      get(this.n(k + 1, j), v0).sub(get(this.n(k - 1, j), v1));
      const f = Math.hypot(v0.x, v0.z) || 1;
      this.face[this.n(k, j) * 2] = -v0.z / f; this.face[this.n(k, j) * 2 + 1] = v0.x / f;
      if (j === links) continue;
      get(this.n(k, j), v0);
      this.tall[this.n(k, j)] = v0.distanceTo(get(this.n(k, j + 1), v1));
      const b = k * links + j;
      this.rest[b].copy(v0).add(hips);
      this.way[b].copy(v1).sub(v0).normalize();
      this.across[b].copy(get(this.n(k + 1, j), v0)).sub(get(this.n(k - 1, j), v1)).add(get(this.n(k + 1, j + 1), v0)).sub(get(this.n(k - 1, j + 1), v1));
    }
    [B.LeftLeg, B.RightLeg].forEach((leg, side) => {
      this.hinge[side].copy(this.man.rest[leg]).sub(hips);
      this.shaft[side].copy(this.man.rest[leg + 1]).sub(this.man.rest[leg]).normalize();
    });
    this.blocks(this.man.rest, m0.makeTranslation(hips.x, hips.y, hips.z), this.ends);
    for (let k = 0; k < many; k++) for (let j = 1; j < rows; j++) for (let s = 0; s < SPOTS; s++) {
      const a = this.n(k, j), b = this.pair(k, j, s);
      for (let i = 0; i < BALLS; i++) this.close[(a * SPOTS + s) * BALLS + i] = this.away((at[a * 3] + at[b * 3]) / 2 + hips.x, (at[a * 3 + 1] + at[b * 3 + 1]) / 2 + hips.y, (at[a * 3 + 2] + at[b * 3 + 2]) / 2 + hips.z, i);
    }
    this.fresh = true;
  }

  /** 两条腿和胯现在在哪 */
  private blocks(pose: THREE.Vector3[], hips: THREE.Matrix4, out: Float64Array) {
    const { big, girth } = this;
    const own = this.man.own[B.Hips];
    ([[B.LeftLeg, B.LeftShin, B.LeftFoot], [B.RightLeg, B.RightShin, B.RightFoot]] as const).forEach(([a, b, c], side) => {
      v0.copy(pose[a]).lerp(pose[b], START).toArray(out, side * 6);
      pose[b].toArray(out, side * 6 + 3);
      pose[b].toArray(out, (2 + side) * 6);
      pose[c].toArray(out, (2 + side) * 6 + 3);
      v0.set(side ? -0.042 : 0.042, 0.848 - own.y, -0.066 - own.z).multiplyScalar(big).applyMatrix4(hips);
      v0.toArray(out, (4 + side) * 6);
      v0.toArray(out, (4 + side) * 6 + 3);
      girth.set([THIGH[0] * big, THIGH[1] * big], side * 2);
      girth.set([SHIN[0] * big, SHIN[1] * big], (2 + side) * 2);
      girth.set([SEAT * big, SEAT * big], (4 + side) * 2);
    });
  }

  private size = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  /** 离第 i 根中轴多远。最近的那一处粗细放进 size，朝外的方向放进 ox oy oz */
  private away(x: number, y: number, z: number, i: number) {
    const e = this.ends, c = i * 6;
    const lx = e[c + 3] - e[c], ly = e[c + 4] - e[c + 1], lz = e[c + 5] - e[c + 2], s = lx * lx + ly * ly + lz * lz;
    x -= e[c]; y -= e[c + 1]; z -= e[c + 2];
    const u = s > 1e-12 ? Math.min(1, Math.max(0, (x * lx + y * ly + z * lz) / s)) : 0;
    this.size = this.girth[i * 2] + (this.girth[i * 2 + 1] - this.girth[i * 2]) * u;
    x -= lx * u; y -= ly * u; z -= lz * u;
    const far = Math.sqrt(x * x + y * y + z * z);
    if (far > 1e-9) { this.ox = x / far; this.oy = y / far; this.oz = z / far; } else { this.ox = this.oy = 0; this.oz = 1; }
    return far;
  }

  /** 布不能在腿里。离得太近的推出来，夹在两点中间的，两点一起推 */
  private clear() {
    const { p, many, rows } = this;
    for (let k = 0; k < many; k++) for (let j = 1; j < rows; j++) for (let s = 0; s < SPOTS; s++) {
      const a = this.n(k, j), b = this.pair(k, j, s);
      // 上面那一点钉在腰上，只有下面这点能动
      const one = s === 0 || (j === 1 && s !== 2);
      for (let i = 0; i < BALLS; i++) {
        const d = this.away((p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2, i);
        let need = Math.min(this.size + GAP, this.close[(a * SPOTS + s) * BALLS + i]) - d;
        if (need <= 0) continue;
        if (one && s) need *= 2;
        p[a * 3] += this.ox * need; p[a * 3 + 1] += this.oy * need; p[a * 3 + 2] += this.oz * need;
        if (!one) { p[b * 3] += this.ox * need; p[b * 3 + 1] += this.oy * need; p[b * 3 + 2] += this.oz * need; }
      }
    }
  }

  /** 两点之间最近 low、最远 high。a 分到几成 share */
  private keep(a: number, b: number, low: number, high: number, share: number) {
    const { p } = this;
    a *= 3; b *= 3;
    const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1e-9 || (l >= low && l <= high)) return;
    const f = (l - (l < low ? low : high)) / l;
    p[a] += x * f * share; p[a + 1] += y * f * share; p[a + 2] += z * f * share;
    p[b] -= x * f * (1 - share); p[b + 1] -= y * f * (1 - share); p[b + 2] -= z * f * (1 - share);
  }

  /** 这一点要是粘在这条大腿上，现在在哪 */
  private carry(side: number, at: Float64Array, n: number, turn: (x: number, y: number, z: number, i: number) => number, out: THREE.Vector3) {
    const g = this.hinge[side], m = this.hips, x = at[n] - g.x, y = at[n + 1] - g.y, z = at[n + 2] - g.z;
    out.set(turn(x, y, z, 0), turn(x, y, z, 1), turn(x, y, z, 2)).applyQuaternion(this.turned[side]);
    out.x += turn(g.x, g.y, g.z, 0) + m[9]; out.y += turn(g.x, g.y, g.z, 1) + m[10]; out.z += turn(g.x, g.y, g.z, 2) + m[11];
  }

  /** 走一小步。moving：骨盆有没有在动（没动就是在等它垂好） */
  private move(h: number, moving: boolean) {
    const { hips: m, at, p, v, drift, goal, was, many, links, rows, wide, tall } = this;
    // 骨盆的右边，只留下朝哪边，不要前俯和侧歪
    const l = Math.hypot(m[0], m[2]), c = l > 0.05 ? m[0] / l : 1, s = l > 0.05 ? -m[2] / l : 0;
    const turn = (x: number, y: number, z: number, i: number) => m[i] * x + m[3 + i] * y + m[6 + i] * z;
    // 两条大腿各转了多少，往哪边抬
    for (let side = 0; side < 2; side++) {
      const a = this.shaft[side], e = this.ends, i = side * 6, way = this.raise[side];
      v0.set(turn(a.x, a.y, a.z, 0), turn(a.x, a.y, a.z, 1), turn(a.x, a.y, a.z, 2)).normalize();
      v1.set(e[i + 3] - e[i], e[i + 4] - e[i + 1], e[i + 5] - e[i + 2]).normalize();
      this.turned[side].setFromUnitVectors(v0, v1);
      way.set(v1.x - v0.x, v1.z - v0.z);
      way.divideScalar(way.length() + 0.10);
    }
    for (let k = 0; k < many; k++) {
      const t = this.n(k, 0) * 3;
      for (let i = 0; i < 3; i++) p[t + i] = turn(at[t], at[t + 1], at[t + 2], i) + m[9 + i];
      for (let j = 1; j < rows; j++) {
        const n = t + j * 3, x = at[n] - at[t], y = at[n + 1] - at[t + 1], z = at[n + 2] - at[t + 2], w = SPEED[j], b = 2 * DAMP * w;
        // 大腿抬起来，搭在它上面的布跟着它转：朝着腿抬的那一面全跟，旁边的跟一部分，另一条腿那边不跟
        const fx = c * this.face[n / 3 * 2] + s * this.face[n / 3 * 2 + 1], fz = c * this.face[n / 3 * 2 + 1] - s * this.face[n / 3 * 2];
        const l0 = share(fx * this.raise[0].x + fz * this.raise[0].y, at[n]), r0 = share(fx * this.raise[1].x + fz * this.raise[1].y, -at[n]), sum = Math.max(1, l0 + r0);
        this.carry(0, at, n, turn, v0); this.carry(1, at, n, turn, v1);
        for (let i = 0; i < 3; i++) {
          const with_ = turn(x, y, z, i), up = i === 0 ? c * x + s * z : i === 1 ? y : c * z - s * x;
          const hung = p[t + i] + with_ + (up - with_) * PLUMB[j];
          goal[n + i] = hung + (v0.getComponent(i) - hung) * (l0 / sum) + (v1.getComponent(i) - hung) * (r0 / sum);
          const rigid = turn(at[n], at[n + 1], at[n + 2], i) + m[9 + i], go = moving ? (rigid - was[n + i]) / h : 0;
          was[n + i] = rigid;
          const u = (v[n + i] + (go - drift[n + i]) * (i === 1 ? RISE : FLAT) + ((goal[n + i] - p[n + i]) * w * w + go * b) * h) / (1 + h * (b + AIR + w * w * h));
          drift[n + i] = go;
          v[n + i] = p[n + i];
          p[n + i] += u * h;
        }
      }
    }
    for (let r = 0; r < ROUNDS; r++) {
      for (let j = 1; j < rows; j++) {
        // 隔一条解一条，左右才不偏
        for (let odd = 0; odd < 2; odd++) for (let k = odd; k < many; k += 2) this.keep(this.n(k, j), this.n(k + 1, j), wide[this.n(k, j)] * TIGHT, wide[this.n(k, j)] * OPEN[j], 0.5);
        for (let odd = 0; odd < 2; odd++) for (let k = odd; k < many; k += 2) {
          const n = this.n(k, j) * 3, a = this.n(k - 1, j) * 3, b = this.n(k + 1, j) * 3;
          for (let i = 0; i < 3; i++) {
            p[n + i] += ((p[a + i] + p[b + i] - goal[a + i] - goal[b + i]) * 0.5 + goal[n + i] - p[n + i]) * ROUND;
            if (j < links) p[n + i] += ((p[n - 3 + i] + p[n + 3 + i] - goal[n + 3 + i] - (j === 1 ? p[n - 3 + i] : goal[n - 3 + i])) * 0.5 + goal[n + i] - p[n + i]) * FALL;
          }
        }
      }
      for (let j = 1; j < rows; j++) for (let k = 0; k < many; k++) this.keep(this.n(k, j - 1), this.n(k, j), tall[this.n(k, j - 1)] * 0.86, tall[this.n(k, j - 1)], j === 1 ? 0 : 0.35);
      for (let j = 1; j < rows; j++) for (let k = 0; k < many; k++) {
        const n = this.n(k, j) * 3, a = this.n(k + 1, j) * 3, b = this.n(k - 1, j) * 3;
        let x = goal[b + 2] - goal[a + 2], z = goal[a] - goal[b];
        const wide_ = Math.hypot(x, z) || 1;
        x /= wide_; z /= wide_;
        let dx = p[n] - goal[n], dz = p[n + 2] - goal[n + 2];
        const dy = p[n + 1] - goal[n + 1], under = -(dx * x + dz * z);
        if (under > DEEP[j]) { dx += x * (under - DEEP[j]); dz += z * (under - DEEP[j]); }
        const size = Math.sqrt(dx * dx + dy * dy + dz * dz), f = size > FAR[j] * 0.6 ? knee(size, FAR[j]) / size : 1;
        p[n] = goal[n] + dx * f; p[n + 1] = goal[n + 1] + dy * f; p[n + 2] = goal[n + 2] + dz * f;
      }
      this.clear();
    }
    this.clear();
    for (let i = 0; i < p.length; i++) if (Math.floor(i / 3) % rows) v[i] = (p[i] - v[i]) / h;
  }

  /** 从站着的样子重新来，原地等它垂好 */
  private settle(steps: number) {
    const { hips: m, at, p, was } = this;
    for (let n = 0; n < at.length; n += 3) for (let i = 0; i < 3; i++) p[n + i] = was[n + i] = m[i] * at[n] + m[3 + i] * at[n + 1] + m[6 + i] * at[n + 2] + m[9 + i];
    this.v.fill(0);
    this.drift.fill(0);
    for (let i = 0; i < steps; i++) this.move(1 / 60, false);
    this.v.fill(0);
    this.fresh = false;
  }

  private gauge() {
    const { pos, rot } = this.man;
    m0.compose(pos[B.Hips], rot[B.Hips], v0.set(1, 1, 1));
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) this.now[k * 3 + j] = m0.elements[k * 4 + j];
    this.blocks(pos, m0, this.to);
  }

  /** 站着不动会垂成什么样，直接摆好：拍照用 */
  hang() {
    if (!this.on) return;
    this.gauge();
    this.hips.set(this.now);
    this.ends.set(this.to);
    this.settle(50);
    this.fresh = true;
    this.place();
  }

  /** 往前走 dt 秒。人的姿势和位置都定好以后调 */
  sway(dt: number) {
    if (!this.on) return;
    const { last, now, hips } = this;
    this.from.set(this.ends);
    this.gauge();
    if (this.fresh || Math.hypot(now[9] - last[9], now[10] - last[10], now[11] - last[11]) > 0.6) {
      hips.set(now);
      this.ends.set(this.to);
      this.settle(24);
    } else if (dt > 1e-6) {
      const n = Math.min(MOST, Math.max(1, Math.ceil(dt / STEP - 1e-6)));
      // 腿的位置每一小步按中间算，抬得再快也不会一步就穿过去
      for (let s = 1; s <= n; s++) {
        lerp(this.from, this.to, s / n, this.ends);
        lerp(last, now, s / n, hips);
        this.move(Math.min(dt, MOST * STEP) / n, true);
      }
    }
    last.set(now);
    this.place();
  }

  /** 点定好了，每一节骨头朝哪：先对准上下，再绕着自己转到和旁边的布对齐 */
  private place() {
    const { p, links, many } = this;
    const get = (k: number, j: number, out: THREE.Vector3) => out.fromArray(p, this.n(k, j) * 3);
    for (let k = 0; k < many; k++) for (let j = 0; j < links; j++) {
      const b = k * links + j, bone = this.bones[b];
      get(k, j, bone.position);
      const to = get(k, j + 1, v0).sub(bone.position).normalize();
      const turn = q0.setFromUnitVectors(this.way[b], to);
      const now = get(k + 1, j, v1).sub(get(k - 1, j, v2)).add(get(k + 1, j + 1, v2)).sub(get(k - 1, j + 1, v2.clone()));
      const then = v2.copy(this.across[b]).applyQuaternion(turn);
      now.addScaledVector(to, -now.dot(to));
      then.addScaledVector(to, -then.dot(to));
      const angle = Math.atan2(to.x * (then.y * now.z - then.z * now.y) + to.y * (then.z * now.x - then.x * now.z) + to.z * (then.x * now.y - then.y * now.x), then.dot(now));
      bone.quaternion.copy(q1.setFromAxisAngle(to, angle).multiply(turn)).normalize();
    }
    for (let i = 0; i < 8; i++) this.legs[i].set(this.ends[i * 3], this.ends[i * 3 + 1], this.ends[i * 3 + 2], this.girth[i] - 0.001);
    // 再加两根横着的：后面从左臀到右臀，前面胯底，免得正中透出里面的裤子
    for (let i = 0; i < 2; i++) this.legs[8 + i].set(this.ends[24 + i * 6], this.ends[25 + i * 6], this.ends[26 + i * 6], this.girth[8 + i * 2] + 0.002);
    const own = this.man.own[B.Hips], m = this.now, y = (0.800 - own.y) * this.big, z = (-0.046 - own.z) * this.big;
    for (let i = 0; i < 2; i++) {
      const x = (i ? -0.050 : 0.050) * this.big;
      this.legs[10 + i].set(m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11], LOW * this.big);
    }
  }
}
