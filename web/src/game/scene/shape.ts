// 体型：身高和滑杆 → 模型上每个点挪到哪、每根骨头站在哪。只做加减乘除，不碰 three，别的平台照着搬就行。
//
// shape.bin（scripts/game/shape.py 做的）里有三张粗网格：身体、上衣、短裤，只存左半边。每根滑杆的两头各存
// “粗网格上每个点挪多少”；模型上的点记着自己落在哪个粗三角形里，按那三个点插值。右边的点照镜子过去。
//
// 十八项的意思（−1…1，0 是标准；height 是米）：
//   height 身高（高的人腿长头小，不是整个放大）  weight 整个人的胖瘦（肚子、脸、脖子一起变）  muscle 肌肉（倒三角、三角肌、小腿肚）
//   shoulders 肩宽  chest 胸围  waist 腰围  hips 胯宽  arms 上臂粗细  forearms 小臂粗细  thighs 大腿  calves 小腿
//   legs 腿长（总高不变）  reach 手臂长  neck 脖子粗细  head 头大小  face 脸宽  jaw 下颌方不方  chin 下巴长短

import type { Look } from '../rivals.ts';

/** 模型本身多高（米） */
export const STANDARD = 1.775;

interface Field {
  /** 哪根滑杆、往哪头 */
  k: string;
  s: 1 | -1;
  /** 数据在第几份、乘多少（两头对称的只存一份） */
  of: number;
  gain: number;
  /** 头跟着放大多少 */
  head: number;
  /** 六处粗了多少，见 Body.thick */
  thick: number[];
}
interface Cage {
  points: Float32Array;
  tris: Uint16Array;
  /** 标准体型的法线（没归一，长度是面积） */
  normals: Float32Array;
}
interface Bound {
  cage: number;
  tri: Uint16Array;
  /** 在三角形里的位置；第一次用到这个零件时算 */
  at?: Float32Array;
}

/** 头整个怎么变：新位置 = 原位置 × scale + (x, y, z)，站姿坐标，米。头发、发带照这个套 */
export interface Skull {
  scale: number;
  x: number;
  y: number;
  z: number;
}
/** 一个人的体型，算好的 */
export interface Body {
  /** 每根骨头比标准站姿挪了多少，x y z 挨着放 */
  rest: Float32Array;
  skull: Skull;
  /** 比标准体型粗了多少（米）：躯干两侧、肚子、后背、大腿、小腿、上臂。手臂和拍子照这个让开 */
  thick: number[];
  /** 粗网格上每个点挪多少、法线转多少 */
  move: Float32Array[];
  turn: Float32Array[];
  /** 潮玩人物才有：裙子一圈的点（腰、中间、裙边挨着放），大腿多粗 */
  hem?: Float64Array;
  thigh?: number;
}

/** 只管一处粗细的滑杆：和 weight、muscle 叠在一起时要收着点 */
const LOCAL = ['chest', 'waist', 'hips', 'arms', 'forearms', 'thighs', 'calves', 'neck'];
const clamp = (x: number) => (x > 1 ? 1 : x < -1 ? -1 : x);

export class Shapes {
  readonly bones: string[];
  private fields: Field[];
  private centre: number[];
  private step: number;
  private cages: Cage[] = [];
  private parts = new Map<string, Bound>();
  /** 每一份：三张粗网格各一段，再加骨头 */
  private moves: Int16Array[][] = [];
  private joints: Int16Array[] = [];

