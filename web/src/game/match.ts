// 一场单打：发球、来回、判线、计分。纯逻辑，画面和声音只读它的状态和事件，测试可以不开画面跑几百场。
//
// 玩家（side 1）只管“什么时候挥、想打什么、往哪边”。跑位、侧身、起跳、救球都是身体自己来

import { COST, type Body, type Side, type Spot, base, move, newBody, pace, rest, timeTo, tire, toLocal, toWorld } from './body.ts';
import { canLeap } from './ratings.ts';
import { COURT, type Flight, type Vec, at, fly, inside, kmh, speed, vec } from './physics.ts';
import type { Rival, Skill } from './rivals.ts';
import type { Bed } from './strings.ts';
import { ROSTER, humanSkill } from './roster.ts';
import { type Contact, type Grip, type Intent, POSE, REACH_TOP, type Shot, type Stroke, airborne, hit, linger, plan, ready, serve, settled, sideArm, springOf, strokeFor, toss, trouble } from './strokes.ts';

/** 挥拍时机：比最佳时刻早 / 晚多少秒 */
export const WINDOW = { clean: 0.065, good: 0.142, early: 0.5, late: 0.295 };
/**
 * hard（0–1）= 这一拍有多难接：越难，能差的越少。
 * heavy（0–1）= 接杀有多重：杀过来的球不能提前乱划，早了晚了都碰不到。对方杀得越好越窄，自己反应越快、押对了边越宽
 */
export const windowOf = (hard: number, heavy = 0, bed?: Bed) => {
  const mix = (a: number, b: number) => a * (b / a) ** heavy;
  // 高磅的甜区小：点得差一点就不算打准；够不够得着和线没关系。重杀本来就只有一瞬间，再缩就没法接了
  const wide = bed ? 1 + (bed.wide - 1) * (1 - 0.8 * heavy) : 1;
  return { clean: mix(0.065 - 0.021 * hard, 0.018) * wide, good: mix(0.142 - 0.053 * hard, 0.03) * wide, early: mix(0.5 - 0.236 * hard, 0.045), late: mix(0.295 - 0.195 * hard, 0.04) };
};
/** 从对方出手到自己起动，秒。会接杀的人看对方架拍就准备好了；杀过来的球只有零点三四秒，谁都得提前半拍 */
export const reactTo = (s: Pick<Skill, 'reaction' | 'defence'>, smash: boolean) => s.reaction * (smash ? 0.84 - 0.3 * s.defence : 1);
/** 手指划出去到拍子碰到球的那一点时间 */
const SWING = 0.05;
/** 最后一搏也得先从地上起来：该趴多久，最多省掉一半 */
const RISE = 0.5;
/** 启动步：还没看出球往哪去，身上的速度每秒收掉多少 */
const HOP = 4;
/** 发球：从动拍到碰到球 */
const SERVE_SWING = 0.22;
export const TARGET = 11;
/** 领先两分才算赢，最多打到这么多（21 分制封顶 30） */
const capOf = (target: number) => (target >= 21 ? 30 : target >= 11 ? 15 : target + 2);

export type Clean = 'clean' | 'good' | 'rough';

export interface LoggedShot {
  side: Side;
  stroke: Stroke;
  intent: Intent;
  aim: number;
  from: Vec;
  /** 被接到的地方，或者落地的地方 */
  to: Vec;
  kmh: number;
  quality: number;
  stretch: number;
  /** 打这一拍前，接球的人刚往哪边转过髋、腿还剩多少 */
  legs: number;
  /** 出手的人自己还剩多少体力 */
  own: number;
  spin: number;
  height: number;
  /** 接这拍时，跑了多远 */
  ran: number;
  /** 封网截下来的 */
  cut: boolean;
  /** 接球的人跑反了 */
  fooled: boolean;
}

/** 这一分为什么这样结束：一句话教一点真羽毛球 */
export type Reason =
  | 'ace' | 'wrong-foot' | 'long-run' | 'tired' | 'smash' | 'jump-smash' | 'kill' | 'drop' | 'body' | 'winner'
  | 'into-net' | 'out' | 'spent' | 'landing' | 'whiff' | 'short-clear' | 'stretched' | 'cut' | 'fooled';

export type GameEvent =
  | { type: 'hit'; side: Side; shot: Shot; grip: Grip; p: Vec; kmh: number; clean: Clean; quality: number; stretch: number; dive: boolean; off: number | null; cut: boolean; held: boolean; /** 杀球时人没站到球后面 */ late: boolean; /** 这一拍本来有多难接 */ hard: number }
  | { type: 'swing'; side: Side; miss: boolean; why?: 'early' | 'late' }
  /** 自己选的站位押对了没有 */
  | { type: 'bet'; right: boolean }
  /** 擦网。side = 谁打的；cord = 搓出来的滚网，不是碰巧 */
  | { type: 'tape'; side: Side; p: Vec; over: boolean; cord: boolean }
  | { type: 'netted'; p: Vec }
  /** side：谁打的 */
  | { type: 'bounce'; side: Side; p: Vec; in: boolean; near: number; speed: number }
  | { type: 'point'; to: Side; reason: Reason; shots: LoggedShot[] }
  | { type: 'serve'; side: Side }
  | { type: 'over'; winner: Side };

/** 联机时发给对方的话。坐标都是发的人自己的场地坐标，收到的人转 180 度 */
export type Wire =
  | { k: 'serve' }
  /** 打算在球飞到第几秒时接；null = 够不到 */
  | { k: 'plan'; at: number | null; leap?: boolean }
  /** 挥拍了：t 秒以后、球飞到第 at 秒时碰到 */
  | { k: 'swing'; t: number; at: number }
  | { k: 'hit'; p: Vec; v: Vec; stroke: Stroke; intent: Intent; target: Spot; quality: number; stretch: number; dive: boolean; held: boolean; off: number | null; shown?: Swing['shown']; at: Spot; seed: number; cord?: boolean;
      /** 刚挥、还没碰到：t 秒以后、球飞到第 at 秒时碰到 */
      ahead?: { t: number; at: number } }
  | { k: 'point'; mine: boolean; reason: Reason; score: [number, number] }
  | { k: 'wish'; spot: Spot };

/** 联机时球飞过去：开头这一段照原速；多留几秒给对方按晚了 */
const KEEP = 0.15;
const LATE = 0;

export type Phase = 'ready' | 'rally' | 'dead' | 'over';

interface Swing {
  /** 真正碰到球的时刻（从对方出手算） */
  t: number;
  intent: Intent;
  aim: number;
  quality: number;
  held: boolean;
  off: number;
  /** 具体想打到哪（对方的坐标） */
  target?: Spot;
  /** 高远、挑球打多平 */
  flat?: number;
  /** 出手前晃的那一下：先做出来的方向 */
  shown?: { intent: Intent; aim: number };
  /** 联机：挥的那一刻就算好这一拍，先告诉对方，把网络的时间抢回来 */
  ready?: { shot: Shot; contact: Contact; seed: number };
}

export interface Fighter {
  side: Side;
  body: Body;
  skill: Skill;
  contact: Contact | null;
  /** 得扑出去才够得到 */
  dive: boolean;
  swing: Swing | null;
  /** 出手后收不回来的时间 */
  stuck: number;
  /** 从对方出手算起，什么时候能起动 */
  react: number;
  last: Intent | 'none';
  /** 上一拍的球落在自己的哪一边，用来回位 */
  shuttle: number;
  /** 离地高度，起跳用 */
  air: number;
  up: number;
  /** 正在瞄的球（给动画：架拍、引拍） */
  hold: boolean;
  /** 发球、接发球站的地方 */
  home: Spot;
  /** 自己定的等球位置；null = 按常理站 */
  wish: Spot | null;
  /** 被骗了：先往这儿动，到 until 才发现 */
  decoy: { spot: Spot; until: number } | null;
  /** 上一拍网前球搓得贴不贴 */
  tight: boolean;
  /** 这一拍有多难接，0–1：时机圈收多快、能差多少都看它 */
  hard: number;
  /** 这一拍决定跳起来打：能跳多高（米）。0 = 脚不离地 */
  leap: number;
  /** 上一拍是跳起来打的：落地慢，网前的球就上不去 */
  landing: boolean;
  /** 接杀有多重，0–1：看 windowOf */
  heavy: number;
  /** 拼一把：这一趟脚下比平时快多少倍 */
  burst: number;
  /** 这一拍停顿过了 */
  held: boolean;
  /** 被停顿骗过几次：骗多了就不灵了 */
  wary: number;
  /** 选的站位押对（1）、押反（−1）、没押（0） */
  bet: -1 | 0 | 1;
  /** 跑反了 */
  fooled: boolean;
  /** 电脑接杀：这一拍接得到还是接不到 */
  fate: 'save' | 'lost' | null;
  /** 封网时能多跳多少去截 */
  cut: number;
}

const fighter = (side: Side, hand: 1 | -1, skill: Skill): Fighter => ({
  side, body: { ...newBody(side, hand, skill.agility, skill.stamina), backhand: skill.backhand }, skill, contact: null, dive: false, swing: null, stuck: 0, react: 0.17, last: 'none', shuttle: 0, air: 0, up: 0, hold: false, home: { r: 0, d: 3.4 }, wish: null, decoy: null, tight: false,
  leap: 0, landing: false, hard: 0, heavy: 0, burst: 1, held: false, wary: 0, bet: 0, fooled: false, fate: null, cut: 0,
});

/** 没选球员时，玩家就是名单上的第一位 */
export const HUMAN: Skill = humanSkill(ROSTER[0].ratings);

/** 大跨步比平常的弓步多够到多远（米）。比这还远的才要鱼跃 */
const STRIDE = 0.75;
const clampN = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** 身上的速度收掉一截，顺着滑一步 */
const slide = (b: Body, k: number, dt: number) => {
  b.vr *= k;
  b.vd *= k;
  b.r += b.vr * dt;
  b.d += b.vd * dt;
};

/** 杀过来的这一拍 */
export interface Threat {
  /** 从离网几米的地方杀的 */
  from: number;
  jump: boolean;
  /** 跳杀的本事，0–1。不写就按顶尖算 */
  spring?: number;
  /** 0–1，0.9 以上就是完美杀球 */
  quality: number;
  /** 出手速度，米/秒 */
  speed: number;
  /** 球从接球的人身边多远过去，米 */
  wide: number;
  defence: number;
  /** 接球的人离该站的地方多远，米 */
  away: number;
  legs: number;
  fooled: boolean;
  /** 网前扑球、封网截杀 */
  close?: boolean;
  /** 杀的人站到球后面没有，1 = 站好了。没到位的杀球没有威胁 */
  ready?: number;
}

/**
 * 杀死的把握。中场七成、中后场三四成、底线要跳起来杀才有四成；
 * 时机打得完美、打在边上，把握大；打在身上、离得近，对方就接得到
 */
