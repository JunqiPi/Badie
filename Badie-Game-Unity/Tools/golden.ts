// 对照数据：让网页版真正的规则代码打几百场，把每一拍记下来，给 C# 版逐项比（Tools/RulesCheck）。
//
//   node golden.ts 输出文件.jsonl          全套（约 34 MB，不进仓库；要跑一分多钟）
//   node golden.ts 输出文件.jsonl --small  小样（1 MB 以内，仓库里那份就是它）
//
// 一行一场。玩家由一个假人操作：它按过什么、第几帧按的都记下来，C# 那边照着原样再按一遍。
// 每一分结束时还带一个指纹：把两个人和球的全部状态、每一帧、每一位都搅进去，指纹一样就是从头到尾一位不差

import { type Body, base, move, newBody, timeTo } from '../../web/src/game/body.ts';
import { cloneOf, EVEN, type Habit, HabitLog, strengthOf } from '../../web/src/game/clone.ts';
import { BACK_NAMES, BACKS, BODY, BODY_GROUPS, BUILDS, FRONT_NAMES, FRONTS, hairOf, hairs, pack, shuffle, shuffleBody, STREAKS, unpack, withBand, withBuild, withHair } from '../../web/src/game/features.ts';
import { CUPS, type CupId, ended, enter, field, foe as nextFoe, place, played, purseOf, shelve, type Shelf, unlocked } from '../../web/src/game/cup.ts';
import { bedOf, gain, pitchOf, smashAt, steady, stray, STRINGS, sweetSpot } from '../../web/src/game/strings.ts';
import { Course, pupil, teacher } from '../../web/src/game/course.ts';
import { Drill, DRILLS, type DrillId, feeder, trainee } from '../../web/src/game/drills.ts';
import { aimOf, padAim, standAt } from '../../web/src/game/input.ts';
import { earned, OUTFIT, RACKETS, SHIRTS, SHOES } from '../../web/src/game/kit.ts';
import { type Ack, Line, type Sent } from '../../web/src/game/line.ts';
import { type Fighter, type GameEvent, killChance, Match, type Reason, timing, windowOf, type Wire } from '../../web/src/game/match.ts';
import { at, flattest, fly, lob, vec } from '../../web/src/game/physics.ts';
import { ease } from '../../web/src/game/progress.ts';
import { level, overall, type Ratings, RATINGS, skillOf, trainCost } from '../../web/src/game/ratings.ts';
import type { Look, Rival, Skill } from '../../web/src/game/rivals.ts';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, ROSTER } from '../../web/src/game/roster.ts';
import { cordChance, type Intent, scatter, serveSpot, spotOf, type Stroke } from '../../web/src/game/strokes.ts';
import { because, strokeName } from '../../web/src/game/words.ts';

type Cell = number | string | null;
type Row = (Cell | object)[];

export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const flag = (b: unknown) => (b ? 1 : 0);
const SKILL = ['agility', 'stamina', 'reaction', 'spread', 'touch', 'smash', 'strength', 'jump', 'defence', 'eager', 'sense', 'reads', 'hold'] as const;
const skillRow = (s: Skill): Cell[] => [...SKILL.map((k) => s[k]), s.backhand ?? null, s.bed?.k ?? null, s.bed?.wide ?? null];

// ———— 一场怎么开

export interface Setup {
  id: string;
  seed: number;
  /** 对手：第几个；连输几场以后放水；或者别人的克隆体 */
  foe: number;
  losses?: number;
  twin?: { rating: number; player: string; racket: string; string: string; tension: number; shoes: string; habit: Partial<Habit> };
  /** 自己：哪位球员、什么装备、练了多少；even = 拉平到 82 */
  me?: { player: string; racket: string; string: string; tension: number; shoes: string; trained: Partial<Ratings>; even: boolean };
  /** 两边都是电脑 */
  demo?: number;
  target: number;
  /** 一帧几秒、忽长忽短多少、要不要像真的那样切成不超过 1/120 秒的小步 */
  frame: number;
  jitter: number;
  split: boolean;
  /** 假人的脾气 */
  pilot?: { seed: number; noise: number; jump: number; pause: number; feint: number; place: number; early: number; aim: number; patient: boolean };
  /** 联机：是不是我先发球 */
  first?: boolean;
}

function foeOf(s: Setup): Rival {
  if (s.twin) return cloneOf({ name: 'x', rating: s.twin.rating, level: 5, outfit: { ...OUTFIT, player: s.twin.player, racket: s.twin.racket, string: s.twin.string, tension: s.twin.tension, shoes: s.twin.shoes }, trained: {}, habit: s.twin.habit });
  return s.losses ? ease(OPPONENTS[s.foe], s.losses) : OPPONENTS[s.foe];
}

const mineOf = (s: NonNullable<Setup['me']>) => {
  const r = ratingsOf({ ...OUTFIT, player: s.player, racket: s.racket, shoes: s.shoes }, s.trained);
  return humanSkill(s.even ? level(r, EVEN) : r, s);
};

export function open(s: Setup): Match {
  const random = seeded(s.seed);
  if (s.demo !== undefined) return new Match(foeOf(s), { random, target: s.target, demo: OPPONENTS[s.demo] });
  return new Match(foeOf(s), {
    random, target: s.target, ...(s.me ? { human: mineOf(s.me), hand: playerOf(s.me.player).hand } : {}), ...(s.first === undefined ? {} : { online: { first: s.first } }),
  });
}