  constructor(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer);
    const long = new DataView(buffer).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + long)));
    let at = 8 + long;
    /** 一列一列存的差值，高低字节分开；加回来 */
    const next = (rows: number, columns: number) => {
      const out = new Int16Array(rows * columns);
      for (let k = 0; k < columns; k++, at += rows * 2) {
        let sum = 0;
        for (let i = 0; i < rows; i++) {
          sum += bytes[at + i] | (bytes[at + rows + i] << 8);
          out[i * columns + k] = sum;
        }
      }
      return out;
    };
    this.bones = head.bones;
    this.fields = head.fields;
    this.centre = head.skull;
    this.step = head.step;
    for (const l of head.layers) {
      const points = Float32Array.from(next(l.points, 3), (x) => x * 1e-4);
      const tris = Uint16Array.from(next(l.tris, 3));
      const cage: Cage = { points, tris, normals: new Float32Array(points.length) };
      facing(points, tris, cage.normals);
      this.cages.push(cage);
    }
    head.layers.forEach((l: { parts: { name: string; count: number }[] }, cage: number) => l.parts.forEach((p) => this.parts.set(p.name, { cage, tri: Uint16Array.from(next(p.count, 1)) })));
    for (let i = 0; i < head.stored; i++) {
      this.moves.push(head.layers.map((l: { points: number }) => next(l.points, 3)));
      this.joints.push(next(this.bones.length, 3));
    }
  }

  /** 每一份数据用几成 */
  private mix(look: Pick<Look, 'height' | 'shape'>) {
    const use = new Float32Array(this.moves.length);
    let head = 0;
    const thick = [0, 0, 0, 0, 0, 0];
    const shape = (look.shape ?? {}) as Record<string, number | undefined>;
    const [fat, big] = [clamp(shape.weight ?? 0), clamp(shape.muscle ?? 0)];
    for (const f of this.fields) {
      const v = clamp(f.k === 'tall' ? (look.height - STANDARD) / 0.225 : (shape[f.k] ?? 0));
      let w = Math.max(0, v * f.s);
      if (!w) continue;
      // 几样都往一头拉：越往后加的越少，瘦的不会瘦成棍子，壮的不会撑成球
      if (f.k === 'muscle') w *= 1 - (f.s > 0 ? 0.3 : 0.6) * Math.max(0, fat * f.s);
      else if (LOCAL.includes(f.k)) w *= 1 - (f.s > 0 ? 0.5 : 0.75) * (0.6 * Math.max(0, fat * f.s) + 0.4 * Math.max(0, big * f.s));
      use[f.of] += w * f.gain;
      head += w * f.head;
      f.thick.forEach((x, i) => (thick[i] += w * x));
    }
    return { use, head, thick };
  }

  body(look: Pick<Look, 'height' | 'shape'>): Body {
    const { use, head, thick } = this.mix(look);
    const rest = new Float32Array(this.bones.length * 3);
    const move = this.cages.map((c) => new Float32Array(c.points.length));
    use.forEach((w, i) => {
      if (!w) return;
      const j = this.joints[i];
      for (let k = 0; k < rest.length; k++) rest[k] += j[k] * w * 1e-5;
      this.moves[i].forEach((from, l) => {
        const to = move[l];
        const k = w * this.step;
        for (let n = 0; n < to.length; n++) to[n] += from[n] * k;
      });
    });
    const turn = this.cages.map((c, l) => {
      const now = new Float32Array(c.points.length);
      for (let n = 0; n < now.length; n++) now[n] = c.points[n] + move[l][n];
      const n = new Float32Array(now.length);
      facing(now, c.tris, n);
      return even(swing(c.normals, n), c.tris);
    });
    const [x, y, z] = this.centre;
    return { rest, skull: { scale: 1 + head, x: -head * x, y: -head * y, z: -head * z }, thick, move, turn };
  }

  has(part: string, count: number) {
    return this.parts.get(part)?.tri.length === count;
  }

  /** 把一个零件变成这个体型。still、facing 是标准体型的点和法线，结果写进 spots、normals（法线 −127…127，四个一组） */
  carve(part: string, body: Body, still: Float32Array, facing: Int8Array, spots: Float32Array, normals: Int8Array, _g?: unknown) {
    const bound = this.parts.get(part)!;
    const { tris, points } = this.cages[bound.cage];
    const { tri } = bound;
    const move = body.move[bound.cage];
    const turn = body.turn[bound.cage];
    const at = (bound.at ??= settle(still, tri, tris, points));
    for (let i = 0; i < tri.length; i++) {
      const t = tri[i] * 3;
      const a = tris[t] * 3;
      const b = tris[t + 1] * 3;
      const c = tris[t + 2] * 3;
      const v = at[i * 2];
      const w = at[i * 2 + 1];
      const u = 1 - v - w;
      const p = i * 3;
      const x0 = still[p];
      const side = x0 < 0 ? -1 : 1;
      // 胖的人两条大腿会挤到一起：各自留在自己那一边
      const x = Math.max(x0 * side + u * move[a] + v * move[b] + w * move[c], Math.min(x0 * side, 0.003));
      spots[p] = x * side;
      spots[p + 1] = still[p + 1] + u * move[a + 1] + v * move[b + 1] + w * move[c + 1];
      spots[p + 2] = still[p + 2] + u * move[a + 2] + v * move[b + 2] + w * move[c + 2];
      // 法线跟着这一片皮肤一起转
      const gx = u * turn[a] + v * turn[b] + w * turn[c];
      const gy = u * turn[a + 1] + v * turn[b + 1] + w * turn[c + 1];
      const gz = u * turn[a + 2] + v * turn[b + 2] + w * turn[c + 2];
      const n = i * 4;
      const nx = facing[n] * side;
      const ny = facing[n + 1];
      const nz = facing[n + 2];
      const k = 2 / (1 + gx * gx + gy * gy + gz * gz);
      const cx = gy * nz - gz * ny + nx;
      const cy = gz * nx - gx * nz + ny;
      const cz = gx * ny - gy * nx + nz;
      // n + k · g × (n + g × n)
      normals[n] = Math.round((nx + k * (gy * cz - gz * cy)) * side);
      normals[n + 1] = Math.round(ny + k * (gz * cx - gx * cz));
      normals[n + 2] = Math.round(nz + k * (gx * cy - gy * cx));
    }
  }
}