export function killChance(o: Threat): number {
  const at: [number, number][] = [[2.6, 0.82], [3.6, 0.62], [4.3, 0.52], [4.8, 0.26], [5.4, 0.16], [7, 0.12]];
  let k = 0;
  while (k < at.length - 2 && o.from > at[k + 1][0]) k++;
  const [a, b] = [at[k], at[k + 1]];
  let p = a[1] + (b[1] - a[1]) * clampN((o.from - a[0]) / (b[0] - a[0]), 0, 1);
  if (o.close) p = 0.86;
  else {
    // 跳不高的人，跳了和没跳一样
    const flat = -0.22 * clampN((o.from - 4.9) / 0.7, 0, 1);
    p += flat + (o.jump ? (0.05 + 0.08 * clampN((o.from - 4.6) / 0.8, 0, 1) - flat) * (o.spring ?? 1) : 0);
  }
  p += o.quality > 0.9 ? 0.14 : o.quality > 0.6 ? 0 : -0.22;
  p += o.wide < 0.45 ? -0.26 : o.wide < 0.9 ? -0.08 : o.wide < 1.6 ? 0.03 : 0.08;
  // 杀得多快、接的人反应多快，差别很大：球馆里的杀球顶尖球员随手就挡回去，反过来就看不清
  p += clampN((o.speed - 97) / 29, o.close ? 0 : -1, 1) * 0.14;
  if (!o.close) p -= 0.24 * (1 - (o.ready ?? 1));
  p += (0.6 - o.defence) * 0.34 + 0.16 * clampN((o.away - 0.7) / 1.5, 0, 1) + 0.12 * (1 - o.legs) + (o.fooled ? 0.16 : 0);
  return clampN(p, 0.03, 0.96);
}

export interface Options {
  random?: () => number;
  /** 两边都由电脑打（没开始玩时的背景） */
  demo?: Rival;
  target?: number;
  human?: Partial<Skill>;
  hand?: 1 | -1;
  /** 对面是真人：每个人只算自己这边，结果发给对方。first = 我先发球 */
  online?: { first: boolean };
}

/** 新手关里教练打的一拍 */
export interface Feed {
  intent: Intent;
  aim: number;
  /** 想落到哪（接球的人的坐标）；不写就照平常的打 */
  target?: Spot;
  /** 发球：−1 近、0 平常、1 深 */
  deep?: number;
}
/** 多球：教练手里的下一个球 */
export interface Toss {
  /** deep 往后场挑，soft 放网前，attack 杀过来 */
  intent: Intent;
  target: Spot;
  /** 挑多平：0 又高又慢，1 又平又快 */
  flat?: number;
  /** 杀多快，米/秒 */
  speed?: number;
  /** 对面打完以后隔几秒出手 */
  gap: number;
}
/** 飞着没人管的、落在地上的球：多球的时候一地都是 */
export interface Loose {
  p: Vec;
  v: Vec;
  /** 还在飞；null = 落地了 */
  flight: Flight | null;
  from: number;
  side: Side;
  /** 打在网上掉下来的 */
  netted: boolean;
}
/** 教练：不算分，球照单子喂到你手里（新手关 course.ts，训练 drills.ts） */
export interface Coach {
  /** 这一球谁发 */
  readonly serves: Side;
  /** at：教练要在哪碰球；发球是 null。不给 = 这个球不接 */
  feed(at: Vec | null): Feed | null;
  /** 有这个 = 多球：站在 stand 一个接一个地喂，不等上一个落地。给 null = 喂完了 */
  toss?(): Toss | null;
  readonly stand?: Spot;
  /** 两球之间缓多少力气；不写 = 歇够 */
  readonly rest?: number;
  /** 照常计分。练习不计 */
  readonly counts?: boolean;
}

export class Match {
  phase: Phase = 'ready';
  clock = 0;
  score: Record<Side, number> = { 1: 0, [-1]: 0 } as Record<Side, number>;
  server: Side = 1;
  me: Fighter;
  foe: Fighter;
  flight: Flight | null = null;
  /** 这一拍什么时候出手的 */
  hitAt = 0;
  hitter: Side = 1;
  shots: LoggedShot[] = [];
  events: GameEvent[] = [];
  /** 球现在的位置和速度 */
  shuttle: { p: Vec; v: Vec } = { p: vec(), v: vec() };
  /** 发球前 / 一分之后等多久 */
  wait = 0;
  rival: Rival;
  demo: Rival | null;
  target: number;
  /** 连着打正了几拍 */
  streak = 0;
  /** 你最近爱往哪打（对手的记性） */
  habit = { deep: 0, soft: 0, right: 0 };
  private random: () => number;
  private taped = false;
  private thinking: Thinking | null = null;
  private runFrom: Record<Side, Spot> = { 1: { r: 0, d: 3.4 }, [-1]: { r: 0, d: 3.4 } } as Record<Side, Spot>;
  private lastPress = -9;
  /** 上一次划得太早是什么时候：拍子挥空了要收回来才能再挥 */
  private wasted = -9;
  private settled = false;
  /** 这一拍是搓出来的滚网 */
  private cord = false;
  /** 球刚滚过网，还在翻跟头 */
  tumbling = false;
  /** 对面是真人 */
  readonly online: boolean;
  /** 新手关：对面是教练 */
  coach: Coach | null = null;
  /** 多球：上一个还没落地的，和落了一地的 */
  loose: Loose[] = [];
  /** 多球：手上这个球已经落地了，等教练喂下一个 */
  private down = false;
  private loaded: Toss | null = null;
  /** 还没发出去的话 */
  wires: Wire[] = [];
  /** 一来一回的网络时间，秒：藏在自己的球飞过去的那段里 */
  lag = 0.08;
  /** 擦网、翻网的运气两边得一样：打球的人定种子 */
  private luck = 1;

  constructor(rival: Rival, options: Options = {}) {
    // 连输以后对手会放松一点（ease），那是一份新的能力值，口味要跟着带过去
    learn(options.demo ? [rival, options.demo] : [rival]);
    this.rival = rival;
    this.demo = options.demo ?? null;
    this.random = options.random ?? Math.random;
    this.target = options.target ?? TARGET;
    this.me = fighter(1, this.demo?.hand ?? options.hand ?? 1, this.demo?.skill ?? { ...HUMAN, ...options.human });
    this.foe = fighter(-1, rival.hand, rival.skill);
    this.online = !!options.online;
    if (options.online && !options.online.first) this.server = -1;
    this.setUp();
  }

  /** 换成训练：教练先站好，从他开始 */
  train(coach: Coach) {
    this.coach = coach;
    this.server = -1;
    this.setUp();
  }
  get multi() {
    return !!this.coach?.toss;
  }

  who(side: Side) {
    return side === 1 ? this.me : this.foe;
  }

  private auto(side: Side) {
    return (side === -1 && !this.online) || !!this.demo;
  }

  /** 从对方出手算起过了多久 */
  get since() {
    return this.clock - this.hitAt;
  }

  /** 轮到你打的这一拍，离最佳时刻还有几秒（负的 = 已经过了）；不该你打就是 null */
  get due(): number | null {
    if (this.phase !== 'rally' || this.hitter === 1 || !this.me.contact || this.me.swing) return null;
    return this.me.contact.t - this.since;
  }

  // ———— 发球

  /** 这一分该站哪：发球方得分是双数站右半场，接发球的人在斜对角的发球区里 */
  spot(side: Side): Spot {
    if (this.multi) return side === 1 ? { r: 0, d: 3.6 } : { ...this.coach!.stand! };
    const right = this.score[this.server] % 2 === 0 ? 1 : -1;
    return side === this.server ? { r: right * 0.95, d: 2.9 } : { r: right * 1.2, d: 3.6 };
  }

  private setUp() {
    this.phase = 'ready';
    this.flight = null;
    this.shots = [];
    this.taped = false;
    this.settled = false;
    this.cord = this.tumbling = false;
    for (const f of [this.me, this.foe]) {
      f.contact = null;
      f.swing = null;
      f.dive = false;
      f.stuck = 0;
      f.last = 'none';
      f.hold = false;
      f.shuttle = 0;
      f.wish = null;
      f.decoy = null;
      f.tight = false;
      f.hard = f.heavy = f.cut = f.bet = f.leap = 0;
      f.landing = false;
      f.burst = 1;
      f.held = f.fooled = false;
      f.fate = null;
      f.wary *= 0.6;
      f.body.agility = f.skill.agility;
      f.home = this.spot(f.side);
      // 分与分之间像转播一样切镜头：直接在发球位置站好
      Object.assign(f.body, f.home, { vr: 0, vd: 0, yaw: 0 });
    }
    this.hitter = this.server;
    this.serving = null;
    this.wait = this.auto(this.server) ? 1.1 : 0.35;
    this.verdict = null;
    this.shuttle = { p: this.serveFrom(), v: vec() };
    this.events.push({ type: 'serve', side: this.server });
  }

  /** 正在发球：拍子已经动了，at 那一刻碰到球 */
  serving: { high: boolean; aim: number; quality: number; at: number; deep?: number } | null = null;

  private serveFrom(): Vec {
    const b = this.who(this.server).body;
    return toWorld(this.server, { r: b.r - b.hand * 0.06, d: b.d - 0.56 }, 1.04);
  }

  private launch(high: boolean, aim: number, quality: number, deep = 0) {
    const f = this.who(this.server);
    const p = this.serveFrom();
    const shot = serve(f.body, p, high, aim, f.skill.spread * (1.7 - quality), this.random, deep);
    this.fire(f, shot, p, quality, 0, false, false, null);
  }

  // ———— 玩家的输入

  /** 手指按下 / 抬起：早早架好拍子、等一下再打，对手会被骗住 */
  hold(on: boolean) {
    this.me.hold = on;
    this.shown = null;
    if (on) this.faked = null;
  }

  /** 正在瞄哪：对手看得见你拍子朝哪边。最后一刻改主意，就是假动作 */
  private shown: { intent: Intent; aim: number; at: number } | null = null;
  show(intent: Intent, aim: number) {
    const s = this.shown;
    // 记的是“晃”的那个方向：停住超过 0.18 秒才算做出来给人看了
    if (!s || s.intent !== intent || Math.abs(s.aim - aim) > 0.5) {
      if (s && this.clock - s.at > 0.18) this.faked = { intent: s.intent, aim: s.aim, at: this.clock };
      this.shown = { intent, aim, at: this.clock };
    }
  }
  private faked: { intent: Intent; aim: number; at: number } | null = null;

  /** 自己定回位点（自己的坐标）；null = 交回给身体按常理站 */
  place(spot: Spot | null) {
    this.me.wish = spot && { r: clampN(spot.r, -2, 2), d: clampN(spot.d, 1.5, 5.6) };
    if (this.online && this.me.wish && this.clock - this.wishAt > 0.15) {
      this.wishAt = this.clock;
      this.wires.push({ k: 'wish', spot: { ...this.me.wish } });
    }
  }