// ———— 指纹

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/** 把一个数的六十四位搅进去。−0 当 0，没有的当 −12345 */
function stir(h: number, x: number | null | undefined) {
  f64[0] = (x ?? -12345) + 0;
  h = Math.imul(h ^ u32[0], 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15) ^ u32[1], 0x9e3779b1);
  return h ^ (h >>> 13);
}

function print(h: number, m: Match) {
  for (const x of [m.clock, m.hitAt, m.hitter, m.server, m.wait, m.streak, m.habit.deep, m.habit.soft, m.habit.right, m.score[1], m.score[-1], m.shuttle.p.x, m.shuttle.p.y, m.shuttle.p.z, m.shuttle.v.x, m.shuttle.v.y, m.shuttle.v.z]) h = stir(h, x);
  for (const x of [m.due, m.hot, m.matchPoint ?? 0, flag(m.canPause), flag(m.canJump), flag(m.tumbling)]) h = stir(h, x);
  for (const f of [m.me, m.foe] as Fighter[]) {
    const b = f.body;
    for (const x of [b.r, b.d, b.vr, b.vd, b.yaw, b.turned, b.hips, b.legs, b.tank, b.agility, b.run, f.stuck, f.react, f.shuttle, f.air, f.up, f.hard, f.leap, f.heavy, f.burst, f.wary, f.bet, f.cut]) h = stir(h, x);
    for (const x of [flag(f.dive), flag(f.hold), flag(f.tight), flag(f.landing), flag(f.held), flag(f.fooled)]) h = stir(h, x);
    const c = f.contact;
    if (c) for (const x of [c.t, c.p.x, c.p.y, c.p.z, c.incoming, c.spot.r, c.spot.d, c.stretch, c.spare, flag(c.cut), flag(c.leap)]) h = stir(h, x);
    const w = f.swing;
    if (w) for (const x of [w.t, w.aim, w.quality, w.off, w.flat, flag(w.held)]) h = stir(h, x);
    if (f.decoy) h = stir(stir(h, f.decoy.spot.r), f.decoy.until);
    if (f.wish) h = stir(stir(h, f.wish.r), f.wish.d);
  }
  return h;
}

// ———— 事件 → 一行数

function row(m: Match, e: GameEvent): Cell[] {
  switch (e.type) {
    case 'hit': {
      const { shot, p } = e;
      const { flight: f, v } = shot;
      return ['hit', e.side, shot.stroke, shot.intent, e.grip, e.clean, flag(e.dive), flag(e.cut), flag(e.held), flag(e.late), flag(shot.cord), e.off,
        m.clock, p.x, p.y, p.z, v.x, v.y, v.z, e.kmh, e.quality, e.stretch, e.hard, shot.target.r, shot.target.d,
        f.clearance, f.crossing, f.end, f.land.x, f.land.y, f.land.z, f.samples.length,
        ...[0.2, 0.5, 0.8].flatMap((k) => { const s = at(f, f.end * k); return [s.p.x, s.p.y, s.p.z, s.v.x, s.v.y, s.v.z]; }),
        m.score[1], m.score[-1], m.me.body.legs, m.foe.body.legs, m.me.body.r, m.me.body.d, m.foe.body.r, m.foe.body.d];
    }
    case 'swing': return ['swing', e.side, flag(e.miss), e.why ?? null];
    case 'bet': return ['bet', flag(e.right)];
    case 'tape': return ['tape', e.side, e.p.x, e.p.y, e.p.z, flag(e.over), flag(e.cord)];
    case 'netted': return ['netted', e.p.x, e.p.y, e.p.z];
    case 'bounce': return ['bounce', e.p.x, e.p.y, e.p.z, flag(e.in), e.near, e.speed];
    case 'point': return ['point', e.to, e.reason, e.shots.length, ...e.shots.slice(-3).flatMap((s) => [s.aim, s.to.x, s.to.z, s.ran, s.legs, s.own, s.spin, s.height, flag(s.cut), flag(s.fooled)])];
    case 'serve': return ['serve', e.side];
    case 'over': return ['over', e.winner];
  }
}

// ———— 假人

const INTENTS: Intent[] = ['deep', 'attack', 'soft'];

/** 看着球、差几十毫秒地按。act 里做的每件事都记进 log：[第几帧, 做什么, 参数…, 结果] */
class Pilot {
  private r: () => number;
  private seen = -1;
  private off = 0;
  private want = { jump: false, pause: false, feint: false, early: false, dir: { x: 0, y: 0 }, trick: 0 };
  private ready = 0;
  private skipAt = 0;
  private o: NonNullable<Setup['pilot']>;
  constructor(o: NonNullable<Setup['pilot']>) {
    this.o = o;
    this.r = seeded(o.seed);
  }

