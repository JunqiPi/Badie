// 球员的身体：跑动、转髋、体能。两边用同一套，规则一样，谁也不占便宜。
//
// 每个人用自己的坐标：r = 自己的右边，d = 离网多远（0 是网，6.7 是底线）。
// 真实羽毛球里“到不了”多半不是因为远，而是因为要先刹住、先把髋转过来。这里就照这样算：
// - 速度要靠加速度慢慢起来，往回跑时先得把原来的速度刹掉（所以打回头球、重复落点有用）；
// - 髋没转到位之前蹬不出全力；短时间里来回转，越转越慢；
// - 跑动、起跳、杀球都耗体力。体力掉了，速度掉一点，准头掉很多，容易打出界
//   （Le Mansec 等 2020：疲劳后球速 −3.3%、准确度 −10.3%，多出来的主要是失误；体力和脑力一起累时准确度掉得更多）。

import { COURT, type Vec, vec } from './physics.ts';

export type Side = 1 | -1;

export interface Spot {
  r: number;
  d: number;
}

export interface Body {
  /** 反手高点能打出正手几成力，不写就是一般人 */
  backhand?: number;
  side: Side;
  /** 1 = 右手，−1 = 左手 */
  hand: 1 | -1;
  r: number;
  d: number;
  vr: number;
  vd: number;
  /** 髋的朝向（度）：0 = 正对网，正 = 转向持拍手那边（侧身），负 = 转向反手 */
  yaw: number;
  /** 上一次往哪边转，用来数来回 */
  turned: number;
  /** 短时间来回转髋攒下的迟滞，0–1 */
  hips: number;
  /** 回合体力，0–1：跑动、挥拍当场就掉，两分之间回一部分，最多回到总体力那么高。速度、力气、准头都看它 */
  legs: number;
  /** 总体力，0–1：整场慢慢往下走，不会自己涨回来（中场歇一分钟能缓一点） */
  tank: number;
  /** 脚下能力：加速度和最高速度的倍数（按等级） */
  agility: number;
  /** 耐力：消耗除以它 */
  stamina: number;
  /** 这一局跑了多少米 */
  run: number;
}

export const newBody = (side: Side, hand: 1 | -1 = 1, agility = 1, stamina = 1): Body => ({
  side, hand, r: 0, d: 3.4, vr: 0, vd: 0, yaw: 0, turned: 0, hips: 0, legs: 1, tank: 1, agility, stamina, run: 0,
});

export const toWorld = (side: Side, s: Spot, y = 0): Vec => vec(s.r * side, y, s.d * side);
export const toLocal = (side: Side, p: Vec): Spot => ({ r: p.x * side, d: p.z * side });

/** 体力 → 各项能力。速度、力气掉得少，准头掉得多 */
export const pace = (b: Body) => b.agility * (0.74 + 0.26 * b.legs);
export const power = (b: Body) => 0.88 + 0.12 * b.legs;
export const wobble = (b: Body) => 1 + 0.6 * (1 - b.legs);
/** 累到什么程度，0–1：刚开始掉的时候不太影响手，过了一半就明显 */
export const weary = (b: Body) => (1 - b.legs) ** 1.5;

/** 体力剩多少是什么颜色：够用、该省着点了、快没了 */
export const vigour = (legs: number) => (legs > 0.55 ? '#d4f33f' : legs > 0.28 ? '#ffd34d' : '#ff5a4a');

/**
 * 每个动作费多少体力（满格 = 1，再除以这个人的耐力）。进攻永远比防守费：跳杀最费，然后是杀球；接杀、挑球、放网只是借力，费得很少，
 * 防守的人累，是跑出来的
 */
export const COST = { 'jump-smash': 0.115, smash: 0.078, clear: 0.024, kill: 0.014, drive: 0.012, drop: 0.007, push: 0.007, lift: 0.006, net: 0.003, block: 0.003, dive: 0.034, lunge: 0.005 } as const;
/** 跑一米费多少：照场上真跑的米数算，跑得越快一米越费。一条大对角来回，跟杀一拍差不多 */
export const METRE = 0.016;
/** 回合里掉的体力，有这么多是从总体力里扣掉的 */
const SHARE = 0.08;

const MAX_V = 4.5;
const MAX_A = 10;
/**
 * 再怎么拼也是人，脚程以动作库里顶尖男单最快的几拍为限。从对手出手那一刻算起，他们最远挪了：
 *   往网前 0.5 秒 1.57 米、0.8 秒 2.73 米、1.0 秒 3.35 米；往后退 0.6 秒 1.44 米、1.0 秒 2.58 米、1.4 秒 3.39 米。
 * 顶速照这条线的斜率定，拼到头也落在线以内：
 *   正对着网跑每秒 3.8 米，背对着网退每秒 2.6 米，横着走在两者中间；蹬地不过每秒 24 米/秒。
 * 脚下要好到 FULL 这个数，顶速才是真人最快；差一点的人按比例慢
 */
const HUMAN_V = 3.8;
const HUMAN_BACK = 2.6;
const HUMAN_A = 24;
const FULL = 5.2;
/** 脚下最慢的人，后退也有高手的几成 */
const BACK_FLOOR = 0.45;
/** 从站着起动，t 秒里人最多能跑多远（米） */
export const ground = (t: number) => (t < HUMAN_V / HUMAN_A ? (HUMAN_A * t * t) / 2 : HUMAN_V * (t - HUMAN_V / HUMAN_A / 2));
/** 新鲜时每秒能转多少度 */
export const TURN = 400;