  /** 教学把球停在面前等你：什么时候按都算正好。不然重杀的窗口比停住的那一刻还窄，怎么按都是“太早”，时间又不走，就卡死了 */
  patient = false;

  /** 挥拍。ago：手指其实是多久以前动的（轻点要等抬手才认得出来，补回这段）。返回有没有用上 */
  press(intent: Intent, aim: number, held = false, ago = 0, target?: Spot, flat?: number, deep = 0): boolean {
    if (this.demo) return false;
    if (this.phase === 'ready') {
      if (this.server !== 1 || this.wait > 0.3 || this.serving) return false;
      this.serving = { high: intent !== 'soft', aim, deep, quality: 0.95, at: this.clock + Math.max(0, this.wait) + SERVE_SWING };
      if (this.online) this.wires.push({ k: 'serve' });
      return true;
    }
    const f = this.me;
    if (this.phase !== 'rally' || this.hitter === 1 || f.swing || (!this.patient && this.clock - this.wasted < 0.24)) return false;
    const c = f.contact;
    const again = this.clock - this.lastPress < 0.4;
    if (!c) {
      if (!again && this.since > 0.3) this.events.push({ type: 'swing', side: 1, miss: true });
      this.lastPress = this.clock;
      return false;
    }
    const off = this.patient ? 0 : this.since - ago - c.t + SWING * 0.4;
    const w = windowOf(f.hard, f.heavy);
    // 拍子够得着的就身前那一小截：球越快，早晚能差的时间越短。不然杀球晚三十毫秒，就成了在身后两米碰到球
    const slip = 0.3 / Math.max(1, c.incoming);
    if (off < -w.early || off > w.late) {
      // 太早、太晚都说一声
      if (!again && off > -0.7) this.events.push({ type: 'swing', side: 1, miss: off > 0, why: off < 0 ? 'early' : 'late' });
      if (off > 0) this.lastPress = this.clock;
      else if (f.heavy > 0.2 && off > -0.5) this.wasted = this.clock;
      return false;
    }
    f.swing = { intent, aim, off, held: f.held || (held && c.spare > 0.05), quality: timing(off, f.hard, f.heavy, f.skill.bed) * (f.dive ? 0.62 : 1), t: Math.max(this.since + 0.02, clampN(this.since + SWING, c.t - Math.min(0.05, slip), c.t + Math.min(w.late, slip))), target, flat, shown: this.faked && this.clock - this.faked.at < 0.3 ? this.faked : f.held && Math.abs(this.tell - aim) > 0.5 ? { intent, aim: this.tell } : undefined };
    this.faked = null;
    this.events.push({ type: 'swing', side: 1, miss: false });
    // 球已经下网了，这一下只是挥给自己看的
    if (this.online && !this.settled) this.ahead(f, f.swing);
    return true;
  }

  /** 现在起跳还来得及吗：来的是高球、人到得了、腿上有劲 */
  get canJump(): boolean {
    const f = this.me;
    const c = f.contact;
    if (this.demo || this.phase !== 'rally' || this.hitter !== -1 || !c || f.swing || f.leap || f.held || f.dive || f.burst > 1 || c.cut || f.body.legs <= 0.3) return false;
    if (!canLeap(f.skill) || c.t - this.since < 0.36 || c.p.y < 2.05) return false;
    if (this.high.at !== this.hitAt) this.high = { at: this.hitAt, yes: !!this.aloft(f) };
    return this.high.yes;
  }
  private high = { at: -1, yes: false };

  /** 决定跳起来打：击球点更高、更早。落地要时间，跳得好的人落地也快 */
  jump(): boolean {
    const f = this.me;
    const c = this.canJump ? this.aloft(f) : null;
    if (!c) return false;
    f.leap = Math.max(0.12, f.skill.jump);
    f.contact = c;
    if (this.online) this.wires.push({ k: 'plan', at: c.t, leap: true });
    return true;
  }

  /** 跳起来在哪打得到；够不着、来不及就是 null */
  private aloft(f: Fighter): Contact | null {
    if (!this.flight) return null;
    const wait = Math.max(0, f.react - this.since, f.stuck);
    for (const eager of [f.skill.eager, 1, 1.6]) {
      const c = plan(f.body, this.flight, this.since, wait, eager, Math.max(0.12, f.skill.jump));
      if (c && airborne(c.p.y) && toLocal(f.side, c.p).d > 2.3 && c.t - this.since > 0.3) return { ...c, leap: true };
    }
    return null;
  }

  /** 停顿：架住拍子，晚一点再打。对手会被钉在原地；停的时候换个方向，他就往反的那边跑。没有余地就停不了 */
  pause(aim = 0): boolean {
    const f = this.me;
    const c = f.contact;
    if (!this.canPause || !c) return false;
    const late = linger(f.body, this.flight!, this.since, c);
    if (!late) return false;
    f.contact = late;
    f.held = f.hold = true;
    this.shown = this.faked = null;
    this.tell = aim;
    if (this.online) this.wires.push({ k: 'plan', at: late.t });
    return true;
  }
  /** 停顿的那一刻，拍子朝着哪边 */
  private tell = 0;
  get canPause() {
    const f = this.me;
    const c = f.contact;
    return this.phase === 'rally' && this.hitter === -1 && !!c && !f.swing && !f.held && !f.leap && !f.dive && !c.cut && c.spare > 0.03 && c.t - this.since > 0.03;
  }

  /** 真的停得住：架着拍子等一下，球还在够得到的地方 */
  get lingers() {
    return this.canPause && !!linger(this.me.body, this.flight!, this.since, this.me.contact!);
  }

  /** 现在三种打法各会打出什么球；不该你打就是 null */
  get choices(): Record<Intent, Stroke> | null {
    if (this.demo) return null;
    if (this.phase === 'ready') return this.server === 1 && !this.serving && this.wait <= 0.3 ? { deep: 'serve-high', attack: 'serve-high', soft: 'serve-low' } : null;
    const f = this.me;
    const c = f.contact;
    if (this.phase !== 'rally' || this.hitter === 1 || !c || f.swing) return null;
    const { d } = toLocal(1, c.p);
    return { deep: strokeFor('deep', c.p.y, d), attack: strokeFor('attack', c.p.y, d, c.leap || c.cut), soft: strokeFor('soft', c.p.y, d) };
  }

  /** 连着打正的火候，0–3：杀球重一点点 */
  get hot() {
    return Math.min(3, Math.floor(this.streak / 3));
  }

  // ———— 时间往前走

  private wishAt = -9;
  /** 对方说这一分结束了（等球在这边也落地再算） */
  private verdict: Extract<Wire, { k: 'point' }> | null = null;

  /** 对方那边发来的 */
  receive(w: Wire) {
    const f = this.foe;
    if (w.k === 'wish') f.wish = w.spot;
    else if (w.k === 'swing') {
      if (this.phase !== 'rally' || this.hitter !== 1) return;
      this.meet = { at: w.at, left: Math.max(0.01, w.t) };
      if (f.contact) f.swing = { intent: 'soft', aim: 0, quality: 1, held: false, off: 0, t: w.at };
    } else if (w.k === 'plan') {
      if (this.phase === 'rally' && this.hitter === 1) {
        // 够不着了：一直飞到落地
        this.expect = w.at ?? this.flight!.end;
        const c = w.leap ? this.aloft(f) : null;
        if (c) {
          f.leap = Math.max(0.12, f.skill.jump);
          f.contact = c;
        }
      }
    } else if (w.k === 'serve') {
      // 对方已经看完上一分了
      if (this.phase === 'dead' && !this.done) this.next();
      if (this.phase === 'ready' && this.server === -1) this.serving = { high: false, aim: 0, quality: 1, at: this.clock + SERVE_SWING };
    } else if (w.k === 'hit') {
      if (this.phase === 'dead' && !this.done) this.next();
      if (this.phase === 'over' || (this.phase === 'rally' && (this.hitter === -1 || this.settled))) return;
      if (!w.ahead || this.phase !== 'rally') return this.struck(w);
      // 他刚挥，拍子还没碰到球：把球带到那一点，正好在那一刻打出来。网络慢的把赶路的时间扣掉，但不让球突然窜一下
      this.meet = { at: w.ahead.at, left: Math.max(0.03, w.ahead.t - this.lag / 2, (w.ahead.at - this.since) / 1.3) };
      this.coming = w;
      if (f.contact) f.swing = { intent: w.intent, aim: 0, quality: 1, held: false, off: 0, t: w.ahead.at };
    } else {
      this.verdict = w;
      // 球在这边还没落地：看着它落完再算
      if (this.phase !== 'rally') this.settle();
    }
  }

  private gave = false;
  private coming: Extract<Wire, { k: 'hit' }> | null = null;
  /** 对方这一拍打出来了 */
  private struck(w: Extract<Wire, { k: 'hit' }>) {
    const f = this.foe;
    const turn = (p: Vec) => vec(-p.x, p.y, -p.z);
    const [p, v] = [turn(w.p), turn(w.v)];
    Object.assign(f.body, w.at);
    this.serving = null;
    this.luck = w.seed;
    this.fire(f, { stroke: w.stroke, intent: w.intent, target: w.target, v, flight: fly(p, v), cord: w.cord }, p, w.quality, w.stretch, w.dive, w.held, w.off, w.shown);
  }

  /** 对方说球飞到第几秒时接；已经挥拍的话，还有几秒碰到 */
  private expect: number | null = null;
  private meet: { at: number; left: number } | null = null;

  /** 照对方说的记分 */
  private settle() {
    const w = this.verdict;
    if (!w || this.phase === 'dead' || this.phase === 'over') return;
    this.verdict = null;
    this.point(w.mine ? -1 : 1, false, w.reason);
    this.score[1] = w.score[1];
    this.score[-1] = w.score[0];
  }

  /**
   * 球往真人对手那边飞：把网络来回的时间补上，再留一点他按晚了的余地。出手那一下照原来的速度（杀球还是那么快），
   * 之后越飞越慢，像球自己被空气拖住；到了该打的时候还没消息也不急刹，接着慢下去
   */
  private glide(real: number) {
    const f = this.flight;
    if (!this.online || this.phase !== 'rally' || this.hitter !== 1 || !f || this.settled) return (this.pace = 1);
    if (this.verdict) return (this.pace = Math.min(1.15, this.pace + real * 8));
    // 对方已经挥了：两边的球在同一刻飞到同一点
    if (this.meet) return (this.pace = this.meet.left > 0.004 ? clampN((this.meet.at - this.since) / this.meet.left, 0.05, 2.5) : 0.05);
    const t = Math.max(0.2, this.expect ?? this.foe.contact?.t ?? f.end);
    const x = clampN((this.since / t - KEEP) / (1 - KEEP), 0, 1);
    if (x >= 1) return (this.pace = Math.max(0.1, this.pace * Math.exp(-real * 7)));
    // 还差多少秒没补：已经慢下来的算在里面
    const owed = Math.max(0, this.lag + LATE - this.spent);
    const drag = Math.min(6, (2 * owed) / (t * (1 - KEEP) * (1 - x * x)));
    const want = 1 / (1 + drag * x);
    return (this.pace += (want - this.pace) * Math.min(1, real * 30));
  }
  private pace = 1;
  /** 这一拍飞过去，已经比原速多花了几秒 */
  private spent = 0;