  act(m: Match, log: (name: string, ...args: (Cell | object)[]) => void) {
    const { r, o } = this;
    const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
    const dir = () => (r() < o.aim ? { x: pick([-1, 0, 1]), y: pick([-1, 0, 1]) } : { x: 0, y: 0 });
    if (m.phase === 'dead') {
      if (this.skipAt === 0) this.skipAt = r() * 2.5;
      if (m.wait > 0 && m.wait < this.skipAt) {
        m.skip();
        log('skip');
      }
      return;
    }
    this.skipAt = 0;
    if (m.phase === 'ready') {
      if (m.server !== 1 || m.serving || m.wait > 0.3) return;
      if (this.ready++ < 6) return;
      this.ready = 0;
      const d = dir();
      const [intent, aim] = [pick(INTENTS), d.x || r() * 2 - 1];
      log('press', intent, aim, 0, 0, null, null, null, d.y, flag(m.press(intent, aim, false, 0, undefined, undefined, d.y)));
      return;
    }
    if (m.phase !== 'rally') return;
    if (m.hitter === 1) {
      if (m.since > 0.25 && m.since < 0.3 && !m.me.wish && r() < o.place) {
        const s = standAt({ x: pick([-1, 0, 1]), y: pick([-1, 0, 1]) });
        m.place(s);
        log('place', s.r, s.d);
        if (r() < 0.05) {
          m.place(null);
          log('place', null, null);
        }
      }
      if (r() < 0.01) {
        const s = m.bound(m.me, 0.5);
        log('bound', 1, 0.5, s.r, s.d);
      }
      return;
    }
    if (this.seen !== m.hitAt) {
      this.seen = m.hitAt;
      this.off = (r() + r() - 1) * o.noise;
      this.want = { jump: r() < o.jump, pause: r() < o.pause, feint: r() < o.feint, early: r() < o.early, dir: dir(), trick: pick([-0.9, 0.9]) };
      if (r() < 0.1) {
        m.hold(true);
        log('hold', 1);
      }
      if (r() < 0.05) {
        const s = m.bound(m.foe, 0.4);
        log('bound', -1, 0.4, s.r, s.d);
      }
    }
    const c = m.me.contact;
    if (m.me.swing) return;
    const w = this.want;
    if (w.early && c && m.since > c.t - 0.45) {
      w.early = false;
      log('press', 'deep', 0, 0, 0, null, null, null, 0, flag(m.press('deep', 0)));
      return;
    }
    if (!c) {
      if (r() < 0.02) log('press', 'soft', 0.5, 0, 0, null, null, null, 0, flag(m.press('soft', 0.5)));
      return;
    }
    if (w.jump && m.canJump) {
      w.jump = false;
      log('jump', flag(m.jump()));
      return;
    }
    if (w.pause && m.canPause && c.t - m.since < 0.16) {
      w.pause = false;
      log('pause', w.trick, flag(m.pause(w.trick)));
      return;
    }
    const left = c.t - m.since;
    if (w.feint && left < 0.4) {
      const aim = left > 0.12 ? w.trick : -w.trick;
      m.show('attack', aim);
      log('show', 'attack', aim);
    }
    if (left > 0.02 - this.off) return;
    const s = m.choices!;
    const roll = r();
    const intent: Intent = c.p.y > 2.05 ? (roll < 0.5 || c.leap ? 'attack' : roll < 0.75 ? 'soft' : 'deep') : roll < 0.45 ? 'soft' : roll < 0.9 ? 'deep' : 'attack';
    const d = w.feint || m.me.held ? { x: -w.trick, y: 0 } : w.dir;
    const aim = d.x || (m.foe.body.r > 0.25 ? 0.6 : m.foe.body.r < -0.25 ? -0.6 : r() * 2 - 1);
    const target = r() < 0.75 ? spotOf(s[intent], aim, d.y) : undefined;
    const flat = r() < 0.75 ? (d.y > 0 ? 0 : d.y < 0 ? 0.85 : 0.45) : undefined;
    const ago = r() < 0.3 ? r() * 0.08 : 0;
    const held = r() < 0.1;
    if (o.patient) {
      m.patient = true;
      log('patient', 1);
    }
    log('press', intent, aim, flag(held), ago, target?.r ?? null, target?.d ?? null, flat ?? null, 0, flag(m.press(intent, aim, held, ago, target, flat)));
    if (o.patient) {
      m.patient = false;
      log('patient', 0);
    }
  }
}

// ———— 打一场

interface Game extends Setup {
  kind: 'game';
  inputs: Row[];
  events: Row[];
  wires: Wire[];
  frames: number;
  score: [number, number];
  print: number;
  habit: Cell[];
  skills: Cell[];
}

/** 一场正在打的比赛和它的记录 */
class Table {
  readonly m: Match;
  readonly game: Game;
  private pilot: Pilot | null;
  private tick: () => number;
  private habit = new HabitLog();
  private h = 1;
  constructor(s: Setup) {
    this.m = open(s);
    this.pilot = s.pilot ? new Pilot(s.pilot) : null;
    this.tick = seeded(s.seed ^ 0x5bd1e995);
    this.game = { kind: 'game', ...s, inputs: [], events: [], wires: [], frames: 0, score: [0, 0], print: 0, habit: [], skills: [...skillRow(this.m.me.skill), ...skillRow(this.m.foe.skill)] };
  }

  frame() {
    const { m, game } = this;
    const dt = game.frame * (1 + game.jitter * (this.tick() - 0.5));
    const n = game.split ? Math.max(1, Math.ceil(dt * 120)) : 1;
    for (let i = 0; i < n; i++) m.step(dt / n);
    this.h = print(this.h, m);
    for (const e of m.take()) {
      this.habit.add(e);
      game.events.push([game.frames, ...row(m, e), ...(e.type === 'point' ? [this.h >>> 0] : [])]);
    }
    this.pilot?.act(m, (name, ...args) => this.input(name, ...args));
  }

  input(name: string, ...args: (Cell | object)[]) {
    this.game.inputs.push([this.game.frames, name, ...args]);
  }

