// 长头发的骨头链：马尾、辫子、披下来的长发。只有数字，不依赖 three，方便照搬到别的语言。
//
// 四条规矩：
//   一、想回到的样子按头的朝向算，不按上一节的弯曲算。不然上面弯一点，下面会越卷越厉害。
//   二、固定步长。画面快慢不同，头发甩出来一样；两步之间按“离头差多少”补，头跑得再快发根也不脱开。
//   三、相邻两节最多折四十来度，马尾碰到背才不会折成之字。
//   四、被身体顶出来的那一下不算速度，不然头发碰到背会弹、会抖。碰没碰、弹不弹都按“比身体快多少”算：
//      人跑着的时候头发跟着一起往前，不能因为贴着背就在半空里刹住。

/** 一步多长，秒 */
export const STEP = 1 / 120;
const G = 9.8;
/** 一帧太长（切到别的窗口再回来）就只补这么多步 */
const MOST = 12;

/** 静止时的样子。at：发根到发梢每一节的位置，和 frame 是同一个坐标系（米） */
export interface ChainShape {
  at: ArrayLike<number>;
  /** 每个点那里发束多粗：碰到身体时离开这么远。发根本来就贴着头，可以是负的 */
  radius: ArrayLike<number>;
  /** 回弹多快，弧度/秒。短辫子硬，长发软 */
  speed: number;
  /** 阻尼比：0.5 左右晃一两下就停 */
  damp: number;
  /** 空气的阻力，跑起来往后飘多少 */
  air: number;
}

export interface Strand {
  shape: ChainShape;
  /** 几个点（发根算一个） */
  n: number;
  /** 现在的位置，世界坐标 */
  p: Float64Array;
  /** 下面几个是算的时候用的 */
  v: Float64Array;
  /** 上一步、这一步离“跟着头走”差多少 */
  before: Float64Array;
  after: Float64Array;
  /** 上一步的“跟着头走”在哪，用来算头带着它走多快 */
  rigid: Float64Array;
  last: Float64Array;
  clock: number;
  fresh: boolean;
  /** 挨着的那条链（裙子的一圈）：不会离得比静止时远太多。那一条要先走 */
  by?: Strand;
}
/** 最多拉开到静止时的几倍 */
const GIVE = 1.2;

export function strand(shape: ChainShape): Strand {
  const n = shape.at.length / 3;
  const row = () => new Float64Array(n * 3);
  return { shape, n, p: row(), v: row(), before: row(), after: row(), rigid: row(), last: new Float64Array(12), clock: 0, fresh: true };
}

/** 挡着头发的身体：每个是一根胶囊，两头加半径，七个数 */
export const CAPSULE = 7;

// 算的时候借用的格子：每帧都用，不新建
const now = new Float64Array(12);
const hit = new Float64Array(3);
const q = new Float64Array(3);

/** 每节的长短不变：q 拉回到离上一个点 long 远。r 是这一节静止时的方向 */
function fit(p: Float64Array, b: number, long: number, rx: number, ry: number, rz: number) {
  const dx = q[0] - p[b], dy = q[1] - p[b + 1], dz = q[2] - p[b + 2];
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-9) { q[0] = p[b] + rx; q[1] = p[b + 1] + ry; q[2] = p[b + 2] + rz; return; }
  const f = long / d;
  q[0] = p[b] + dx * f; q[1] = p[b + 1] + dy * f; q[2] = p[b + 2] + dz * f;
}

/** 相邻两节最多折多少：余弦 */
const BEND = Math.cos(0.7);
/** 上一节歪了多少，这一节就从歪过的方向算起，折得太厉害就拉回来。r 是这一节静止时的方向，w 是上一节的，都带长短 */
function unkink(p: Float64Array, b: number, long: number, rx: number, ry: number, rz: number, wx: number, wy: number, wz: number, before: number) {
  const c = b - 3;
  let ex = rx / long + (p[b] - p[c] - wx) / before, ey = ry / long + (p[b + 1] - p[c + 1] - wy) / before, ez = rz / long + (p[b + 2] - p[c + 2] - wz) / before;
  const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
  if (e < 0.2) return;
  ex /= e; ey /= e; ez /= e;
  const dx = (q[0] - p[b]) / long, dy = (q[1] - p[b + 1]) / long, dz = (q[2] - p[b + 2]) / long;
  const same = dx * ex + dy * ey + dz * ez;
  if (same >= BEND) return;
  // 垂直于 e 的那一份缩到刚好够 BEND
  let sx = dx - ex * same, sy = dy - ey * same, sz = dz - ez * same;
  const side = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (side < 1e-6) return;
  const f = Math.sqrt(1 - BEND * BEND) / side;
  sx *= f; sy *= f; sz *= f;
  q[0] = p[b] + (ex * BEND + sx) * long; q[1] = p[b + 1] + (ey * BEND + sy) * long; q[2] = p[b + 2] + (ez * BEND + sz) * long;
}

