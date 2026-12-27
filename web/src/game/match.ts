// 一场单打：发球、来回、判线、计分。纯逻辑，画面和声音只读它的状态和事件，测试可以不开画面跑几百场。
//
// 玩家（side 1）只管“什么时候挥、想打什么、往哪边”。跑位、侧身、起跳、救球都是身体自己来

import { type Body, type Side, type Spot, base, move, newBody, pace, rest, timeTo, tire, toLocal, toWorld } from './body.ts';
import { COURT, type Flight, type Vec, at, fly, inside, kmh, speed, vec } from './physics.ts';
import type { Rival, Skill } from './rivals.ts';
import { type Contact, type Grip, type Intent, type Shot, type Stroke, hit, plan, serve, trouble } from './strokes.ts';

/** 挥拍时机：比最佳时刻早 / 晚多少秒 */
export const WINDOW = { clean: 0.055, good: 0.12, early: 0.42, late: 0.25 };
/** 手指划出去到拍子碰到球的那一点时间 */
const SWING = 0.05;
/** 发球：从动拍到碰到球 */
const SERVE_SWING = 0.22;
export const TARGET = 5;
const CAP = 7;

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
  spin: number;
  height: number;
  /** 接这拍时，跑了多远 */
  ran: number;
}

/** 这一分为什么这样结束：一句话教一点真羽毛球 */
export type Reason =
  | 'ace' | 'wrong-foot' | 'long-run' | 'tired' | 'smash' | 'jump-smash' | 'kill' | 'drop' | 'body' | 'winner'
  | 'into-net' | 'out' | 'whiff' | 'short-clear' | 'stretched';

export type GameEvent =
  | { type: 'hit'; side: Side; shot: Shot; grip: Grip; p: Vec; kmh: number; clean: Clean; quality: number; stretch: number; dive: boolean; off: number | null }
  | { type: 'swing'; side: Side; miss: boolean }
  | { type: 'tape'; p: Vec; over: boolean }
  | { type: 'netted'; p: Vec }
  | { type: 'bounce'; p: Vec; in: boolean; near: number; speed: number }
  | { type: 'point'; to: Side; reason: Reason; shots: LoggedShot[] }
  | { type: 'serve'; side: Side }
  | { type: 'over'; winner: Side };

export type Phase = 'ready' | 'rally' | 'dead' | 'over';

interface Swing {
  /** 真正碰到球的时刻（从对方出手算） */
  t: number;
  intent: Intent;
  aim: number;
  quality: number;
  held: boolean;
  off: number;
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
}

const fighter = (side: Side, hand: 1 | -1, skill: Skill): Fighter => ({
  side, body: newBody(side, hand, skill.agility, skill.stamina), skill, contact: null, dive: false, swing: null, stuck: 0, react: 0.17, last: 'none', shuttle: 0, air: 0, up: 0, hold: false, home: { r: 0, d: 3.4 },
});

export const HUMAN: Skill = { agility: 1, stamina: 1, reaction: 0.17, spread: 0.62, touch: 1, smash: 66, eager: 0.35, sense: 0, reads: 0, hold: 0 };

const clampN = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

export interface Options {
  random?: () => number;
  /** 两边都由电脑打（没开始玩时的背景） */
  demo?: Rival;
  target?: number;
  human?: Partial<Skill>;
  hand?: 1 | -1;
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
  /** 你最近爱往哪打（对手的记性） */
  habit = { deep: 0, soft: 0, right: 0 };
  private random: () => number;
  private taped = false;
  private thinking: Thinking | null = null;
  private runFrom: Record<Side, Spot> = { 1: { r: 0, d: 3.4 }, [-1]: { r: 0, d: 3.4 } } as Record<Side, Spot>;
  private lastPress = -9;
  private settled = false;

  constructor(rival: Rival, options: Options = {}) {
    this.rival = rival;
    this.demo = options.demo ?? null;
    this.random = options.random ?? Math.random;
    this.target = options.target ?? TARGET;
    this.me = fighter(1, this.demo?.hand ?? options.hand ?? 1, this.demo?.skill ?? { ...HUMAN, ...options.human });
    this.foe = fighter(-1, rival.hand, rival.skill);
    this.setUp(true);
  }

  who(side: Side) {
    return side === 1 ? this.me : this.foe;
  }