  close(): Game {
    const { m, game } = this;
    game.score = [m.score[1], m.score[-1]];
    game.print = this.h >>> 0;
    const h = this.habit.habit;
    game.habit = h ? (['clear', 'drop', 'smash', 'lift', 'soft', 'drive', 'jump', 'cross', 'body', 'hold', 'good'] as const).map((k) => h[k] ?? null) : [];
    return game;
  }
}

export function play(s: Setup): Game {
  const t = new Table(s);
  for (; t.game.frames < 60 * 1500 && t.m.phase !== 'over'; t.game.frames++) t.frame();
  return t.close();
}

/** 联机的一对：两边各算各的，中间的网络有延迟、会丢、会乱。收到的消息也算这一边的操作 */
export function pair(a: Setup, b: Setup, loss: number, slow: number): Game[] {
  const tables = [new Table(a), new Table(b)];
  const net = seeded(a.seed + 1);
  const mail: { at: number; to: number; wire: Sent<Wire> | Ack }[] = [];
  let t = 0;
  const lines = tables.map((_, i) => new Line<Wire>((m) => {
    if (net() >= loss) mail.push({ at: t + slow + net() * slow, to: 1 - i, wire: JSON.parse(JSON.stringify(m)) });
  }, ['serve', 'hit', 'point'], () => t));
  for (; t < 900 && tables.some((x) => x.m.phase !== 'over'); t += 1 / 60) {
    tables.forEach((x, i) => {
      x.frame();
      if (x.game.frames % 150 === 149) {
        x.m.lag += (slow * 3 - x.m.lag) * 0.4;
        x.input('lag', x.m.lag);
      }
      for (const wire of x.m.wires.splice(0)) {
        x.game.wires.push(JSON.parse(JSON.stringify(wire)));
        lines[i].send(wire);
      }
      lines[i].nudge();
    });
    for (let i = 0; i < mail.length; ) {
      if (mail[i].at > t) i++;
      else {
        const [m] = mail.splice(i, 1);
        for (const wire of lines[m.to].hear(m.wire)) {
          tables[m.to].m.receive(wire);
          const { n: _n, a: _a, ...plain } = wire as Sent<Wire>;
          tables[m.to].input('wire', plain);
        }
      }
    }
    for (const x of tables) x.game.frames++;
  }
  // 最后一帧以后才发出来的也算上
  for (const x of tables) x.game.wires.push(...x.m.wires.splice(0).map((w) => JSON.parse(JSON.stringify(w)) as Wire));
  return tables.map((x) => x.close());
}

// ———— 出题

const round = (n: number, k = 1000) => Math.round(n * k) / k;

export function* setups(small: boolean): Generator<Setup | { pair: [Setup, Setup]; loss: number; slow: number }> {
  const r = seeded(20261228);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const frames = () => pick([{ frame: 1 / 60, jitter: 0, split: true }, { frame: 1 / 60, jitter: 0, split: false }, { frame: 1 / 120, jitter: 0, split: true }, { frame: 1 / 60, jitter: 0.6, split: true }, { frame: 1 / 30, jitter: 0.4, split: true }]);
  const pilot = (patient = false) => ({ seed: Math.floor(r() * 1e9), noise: round(0.04 + r() * 0.14), jump: round(r()), pause: round(r() * 0.6), feint: round(r() * 0.4), place: round(r() * 0.8), early: round(r() * 0.15), aim: round(r()), patient });
  const kit = () => ({ player: pick(ROSTER).id, racket: pick(RACKETS).id, string: pick(STRINGS).id, tension: 18 + Math.floor(r() * 15), shoes: pick(SHOES).id });
  const me = (even = false) => ({ ...kit(), trained: r() < 0.5 ? {} : Object.fromEntries(RATINGS.map((k) => [k, Math.floor(r() * 45)])), even });
  const habit = (): Partial<Habit> => (r() < 0.2 ? {} : { clear: round(r()), drop: round(r()), smash: round(r()), lift: round(r()), soft: round(r()), drive: round(r()), ...(r() < 0.5 ? { jump: round(r()) } : {}), cross: round(r()), body: round(r() * 0.5), hold: round(r() * 0.5), good: round(0.5 + r() * 0.5) });
  const seed = () => Math.floor(r() * 4294967295);
  const count = small ? { solo: 4, twin: 1, demo: 1, taught: 1, pairs: 1 } : { solo: 150, twin: 25, demo: 25, taught: 8, pairs: 16 };
  const target = () => (small ? 5 : pick([5, 11, 11, 11, 11, 11, 11, 21]));
  for (let i = 0; i < count.solo; i++) yield { id: `solo-${i}`, seed: seed(), foe: small ? [2, 8, 11, 14][i] : i % OPPONENTS.length, ...(i % 7 === 3 ? { losses: 2 + (i % 3) } : {}), ...(i % 10 === 5 ? {} : { me: me(i % 4 === 0) }), target: target(), ...frames(), pilot: pilot() };
  for (let i = 0; i < count.twin; i++) yield { id: `twin-${i}`, seed: seed(), foe: 0, twin: { rating: Math.floor(r() * 1600), ...kit(), habit: habit() }, me: me(true), target: target(), ...frames(), pilot: pilot() };
  for (let i = 0; i < count.demo; i++) yield { id: `demo-${i}`, seed: seed(), foe: Math.floor(r() * OPPONENTS.length), demo: Math.floor(r() * OPPONENTS.length), target: target(), ...frames() };
  for (let i = 0; i < count.taught; i++) yield { id: `taught-${i}`, seed: seed(), foe: Math.floor(r() * OPPONENTS.length), target: 5, ...frames(), pilot: pilot(true) };
  for (let i = 0; i < count.pairs; i++) {
    const [a, b] = [me(true), me(true)];
    const s = (id: string, mine: typeof a, theirs: typeof a, first: boolean): Setup => ({ id, seed: seed(), foe: 0, twin: { rating: 0, player: theirs.player, racket: theirs.racket, string: theirs.string, tension: theirs.tension, shoes: theirs.shoes, habit: {} }, me: mine, target: small ? 5 : pick([5, 11]), frame: 1 / 60, jitter: 0, split: true, pilot: pilot(), first });
    const one = s(`net-${i}a`, a, b, true);
    yield { pair: [one, { ...s(`net-${i}b`, b, a, false), target: one.target }], loss: i % 3 ? 0 : 0.2, slow: i % 3 ? 0.05 : 0.15 };
  }
}