export const turnRate = (b: Body) => TURN * (0.82 + 0.18 * b.legs) * (1 - 0.5 * b.hips) * (0.8 + 0.2 * b.agility);

/**
 * 往 to 跑、同时把髋转到 yaw，走一小步。
 * drain = false 用来预估（不耗体能、不记来回）
 */
export function move(b: Body, to: Spot, yaw: number, dt: number, drain = true) {
  // 髋
  const gap = yaw - b.yaw;
  const rate = turnRate(b);
  const turn = Math.sign(gap) * Math.min(Math.abs(gap), rate * dt);
  b.yaw += turn;
  if (Math.abs(gap) > 25) {
    const dir = Math.sign(gap);
    if (b.turned && dir !== b.turned) b.hips = Math.min(1, b.hips + Math.min(0.42, Math.abs(gap) / 330));
    b.turned = dir;
  }
  b.hips *= Math.exp(-dt / 1.9);

  // 脚：髋差得越多，蹬地越使不上劲
  const ready = 1 - 0.62 * Math.min(1, Math.max(0, Math.abs(yaw - b.yaw) - 20) / 90);
  const dr = to.r - b.r;
  const dd = to.d - b.d;
  const far = Math.hypot(dr, dd);
  // 往后退比往前跑慢得多：way = 1 正对着网跑，0 横着走，−1 背对着网退
  const way = far > 0.01 ? -dd / far : 0;
  const a = Math.min(HUMAN_A, MAX_A * pace(b)) * ready * (1 - 0.25 * b.hips);
  // 脚下慢的人，往前冲慢得多，往后退慢得少：谁退都快不了，差距没那么大
  const slow = Math.min(1, (MAX_V * pace(b)) / FULL);
  const back = HUMAN_BACK * (BACK_FLOOR + (1 - BACK_FLOOR) * slow);
  const top = back + (HUMAN_V * slow - back) * (0.5 + 0.5 * way);
  const want = Math.min(top, Math.sqrt(2 * a * 0.8 * far));
  const wr = far > 0.004 ? (dr / far) * want : 0;
  const wd = far > 0.004 ? (dd / far) * want : 0;
  const er = wr - b.vr;
  const ed = wd - b.vd;
  const e = Math.hypot(er, ed);
  const k = e > 0 ? Math.min(1, (a * dt) / e) : 0;
  b.vr += er * k;
  b.vd += ed * k;
  b.r += b.vr * dt;
  b.d += b.vd * dt;
  if (b.d < 0.35) {
    b.d = 0.35;
    b.vd = Math.max(0, b.vd);
  }

  if (drain) {
    const v = Math.hypot(b.vr, b.vd);
    b.run += v * dt;
    // 急停急起另外多费一点
    tire(b, METRE * v * dt * (0.6 + 0.4 * (v / 2.6) ** 2) + 0.00016 * e * k);
  }
}

/** 掉体力：回合体力掉得快，总体力跟着少一点 */
export function tire(b: Body, amount: number) {
  const n = amount / b.stamina;
  b.legs = Math.max(0, b.legs - n);
  b.tank -= b.tank * Math.min(1, n * SHARE);
}

/** 两分之间喘口气：刚才掉的回一半多，耐力好的回得多，但回不过总体力。part 大于 1 是歇得久，总体力也缓上来一点 */
export function rest(b: Body, part = 1) {
  if (part > 1) b.tank += (1 - b.tank) * Math.min(1, (part - 1) * 0.125);
  b.legs += Math.max(0, b.tank - b.legs) * (1 - (1 - Math.min(0.8, 0.5 + 0.1 * b.stamina)) ** part);
  b.hips = 0;
  b.turned = 0;
}

/** 从现在的姿势跑到 to（人离它 slack 米以内就算到）、髋也差不多转到位，要多久；超过 limit 就不算了 */
export function timeTo(b: Body, to: Spot, yaw: number, limit = 3, slack = 0.1): number {
  const g = { ...b };
  const dt = 1 / 60;
  for (let t = 0; t <= limit; t += dt) {
    if (Math.hypot(to.r - g.r, to.d - g.d) <= slack && Math.abs(yaw - g.yaw) < 34) return t;
    move(g, to, yaw, dt, false);
  }
  return Infinity;
}

/** 朝 to 跑，不用跑到：离球（ball）不超过 reach 米、球在身后不超过 behind 米、髋也差不多转到位，就算够着了。要多久；超过 limit 就不算了 */
export function timeNear(b: Body, to: Spot, yaw: number, limit: number, ball: Spot, reach: number, behind: number): number {
  const g = { ...b };
  const dt = 1 / 60;
  for (let t = 0; t <= limit; t += dt) {
    if (Math.hypot(ball.r - g.r, ball.d - g.d) <= reach && ball.d - g.d <= behind && Math.abs(yaw - g.yaw) < 34) return t;
    move(g, to, yaw, dt, false);
  }
  return Infinity;
}

/** 单打的回位点：打完什么球，站哪等下一拍（以自己的直线那边为主） */
export function base(last: 'deep' | 'attack' | 'soft' | 'none', shuttle: number, tight = false): Spot {
  // 网前搓得贴，就留在网前等着扑；后场要是被挑过来，那是自己选的
  const d = last === 'deep' ? 3.75 : last === 'soft' ? (tight ? 2.5 : 3.1) : last === 'attack' ? 3.2 : 3.5;
  return { r: Math.max(-0.42, Math.min(0.42, shuttle * 0.17)), d };
}

export const LIMIT = { r: COURT.halfSingles, d: COURT.halfLength };