  /** 联机断过线：照这个比分、这个人发球，从头开始这一分 */
  restore(mine: number, theirs: number, server: Side) {
    this.score = { 1: mine, [-1]: theirs } as Record<Side, number>;
    this.server = server;
    this.verdict = this.coming = this.meet = this.expect = null;
    this.serving = null;
    this.wires = [];
    this.pace = 1;
    this.spent = 0;
    this.gave = false;
    for (const f of [this.me, this.foe]) {
      f.leap = f.air = 0;
      f.hold = f.held = false;
    }
    this.setUp();
    // 断线之前这一局已经打完了
    if (this.done) {
      this.phase = 'dead';
      this.wait = 0.4;
    } else this.wait = Math.max(this.wait, 1.6);
  }

  /** 打到网上、落地弹起来的运气 */
  private roll() {
    if (!this.online) return this.random();
    this.luck = (Math.imul(this.luck, 48271) >>> 0) % 2147483647 || 1;
    return this.luck / 2147483647;
  }

  step(real: number) {
    const dt = real * this.glide(real);
    this.spent += real - dt;
    this.clock += dt;
    if (this.meet) this.meet.left -= real;
    if (this.coming && (!this.meet || this.meet.left <= 0)) return this.struck(this.coming);
    if (this.phase === 'over') {
      this.drift(dt);
      return;
    }
    if (this.phase === 'ready') {
      const there = this.walk(dt);
      this.wait = there ? this.wait - dt : Math.max(this.wait, 0.2);
      this.shuttle.p = this.serveFrom();
      if (this.multi) {
        if (this.wait > 0) return;
        this.phase = 'rally';
        this.flight = fly(this.shuttle.p, vec());
        this.hitter = 1;
        this.hitAt = this.clock;
        this.down = this.taped = true;
        this.load(0.5);
        return;
      }
      if (this.online && this.server === -1) {
        // 等对方的球发过来
        if (this.serving && this.clock > this.serving.at + 1.5) this.serving = null;
        return;
      }
      if (this.wait <= 0 && this.auto(this.server) && !this.serving) {
        const f = this.who(this.server);
        const ask = this.coach?.feed(null);
        // 练完了，不发了
        if (this.coach && !ask) return;
        const high = this.random() < (f.skill.sense > 0.5 ? 0.3 : 0.72);
        this.serving = ask ? { high: ask.intent !== 'soft', aim: ask.aim, deep: ask.deep, quality: 1, at: this.clock + SERVE_SWING } : { high, aim: this.random() * 2 - 1, quality: clampN(f.skill.touch + 0.1, 0, 1), at: this.clock + SERVE_SWING };
      }
      if (this.serving && this.clock >= this.serving.at) {
        const { high, aim, quality, deep } = this.serving;
        this.serving = null;
        this.launch(high, aim, quality, deep);
      }
      return;
    }
    if (this.phase === 'dead') {
      this.wait -= dt;
      this.drift(dt);
      if (this.wait <= 0) this.next();
      return;
    }
    const f = this.flight!;
    const t = this.since;
    if (this.multi) {
      this.tumble(dt);
      const { foe } = this;
      if (this.hitter === 1 && foe.swing && t >= foe.swing.t) return this.feedOne();
      if (this.down) {
        roll(this.shuttle, dt);
        this.run(dt);
        return;
      }
    }

    // 过网那一下：下网、擦网
    if (!this.taped && f.crossing !== null && t >= f.crossing && f.clearance !== null && (this.cord || f.clearance < 0.012)) {
      this.taped = true;
      const p = at(f, f.crossing).p;
      if (this.cord || f.clearance > -0.03) {
        const over = this.roll() < 0.5 + f.clearance * 12 || this.cord;
        this.events.push({ type: 'tape', side: this.hitter, p, over, cord: this.cord });
        this.deflect(p, over);
        if (!over) {
          this.settled = true;
        }
      } else {
        this.events.push({ type: 'netted', p });
        this.deflect(p, false);
        this.settled = true;
      }
      return;
    }

    const receiver = this.who(-this.hitter as Side);
    // 已经挥了：再低也在落地前碰到，不让“我明明挥了”落空
    const struck = !this.settled && !!receiver.swing && !(this.multi && this.hitter === 1) && !(this.online && receiver.side === -1) && (t >= receiver.swing.t || t >= f.end - 0.012);
    if (struck && t >= f.end) return this.strike(receiver);
    if (t >= f.end) {
      // 有没有接到、界内界外，都由接球的人那边说了算
      if (this.online && this.hitter === 1) {
        if (this.verdict) this.land();
        else this.run(dt);
        return;
      }
      if (this.multi) this.drop();
      else this.land();
      return;
    }
    const s = at(f, t);
    this.shuttle = { p: s.p, v: s.v };
    // 过了能打的时候还没挥：早点告诉对方这一拍没了，他那边的球不用再等
    if (this.online && this.hitter === -1 && !this.gave && this.me.contact && !this.me.swing && t > this.me.contact.t + windowOf(this.me.hard, this.me.heavy).late + 0.02) {
      this.gave = true;
      this.wires.push({ k: 'plan', at: null });
    }

    if (!this.settled && !(this.multi && this.hitter === 1)) {
      if (this.auto(receiver.side)) this.think(receiver);
      if (receiver.swing && !(this.online && receiver.side === -1) && (t >= receiver.swing.t || t >= f.end - 0.012)) {
        this.strike(receiver);
        return;
      }
    }
    this.run(dt);
  }

  // ———— 多球

  /** 教练拿起下一个球，wait 秒以后打。等自己这一拍过了网再出手 */
  private load(wait?: number) {
    const { foe } = this;
    foe.contact = foe.swing = null;
    this.loaded = this.coach!.toss!();
    if (!this.loaded) return;
    const { intent, gap } = this.loaded;
    const grip: Grip = intent === 'attack' ? 'over' : 'fore';
    const stand = this.coach!.stand!;
    const p = toWorld(-1, { r: stand.r + foe.body.hand * POSE[grip].lr, d: stand.d - POSE[grip].ld }, intent === 'attack' ? 2.5 : 0.95);
    const t = Math.max(wait ?? gap, this.down ? 0 : (this.flight?.crossing ?? 0) + 0.06);
    foe.react = 0.1;
    foe.contact = { t, p, incoming: 0, grip, spot: { ...stand }, stretch: 0, spare: 0.3 };
    foe.swing = { intent, aim: 0, quality: 1, held: false, off: 0, t };
  }

  /** 教练出手：场上那个球随它去 */
  private feedOne() {
    const { foe } = this;
    const { p } = foe.contact!;
    if (this.flight) this.loose.push({ ...this.shuttle, flight: this.down ? null : this.flight, from: this.hitAt, side: this.hitter, netted: this.settled });
    if (this.loose.length > 14) this.loose.shift();
    this.down = this.settled = false;
    rest(this.me.body, this.coach!.rest ?? 1);
    this.fire(foe, toss(p, this.loaded!), p, 1, 0, false, false, null);
  }

  /** 手上这个球落地了。没接到的：教练接着喂 */
  private drop() {
    const f = this.flight!;
    this.touch(f, this.hitter, this.settled);
    this.bounce(f.land, f.samples[f.samples.length - 1].v);
    this.down = true;
    if (this.hitter === 1) return;
    this.hitter = 1;
    this.hitAt = this.clock;
    this.streak = 0;
    const { me } = this;
    me.contact = me.swing = null;
    me.dive = false;
    me.last = 'none';
    me.wish = null;
    // 这一球漏了：早就落地了，停顿也作废，别带到下一个球
    me.landing = me.held = false;
    this.taped = true;
    this.load();
  }

  private touch(f: Flight, side: Side, netted: boolean) {
    const p = f.land;
    const near = Math.min(Math.abs(COURT.halfSingles - Math.abs(p.x)), Math.abs(COURT.halfLength - Math.abs(p.z)));
    this.events.push({ type: 'bounce', side, p, in: !netted && inside(p, -side as Side), near, speed: speed(f.samples[f.samples.length - 1].v) });
  }

  /** 场上没人管的那些球 */
  private tumble(dt: number) {
    for (const b of this.loose) {
      const { flight } = b;
      if (!flight) roll(b, dt);
      else if (this.clock - b.from >= flight.end) {
        this.touch(flight, b.side, b.netted);
        Object.assign(b, landed(flight.land, flight.samples[flight.samples.length - 1].v), { flight: null });
      } else Object.assign(b, { p: at(flight, this.clock - b.from).p, v: at(flight, this.clock - b.from).v });
    }
  }

  /** 走到发球、接发球的位置。都站好了返回 true */
  private walk(dt: number) {
    let there = true;
    for (const f of [this.me, this.foe]) {
      const to = f.home;
      const far = Math.hypot(to.r - f.body.r, to.d - f.body.d);
      if (far > 0.12) there = false;
      const calm = { ...f.body, agility: 0.62, legs: 1 };
      move(calm, to, 0, dt, false);
      Object.assign(f.body, { r: calm.r, d: calm.d, vr: calm.vr, vd: calm.vd, yaw: calm.yaw });
    }
    return there;
  }

  /** 两个人的脚 */
  private run(dt: number) {
    const t = this.since;
    for (const f of [this.me, this.foe]) {
      this.leap(f, dt);
      if (f.stuck > 0) {
        f.stuck = this.idle(f, f.body, f.stuck, null, t, dt);
        continue;
      }
      const receiving = f.side !== this.hitter && this.phase === 'rally' && !this.settled;
      if (!receiving && this.phase === 'rally' && !this.settled) {
        // 对方要出手了：不管回没回到位，都得先停下来做启动步。对方停顿的时候，人就钉在这儿
        const other = this.who(-f.side as Side);
        const left = other.contact ? (other.swing?.t ?? other.contact.t) - t : 9;
        if (left < this.freeze(other)) {
          // 离该站的地方还远：启动步是边走边垫的一小步，不刹死。真人打完吊球、杀球也是跟着往前压
          const home = this.stance(f);
          slide(f.body, Math.exp(-dt * (!other.held && Math.hypot(home.r - f.body.r, home.d - f.body.d) > 1.2 ? 2.5 : 9)), dt);
          continue;
        }
      }
      if (receiving && t >= f.react && !(f.decoy && t < f.decoy.until)) {
        const target = f.contact?.spot ?? this.chase(f);
        const yaw = f.contact ? poseYaw(f.contact) : 0;
        move(f.body, target, yaw, dt);
      } else if (receiving) {
        this.idle(f, f.body, 0, f.decoy, t, dt);
      } else {
        move(f.body, this.stance(f), 0, dt);
      }
    }
  }