// ———— 单个函数

export function units(small: boolean) {
  const r = seeded(77);
  const cases: [string, Cell[], Cell[]][] = [];
  const add = (name: string, args: Cell[], result: Cell[]) => cases.push([name, args, result]);
  const many = small ? 6 : 200;
  const ratings = (): Ratings => Object.fromEntries(RATINGS.map((k) => [k, Math.floor(20 + r() * 80)])) as unknown as Ratings;
  const flat = (x: Ratings) => RATINGS.map((k) => x[k]);
  const looks = (l: Look): Cell[] => [l.who ?? null, l.name ?? null, l.number ?? null, l.eye ?? null, l.skin, l.hair, l.cut, l.shirt, l.trim, l.shorts, l.shoes, l.print ?? null, l.dye ?? null, l.accent ?? null, l.gum ?? null, l.height, l.front ?? null, l.back ?? null, l.streak ?? null, ...Object.values(hairOf(l)), ...BODY.slice(1).map((k) => (l.shape as Record<string, number> | undefined)?.[k] ?? 0), l.face?.eyes ?? null, l.face?.extra ?? null];
  OPPONENTS.forEach((o, i) => add('opponent', [i], [o.level, o.name, o.hand, o.line, o.style ?? null, ...looks(o.look), ...skillRow(o.skill), ...(['clear', 'smash', 'jump-smash', 'drop', 'drive', 'push', 'kill', 'lift', 'net', 'block', 'cross', 'body', 'repeat'] as const).map((k) => o.taste[k] ?? null)]));
  ROSTER.forEach((p, i) => add('player', [i], [p.id, p.name, p.tier, p.hand, p.line, p.style, p.price, p.backhand ?? null, overall(p.ratings), ...flat(p.ratings), ...looks(p.look)]));
  for (const x of RACKETS) add('racket', [x.id], [x.name, x.line, x.frame, x.accent, x.grip, x.price, ...RATINGS.map((k) => x.add[k] ?? 0)]);
  for (const x of STRINGS) add('string', [x.id], [x.name, x.line, x.price, x.gauge, x.color, x.smash, x.pace, x.spread, x.miss]);
  for (const c of CUPS) for (let i = 0; i < (small ? 4 : 60); i++) {
    // 一站从报名打到底：每一轮还剩谁、别的场几比几、下一场打谁
    const seed = Math.floor(r() * 4294967296);
    let run = enter(c, [5, 11, 21][i % 3], seed);
    const said: Cell[] = [...run.draw];
    const scores: number[] = [];
    while (!ended(run)) {
      const mine = r() < 0.75;
      const [a, b] = mine ? [run.target, Math.floor(r() * (run.target - 1))] : [Math.floor(r() * (run.target - 1)), run.target];
      scores.push(a, b);
      said.push(nextFoe(run)!.level);
      run = played(run, a, b);
      said.push(...field(run), ...run.results.at(-1)!.flat());
    }
    const at = place(run)!;
    let shelf: Shelf = shelve({}, run);
    shelf = shelve(shelf, run);
    const next = CUPS[CUPS.indexOf(c) + 1]?.id as CupId | undefined;
    add('cup', [c.id, run.target, seed, ...scores], [...said, at, purseOf(c, at, run.target), shelf[c.id]!.wins, shelf[c.id]!.best, flag(next && unlocked(next, shelf))]);
  }
  for (const x of SHOES) add('shoes', [x.id], [x.name, x.line, x.color, x.accent, x.gum, x.price, ...RATINGS.map((k) => x.add[k] ?? 0)]);
  for (const x of SHIRTS) add('shirt', [x.id], [x.name, x.shirt, x.dye, x.print, x.trim, x.shorts, x.price]);
  for (const k of Object.keys(strokeName) as Stroke[]) add('stroke', [k], [strokeName[k]]);
  for (const k of Object.keys(because) as (keyof typeof because)[]) add('because', [k], [because[k]]);
  add('features', [], [...FRONTS, ...FRONTS.map((k) => FRONT_NAMES[k]), ...BACKS, ...BACKS.map((k) => BACK_NAMES[k]), ...STREAKS, ...BODY, ...BUILDS.map((b) => b[0]), ...BODY_GROUPS.flatMap(([name, view, sliders]) => [name, view, ...sliders.flat()])]);
  for (let i = 0; i < many; i++) {
    const x = ratings();
    add('skill', flat(x), [...skillRow(skillOf(x)), overall(x), ...flat(level(x, 82))]);
    const seed = Math.floor(r() * 1e9);
    const dice = seeded(seed);
    const plain = shuffle(dice);
    const man = i % 3 ? shuffleBody(plain, dice) : plain;
    const face = pack(man);
    add('hair', [face, i], [...hairs(man), pack(withHair(man, 'front', i % FRONTS.length)), pack(withHair(unpack(face), 'back', i % BACKS.length)), pack(withBand(man, i % 2 === 0)), pack(withBuild(man, BUILDS[i % BUILDS.length][1]))]);
    const o = { ...OUTFIT, player: ROSTER[i % ROSTER.length].id, shoes: SHOES[i % SHOES.length].id, shirt: SHIRTS[i % SHIRTS.length].id, face };
    add('look', [seed, o.player, o.shoes, o.shirt, i % 3], [face, ...looks(lookOf(o)), apart(lookOf(o), lookOf(o)).shirt]);
    const rating = round(r() * 1700 - 100);
    add('strength', [rating], skillRow(strengthOf(rating)));
    const t = { from: 2 + r() * 5, jump: r() < 0.5, spring: r(), quality: r(), speed: 40 + r() * 100, wide: r() * 2.5, defence: r(), away: r() * 3, legs: r(), fooled: r() < 0.3, close: r() < 0.2, ready: r() };
    add('kill', [t.from, flag(t.jump), t.spring, t.quality, t.speed, t.wide, t.defence, t.away, t.legs, flag(t.fooled), flag(t.close), t.ready], [killChance(t)]);
    const [off, hard, heavy] = [r() * 0.8 - 0.4, r(), r() < 0.5 ? 0 : r()];
    const strung = { string: STRINGS[i % STRINGS.length].id, tension: 16 + Math.floor(r() * 19) };
    const bed = bedOf(strung);
    if (bed) add('bed', [strung.string, strung.tension, hard, 0.6 + heavy * 0.5], [bed.k, bed.wide, gain(bed, hard, 0.6 + heavy * 0.5), stray(bed), steady(bed), sweetSpot(bed), pitchOf(strung), smashAt({ smash: 100, strength: 0.9, bed }, hard)]);
    const w = windowOf(hard, heavy, bed);
    add('timing', [off, hard, heavy, strung.string, strung.tension], [timing(off, hard, heavy, bed), w.clean, w.good, w.early, w.late]);
    const e = [Math.floor(r() * 22), flag(r() < 0.5), 1 + Math.floor(r() * 15), [5, 11, 21][i % 3], Math.floor(r() * 80) - 40];
    add('earned', e, [earned(e[0], !!e[1], e[2], e[3], e[4])]);
    const [from, plus] = [50 + Math.floor(r() * 40), Math.floor(r() * 20)];
    add('cost', [from, plus], [trainCost(from, plus)]);
    const [dx, dy, u, v] = [r() * 60 - 30, r() * 60 - 30, r() * 1.4 - 0.2, r() * 1.4 - 0.2];
    const pad = padAim(u, v);
    add('aim', [dx, dy, u, v], [aimOf(dx, dy), pad.x, pad.y]);
    const [spread, quality, stretch, tired] = [0.28 + r(), r(), r(), r()];
    const box = r() < 0.5 ? 1 : -1;
    const spot = serveSpot(box, r() < 0.5, dx / 30, dy / 30);
    add('cord', [spread, quality, stretch, tired], [cordChance(spread, quality, stretch, tired), scatter({ legs: 1 - tired } as Body, spread), scatter({ legs: 1 - tired } as Body, spread, true)]);
    add('serve', [box, spot.d > 4 ? 1 : 0, dx / 30, dy / 30], [spot.r, spot.d]);
    const p = vec(r() * 5 - 2.5, 0.3 + r() * 2.6, 0.4 + r() * 6);
    const to = vec(r() * 5 - 2.5, 0, -(0.4 + r() * 6));
    const [angle, cap, margin] = [r() * 1.2, 20 + r() * 100, r() * 0.2];
    const high = lob(p, to, angle, cap);
    const low = flattest(p, to, { cap, margin });
    add('lob', [p.x, p.y, p.z, to.x, to.z, angle, cap], high ? [high.speed, high.v.x, high.v.y, high.v.z, high.flight.end, high.flight.clearance] : []);
    add('flat', [p.x, p.y, p.z, to.x, to.z, cap, margin], low ? [low.speed, low.elevation, low.flight.end, low.flight.clearance] : []);
    const free = fly(p, vec(r() * 20 - 10, r() * 30 - 10, -r() * 90));
    const s0 = free.samples[0].v;
    add('fly', [p.x, p.y, p.z, s0.x, s0.y, s0.z], [free.samples.length, free.clearance, free.crossing, free.end, free.land.x, free.land.z]);
    const b = { ...newBody(1, 1, 0.5 + r() * 0.6, 0.8 + r()), r: r() * 4 - 2, d: 1 + r() * 5, vr: r() * 4 - 2, vd: r() * 4 - 2, yaw: r() * 160 - 80, turned: 1, hips: r(), legs: r() };
    const goal = { r: r() * 4 - 2, d: 1 + r() * 5 };
    const args = [b.agility, b.stamina, b.r, b.d, b.vr, b.vd, b.yaw, b.hips, b.legs, goal.r, goal.d];
    const time = timeTo(b, goal, 72);
    for (let k = 0; k < 40; k++) move(b, goal, 72, 1 / 60);
    const home = base(INTENTS[i % 3], b.r, i % 2 === 0);
    add('body', [...args, i], [Number.isFinite(time) ? time : null, b.r, b.d, b.vr, b.vd, b.yaw, b.hips, b.legs, b.run, home.r, home.d]);
  }
  for (const code of ['', 'x', '1.2.3', '2.0.0.1.0.0.0', '7.8.5.6.4.6.7', '8.0.0.0.0.0.0', '......', '1.1.1.1.1.1.-1', '1.1.1.1.1.1.1.5', '1.2.3.4.4.5.6.99.3.0.10.10.10.10.10.10.10.10.10.10.10.10.10.10.10.10.10.10', '1.2.3.4.4.5.6.40.x.99.0.20.21.-1..5.10.10.10.10.10.10.10.10.10.10.10.10.3', '8.2.3.4.4.5.6.1.1.1.0.20.2.1.7.5.10.10.10.10.10.10.10.10.10.10.10.10.3']) add('face', [code], [pack(unpack(code))]);
  // JS 自己的函数，逐位比
  const M: [string, () => number[], (...a: number[]) => number][] = [
    ['sin', () => [r() * 12 - 6], Math.sin], ['cos', () => [r() * 12 - 6], Math.cos], ['exp', () => [r() * 40 - 30], Math.exp], ['log', () => [r()], Math.log],
    ['pow', () => [r() * 1.2, r() * 2], Math.pow], ['atan2', () => [r() * 8 - 4, r() * 8 - 2], Math.atan2], ['hypot', () => [r() * 20 - 10, r() * 20 - 10, r() * 20 - 10], Math.hypot], ['round', () => [Math.floor(r() * 40) / 2 - 10], Math.round],
  ];
  for (const [name, args, f] of M) for (let i = 0; i < (small ? 40 : 4000); i++) {
    const a = args();
    add(name, a, [f(...a) + 0]);
  }
  return { kind: 'units', cases };
}

