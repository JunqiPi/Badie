// 第一视角往哪看。人打球时眼睛不离球：要看的东西（球、击球点、对手）都留在画面里，
// 头只转到刚好够，转得平滑。只有数学，不碰 three，测试里直接跑

export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Look {
  yaw: number;
  pitch: number;
}
/** 一样要看的东西：画面半宽、半高的几成以内算看得舒服 */
export interface Sight {
  at: Point;
  x: number;
  y: number;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** 从眼睛看过去，一个点偏左右、偏上下多少（弧度）；在背后返回的角会超过 90 度 */
function bearing(eye: Point, p: Point, { yaw, pitch }: Look): [number, number] {
  const [dx, dy, dz] = [p.x - eye.x, p.y - eye.y, p.z - eye.z];
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const right = dx * cy - dz * sy;
  const flat = -dx * sy - dz * cy;
  const front = flat * cp + dy * sp;
  const up = dy * cp - flat * sp;
  return [Math.atan2(right, front), Math.atan2(up, front)];
}

/** 这个点在画面里的位置：正中是 0，边上是 ±1 */
export function onScreen(eye: Point, p: Point, look: Look, fov: number, aspect: number): [number, number] {
  const t = Math.tan((fov * Math.PI) / 360);
  const [a, b] = bearing(eye, p, look);
  const wild = (x: number) => (Math.abs(x) > 1.5 ? Math.sign(x) * 99 : Math.tan(x));
  return [wild(a) / t / aspect, wild(b) / t];
}

/** 正对着一个点 */
export function toward(eye: Point, p: Point): Look {
  const [dx, dy, dz] = [p.x - eye.x, p.y - eye.y, p.z - eye.z];
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** 从 base 出发，转得最少，让 sights 都进画面。排在后面的更要紧：放不下时先顾它 */
export function gaze(eye: Point, base: Look, sights: Sight[], fov: number, aspect: number): Look {
  const t = Math.tan((fov * Math.PI) / 360);
  const look = { ...base };
  for (let k = 0; k < 4; k++) {
    for (const s of sights) {
      const [a, b] = bearing(eye, s.at, look);
      const w = Math.atan(t * aspect * s.x);
      const h = Math.atan(t * s.y);
      // 抬头、低头的时候，左右转一度画面里挪得少
      look.yaw = clamp(look.yaw - (a - clamp(a, -w, w)) / Math.max(0.5, Math.cos(look.pitch)), -1.15, 1.15);
      look.pitch = clamp(look.pitch + (b - clamp(b, -h, h)), -1.1, 1.1);
    }
  }
  return look;
}

/** 跟过去：像真的转头，起得来也停得住，不过头。speed 是当前的转速，每帧改 */
export function ease(now: number, want: number, speed: number, time: number, dt: number): [number, number] {
  const w = 2 / Math.max(0.01, time);
  const x = w * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const d = now - want;
  const v = (speed + w * d) * dt;
  return [want + (d + v) * e, (speed - w * v) * e];
}

/** 人还在跑，击球点可能还在身后：按跑到位以后的眼睛来看，头才不会先扎到地上再抬起来。left 是还剩多少秒打到球 */
export function ahead(eye: Point, hit: Point, back: number, left: number, out: Point = { x: 0, y: 0, z: 0 }): Point {
  const k = clamp(left / 0.3, 0, 1);
  const x = hit.x - clamp(hit.x - eye.x, -0.7, 0.7);
  const z = clamp(eye.z, hit.z + back + 0.1, hit.z + back + 0.6);
  out.x = eye.x + (x - eye.x) * k;
  out.y = eye.y;
  out.z = eye.z + (z - eye.z) * k;
  return out;
}