/** 每个点的法线：周围三角形的加起来，大的说话算数。中缝上的点左右对称，x 是 0 */
function facing(points: Float32Array, tris: Uint16Array, out: Float32Array) {
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 3;
    const b = tris[i + 1] * 3;
    const c = tris[i + 2] * 3;
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const p of [a, b, c]) {
      out[p] += x;
      out[p + 1] += y;
      out[p + 2] += z;
    }
  }
  for (let p = 0; p < out.length; p += 3) if (points[p] === 0) out[p] = 0;
}

/** 从 a 转到 b：方向是转轴，长短是半角的正切。能直接插值 */
function swing(a: Float32Array, b: Float32Array) {
  const out = new Float32Array(a.length);
  for (let p = 0; p < a.length; p += 3) {
    const long = Math.sqrt((a[p] ** 2 + a[p + 1] ** 2 + a[p + 2] ** 2) * (b[p] ** 2 + b[p + 1] ** 2 + b[p + 2] ** 2));
    const k = 1 / Math.max(long + a[p] * b[p] + a[p + 1] * b[p + 1] + a[p + 2] * b[p + 2], 1e-12);
    out[p] = (a[p + 1] * b[p + 2] - a[p + 2] * b[p + 1]) * k;
    out[p + 1] = (a[p + 2] * b[p] - a[p] * b[p + 2]) * k;
    out[p + 2] = (a[p] * b[p + 1] - a[p + 1] * b[p]) * k;
  }
  return out;
}

/** 抹匀：粗网格一格一格的，平涂的明暗分界会跟着起毛边 */
function even(turn: Float32Array, tris: Uint16Array) {
  const count = new Float32Array(turn.length / 3);
  for (const p of tris) count[p] += 2;
  let from = turn;
  for (let pass = 0; pass < 3; pass++) {
    const to = new Float32Array(turn.length);
    for (let i = 0; i < tris.length; i += 3) {
      const a = tris[i] * 3;
      const b = tris[i + 1] * 3;
      const c = tris[i + 2] * 3;
      for (let n = 0; n < 3; n++) {
        const sum = from[a + n] + from[b + n] + from[c + n];
        to[a + n] += sum - from[a + n];
        to[b + n] += sum - from[b + n];
        to[c + n] += sum - from[c + n];
      }
    }
    for (let p = 0; p < to.length; p++) to[p] = 0.4 * from[p] + (0.6 * to[p]) / Math.max(1, count[(p / 3) | 0]);
    from = to;
  }
  return from;
}

/** 每个点落在粗三角形的哪儿（最近的那一点，第二、第三个角各占几成） */
function settle(still: Float32Array, tri: Uint16Array, tris: Uint16Array, points: Float32Array) {
  const out = new Float32Array(tri.length * 2);
  const corner = [0, 0, 0];
  for (let i = 0; i < tri.length; i++) {
    for (let k = 0; k < 3; k++) corner[k] = tris[tri[i] * 3 + k] * 3;
    const [a, b, c] = corner;
    const px = Math.abs(still[i * 3]) - points[a], py = still[i * 3 + 1] - points[a + 1], pz = still[i * 3 + 2] - points[a + 2];
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const d00 = ux * ux + uy * uy + uz * uz, d01 = ux * vx + uy * vy + uz * vz, d11 = vx * vx + vy * vy + vz * vz;
    const d20 = px * ux + py * uy + pz * uz, d21 = px * vx + py * vy + pz * vz;
    const q = Math.max(d00 * d11 - d01 * d01, 1e-18);
    let v = (d11 * d20 - d01 * d21) / q;
    let w = (d00 * d21 - d01 * d20) / q;
    if (v < 0 || w < 0 || v + w > 1) {
      // 在三角形外面：落到最近的那条边上
      let best = Infinity;
      const edge = (x0: number, y0: number, z0: number, ex: number, ey: number, ez: number, v0: number, w0: number, v1: number, w1: number) => {
        const t = Math.min(1, Math.max(0, ((px - x0) * ex + (py - y0) * ey + (pz - z0) * ez) / Math.max(ex * ex + ey * ey + ez * ez, 1e-18)));
        const d = (x0 + ex * t - px) ** 2 + (y0 + ey * t - py) ** 2 + (z0 + ez * t - pz) ** 2;
        if (d < best) {
          best = d;
          v = v0 + (v1 - v0) * t;
          w = w0 + (w1 - w0) * t;
        }
      };
      edge(0, 0, 0, ux, uy, uz, 0, 0, 1, 0);
      edge(ux, uy, uz, vx - ux, vy - uy, vz - uz, 1, 0, 0, 1);
      edge(vx, vy, vz, -vx, -vy, -vz, 0, 1, 0, 0);
    }
    out[i * 2] = v;
    out[i * 2 + 1] = w;
  }
  return out;
}