/** 传话筒：发、收、隔一会儿催一次，乱着来。每一步之后送出去了什么、可以处理什么 */
export function lines(small: boolean) {
  const r = seeded(5);
  let t = 0;
  let out: (Sent<{ k: string; id: number }> | Ack)[] = [];
  const line = new Line<{ k: string; id: number }>((m) => out.push(m), ['must'], () => t);
  const steps: Row[] = [];
  for (let i = 0; i < (small ? 60 : 1500); i++) {
    t += r() * 0.1;
    out = [];
    const x = r();
    let got: { id: number }[] = [];
    let op: Row;
    if (x < 0.3) {
      op = ['send', r() < 0.6 ? 'must' : 'small', i];
      line.send({ k: op[1] as string, id: i });
    } else if (x < 0.5) {
      op = ['nudge'];
      line.nudge();
    } else if (x < 0.65) {
      op = ['ack', 1 + Math.floor(r() * (1 + i * 0.2))];
      got = line.hear({ k: 'ack', n: op[1] as number });
    } else if (x < 0.75) {
      op = ['small', i, Math.floor(r() * (1 + i * 0.12))];
      got = line.hear({ k: 'small', id: i, a: op[2] as number });
    } else {
      op = ['must', i, 1 + Math.floor(i * 0.12) + Math.floor(r() * 5) - 2];
      got = line.hear({ k: 'must', id: i, n: op[2] as number });
    }
    steps.push([t, op, out.map((m) => ('id' in m ? [m.id, m.n ?? null, m.a ?? null] : [null, (m as Ack).n, null])), got.map((m) => m.id)]);
  }
  return { kind: 'line', steps };
}