const spot = (m: ArrayLike<number>, k: number, x: number, y: number, z: number) => m[k] * x + m[3 + k] * y + m[6 + k] * z + m[9 + k];

/** 点 (x,y,z) 陷进这根胶囊多深，朝外的方向放进 hit。没碰到返回 0 */
function inside(caps: Float64Array, c: number, x: number, y: number, z: number, radius: number): number {
  const ax = caps[c], ay = caps[c + 1], az = caps[c + 2];
  const bx = caps[c + 3] - ax, by = caps[c + 4] - ay, bz = caps[c + 5] - az;
  const long = bx * bx + by * by + bz * bz;
  let u = long > 1e-12 ? ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / long : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const dx = x - ax - bx * u, dy = y - ay - by * u, dz = z - az - bz * u;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const deep = caps[c + 6] + radius - d;
  if (deep <= 0 || d < 1e-9) return 0;
  hit[0] = dx / d; hit[1] = dy / d; hit[2] = dz / d;
  return deep;
}

/** 往前走 dt 秒。
 *  frame：头现在在哪，3×4 的矩阵按列放（x 轴、y 轴、z 轴、原点），带身高的缩放和左右镜像
 *  caps：身体的胶囊，世界坐标；count 根 */
export function swing(s: Strand, frame: ArrayLike<number>, caps: Float64Array, count: number, dt: number): void {
  const { n, p, v, before, after, rigid, last, shape } = s;
  const { at, radius, speed, damp, air } = shape;
  const size = Math.sqrt(frame[3] * frame[3] + frame[4] * frame[4] + frame[5] * frame[5]);
  const jump = (frame[9] - last[9]) ** 2 + (frame[10] - last[10]) ** 2 + (frame[11] - last[11]) ** 2;
  if (s.fresh || jump > 0.36) {
    // 一下子换了地方（换人、换镜头）：从静止的样子重新来
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const a = i * 3 + k;
      p[a] = rigid[a] = spot(frame, k, at[i * 3], at[i * 3 + 1], at[i * 3 + 2]);
      v[a] = before[a] = after[a] = 0;
    }
    for (let k = 0; k < 12; k++) last[k] = frame[k];
    s.clock = 0;
    s.fresh = false;
    // 人要是正弯着腰，静止的样子会插在背里：先原地停稳，不让下一帧弹出来
    if (count) for (let i = 0; i < 6; i++) swing(s, frame, caps, count, MOST * STEP);
    return;
  }
  if (!(dt > 0)) return;
  let left = s.clock;
  if (dt + left > MOST * STEP) {
    // 补不过来的那一段：头发跟着头整个挪过去，不当成甩
    left = MOST * STEP - dt;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const a = i * 3 + k;
      const was = spot(last, k, at[i * 3], at[i * 3 + 1], at[i * 3 + 2]);
      const to = was + (spot(frame, k, at[i * 3], at[i * 3 + 1], at[i * 3 + 2]) - was) * (-left / dt);
      p[a] += to - rigid[a];
      rigid[a] = to;
    }
  }
  const steps = Math.floor((dt + left) / STEP + 1e-9);
  let px = 0, py = 0, pz = 0, was = 1;
  const pull = speed * speed, drag = 2 * damp * speed;
  for (let j = 1; j <= steps; j++) {
    // 这一步的头在哪：上一帧和这一帧之间按时间插
    const u = Math.min(1, Math.max(0, (j * STEP - left) / dt));
    for (let k = 0; k < 12; k++) now[k] = last[k] + (frame[k] - last[k]) * u;
    // 胶囊给的是这一帧末尾的位置，这一步身体还没走到那：差多少，头也差多少
    const ox = frame[9] - now[9], oy = frame[10] - now[10], oz = frame[11] - now[11];
    for (let i = 0; i < n; i++) {
      const a = i * 3, x = at[a], y = at[a + 1], z = at[a + 2];
      const tx = now[0] * x + now[3] * y + now[6] * z + now[9];
      const ty = now[1] * x + now[4] * y + now[7] * z + now[10];
      const tz = now[2] * x + now[5] * y + now[8] * z + now[11];
      const wx = (tx - rigid[a]) / STEP, wy = (ty - rigid[a + 1]) / STEP, wz = (tz - rigid[a + 2]) / STEP;
      rigid[a] = tx; rigid[a + 1] = ty; rigid[a + 2] = tz;
      before[a] = after[a]; before[a + 1] = after[a + 1]; before[a + 2] = after[a + 2];
      if (!i) { p[0] = tx; p[1] = ty; p[2] = tz; continue; }
      const b = a - 3;
      const r = radius[i] * size;
      const lx = x - at[b], ly = y - at[b + 1], lz = z - at[b + 2];
      // 这一节想朝哪：头的朝向转出来，从上一个点接着
      const rx = now[0] * lx + now[3] * ly + now[6] * lz, ry = now[1] * lx + now[4] * ly + now[7] * lz, rz = now[2] * lx + now[5] * ly + now[8] * lz;
      const long = Math.sqrt(rx * rx + ry * ry + rz * rz);
      // 站直时的样子已经算进了重力，只加头歪了以后多出来的那部分。上一节这一步已经走了，自己还没走：先把头带着走的那段算上
      const gx = (G / size) * now[3], gy = (G / size) * now[4] - G, gz = (G / size) * now[5];
      const all = 1 / (1 + STEP * (drag + air));
      let vx = (v[a] + STEP * (pull * (p[b] + rx - p[a] - STEP * wx) + gx + drag * wx)) * all;
      let vy = (v[a + 1] + STEP * (pull * (p[b + 1] + ry - p[a + 1] - STEP * wy) + gy + drag * wy)) * all;
      let vz = (v[a + 2] + STEP * (pull * (p[b + 2] + rz - p[a + 2] - STEP * wz) + gz + drag * wz)) * all;
      q[0] = p[a] + STEP * vx; q[1] = p[a + 1] + STEP * vy; q[2] = p[a + 2] + STEP * vz;
      fit(p, b, long, rx, ry, rz);
      if (i > 1) unkink(p, b, long, rx, ry, rz, px, py, pz, was);
      if (s.by && i < s.by.n) {
        const o = s.by.p, near = s.by.shape.at;
        const dx = q[0] + ox - o[a], dy = q[1] + oy - o[a + 1], dz = q[2] + oz - o[a + 2];
        const most = Math.hypot(x - near[a], y - near[a + 1], z - near[a + 2]) * size * GIVE, far = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (far > most) {
          const f = 1 - most / far;
          q[0] -= dx * f; q[1] -= dy * f; q[2] -= dz * f;
          fit(p, b, long, rx, ry, rz);
        }
      }
      px = rx; py = ry; pz = rz; was = long;
      vx = (q[0] - p[a]) / STEP; vy = (q[1] - p[a + 1]) / STEP; vz = (q[2] - p[a + 2]) / STEP;
      for (let round = 0; round < 2; round++) {
        let touched = false;
        for (let c = 0; c < count * CAPSULE; c += CAPSULE) {
          // 这一节的末尾和中间各查一次
          for (let half = 1; half >= 0.5; half -= 0.5) {
            const deep = inside(caps, c, p[b] + (q[0] - p[b]) * half + ox, p[b + 1] + (q[1] - p[b + 1]) * half + oy, p[b + 2] + (q[2] - p[b + 2]) * half + oz, r);
            if (!deep) continue;
            touched = true;
            for (let k = 0; k < 3; k++) q[k] += (hit[k] * deep) / half;
            const into = (vx - wx) * hit[0] + (vy - wy) * hit[1] + (vz - wz) * hit[2];
            if (into < 0) { vx -= into * hit[0]; vy -= into * hit[1]; vz -= into * hit[2]; }
          }
        }
        if (!touched) break;
        fit(p, b, long, rx, ry, rz);
      }
      v[a] = vx; v[a + 1] = vy; v[a + 2] = vz;
      p[a] = q[0]; p[a + 1] = q[1]; p[a + 2] = q[2];
      after[a] = q[0] - tx; after[a + 1] = q[1] - ty; after[a + 2] = q[2] - tz;
    }
  }
  s.clock = Math.max(0, dt + left - steps * STEP);
  for (let k = 0; k < 12; k++) last[k] = frame[k];
}

/** 画的时候用：第 i 个点现在在哪（世界坐标），放进 out */
export function whereabouts<T extends { x: number; y: number; z: number }>(s: Strand, i: number, out: T): T {
  const { last: m, before, after, shape } = s;
  const a = i * 3, x = shape.at[a], y = shape.at[a + 1], z = shape.at[a + 2], u = s.clock / STEP;
  out.x = m[0] * x + m[3] * y + m[6] * z + m[9] + before[a] + (after[a] - before[a]) * u;
  out.y = m[1] * x + m[4] * y + m[7] * z + m[10] + before[a + 1] + (after[a + 1] - before[a + 1]) * u;
  out.z = m[2] * x + m[5] * y + m[8] * z + m[11] + before[a + 2] + (after[a + 2] - before[a + 2]) * u;
  return out;
}