  private auto(side: Side) {
    return side === -1 || !!this.demo;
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

  /** 这一分该站哪：发球方得分是双数站右边，接发球的人在斜对角 */
  private spot(side: Side): Spot {
    const right = this.score[this.server] % 2 === 0 ? 1 : -1;
    return side === this.server ? { r: right * 0.42, d: 2.55 } : { r: right * 0.85, d: 3.35 };
  }

  private setUp(first = false) {
    this.phase = 'ready';
    this.flight = null;
    this.shots = [];
    this.taped = false;
    this.settled = false;
    for (const f of [this.me, this.foe]) {
      f.contact = null;
      f.swing = null;
      f.dive = false;
      f.stuck = 0;
      f.last = 'none';
      f.hold = false;
      f.shuttle = 0;
      f.home = this.spot(f.side);
      if (first) Object.assign(f.body, f.home, { vr: 0, vd: 0, yaw: 0 });
    }
    this.hitter = this.server;
    this.serving = null;
    this.wait = this.auto(this.server) ? 1.1 : 0.35;
    this.shuttle = { p: this.serveFrom(), v: vec() };
    this.events.push({ type: 'serve', side: this.server });
  }

  /** 正在发球：拍子已经动了，at 那一刻碰到球 */
  serving: { high: boolean; aim: number; quality: number; at: number } | null = null;

  private serveFrom(): Vec {
    const b = this.who(this.server).body;
    return toWorld(this.server, { r: b.r - b.hand * 0.06, d: b.d - 0.56 }, 1.04);
  }

  private launch(high: boolean, aim: number, quality: number) {
    const f = this.who(this.server);
    const p = this.serveFrom();
    const shot = serve(f.body, p, high, aim, f.skill.spread * (1.7 - quality), this.random);
    this.fire(f, shot, p, quality, 0, false, 0, null);
  }

  // ———— 玩家的输入

  /** 手指按下 / 抬起：早早架好拍子、等一下再打，对手会被骗住 */
  hold(on: boolean) {
    this.me.hold = on;
  }

  /** 挥拍。ago：手指其实是多久以前动的（轻点要等抬手才认得出来，补回这段）。返回有没有用上 */
  press(intent: Intent, aim: number, held = false, ago = 0): boolean {
    if (this.demo) return false;
    if (this.phase === 'ready') {
      if (this.server !== 1 || this.wait > 0 || this.serving) return false;
      this.serving = { high: intent !== 'soft', aim, quality: 0.95, at: this.clock + SERVE_SWING };
      return true;
    }
    const f = this.me;
    if (this.phase !== 'rally' || this.hitter === 1 || f.swing) return false;
    const c = f.contact;
    if (!c) {
      if (this.clock - this.lastPress > 0.5 && this.since > 0.3) this.events.push({ type: 'swing', side: 1, miss: true });
      this.lastPress = this.clock;
      return false;
    }
    const off = this.since - ago - c.t + SWING * 0.4;
    if (off < -WINDOW.early || off > WINDOW.late) return false;
    f.swing = { intent, aim, off, held: held && c.spare > 0.05, quality: timing(off) * (f.dive ? 0.45 : 1), t: clampN(this.since + SWING, c.t - 0.05, c.t + WINDOW.late) };
    this.events.push({ type: 'swing', side: 1, miss: false });
    return true;
  }

  // ———— 时间往前走

  step(dt: number) {
    this.clock += dt;
    if (this.phase === 'over') {
      this.drift(dt);
      return;
    }
    if (this.phase === 'ready') {
      const there = this.walk(dt);
      this.wait = there ? this.wait - dt : Math.max(this.wait, 0.2);
      this.shuttle.p = this.serveFrom();
      if (this.wait <= 0 && this.auto(this.server) && !this.serving) {
        const f = this.who(this.server);
        const high = this.random() < (f.skill.sense > 0.5 ? 0.3 : 0.72);
        this.serving = { high, aim: this.random() * 2 - 1, quality: clampN(f.skill.touch + 0.1, 0, 1), at: this.clock + SERVE_SWING };
      }
      if (this.serving && this.clock >= this.serving.at) {
        const { high, aim, quality } = this.serving;
        this.serving = null;
        this.launch(high, aim, quality);
      }
      return;
    }
    if (this.phase === 'dead') {
      this.wait -= dt;
      this.drift(dt);
      // 庆祝完就往下一分的位置走，不瞬移
      if (this.wait < 1.4 && !this.ending) this.walk(dt);
      if (this.wait <= 0) this.next();
      return;
    }
    const f = this.flight!;
    const t = this.since;

    // 过网那一下：下网、擦网
    if (!this.taped && f.crossing !== null && t >= f.crossing && f.clearance !== null && f.clearance < 0.012) {
      this.taped = true;
      const p = at(f, f.crossing).p;
      if (f.clearance > -0.03) {
        const over = this.random() < 0.5 + f.clearance * 12;
        this.events.push({ type: 'tape', p, over });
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

    if (t >= f.end) {
      this.land();
      return;
    }
    const s = at(f, t);
    this.shuttle = { p: s.p, v: s.v };

    if (!this.settled) {
      const receiver = this.who(-this.hitter as Side);
      if (this.auto(receiver.side)) this.think(receiver);
      // 已经挥了：再低也在落地前碰到，不让“我明明挥了”落空
      if (receiver.swing && (t >= receiver.swing.t || t >= f.end - 0.012)) {
        this.strike(receiver);
        return;
      }
    }
    this.run(dt);
  }

  /** 走到发球、接发球的位置。都站好了返回 true */
  private walk(dt: number) {
    let there = true;
    for (const f of [this.me, this.foe]) {
      const to = this.phase === 'dead' ? this.spot(f.side) : f.home;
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
        f.stuck -= dt;
        const k = Math.exp(-dt * 7);
        f.body.vr *= k;
        f.body.vd *= k;
        f.body.r += f.body.vr * dt;
        f.body.d += f.body.vd * dt;
        continue;
      }
      const receiving = f.side !== this.hitter && this.phase === 'rally' && !this.settled;
      if (receiving && t >= f.react) {
        const target = f.contact?.spot ?? this.chase(f);
        const yaw = f.contact ? poseYaw(f.contact) : 0;
        move(f.body, target, yaw, dt);
      } else {
        move(f.body, this.stance(f), 0, dt);
      }
    }
  }

  private leap(f: Fighter, dt: number) {
    const c = f.contact;
    // 起跳：离击球还有 0.26 秒、时间富余、来的是高球
    if (f.air === 0 && c && c.grip === 'over' && c.spare > 0.22 && c.p.y > 2.4 && f.body.legs > 0.35 && f.side !== this.hitter) {
      const left = c.t - this.since;
      const wants = f.swing ? f.swing.intent === 'attack' : false;
      if (wants && left < 0.24 && left > 0.1) f.up = 2.35;
    }
    if (f.up || f.air) {
      f.air = Math.max(0, f.air + f.up * dt);
      f.up = f.air > 0 ? f.up - 9.81 * dt : 0;
    }
  }

  /** 回位点。高手会往你常打的那边多靠一点 */
  private stance(f: Fighter): Spot {
    const s = base(f.last, f.shuttle);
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

  private strike(f: Fighter) {
    const sw = f.swing!;
    const c = f.contact!;
    const s = at(this.flight!, this.since);
    const contact: Contact = { ...c, p: s.p, incoming: speed(s.v) };
    if (f.air > 0.05) contact.p = { ...s.p };
    const shot = hit(f.body, contact, { intent: sw.intent, aim: sw.aim, quality: sw.quality, smash: f.skill.smash, spread: f.skill.spread, random: this.random });
    if (shot.stroke === 'jump-smash') tire(f.body, 0.045);
    else if (shot.stroke === 'smash') tire(f.body, 0.028);
    else if (f.dive) tire(f.body, 0.07);
    else if (contact.p.y < 0.8) tire(f.body, 0.012);
    f.stuck = f.dive ? 0.75 : shot.stroke === 'jump-smash' ? 0.26 : shot.stroke === 'smash' ? 0.2 : contact.p.y < 1 || c.stretch > 0.4 ? 0.2 : 0.1;
    this.fire(f, shot, s.p, sw.quality, c.stretch, f.dive, sw.held ? 0.12 : 0, sw.off);
  }

  /** 球出手：记下来，对面开始判断 */
  private fire(f: Fighter, shot: Shot, p: Vec, quality: number, stretch: number, dive: boolean, fooled: number, off: number | null) {
    const other = this.who(-f.side as Side);
    const previous = this.shots[this.shots.length - 1];
    const here = { r: f.body.r, d: f.body.d };
    if (previous) {
      previous.to = p;
      previous.ran = Math.hypot(here.r - this.runFrom[f.side].r, here.d - this.runFrom[f.side].d);
    }
    this.runFrom[other.side] = { r: other.body.r, d: other.body.d };
    const v = kmh(speed(shot.v));
    this.shots.push({
      side: f.side, stroke: shot.stroke, intent: shot.intent, aim: toLocal(f.side, shot.flight.land).r / COURT.halfSingles, from: p, to: shot.flight.land,
      kmh: v, quality, stretch, legs: other.body.legs, spin: other.body.hips, height: p.y, ran: 0,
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
    const grip = f.contact?.grip ?? 'under';
    f.swing = null;
    f.contact = null;
    f.dive = false;
    f.last = shot.intent;
    // 自己的直线那边：球到对面哪一侧，自己就往那一侧偏一点
    f.shuttle = toLocal(f.side, shot.flight.land).r;
    this.events.push({ type: 'hit', side: f.side, shot, grip, p, kmh: v, clean: quality > 0.9 ? 'clean' : quality > 0.6 ? 'good' : 'rough', quality, stretch, dive, off });
    other.react = other.skill.reaction + fooled;
    this.read(other);
  }

  /** 接球的人看清球路，决定在哪打 */
  private read(f: Fighter) {
    const flight = this.flight!;
    f.swing = null;
    f.dive = false;
    this.thinking = null;
    const wait = Math.max(0, f.react - this.since);
    f.contact = plan(f.body, flight, this.since, wait, f.skill.eager);
    if (!f.contact && f.body.legs > 0.12) {
      // 扑救：正常够不到，差一点点
      const reach = { ...f.body, agility: f.body.agility * 1.2 };
      const c = plan(reach, flight, this.since, wait * 0.8, 0.2);
      if (c) {
        f.contact = { ...c, stretch: 1, spare: 0 };
        f.dive = true;
      }
    }
    if (this.auto(f.side)) this.thinking = f.contact ? { list: options(f), best: [], leave: this.leaves(f) } : null;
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
    const shaky = (1 - s.touch) * (1 + 1.3 * c.stretch + Math.max(0, c.incoming - 25) * 0.02 + 0.8 * (1 - f.body.legs));
    const quality = clampN(1 - Math.abs(gaussian(this.random)) * shaky * 1.25, 0.05, 1) * (f.dive ? 0.5 : 1);
    const slip = this.random() < shaky * 0.16 + (f.dive ? 0.45 : 0);
    if (slip && this.random() < 0.5) {
      // 完全没碰到
      th.leave = true;
      return;
    }
    const held = c.spare > 0.12 && this.random() < s.hold;
    f.hold = held;
    f.swing = { intent: chosen.intent, aim: chosen.aim, quality: slip ? quality * 0.3 : quality, off: 0, held, t: c.t };
  }

  private imagine(f: Fighter, c: Contact, intent: Intent, aim: number): number {
    const shot = hit(f.body, c, { intent, aim, quality: 0.95, smash: f.skill.smash, spread: 0, random: () => 1 });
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
    const bad = trouble(f.body, c, f.skill.touch) * f.skill.spread;
    const risk = shot.stroke === 'net' ? 0.34 : shot.stroke === 'smash' || shot.stroke === 'jump-smash' ? 0.42 : shot.stroke === 'drop' ? 0.4 : shot.stroke === 'kill' ? 0.2 : 0.16;
    value -= bad * risk * (1 + 0.5 * Math.abs(aim));
    // 老打一样的，对方就等着了
    const mineLast = this.shots.filter((x) => x.side === f.side);
    if (mineLast.length && mineLast[mineLast.length - 1].stroke === shot.stroke) value -= 0.14;
    // 杀远了没用，还费腿
    if (shot.stroke === 'smash' || shot.stroke === 'jump-smash') value -= Math.max(0, toLocal(f.side, c.p).d - 4.6) * 0.09 + (1 - f.body.legs) * 0.22;
    // 自己来不来得及回位
    const mine: Body = { ...f.body, r: c.spot.r, d: c.spot.d, vr: 0, vd: 0, yaw: poseYaw(c) };
    const back = timeTo(mine, base(intent, 0), 0, 1.6, 0.6) + 0.12;
    value -= clampN(back - time, 0, 1) * 0.55;
    return value;
  }

  private deflect(p: Vec, over: boolean) {
    const dir = -this.hitter;
    // 擦网翻过去：几乎没有前进速度，贴着网掉；没过去：贴着网滑下来
    const v = over ? vec((this.random() - 0.5) * 0.7, 0.9 + this.random() * 0.5, dir * (0.75 + this.random() * 0.5)) : vec((this.random() - 0.5) * 0.4, -0.2, -dir * 0.45);
    const from = { ...p, y: over ? Math.max(p.y, 1.55) : p.y, z: over ? dir * 0.03 : -dir * 0.04 };
    this.flight = { ...fly(from, v), clearance: 1, crossing: 0 };
    this.hitAt = this.clock;
    this.shuttle = { p: from, v };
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
    const near = Math.min(Math.abs(COURT.halfSingles - Math.abs(p.x)), Math.abs(COURT.halfLength - Math.abs(p.z)));
    const v = f.samples[f.samples.length - 1].v;
    this.events.push({ type: 'bounce', p, in: good, near, speed: speed(v) });
    this.bounce(p, v);
    const winner = good ? this.hitter : far;
    this.point(winner, good);
  }

  private bounce(p: Vec, v: Vec) {
    // 球托先着地：弹起来一点点，滚两下
    this.shuttle = { p: { ...p, y: 0.03 }, v: vec(v.x * 0.22, Math.min(1.5, Math.abs(v.y) * 0.24), v.z * 0.22) };
  }

  private drift(dt: number) {
    const { p, v } = this.shuttle;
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
    const walking = this.phase === 'dead' && this.wait < 1.4 && !this.ending;
    for (const f of [this.me, this.foe]) {
      this.leap(f, dt);
      f.stuck = Math.max(0, f.stuck - dt);
      if (walking) continue;
      const k = Math.exp(-dt * 4);
      f.body.vr *= k;
      f.body.vd *= k;
      f.body.r += f.body.vr * dt;
      f.body.d += f.body.vd * dt;
      f.body.yaw *= Math.exp(-dt * 3);
    }
  }

  private point(to: Side, good: boolean) {
    this.score[to] += 1;
    const reason = why(this.shots, to, good, this.settled, this.me, this.foe);
    this.server = to;
    this.phase = 'dead';
    this.wait = 3;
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
  private get ending() {
    const { score } = this;
    const high = Math.max(score[1], score[-1]);
    return (high >= this.target && Math.abs(score[1] - score[-1]) >= 2) || high >= Math.max(CAP, this.target + 2);
  }

  private next() {
    const { score } = this;
    if (this.ending) {
      this.phase = 'over';
      this.events.push({ type: 'over', winner: score[1] > score[-1] ? 1 : -1 });
      return;
    }
    rest(this.me.body, this.shots.length);
    rest(this.foe.body, this.shots.length);
    this.setUp();
  }

  /** 下一分输赢就定了吗 */
  get matchPoint(): Side | null {
    for (const side of [1, -1] as Side[]) {
      const a = this.score[side] + 1;
      const b = this.score[-side as Side];
      if ((a >= this.target && a - b >= 2) || a >= Math.max(CAP, this.target + 2)) return side;
    }
    return null;
  }

  take(): GameEvent[] {
    const list = this.events;
    this.events = [];
    return list;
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

const POSE_YAW: Record<Contact['grip'], number> = { over: 72, round: 48, 'back-over': -118, fore: 34, back: -42, 'fore-net': 30, 'back-net': -40, under: 0 };
export const poseYaw = (c: Contact) => POSE_YAW[c.grip];

/** 时机 → 击球质量 */
export function timing(off: number) {
  const early = off < 0;
  const a = Math.abs(off);
  if (a <= WINDOW.clean) return 1;
  if (a <= WINDOW.good) return 1 - (0.3 * (a - WINDOW.clean)) / (WINDOW.good - WINDOW.clean);
  const end = early ? WINDOW.early : WINDOW.late;
  return Math.max(0.12, 0.7 - (0.58 * (a - WINDOW.good)) / (end - WINDOW.good));
}

function options(f: Fighter): Option[] {
  const list: Option[] = [];
  const c = f.contact!;
  const taste = tasteOf.get(f.skill) ?? {};
  const d = toLocal(f.side, c.p).d;
  const from = toLocal(f.side, c.p).r;
  for (const intent of ['deep', 'attack', 'soft'] as Intent[]) {
    // 低球往下压不现实，电脑不这么打
    if (intent === 'attack' && c.p.y < 1.15) continue;
    for (const aim of [-0.95, 0, 0.95]) {
      const y = c.p.y;
      const name: Stroke =
        intent === 'deep' ? (y >= 1.9 ? 'clear' : 'lift')
        : intent === 'soft' ? (y >= 1.9 && d > 2.3 ? 'drop' : d < 2.9 ? 'net' : 'block')
        : d < 2.3 ? (y > 1.62 ? 'kill' : 'push') : y >= 2.05 ? 'smash' : 'drive';
      let w = (taste[name] ?? 1) * (name === 'smash' ? 2.2 : 1);
      if (aim === 0) w *= 0.5 * (taste.body ?? 1);
      else if (Math.sign(aim) !== Math.sign(from)) w *= taste.cross ?? 1;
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
  if (!good) return last.stretch > 0.35 ? 'stretched' : 'out';
  const loser = to === 1 ? foe : me;
  if (shots.length === 1) return 'ace';
  if (to === 1 || loser.contact === null) {
    const mine = shots.filter((s) => s.side === to);
    const prior = mine[mine.length - 2];
    if (last.stroke === 'kill') return 'kill';
    if (last.stroke === 'jump-smash') return 'jump-smash';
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