/** 真机自检的三场（SelfCheck.cs）：两边都是电脑。每场两个数：每一帧的全部状态；只看每一拍谁打的、什么球、怎么得的分 */
export function self() {
  // 先后和 C# 里 Stroke、Reason 两个枚举一样
  const strokes: Stroke[] = ['serve-low', 'serve-high', 'clear', 'smash', 'jump-smash', 'drop', 'drive', 'push', 'kill', 'lift', 'net', 'block'];
  const reasons: Reason[] = ['ace', 'wrong-foot', 'long-run', 'tired', 'smash', 'jump-smash', 'kill', 'drop', 'body', 'winner', 'into-net', 'out', 'spent', 'landing', 'whiff', 'short-clear', 'stretched', 'cut', 'fooled'];
  const games = [0, 1, 2].map((i) => {
    const m = new Match(OPPONENTS[14 - i], { random: seeded(i + 1), demo: OPPONENTS[9 + i], target: 5 });
    let [h, beats] = [1, 1];
    for (let k = 0; k < 60 * 600 && m.phase !== 'over'; k++) {
      m.step(1 / 60);
      for (const e of m.take()) {
        if (e.type === 'hit') beats = stir(stir(beats, e.side), strokes.indexOf(e.shot.stroke));
        if (e.type === 'point') beats = stir(stir(beats, e.to), 100 + reasons.indexOf(e.reason));
      }
      h = print(h, m);
    }
    return [h >>> 0, beats >>> 0];
  });
  return { kind: 'self', states: games.map((g) => g[0]), beats: games.map((g) => g[1]) };
}