  /**
   * 起动之前的一步：没收住就顺着滑；被骗了先往错的那边走；还没看出球往哪去，就垫着启动步，不往别处跑。
   * 返回还要收多久
   */
  private idle(f: Fighter, b: Body, stuck: number, decoy: Fighter['decoy'], t: number, dt: number) {
    if (stuck > 0) {
      slide(b, Math.exp(-dt * 7), dt);
      return stuck - dt;
    }
    if (decoy && t < decoy.until) {
      if (t > f.skill.reaction * 0.6) move(b, decoy.spot, 0, dt);
    } else slide(b, Math.exp(-dt * HOP), dt);
    return stuck;
  }

  /**
   * 起动那一刻人在哪、多快：照 idle 把身子往后推 wait 秒。read 用它算够不够得着——
   * 不然算的时候人站在原地，走的时候人已经往别处去了，碰球那一刻身子根本不在球旁边
   */
  private poised(f: Fighter, from: Body, wait: number, stuck: number, decoy: Fighter['decoy'], t0: number): Body {
    const b = { ...from };
    const dt = 1 / 60;
    for (let i = 0; i * dt < wait - 1e-9; i++) stuck = this.idle(f, b, stuck, decoy, t0 + i * dt, dt);
    return b;
  }

  private leap(f: Fighter, dt: number) {
    const c = f.contact;
    // 起跳：击球点比站着够得到的还高
    if (f.air === 0 && c && c.p.y > REACH_TOP && f.side !== this.hitter) {
      const left = c.t - this.since;
      const need = Math.max(c.p.y - REACH_TOP + 0.04, f.leap * 0.8);
      const v = Math.sqrt(2 * 9.81 * need);
      if (left <= v / 9.81) f.up = v;
    }
    if (f.up || f.air) {
      f.air = Math.max(0, f.air + f.up * dt);
      f.up = f.air > 0 ? f.up - 9.81 * dt : 0;
    }
  }

  /** 对方出手前多久，这边的人就得停下来。对方停顿，要早早钉住 */
  private freeze(other: Fighter) {
    return other.held && !this.online ? 0.36 : 0.13;
  }

  /** 过这么久（秒），打完的这个人会回到哪：画面上的人照着跑，规则和画面才是同一个人 */
  bound(f: Fighter, left: number): Spot {
    const b: Body = { ...f.body };
    const go = Math.max(0, left - this.freeze(this.who(-f.side as Side)));
    const n = Math.min(60, Math.ceil(go * 30));
    for (let i = 0, stuck = f.stuck; i < n; i++, stuck -= go / n) {
      if (stuck > 0) {
        const k = Math.exp((-7 * go) / n);
        b.vr *= k;
        b.vd *= k;
        b.r += (b.vr * go) / n;
        b.d += (b.vd * go) / n;
      } else move(b, this.stance(f), 0, go / n, false);
    }
    return { r: b.r + b.vr * 0.08, d: b.d + b.vd * 0.08 };
  }

  /** 回位点。高手会往你常打的那边多靠一点 */
  private stance(f: Fighter): Spot {
    if (f.wish) return f.wish;
    const s = base(f.last, f.shuttle, f.tight);
    const reads = f.skill.reads;
    if (f.side === -1 && reads && !this.demo) {
      s.r = clampN(s.r - this.habit.right * 0.55 * reads, -0.8, 0.8);
      s.d += (this.habit.deep - this.habit.soft) * 0.5 * reads;
    }
    return s;
  }

  /** 够不到也往那边追 */
  private chase(f: Fighter): Spot {
    const land = toLocal(f.side, this.flight!.land);
    return { r: clampN(land.r, -3.2, 3.2), d: clampN(land.d + 0.5, 0.6, 7.4) };
  }

  /** 联机：这一拍现在就能算准（球不会再碰网），算好了马上告诉对方；算不准就先说一声要挥了 */
  private ahead(f: Fighter, sw: Swing) {
    const fl = this.flight!;
    const lead = { t: sw.t - this.since, at: sw.t };
    if (!this.taped && fl.crossing !== null && (this.cord || (fl.clearance ?? 1) < 0.012)) return void this.wires.push({ k: 'swing', ...lead });
    const when = Math.min(sw.t, fl.end - 0.012);
    sw.ready = { ...this.resolve(f, sw, when), seed: 1 + Math.floor(this.random() * 2147483000) };
    this.report(sw.ready.shot, sw.ready.contact.p, sw.quality, f.contact!.stretch, f.dive, sw.held, sw.off, sw.shown, f.contact!.spot, sw.ready.seed, lead);
  }
  private report(shot: Shot, p: Vec, quality: number, stretch: number, dive: boolean, held: boolean, off: number | null, shown: Swing['shown'], spot: Spot, seed: number, ahead?: { t: number; at: number }) {
    this.wires.push({ k: 'hit', p, v: shot.v, stroke: shot.stroke, intent: shot.intent, target: shot.target, quality, stretch, dive, held, off, shown: shown && { intent: shown.intent, aim: shown.aim }, at: { r: spot.r, d: spot.d }, seed, ...(shot.cord ? { cord: true } : {}), ...(ahead ? { ahead } : {}) });
  }

  /** 球飞到第 t 秒时打，打成什么样 */
  private resolve(f: Fighter, sw: Swing, t: number) {
    const s = at(this.flight!, t);
    const contact: Contact = { ...f.contact!, p: s.p, incoming: speed(s.v) };
    const shot = hit(f.body, contact, { intent: sw.intent, aim: sw.aim, quality: sw.quality, smash: f.skill.smash * (f.side === 1 ? 1 + 0.025 * this.hot : 1), spread: f.skill.spread, strength: f.skill.strength, defence: f.skill.defence, spring: springOf(f.skill.jump), target: sw.target, flat: sw.flat, tumbling: this.tumbling, bed: f.skill.bed, random: this.random });
    return { shot, contact };
  }

  private strike(f: Fighter) {
    const sw = f.swing!;
    const c = f.contact!;
    const when = Math.min(this.since, this.flight!.end - 0.012);
    let { shot, contact } = sw.ready ?? this.resolve(f, sw, when);
    // 电脑打向真人：扑出去也够不到的，落点往他那边收一点。每一球都有机会
    const other = this.who(-f.side as Side);
    if (this.auto(f.side) && !this.auto(other.side) && !this.coach) {
      const aim = shot.target;
      for (let k = 0.15; k < 1 && !this.gettable(other, shot); k += 0.15) {
        const target = { r: aim.r + (other.body.r - aim.r) * k, d: aim.d + (other.body.d - aim.d) * k };
        ({ shot, contact } = this.resolve(f, { ...sw, target }, when));
      }
      // 这种球的落点只有那么一段深浅，怎么收人都到不了：换一种打到他够得着的地方
      if (!this.gettable(other, shot)) {
        const target = { r: other.body.r, d: other.body.d };
        for (const intent of (sw.intent === 'deep' ? ['soft'] : ['deep', 'soft']) as Intent[]) {
          const tried = this.resolve(f, { ...sw, intent, target }, when);
          if (!this.gettable(other, tried.shot)) continue;
          ({ shot, contact } = tried);
          break;
        }
      }
    }
    f.body.agility = f.skill.agility;
    f.burst = 1;
    tire(f.body, COST[shot.stroke as keyof typeof COST] ?? 0);
    if (f.dive) tire(f.body, COST.dive);
    else if (contact.p.y < 0.9) tire(f.body, COST.lunge * (0.6 + 0.8 * c.stretch));
    // 打完要先落地、收住、再蹬回来：越勉强越久，腿软了更久
    const high = contact.p.y > 1.9;
    const settle = f.dive ? 0.95 : high ? 0.24 + (/smash/.test(shot.stroke) ? 0.08 : 0) + 0.22 * c.stretch : contact.p.y < 1 ? 0.18 + 0.2 * c.stretch : 0.1 + 0.16 * c.stretch;
    f.stuck = (settle * (1.25 - 0.25 * f.body.legs)) / Math.max(0.6, f.body.agility);
    f.landing = !!f.leap;
    if (f.landing && !f.dive) {
      const down = (f.up + Math.sqrt(f.up * f.up + 19.62 * f.air)) / 9.81;
      const brace = (0.095 + 0.08 * (1 - springOf(f.skill.jump)) + 0.08 * c.stretch) * (1.25 - 0.25 * f.body.legs);
      f.stuck = down + brace / Math.max(0.6, f.body.agility);
    }
    f.tight = shot.stroke === 'net' && (shot.flight.clearance ?? 1) < 0.2;
    this.fire(f, shot, contact.p, sw.quality, c.stretch, f.dive, sw.held, sw.off, sw.shown);
  }

  /** 豁出去扑，够不够得到这一球。条件和 read 里最后一搏一样；不进场的球不用管 */
  private gettable(f: Fighter, shot: Shot) {
    const { flight } = shot;
    const { stuck } = f;
    if ((flight.clearance ?? -1) < 0 || !inside(flight.land, f.side, 0)) return true;
    const lunge = 0.45 + 0.35 * f.skill.defence;
    // 还没落地的人只能等落了地再动
    const air = f.landing && stuck > 0;
    const wait = air ? Math.max(reactTo(f.skill, shot.intent === 'attack' && speed(shot.v) > 24), stuck) : Math.max(0.05, stuck * RISE);
    const body = this.poised(f, { ...f.body, agility: f.skill.agility * (air ? 1.35 : 3) }, wait, Math.min(stuck, wait), null, 0);
    return !!plan(body, flight, 0, wait, 0.2, 0, air ? lunge : lunge + 1.4) || (!air && !!plan(body, flight, 0, wait, f.skill.eager));
  }

  /** 豁出去：看见球就动，趴着的也提早起来。说了早动，脚下就真的早动 */
  private early(f: Fighter, wait: number) {
    wait = Math.max(Math.min(wait, 0.05), f.stuck * RISE);
    f.stuck = Math.min(f.stuck, wait);
    f.react = Math.min(f.react, this.since + wait);
    f.decoy = null;
    return wait;
  }

