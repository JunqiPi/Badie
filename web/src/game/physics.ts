// 羽毛球的飞行：重力 + 和速度平方成正比的空气阻力（羽毛球的阻力系数在球场上的速度范围里几乎不变）。
// 只有一个常数：末速度。鹅毛球实测 6.7–6.9 m/s，出手再快，飞 4.6 米速度就只剩三分之一多，所以球路是前快后陡的。
//
// 坐标（米）：网在 z = 0，自己这边是 +z，对面是 −z；x 向右，y 向上。全部是纯函数，不碰画面，测试直接跑

export type Vec = { x: number; y: number; z: number };

export const G = 9.81;
export const TERMINAL = 6.8;
/** 阻力：a = −K·|v|·v */
export const K = G / (TERMINAL * TERMINAL);

/** 球场（羽联规则，线的外沿） */
export const COURT = {
  halfLength: 6.7,
  halfSingles: 2.59,
  halfDoubles: 3.05,
  shortService: 1.98,
  longDoubles: 5.94,
  netPost: 1.55,
  netCentre: 1.524,
};

/** 网在 x 处的高度：中间比两边低 2.6 厘米 */
export const netHeight = (x: number) => COURT.netCentre + (COURT.netPost - COURT.netCentre) * Math.min(1, (x / COURT.halfDoubles) ** 2);

export const vec = (x = 0, y = 0, z = 0): Vec => ({ x, y, z });
export const speed = (v: Vec) => Math.hypot(v.x, v.y, v.z);
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** 往前走一步（中点法，1/120 秒一步时落点误差不到 1 厘米） */
export function step(p: Vec, v: Vec, dt: number) {
  const s = speed(v);
  const h = dt / 2;
  const mx = v.x - K * s * v.x * h;
  const my = v.y - (G + K * s * v.y) * h;
  const mz = v.z - K * s * v.z * h;
  const m = Math.hypot(mx, my, mz);
  p.x += mx * dt;
  p.y += my * dt;
  p.z += mz * dt;
  v.x -= K * m * mx * dt;
  v.y -= (G + K * m * my) * dt;
  v.z -= K * m * mz * dt;
}

export interface Sample {
  t: number;
  p: Vec;
  v: Vec;
}

export interface Flight {
  samples: Sample[];
  /** 过网那一刻离网带多高（负的 = 下网）；没过网是 null */
  clearance: number | null;
  /** 过网的时刻 */
  crossing: number | null;
  /** 落地（或撞网）的时刻和位置 */
  end: number;
  land: Vec;
}

const DT = 1 / 120;

/** 从击球点飞到落地的整条球路，每 1/120 秒一个点（不管撞网） */
export function fly(p0: Vec, v0: Vec, floor = 0): Flight {
  const p = { ...p0 };
  const v = { ...v0 };
  const samples: Sample[] = [{ t: 0, p: { ...p }, v: { ...v } }];
  let clearance: number | null = null;
  let crossing: number | null = null;
  let t = 0;
  while (p.y > floor && t < 6) {
    const before = { ...p };
    step(p, v, DT);
    t += DT;
    if (clearance === null && before.z * p.z <= 0 && before.z !== p.z) {
      const u = before.z / (before.z - p.z);
      const x = before.x + (p.x - before.x) * u;
      clearance = before.y + (p.y - before.y) * u - netHeight(x);
      crossing = t - DT + DT * u;
    }
    samples.push({ t, p: { ...p }, v: { ...v } });
  }
  const last = samples[samples.length - 1];
  const prev = samples[samples.length - 2] ?? last;
  const u = prev.p.y === last.p.y ? 0 : (prev.p.y - floor) / (prev.p.y - last.p.y);
  const land = vec(prev.p.x + (last.p.x - prev.p.x) * u, floor, prev.p.z + (last.p.z - prev.p.z) * u);
  return { samples, clearance, crossing, end: prev.t + (last.t - prev.t) * u, land };
}

/** 球路上某一刻的位置和速度（两个点之间直线插值） */
export function at(flight: Flight, t: number): Sample {
  const s = flight.samples;
  const i = Math.max(0, Math.min(s.length - 2, Math.floor(t / DT)));
  const a = s[i];
  const b = s[i + 1] ?? a;
  const u = Math.max(0, Math.min(1, (t - a.t) / DT));
  const mix = (p: Vec, q: Vec) => vec(p.x + (q.x - p.x) * u, p.y + (q.y - p.y) * u, p.z + (q.z - p.z) * u);
  return { t, p: mix(a.p, b.p), v: mix(a.v, b.v) };
}