/** 新手关：照着卡片做的新手，做到学完。clumsy = 每样第一次都做成别的 */
function learn(seed: number, touch: boolean, clumsy: boolean) {
  const m = new Match(teacher(OPPONENTS[seed % 5]), { random: seeded(seed), human: pupil(humanSkill(ratingsOf(OUTFIT, {}))) });
  const c = new Course(m, touch);
  m.coach = c;
  let [h, frames, slip] = [1, 0, clumsy];
  const steps: number[] = [0];
  for (; frames < 60 * 300 && c.step !== 'end'; frames++) {
    const speed = c.speed();
    m.step((1 / 60) * speed);
    for (const e of m.take()) c.take(e);
    h = print(h, m);
    if (steps.at(-1) !== c.at) {
      steps.push(c.at);
      slip = clumsy;
    }
    if (c.step === 'pick' && speed === 0) c.next();
    if (speed === 0 && m.hitter === 1 && c.move === 'stand') {
      m.place(standAt({ x: 0, y: 1 }));
      c.moved({ x: 0, y: 1 });
    }
    const ready = m.phase === 'ready' && m.server === 1 && m.wait <= 0 && !m.serving;
    const waiting = m.phase === 'rally' && m.hitter === -1 && !m.me.swing && m.due !== null;
    if (!ready && !(waiting && (m.due! < 0.07 || speed === 0))) continue;
    const go = (intent: Intent, x = 0, y = 0, spot = false) => {
      const target = m.phase === 'rally' && m.choices ? spotOf(m.choices[intent], x, y) : undefined;
      if (m.press(intent, x, false, 0, target, 0.45, y)) c.swung(x, spot);
    };
    if (slip && !ready) {
      slip = false;
      go(c.move === 'tap' ? 'deep' : 'soft');
    } else if (ready || c.move === 'tap') go('soft');
    else if (c.move === 'down') go('attack');
    else if (c.move === 'left' || c.move === 'right') go('deep', c.move === 'left' ? -1 : 1);
    else if (c.move === 'spot') go('deep', padAim(0.8, 0.2).x, padAim(0.8, 0.2).y, true);
    else if (c.move === 'hold') m.pause();
    else if (c.move === 'jump') m.jump();
    else go('deep');
  }
  return { seed, touch, clumsy, frames, steps, print: h >>> 0 };
}

/** 训练：一项一档练一次，按得忽早忽晚；地上那些球也搅进指纹 */
function drill(id: DrillId, level: number, seed: number) {
  const random = seeded(seed);
  const hand = seeded(seed + 77);
  const m = new Match(feeder(OPPONENTS[seed % 5]), { random, target: 99, human: trainee(humanSkill(ratingsOf(OUTFIT, {})), id) });
  const d = new Drill(m, id, level, random);
  m.train(d);
  let [h, frames, ball, late] = [1, 0, -1, 0];
  for (; frames < 60 * 90 && !d.done; frames++) {
    m.step(1 / 60);
    for (const e of m.take()) d.take(e);
    const z = d.zone;
    h = print(h, m);
    for (const b of m.loose) for (const x of [b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, flag(b.flight)]) h = stir(h, x);
    if (z) for (const x of [z.r0, z.r1, z.d0, z.d1]) h = stir(h, x);
    if (m.phase !== 'rally' || m.hitter !== -1 || m.me.swing || m.due === null) continue;
    if (ball !== m.hitAt) {
      ball = m.hitAt;
      late = (hand() - 0.4) * 0.3;
      if (hand() < 0.08) late = -9;
    }
    if (id === 'leap' && !m.me.leap && m.canJump) m.jump();
    if (id === 'hold' && !m.me.held && m.due < 0.6 && m.lingers) m.pause();
    if (m.due > 0.03 + late) continue;
    const intent: Intent = id === 'smash' || id === 'leap' ? 'attack' : id === 'net' || id === 'block' || (z && z.d0 < 1) ? 'soft' : 'deep';
    const mid = z ? (z.r0 + z.r1) / 2 : 0;
    const side = Math.abs(mid) > 0.2 ? -Math.sign(mid) * 0.88 : 0;
    m.press(intent, side, false, 0, m.choices ? spotOf(m.choices[intent], side, 0) : undefined, 0.45, 0);
  }
  return { id, level, seed, frames, hits: d.hits, faults: d.marks.map((k) => k.fault ?? 'none'), print: h >>> 0 };
}

export function* everything(small: boolean): Generator<object> {
  yield units(small);
  yield self();
  yield { kind: 'learn', runs: Array.from({ length: small ? 8 : 60 }, (_, i) => learn(i + 1, i % 2 === 0, i % 4 > 1)) };
  yield { kind: 'drills', runs: DRILLS.flatMap(({ id }) => [1, 2, 3].flatMap((level) => Array.from({ length: small ? 1 : 12 }, (_, i) => drill(id, level, 100 * level + i)))) };
  yield lines(small);
  for (const s of setups(small)) {
    if ('pair' in s) yield* pair(...s.pair, s.loss, s.slow);
    else yield play(s);
  }
}

if (typeof process === 'object' && process.argv[1]?.endsWith('golden.ts')) {
  const { closeSync, openSync, writeSync } = await import('node:fs');
  const small = process.argv.includes('--small');
  const file = openSync(process.argv[2], 'w');
  let [size, games, beats] = [0, 0, 0];
  for (const x of everything(small)) {
    size += writeSync(file, JSON.stringify(x) + '\n');
    if ('events' in x) [games, beats] = [games + 1, beats + (x.events as Row[]).filter((e) => e[1] === 'hit').length];
  }
  closeSync(file);
  console.log(`${games} 场，${beats} 拍，${(size / 1e6).toFixed(2)} MB`);
}