  /** 球出手：记下来，对面开始判断 */
  private fire(f: Fighter, shot: Shot, p: Vec, quality: number, stretch: number, dive: boolean, held: boolean, off: number | null, shown?: Swing['shown']) {
    if (this.online && f.side === 1) {
      const early = f.swing?.ready;
      this.luck = early?.seed ?? 1 + Math.floor(this.random() * 2147483000);
      if (!early) this.report(shot, p, quality, stretch, dive, held, off, shown, f.body, this.luck);
    }
    const other = this.who(-f.side as Side);
    const previous = this.shots[this.shots.length - 1];
    const here = { r: f.body.r, d: f.body.d };
    if (previous) {
      previous.to = p;
      previous.ran = Math.hypot(here.r - this.runFrom[f.side].r, here.d - this.runFrom[f.side].d);
    }
    this.runFrom[other.side] = { r: other.body.r, d: other.body.d };
    const v = kmh(speed(shot.v));
    const cut = !!f.contact?.cut;
    const { hard } = f;
    if (f.side === 1 && this.shots.length) this.streak = quality > 0.9 ? this.streak + 1 : 0;
    this.shots.push({
      side: f.side, stroke: shot.stroke, intent: shot.intent, aim: toLocal(f.side, shot.flight.land).r / COURT.halfSingles, from: p, to: shot.flight.land,
      kmh: v, quality, stretch, legs: other.body.legs, own: f.body.legs, spin: other.body.hips, height: p.y, ran: 0, cut, fooled: false,
    });
    if (f.side === 1 && !this.demo) {
      const h = this.habit;
      const k = 0.8;
      h.deep = h.deep * k + (shot.intent === 'deep' ? 1 - k : 0);
      h.soft = h.soft * k + (shot.intent === 'soft' ? 1 - k : 0);
      h.right = h.right * k + (1 - k) * clampN(shot.flight.land.x / 2, -1, 1);
    }
    this.phase = 'rally';
    this.flight = shot.flight;
    this.hitAt = this.clock;
    this.hitter = f.side;
    this.shuttle = { p: { ...p }, v: { ...shot.v } };
    this.taped = false;
    this.cord = !!shot.cord;
    this.tumbling = false;
    const grip = f.contact?.grip ?? 'under';
    // 出手时站到位了几成。要在下面清掉 contact 之前记下来
    const set = f.contact ? settled(f.contact) : 1;
    f.swing = null;
    f.contact = null;
    f.dive = false;
    this.expect = this.meet = this.coming = null;
    this.spent = 0;
    this.gave = false;
    f.last = shot.intent;
    f.wish = null;
    f.hold = f.held = f.fooled = false;
    f.fate = null;
    f.hard = f.heavy = f.cut = f.bet = f.leap = 0;
    // 自己的直线那边：球到对面哪一侧，自己就往那一侧偏一点
    f.shuttle = toLocal(f.side, shot.flight.land).r;
    this.events.push({ type: 'hit', side: f.side, shot, grip, p, kmh: v, clean: quality > 0.9 ? 'clean' : quality > 0.6 ? 'good' : 'rough', quality, stretch, dive, off, cut, held, hard, late: /smash/.test(shot.stroke) && set < 0.25 });
    if (this.multi && other === this.foe) return this.load();
    this.guess(other, shot, held, shown, { from: toLocal(f.side, p).d, jump: shot.stroke === 'jump-smash', spring: springOf(f.skill.jump), quality, ready: set, speed: speed(shot.v), close: cut || shot.stroke === 'kill' });
    this.read(other);
    this.shots[this.shots.length - 1].fooled = other.fooled;
  }

  /** 球飞到他站的那条线上时，离他左右差多少（自己的右为正） */
  private beside(f: Fighter, flight: Flight) {
    let near = toLocal(f.side, flight.land);
    for (const s of flight.samples) {
      const q = toLocal(f.side, s.p);
      if (q.d >= f.body.d - 0.5 || s === flight.samples[flight.samples.length - 1]) {
        near = q;
        break;
      }
    }
    return near.r - f.body.r;
  }

  /** 接球的人什么时候动、先往哪动：猜对了几乎同时起动，猜错了多花一倍；被停顿、假动作骗了先走反 */
  private guess(f: Fighter, shot: Shot, held: boolean, shown: Swing['shown'], threat: Omit<Threat, 'wide' | 'defence' | 'away' | 'legs' | 'fooled'>) {
    const land = toLocal(f.side, shot.flight.land);
    const fast = shot.intent === 'attack' && threat.speed > 24;
    const { reads, defence } = f.skill;
    const r = reactTo(f.skill, fast);
    f.react = r;
    f.decoy = null;
    f.fate = null;
    f.fooled = false;
    f.bet = 0;
    const side = this.beside(f, shot.flight);
    const auto = this.auto(f.side);
    if (auto) {
      if (fast && this.random() < 0.25 + 0.6 * reads) {
        // 赌一边：看得懂的人猜对的多
        f.bet = this.random() < 0.5 + 0.28 * reads + 0.06 * Math.max(0, threat.from - 4.6) - (held ? 0.12 : 0) ? 1 : -1;
        f.react = f.bet > 0 ? r * 0.3 : r + 0.14;
        if (f.bet < 0 && Math.abs(side) > 0.5) f.decoy = { spot: { r: f.body.r - Math.sign(side) * 0.8, d: f.body.d }, until: r + 0.1 };
      }
    } else if (f.wish) {
      // 你提前往一边靠、往前压、往后退：押中了起动快，押反了慢
      const from = base(f.last, f.shuttle);
      const lean = f.wish.r - from.r;
      const front = from.d - f.wish.d;
      if (Math.abs(lean) > 0.35 && (fast || Math.abs(land.r) > 0.9)) f.bet = Math.sign(lean) === Math.sign(fast ? land.r - from.r : land.r) || (fast && Math.abs(side) < 0.45) ? 1 : -1;
      if (!fast && Math.abs(front) > 0.5) f.bet = front > 0 === land.d < 3.4 ? 1 : f.bet > 0 ? 0 : -1;
      if (f.bet) f.react = f.bet > 0 ? r * 0.35 : r + 0.11;
    }
    // 停顿：脚钉在原地，起动晚一截。老用就不灵了
    const fresh = 1 / (1 + 0.6 * f.wary);
    if (held) {
      f.react += 0.12 * (1 - 0.4 * reads) * fresh;
      f.wary += 1;
    }
    // 停的时候换了方向：先往晃的那边走
    const across = shown && Math.abs(shown.aim - shot.target.r * -0.45) > 0.5;
    const deep = shown && (shown.intent === 'soft') !== (shot.intent === 'soft');
    if (shown && (across || deep) && this.random() < (0.9 - 0.5 * reads) * fresh) {
      const until = r + 0.2 - 0.08 * reads;
      f.decoy = { spot: { r: -shown.aim * 1.6, d: shown.intent === 'soft' ? 2.2 : shown.intent === 'deep' ? 5 : 3.8 }, until };
      f.react = until + 0.04;
      f.fooled = auto || f.bet < 0;
    } else if (held && f.bet < 0) f.fooled = true;
    else if (held && auto && this.random() < (0.42 - 0.3 * reads) * fresh) {
      // 没看出来是停顿，提前动了
      f.fooled = true;
      f.decoy = { spot: { r: f.body.r - Math.sign(land.r - f.body.r) * 0.9, d: f.body.d + (land.d < 3 ? 0.7 : -0.7) }, until: r + 0.12 };
      f.react = r + 0.18;
    }

    // 杀过来的球：先算这一拍有几成把握打死
    f.hard = f.heavy = 0;
    if (!fast) return;
    const home = this.stance(f);
    const odds = killChance({ ...threat, wide: Math.abs(side), defence, away: Math.hypot(f.body.r - home.r, f.body.d - home.d), legs: f.body.legs, fooled: f.fooled || f.bet < 0 });
    if (auto) f.fate = this.random() < odds * (f.bet > 0 ? 0.82 : 1) ? 'lost' : 'save';
    else {
      f.hard = clampN(0.3 + 0.75 * odds + (f.bet > 0 ? -0.34 : f.bet < 0 ? 0.16 : 0), 0.1, 1);
      f.heavy = clampN((odds * (f.bet > 0 ? 0.5 : 1) - 0.03) / 0.8, 0, 1) ** 0.75;
    }
  }