/** 竖直平面里试射一次：落地时飞了多远，经过 post 米处有多高（只算两个数，不存点，求解时要跑很多次） */
let passed = 0;
function range(height: number, v: number, elevation: number, post = Infinity, dt = 1 / 60) {
  let x = 0;
  let y = height;
  let vx = v * Math.cos(elevation);
  let vy = v * Math.sin(elevation);
  passed = -1;
  for (let i = 0; i < 400; i++) {
    const s = Math.sqrt(vx * vx + vy * vy);
    const hx = vx - (K * s * vx * dt) / 2;
    const hy = vy - ((G + K * s * vy) * dt) / 2;
    const m = Math.sqrt(hx * hx + hy * hy);
    const ny = y + hy * dt;
    const nx = x + hx * dt;
    if (x < post && nx >= post) passed = y + ((ny - y) * (post - x)) / (nx - x);
    if (ny <= 0) return x + hx * dt * (y / (y - ny));
    x = nx;
    y = ny;
    vx -= K * m * hx * dt;
    vy -= (G + K * m * hy) * dt;
  }
  return x;
}

export const MAX_SPEED = 118;

/** 出手角度定了，要落到 distance 米外得用多大的速度；怎么用力都到不了返回 null */
export function speedFor(height: number, distance: number, elevation: number, cap = MAX_SPEED): number | null {
  if (range(height, cap, elevation, Infinity, 1 / 120) < distance) return null;
  let low = 0.2;
  let high = cap;
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    if (range(height, mid, elevation, Infinity, 1 / 120) < distance) low = mid;
    else high = mid;
  }
  return high;
}

export interface Launch {
  v: Vec;
  speed: number;
  elevation: number;
  flight: Flight;
}

/** 从 from 用这个角度打到地面上的 to */
export function lob(from: Vec, to: Vec, elevation: number, cap = MAX_SPEED): Launch | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  const s = speedFor(from.y, d, elevation, cap);
  if (s === null) return null;
  const h = (s * Math.cos(elevation)) / d;
  const v = vec(dx * h, s * Math.sin(elevation), dz * h);
  return { v, speed: s, elevation, flight: fly(from, v) };
}

const DEG = Math.PI / 180;

/**
 * 打到 to 的最平、最快的球：速度不超过 cap、过网至少高 margin，仰角越低越好。
 * 杀球、平抽、吊球、放网都是它：杀球 cap 大、过网贴，吊球落点近，角度自然就高、速度自然就慢。
 * 落点定了以后，仰角越高，要的速度越小、过网越高，所以可以对半找
 */
export function flattest(from: Vec, to: Vec, { cap = MAX_SPEED, margin = 0.12, lowest = -45, highest = 80 } = {}): Launch | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  const u = from.z * to.z < 0 ? from.z / (from.z - to.z) : 0;
  const post = d * u;
  const need = netHeight(from.x + dx * u) + margin;
  const works = (deg: number) => {
    const e = deg * DEG;
    if (range(from.y, cap, e) < d) return false;
    let low = 0.2;
    let high = cap;
    for (let i = 0; i < 11; i++) {
      const mid = (low + high) / 2;
      if (range(from.y, mid, e) < d) low = mid;
      else high = mid;
    }
    range(from.y, high, e, post);
    return passed >= need;
  };
  // 仰角太高以后又够不到了，所以先从低到高粗找一个行的，再往下细分
  let high = lowest;
  let low = lowest;
  while (high <= highest && !works(high)) {
    low = high;
    high += 12;
  }
  if (high > highest) return null;
  for (let i = 0; i < 5; i++) {
    const mid = (low + high) / 2;
    if (works(mid)) high = mid;
    else low = mid;
  }
  // 上面是粗算，最后这一步算得细：越快的球，两边差的那一点越要命，差了就抬高一点点再试
  for (let e = high; e <= high + 4; e += 0.4) {
    const shot = lob(from, to, e * DEG, cap * 1.02);
    if (shot) return shot;
  }
  return null;
}

export const inside = (p: Vec, side: 1 | -1, slack = 0.02) =>
  Math.abs(p.x) <= COURT.halfSingles + slack && p.z * side >= 0 && p.z * side <= COURT.halfLength + slack;

/** 实测的说法都用公里每小时 */
export const kmh = (ms: number) => Math.round(ms * 3.6);