  /** 接球的人看清球路，决定在哪打 */
  private read(f: Fighter) {
    const flight = this.flight!;
    f.swing = null;
    f.dive = false;
    f.burst = 1;
    this.thinking = null;
    const { skill } = f;
    const auto = this.auto(f.side);
    // 上一拍还没落地、没收住，脚就动不了
    let wait = Math.max(0, f.react - this.since, f.stuck);
    f.leap = 0;
    // 守在网前、拍子举着：平着过来的球跳起来截
    const near = f.body.d < 3.35 && f.shuttle !== null;
    f.cut = !near || (auto && this.coach) ? 0 : auto ? (f.last === 'soft' && this.random() < 0.15 + 0.55 * skill.reads ? 0.3 : 0) : f.wish && f.wish.d < 2.75 ? 0.42 : 0;
    /** 差得不远：最后一步跨到底就够到了，不用扑 */
    let wide = false;
    const go = (burst: number, dive: number, stride = false) => {
      f.body.agility = skill.agility * burst;
      const c = plan(this.poised(f, f.body, wait, f.stuck, f.decoy, this.since), flight, this.since, wait, dive ? 0.2 : skill.eager, 0, dive, f.cut);
      if (!c) return false;
      f.burst = burst;
      wide = stride && !c.cut;
      if (dive > 0 && this.shots.length <= 2 && !c.cut) wide = true;
      f.dive = dive > 0 && !wide && !c.cut;
      // 头顶球要抢着跑才够得到：人到了，球已经在身后，杀不下去
      const late = c.p.y > 1.9 && !c.cut && burst > 1 ? 0.4 + (burst - 1) : 0;
      f.contact = f.dive ? { ...c, stretch: 1, spare: 0 } : wide ? { ...c, stretch: Math.max(c.stretch, 0.8), spare: 0 } : late ? { ...c, stretch: Math.max(c.stretch, late), spare: 0 } : burst > 1.2 ? { ...c, stretch: Math.max(c.stretch, 0.55), spare: 0 } : c;
      return true;
    };
    f.contact = null;
    const quick = speed(at(flight, 0).v) > 24;
    const lunge = 0.45 + 0.35 * skill.defence;
    // 能多拼：先正常跑；不行就咬牙多蹬两步；再不行扑出去。快球扑，慢球追
    let steps: [number, number, boolean?][] = [[1, 0]];
    if (!auto) {
      if (f.fooled) steps = [[1, 0], [1.15, 0]];
      else if (f.landing) steps = [[1, 0], [1.15, 0], [1.3, STRIDE, true], [1.35, lunge]];
      else if (quick) steps = [[1, 0], [1.3, 0], [1.15, STRIDE, true], [1, lunge], [1.35, lunge], [1.7, lunge + 0.35], [2.2, lunge + 0.6]];
      else steps = [[1, 0], [1.15, 0], [1.4, 0], [1.8, 0], [1.3, STRIDE, true], [1.8, STRIDE, true], [1.4, lunge + 0.15], [1.8, lunge + 0.35], [2.3, lunge + 0.6]];
    } else if (f.fate === 'save') steps = [[1, 0], [1.25, 0], [1.15, STRIDE, true], [1.1, lunge], [1.5, lunge + 0.2], [2, lunge + 0.5]];
    else if (f.fate === 'lost') steps = this.random() < 0.3 ? [[1, 0]] : [];
    else if (f.body.legs > 0.12) {
      // 杀完被挡到网前：脚下好的人一大步跨上去捞起来，慢的人只能看着
      const grit = clampN((skill.agility - 0.7) / 0.35, 0, 1.2);
      const far = toLocal(f.side, flight.land).d < 3 ? grit : 0;
      // 够不着就咬牙多蹬两步：起动更猛，顶速还是人的顶速。脚下差的人拼不出多少
      const push = 0.45 + 0.55 * Math.min(1, grit);
      if (!quick) steps.push([1 + 0.3 * push, 0], [1 + 0.7 * push, 0], [1 + 1.2 * push, 0]);
      if (quick) steps.push([1, STRIDE, true]);
      else if (far > 0) steps.push([1 + 0.1 * far, STRIDE * far, true], [1 + far, STRIDE * far, true]);
      if (quick || this.random() < 0.12) steps.push([1, lunge]);
    }
    let got = steps.some(([burst, dive, stride]) => go(burst, dive, stride));
    if (!got && !auto && f.landing && (flight.clearance ?? -1) >= 0 && inside(flight.land, f.side, 0)) {
      const t = flight.end - 0.055;
      const left = t - Math.max(this.since + wait, f.decoy?.until ?? 0);
      const last = at(flight, t);
      const target = toLocal(f.side, last.p);
      f.body.agility = skill.agility;
      if (left >= 0.045 && target.d >= 0.12 && last.p.y >= 0.08 && last.p.y <= 0.95 &&
          (Math.hypot(target.r - f.body.r, target.d - f.body.d) <= 1.65 || timeTo(f.body, target, 0, left, 1.45) <= left)) {
        f.contact = { t, p: last.p, incoming: speed(last.v), spot: this.chase(f), grip: 'under', stretch: 1, spare: 0 };
        wide = got = true;
        f.hard = 1;
      }
    }
    // 电脑够不着的慢球：看得懂的人早就看出来了，球一出手就动
    if (!got && auto && !f.fate && !quick && !f.fooled && f.body.legs > 0.12 && this.random() < 0.12 + 0.6 * skill.reads) {
      wait = this.early(f, wait);
      got = go(2.4, 0) || go(2.4, STRIDE, true);
    }
    if (!got && (auto ? f.fate === 'save' : !f.fooled && !f.landing && steps.length > 2)) {
      // 最后一搏：看见球就扑，圈只闪一下。条件改了，gettable 也要改
      wait = this.early(f, wait);
      if (!go(2.6, lunge + 1) && !go(3, lunge + 1.4)) go(3, 0); // 冲着身上来的：站着下意识挡一下
      // 有机会，但只有一瞬间
      if (!auto && f.contact) f.heavy = Math.max(f.heavy, 0.85);
    }
    if (!f.contact) {
      f.body.agility = skill.agility;
      f.dive = false;
    }
    // 电脑要不要跳：跳得好的人常跳，五级以下基本不跳，腿软了也不跳。量过一整场男单：击球点高过站着够得到的约四分之一到三分之一，顶尖的人照这个来；同样数法，女单明显腾空的大跳只有男单的一半上下
    if (auto && !this.coach && f.contact && !f.dive && !f.cut) {
      const high = f.contact as Contact;
      const spring = springOf(skill.jump);
      const like = tasteOf.get(skill)?.['jump-smash'] ?? 1;
      if (canLeap(skill) && high.p.y > 2.05 && f.body.legs > 0.4 && this.random() < (skill.woman ? 1 : 1.8) * (0.1 + 0.58 * spring) * f.body.legs * Math.min(1.25, 0.6 + 0.4 * like)) {
        const c = this.aloft(f);
        if (c) {
          f.contact = c;
          f.leap = skill.jump;
        }
      }
    }
    const c = f.contact as Contact | null;
    if (c && !auto) {
      const short = clampN((0.62 - (c.t - this.since)) / 0.45, 0, 1);
      const reach = 0.05 + 0.34 * c.stretch + 0.45 * (f.burst - 1) + (f.dive ? 0.22 : wide ? 0.1 : 0) + 0.3 * short + 0.18 * clampN((c.incoming - 16) / 24, 0, 1);
      // 被停住过、跑反了：圈收得更快。对方打得太高太慢：圈宽一点
      const upset = (this.who(-f.side as Side).held ? 0.1 : 0) + (f.bet < 0 ? 0.16 : f.bet > 0 ? -0.12 : 0) + (f.decoy ? 0.14 : 0);
      f.hard = clampN(f.hard ? Math.max(f.hard, reach * 0.8) : reach + upset, 0, 1);
      if (c.cut) f.hard = 0.45;
      if (f.fooled) f.hard = 1;
    }
    if (f.bet && !auto) this.events.push({ type: 'bet', right: f.bet > 0 });
    if (this.online && f.side === 1) this.wires.push({ k: 'plan', at: c?.t ?? null });
    if (auto) this.thinking = c ? { list: options(f), best: [], leave: !this.coach && this.leaves(f) } : null;
  }

  /** 明显要出界的球放掉 */
  private leaves(f: Fighter) {
    const l = this.flight!.land;
    if (inside(l, f.side, 0)) return false;
    const over = Math.max(Math.abs(l.x) - COURT.halfSingles, Math.abs(l.z) - COURT.halfLength);
    return over > 0.12 + (1 - f.skill.sense) * 0.45 * this.random();
  }

  /** 电脑选球：把能打的几种各想象一遍，看对方多难受、自己多冒险，再按口味和清醒程度挑 */
  private think(f: Fighter) {
    const th = this.thinking;
    if (!th || !f.contact || f.swing || th.leave) return;
    if (this.coach) {
      if (this.since < f.contact.t - 0.16) return;
      const ask = this.coach.feed(f.contact.p);
      if (!ask) return;
      const { intent, aim, target } = ask;
      f.swing = { intent, aim, target, quality: 1, off: 0, held: false, t: f.contact.t, flat: 0 };
      return;
    }
    const next = th.list.pop();
    if (next) {
      th.best.push({ ...next, value: this.imagine(f, f.contact, next.intent, next.aim) });
      if (this.since < f.contact.t - 0.16) return;
    }
    if (th.list.length && this.since < f.contact.t - 0.2) return;
    const s = f.skill;
    // 清醒程度低 → 差不多随手挑
    const heat = 0.09 + (1 - s.sense) * 0.7;
    let total = 0;
    const weights = th.best.map((o) => {
      const w = Math.exp(o.value / heat) * o.taste;
      total += w;
      return w;
    });
    let pick = this.random() * total;
    const chosen = th.best.find((_, i) => (pick -= weights[i]) <= 0) ?? th.best[0];
    const c = f.contact;
    // 失误：手不稳、伸得远、球太快、腿没劲了，都更容易打坏
    const shaky = (1 - s.touch) * (1 + 1.3 * c.stretch + Math.max(0, c.incoming - 20) * (0.09 - 0.05 * s.defence) + 0.8 * (1 - f.body.legs));
    // 接起来的杀球多半是勉强的，常常冒高、给人再打一拍的机会
    const saved = f.fate === 'save';
    const quality = saved ? clampN(0.52 + 0.3 * s.defence + 0.12 * gaussian(this.random), 0.3, 0.9) : clampN(1 - Math.abs(gaussian(this.random)) * shaky * 1.25, 0.05, 1) * (f.dive ? 0.5 : 1);
    const slip = f.fate === 'lost' || (!saved && this.random() < shaky * 0.16 + (f.dive ? 0.45 : 0));
    if (slip && this.random() < 0.5) {
      // 完全没碰到
      th.leave = true;
      return;
    }
    // 停顿：真的把球多放一会儿
    const late = !slip && !c.cut && c.spare > 0.08 && this.random() < s.hold ? linger(f.body, this.flight!, this.since, c, 0.2) : null;
    const held = !!late;
    if (late) f.contact = late;
    f.hold = f.held = held;
    f.swing = { intent: chosen.intent, aim: chosen.aim, quality: slip ? quality * 0.3 : quality, off: 0, held, t: (late ?? c).t, flat: this.arc(f) };
    // 会骗人的：架着拍先往另一边晃
    if (held && this.random() < s.sense * 0.5) f.swing.shown = { intent: chosen.intent === 'soft' ? 'deep' : 'soft', aim: -chosen.aim };
  }

  /** 挑球挑多平。看见对方压在网前还挑平的，就会被截 */
  private arc(f: Fighter) {
    const rival = this.who(-f.side as Side);
    const guarded = rival.body.d < 2.95;
    const flat = this.random() < (guarded ? 0.62 - 0.45 * f.skill.sense : 0.5);
    return flat ? 0.65 + 0.35 * this.random() : 0.25 * this.random();
  }

  private imagine(f: Fighter, c: Contact, intent: Intent, aim: number): number {
    const shot = hit(f.body, c, { intent, aim, quality: 0.95, smash: f.skill.smash, spread: 0, strength: f.skill.strength, defence: f.skill.defence, spring: springOf(f.skill.jump), bed: f.skill.bed, random: () => 1 });
    const rival = this.who(-f.side as Side);
    // 对方到时候会站在哪：正在往回位点跑
    const ghost: Body = { ...rival.body };
    const steps = Math.max(1, Math.round((c.t - this.since) * 30));
    const home = this.stance(rival);
    for (let i = 0; i < steps; i++) move(ghost, home, 0, 1 / 30, false);
    if ((shot.flight.clearance ?? -1) < 0) return -1;
    const answer = plan(ghost, shot.flight, 0, rival.skill.reaction, 0.5);
    let value: number;
    let time: number;
    if (!answer) {
      value = 1.5;
      time = shot.flight.end;
    } else {
      // 对方打得到高点才危险；在底线打到高点也没那么可怕，杀过来已经慢了
      const high = clampN((answer.p.y - 0.4) / 2.1, 0, 1) * (1 - 0.8 * clampN((toLocal(rival.side, answer.p).d - 3.4) / 2.6, 0, 1));
      // 让对方跑，比打得漂亮更管用；接球点越低越被动
      const run = Math.hypot(answer.spot.r - ghost.r, answer.spot.d - ghost.d);
      value = 0.3 - 0.4 * high + 0.65 * answer.stretch - 0.16 * Math.min(1.2, answer.spare) + 0.13 * run + 0.16 * ghost.hips + 0.12 * (1 - ghost.legs);
      time = answer.t;
    }
    // 冒险：越勉强越别打贴网、贴线的球
    const bad = trouble(f.body, c, f.skill.touch, f.skill.defence) * f.skill.spread;
    const risk = shot.stroke === 'net' ? 0.34 : shot.stroke === 'smash' || shot.stroke === 'jump-smash' ? 0.42 : shot.stroke === 'drop' ? 0.4 : shot.stroke === 'kill' ? 0.2 : 0.16;
    value -= bad * risk * (1 + 0.5 * Math.abs(aim));
    // 老打一样的，对方就等着了
    const mineLast = this.shots.filter((x) => x.side === f.side);
    if (mineLast.length && mineLast[mineLast.length - 1].stroke === shot.stroke) value -= 0.14;
    // 杀远了没用，还费腿
    if (shot.stroke === 'smash' || shot.stroke === 'jump-smash') value -= Math.max(0, toLocal(f.side, c.p).d - 4.7) * 0.3 + (1 - f.body.legs) * 0.35;
    // 自己来不来得及回位
    const mine: Body = { ...f.body, r: c.spot.r, d: c.spot.d, vr: 0, vd: 0, yaw: poseYaw(c) };
    const back = timeTo(mine, base(intent, 0), 0, 1.6, 0.6) + (c.p.y > 1.9 ? (intent === 'attack' ? 0.4 : 0.28) : 0.18);
    value -= clampN(back - time, 0, 1) * 0.55;
    return value;
  }

  private deflect(p: Vec, over: boolean) {
    const dir = -this.hitter;
    const gone = this.since;
    // 擦网翻过去：几乎没有前进速度，贴着网掉；没过去：贴着网滑下来
    const v = over ? vec((this.roll() - 0.5) * 0.7, 0.9 + this.roll() * 0.5, dir * (0.75 + this.roll() * 0.5)) : vec((this.roll() - 0.5) * 0.4, -0.2, -dir * 0.45);
    // 联机两边的场地差 180 度：横着偏的那一下也要反过来，两边才落在同一点
    if (this.online) v.x *= this.hitter;
    const from = { ...p, y: over ? Math.max(p.y, 1.55) : p.y, z: over ? dir * 0.03 : -dir * 0.04 };
    this.flight = { ...fly(from, v), clearance: 1, crossing: 0 };
    this.hitAt = this.clock;
    this.shuttle = { p: from, v };
    this.tumbling = over;
    if (this.multi && this.hitter === 1) {
      const { contact, swing } = this.foe;
      if (contact && swing) contact.t = swing.t = Math.max(0.2, swing.t - gone);
      return;
    }
    if (over) {
      const receiver = this.who(-this.hitter as Side);
      receiver.react = 0.12;
      this.read(receiver);
    }
  }

  private land() {
    const f = this.flight!;
    const p = f.land;
    const far = -this.hitter as Side;
    const good = !this.settled && inside(p, far);
    const last = this.shots[this.shots.length - 1];
    if (last) last.to = p;
    const v = f.samples[f.samples.length - 1].v;
    this.touch(f, this.hitter, this.settled);
    this.bounce(p, v);
    if (this.online && this.hitter === 1) return this.settle();
    const winner = good ? this.hitter : far;
    this.point(winner, good);
  }

  private bounce(p: Vec, v: Vec) {
    this.shuttle = landed(p, v);
  }

  private drift(dt: number) {
    roll(this.shuttle, dt);
    for (const f of [this.me, this.foe]) {
      this.leap(f, dt);
      f.stuck = Math.max(0, f.stuck - dt);
      const k = Math.exp(-dt * 4);
      f.body.vr *= k;
      f.body.vd *= k;
      f.body.r += f.body.vr * dt;
      f.body.d += f.body.vd * dt;
      f.body.yaw *= Math.exp(-dt * 3);
    }
  }

  private point(to: Side, good: boolean, said?: Reason) {
    if (!this.coach || this.coach.counts) this.score[to] += 1;
    const reason = said ?? why(this.shots, to, good, this.settled, this.me, this.foe);
    if (this.online && !said) this.wires.push({ k: 'point', mine: to === 1, reason, score: [this.score[1], this.score[-1]] });
    this.server = to;
    this.phase = 'dead';
    // 练习：捡起来接着来，不看回放
    this.wait = this.coach && !this.coach.counts ? 1.1 : 3;
    for (const f of [this.me, this.foe]) {
      f.swing = null;
      f.hold = false;
    }
    this.events.push({ type: 'point', to, reason, shots: this.shots });
  }

  /** 看完回放，直接下一分 */
  skip() {
    if (this.phase === 'dead') this.wait = Math.min(this.wait, 0);
  }

  /** 这一局打完了 */
  get done() {
    const { score } = this;
    const high = Math.max(score[1], score[-1]);
    return (high >= this.target && Math.abs(score[1] - score[-1]) >= 2) || high >= capOf(this.target);
  }

  private next() {
    const { score } = this;
    if (this.done) {
      this.phase = 'over';
      this.events.push({ type: 'over', winner: score[1] > score[-1] ? 1 : -1 });
      return;
    }
    // 21 分制打到 11 分，照规则歇一分钟
    const pause = this.target >= 21 && Math.max(score[1], score[-1]) === 11 && this.server === (score[1] > score[-1] ? 1 : -1) && Math.min(score[1], score[-1]) < 11;
    for (const f of [this.me, this.foe]) rest(f.body, pause ? 2.5 : this.coach ? this.coach.rest ?? 9 : 1);
    if (this.coach) this.server = this.coach.serves;
    this.setUp();
  }

  /** 下一分输赢就定了吗 */
  get matchPoint(): Side | null {
    for (const side of [1, -1] as Side[]) {
      const a = this.score[side] + 1;
      const b = this.score[-side as Side];
      if ((a >= this.target && a - b >= 2) || a >= capOf(this.target)) return side;
    }
    return null;
  }

  take(): GameEvent[] {
    const list = this.events;
    this.events = [];
    return list;
  }
}

/** 球托先着地：弹起来一点点，滚两下 */
const landed = (p: Vec, v: Vec) => ({ p: { ...p, y: 0.03 }, v: vec(v.x * 0.22, Math.min(1.5, Math.abs(v.y) * 0.24), v.z * 0.22) });

function roll({ p, v }: { p: Vec; v: Vec }, dt: number) {
  if (p.y > 0.03 || v.y > 0.2) {
    v.y -= 9.81 * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    if (p.y < 0.03) {
      p.y = 0.03;
      v.y = Math.abs(v.y) * 0.3;
      v.x *= 0.5;
      v.z *= 0.5;
      if (v.y < 0.35) v.y = 0;
    }
  } else {
    const k = Math.exp(-dt * 6);
    v.x *= k;
    v.z *= k;
    p.x += v.x * dt;
    p.z += v.z * dt;
  }
}

interface Option {
  intent: Intent;
  aim: number;
  taste: number;
  value: number;
}

interface Thinking {
  list: Option[];
  best: Option[];
  leave: boolean;
}

const gaussian = (random: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-6, random()))) * Math.cos(2 * Math.PI * random());


export const poseYaw = (c: Contact) => POSE[c.grip].yaw;

/** 时机 → 击球质量 */
export function timing(off: number, hard = 0, heavy = 0, bed?: Bed) {
  const w = windowOf(hard, heavy, bed);
  const early = off < 0;
  const a = Math.abs(off);
  if (a <= w.clean) return 1;
  if (a <= w.good) return 1 - (0.3 * (a - w.clean)) / (w.good - w.clean);
  const end = early ? w.early : w.late;
  return Math.max(0.12, 0.7 - (0.58 * (a - w.good)) / Math.max(0.01, end - w.good));
}

function options(f: Fighter): Option[] {
  const list: Option[] = [];
  const c = f.contact!;
  const taste = tasteOf.get(f.skill) ?? {};
  const d = toLocal(f.side, c.p).d;
  const from = toLocal(f.side, c.p).r;
  const side = sideArm(c.p.y, d);
  for (const intent of ['deep', 'attack', 'soft'] as Intent[]) {
    // 低球往下压不现实，电脑不这么打
    if (intent === 'attack' && c.p.y < 1.15) continue;
    for (const aim of [-0.95, 0, 0.95]) {
      const y = c.p.y;
      const name: Stroke = intent === 'attack' && d >= 2.3 && y < 2.05 ? 'drive' : strokeFor(intent, y, d);
      // 都跳起来了，多半是要杀
      let w = (taste[name] ?? 1) * (name === 'smash' ? (f.leap ? 3.4 : 2.2) * ready(c) ** 2 : 1);
      if (aim === 0) w *= 0.5 * (taste.body ?? 1);
      else if (Math.sign(aim) !== Math.sign(from)) w *= taste.cross ?? 1;
      // 后场来不及、在身侧打：量过职业比赛，大多抽平，其次是又平又快的后场球，很少吊
      if (y < 1.95 && c.grip !== 'over' && c.grip !== 'round') w *= 1 + side * (intent === 'attack' ? 1.5 : intent === 'soft' ? -0.93 : 0);
      list.push({ intent, aim, taste: Math.max(0.02, w), value: 0 });
    }
  }
  return list.reverse();
}

const tasteOf = new WeakMap<Skill, Rival['taste']>();
export const learn = (rivals: Rival[]) => rivals.forEach((r) => tasteOf.set(r.skill, r.taste));

/** 赢或输的那一句 */
function why(shots: LoggedShot[], to: Side, good: boolean, netted: boolean, me: Fighter, foe: Fighter): Reason {
  const last = shots[shots.length - 1];
  const before = shots[shots.length - 2];
  if (!last) return 'winner';
  if (netted) return last.stretch > 0.35 ? 'stretched' : 'into-net';
  if (!good) return last.stretch > 0.35 ? 'stretched' : last.own < 0.35 ? 'spent' : 'out';
  const loser = to === 1 ? foe : me;
  if (shots.length === 1) return 'ace';
  if (before?.stroke === 'jump-smash' && loser.landing && loser.contact === null && Math.abs(last.to.z) < 3) return 'landing';
  if (to === 1 || loser.contact === null || /smash|kill/.test(last.stroke)) {
    const mine = shots.filter((s) => s.side === to);
    const prior = mine[mine.length - 2];
    if (last.cut) return 'cut';
    if (last.stroke === 'kill') return 'kill';
    if (last.stroke === 'jump-smash') return 'jump-smash';
    if (last.fooled) return 'fooled';
    if (last.stroke === 'smash') return before && (before.stroke === 'clear' || before.stroke === 'lift') && Math.abs(last.from.z) < 4.9 ? 'short-clear' : 'smash';
    if (prior && Math.abs(prior.to.x - last.to.x) < 1.1 && Math.abs(prior.to.z - last.to.z) < 1.8) return 'wrong-foot';
    if (last.legs < 0.45) return 'tired';
    if (last.spin > 0.45) return 'wrong-foot';
    if (prior && Math.hypot(prior.to.x - last.to.x, prior.to.z - last.to.z) > 4.4) return 'long-run';
    if (last.stroke === 'drop' || last.stroke === 'net' || last.stroke === 'block') return 'drop';
    if (Math.abs(last.to.x) < 0.7 && last.intent === 'attack') return 'body';
    return 'winner';
  }
  return loser.contact ? 'whiff' : 'winner';
}

export { pace };
