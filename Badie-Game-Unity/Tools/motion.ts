// 动作的对照数据：让网页版真正的 Mover 跟着真正的比赛跑，把两个人每隔一会儿的全部姿势记下来，给 C# 版逐项比（Tools/MotionCheck）。
//
//   node motion.ts 输出文件.jsonl              全套（很大，不进仓库；要跑十来分钟，可以用下面的办法拆开）
//   node motion.ts 输出文件.jsonl --part 2/8   只跑八份里的第二份
//   node motion.ts 输出文件.jsonl --small      小样（1 MB 以内，仓库里那份就是它）
//
// 比赛和假人的操作借 golden.ts 的。一行一场：出场走过来 → 整场打完（带定帧）→ 回放最后一球 → 庆祝 → 再开一场站一会儿。
// 每一步都把全部姿势搅进一个指纹：指纹一样就是从头到尾一位不差；另外每隔几百步存一份原数，对不上时看差多少

import { readFileSync } from 'node:fs';
import type { Fighter, Match } from '../../web/src/game/match.ts';
import type { Athlete as Figure } from '../../web/src/game/scene/athlete.ts';
import type { Mover as Actor } from '../../web/src/game/scene/mover.ts';
import { open, pair, play, seeded, setups, type Setup } from './golden.ts';

// 网页的零件里有画布和下载：画布给个空的，下载改成读文件
const nothing: unknown = new Proxy(() => nothing, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
Object.assign(globalThis, {
  document: { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) },
  fetch: async (file: string) => new Response(readFileSync(file)),
});
const { Athlete, loadAthlete } = await import('../../web/src/game/scene/athlete.ts');
const { loadCheers, loadMoves, Mover } = await import('../../web/src/game/scene/mover.ts');
const { Reel } = await import('../../web/src/game/scene/replay.ts');
const { OUTFIT } = await import('../../web/src/game/kit.ts');
const { lookOf, playerOf } = await import('../../web/src/game/roster.ts');

const folder = new URL('../../web/public/game/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const [asset, moves, cheers] = await Promise.all([loadAthlete(`${folder}athlete.bin`), loadMoves(`${folder}moves.bin`), loadCheers(`${folder}cheers.bin`)]);

// 脚步表整个动作库只切一次，借的是头一个人的骨架：找个不上场的来
new Mover(new Athlete(asset, lookOf(OUTFIT)), moves);

const MOODS = ['calm', 'focus', 'effort', 'happy', 'tired'];

/** 一场里除了比赛本身还演些什么 */
interface Scene {
  /** 出场各走哪一段；null = 不看出场 */
  walk: [number, number] | null;
  /** 第一人称：不算自己的表情 */
  near: boolean;
  /** 打中以后定住几帧，多常定 */
  stop: number;
  often: number;
  tall: boolean;
  dance: string;
  /** 庆祝、再开一场各多少帧 */
  party: number;
  encore: number;
  every: number;
}

// ———— 一个人的全部样子 → 一行数。次序和 MotionCheck 里的一样

/* eslint-disable @typescript-eslint/no-explicit-any */
function show(m: Actor, tally: number[], out: number[]) {
  const a = m.figure as any;
  const v = (p: { x: number; y: number; z: number } | null) => (p ? out.push(p.x, p.y, p.z) : out.push(0, 0, 0));
  const q = (p: { x: number; y: number; z: number; w: number }) => out.push(p.x, p.y, p.z, p.w);
  a.rot.forEach(q);
  a.twists.forEach((t: any) => q(t.bone.quaternion));
  q(a.racket.quaternion);
  q(a.root.quaternion);
  a.pos.forEach(v);
  v(a.racket.position);
  v(a.root.position);
  v(a.root.scale);
  v(a.world(m.at.clone(), 0.6));
  a.bobs.forEach((b: any) => v(b.lag));
  v(m.eye);
  v(m.at);
  v(m.held);
  v(m.stray);
  const pull = a.materials.shirt.uniforms.pull.value;
  out.push(pull.x, pull.y, pull.z, pull.w, m.held ? 1 : 0, m.pinch, m.miss ?? -1, m.speed, m.sinceHit, m.planted(0) ? 1 : 0, m.planted(1) ? 1 : 0);
  out.push(MOODS.indexOf(a.shown[0]), a.shown[1], a.shown[2], ...tally);
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
function stir(h: number, x: number) {
  f64[0] = x + 0;
  h = Math.imul(h ^ u32[0], 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15) ^ u32[1], 0x9e3779b1);
  return h ^ (h >>> 13);
}

/** 正在演的一场 */
class Table {
  h = 1;
  steps = 0;
  samples: number[] = [];
  prints: number[] = [];
  people: Actor[];
  private scene: Scene;
  /** 脚步、落地加起来的数：一步都不能少 */
  private tallies = [0, 1].map(() => [0, 0, 0, 0, 0, 0, 0, 0, 0]);

  constructor(scene: Scene) {
    this.scene = scene;
    this.people = [0, 1].map(() => {
      const figure = new Athlete(asset, lookOf(OUTFIT)) as Figure & { shown: unknown[] };
      // 表情只要那三个数，不画
      figure.shown = ['calm', 1, 0];
      figure.materials.shirt.uniforms.pull.value.w = 0;
      figure.face.draw = (mood, open, gaze) => { figure.shown = [mood, open, gaze]; };
      return new Mover(figure, moves);
    });
  }

  /** 这一步完了：记下来 */
  mark(extra: number[] = []) {
    const row: number[] = [];
    this.people.forEach((m, i) => {
      const t = this.tallies[i];
      for (const s of m.steps) [s.weight, s.at.x, s.at.z, s.side, s.brake].reduce((k, x) => ((t[k] += x), k + 1), (t[0]++, 1));
      m.steps.length = 0;
      if (m.landed) [m.landed.x, m.landed.z].reduce((k, x) => ((t[k] += x), k + 1), (t[6]++, 7));
      m.landed = null;
      show(m, t, row);
    });
    row.push(...extra);
    while (row.length % 16) row.push(0);
    for (const x of row) this.h = stir(this.h, x);
    if (this.steps++ % this.scene.every) return;
    this.samples.push(row.length, ...row);
    this.prints.push(this.h >>> 0);
  }

  update(dt: number, m: Match) {
    this.people.forEach((x, i) => {
      x.update(dt, m, who(m, i));
    });
    this.people.forEach((x) => x.figure.sway(dt));
  }
}
const who = (m: Match, i: number): Fighter => (i ? m.foe : m.me);

/** 按记下来的操作再按一遍（golden.ts 的假人按过的） */
function act(m: Match, [, name, ...a]: any[]) {
  if (name === 'press') m.press(a[0], a[1], !!a[2], a[3], a[4] === null ? undefined : { r: a[4], d: a[5] }, a[6] ?? undefined, a[7]);
  else if (name === 'jump') m.jump();
  else if (name === 'pause') m.pause(a[0]);
  else if (name === 'skip') m.skip();
  else if (name === 'hold') m.hold(!!a[0]);
  else if (name === 'show') m.show(a[0], a[1]);
  else if (name === 'patient') m.patient = !!a[0];
  else if (name === 'lag') m.lag = a[0];
  else if (name === 'place') m.place(a[0] === null ? null : { r: a[0], d: a[1] });
  else if (name === 'bound') m.bound(m.who(a[0]), a[1]);
  else if (name === 'wire') m.receive(a[0]);
  else throw new Error(name);
}

function perform(s: Setup, inputs: any[][], frames: number, scene: Scene) {
  const t = new Table(scene);
  const [me, foe] = t.people;
  // Mover 挑等待动作、走开、眨眼都用它。three 造东西时也用，所以人都造好了再换
  Math.random = seeded(s.seed ^ 0x2545f491);
  const m = open(s);
  const outfit = s.me ? { ...OUTFIT, player: s.me.player, racket: s.me.racket, shoes: s.me.shoes } : OUTFIT;
  const seat = (m: Match) => {
    foe.figure.dress(m.rival.look);
    foe.style = m.rival.style ?? null;
    me.figure.dress(m.demo ? m.demo.look : lookOf(outfit));
    me.style = m.demo ? (m.demo.style ?? null) : playerOf(outfit.player).style;
    me.near = scene.near;
    me.reset();
    foe.reset();
  };
  seat(m);
  if (scene.walk) {
    for (const i of [1, 0]) {
      const long = t.people[i].parade(who(m, i), scene.walk[i]);
      if (!i) me.grin(m.clock);
      for (let x = 0; x < long; x += 1 / 60) {
        t.people[i].update(1 / 60, m, who(m, i));
        t.mark();
      }
    }
    me.reset();
    foe.reset();
  }
  const reel = new Reel();
  const tick = seeded(s.seed ^ 0x5bd1e995);
  const luck = seeded(s.seed + 7);
  let [next, played] = [0, false];
  for (let i = 0; i < frames; i++) {
    const dt = s.frame * (1 + s.jitter * (tick() - 0.5));
    const n = s.split ? Math.max(1, Math.ceil(dt * 120)) : 1;
    for (let k = 0; k < n; k++) m.step(dt / n);
    let hit = false;
    for (const e of m.take()) {
      if (e.type === 'hit') {
        t.people[e.side === 1 ? 0 : 1].struck(e.p, e.grip, e.shot.stroke, m.clock);
        reel.struck(m.clock, e.p, e.side);
        hit = true;
      } else if (e.type === 'point') t.people.forEach((x, k) => x.react(e.to === (k ? -1 : 1), m.clock));
    }
    for (; next < inputs.length && inputs[next][0] === i; next++) act(m, inputs[next]);
    m.wires.length = 0;
    t.update(dt, m);
    if (m.phase !== 'ready') reel.record(m.clock, [me.figure, foe.figure], m.shuttle.p);
    t.mark();
    if (hit && luck() < scene.often) for (let k = 0; k < scene.stop; k++) {
      t.update(0, m);
      t.mark();
    }
    // 一场打完，最后一球慢放一遍
    if (m.phase === 'dead' && m.wait < 1.5 && m.done && !played) {
      played = true;
      if (reel.start(m.clock - (3 - m.wait))) while (reel.playing) {
        const now = reel.play(1 / 60, [me.figure, foe.figure]);
        const lens: any = { position: me.at.clone(), lookAt: (p: any) => Object.assign(lens, { look: p.clone() }), rotateZ: (x: number) => (lens.tilt = x), updateProjectionMatrix() {} };
        reel.camera(lens, scene.tall);
        t.mark([...lens.position.toArray(), ...lens.look.toArray(), ...reel.ball.toArray(), ...reel.heading.toArray(), lens.fov, lens.tilt, now ? 1 : 0, reel.playing ? 1 : 0]);
      }
    }
  }
  if (scene.party) {
    me.reset();
    foe.reset();
    const dance = cheers.dances.find((d) => d.id === scene.dance)!;
    const sulk = cheers.dances.find((d) => d.lose)!;
    const way = m.score[1] > m.score[-1] ? 1 : -1;
    const [a, b] = way === 1 ? [me, foe] : [foe, me];
    for (let i = 0; i < scene.party; i++) {
      // 三帧当一帧走，几百帧就能跳完一圈
      const at = i / 20;
      a.cheer(cheers, dance, (at / dance.long) * dance.beats, { x: 0, z: way * 3.4, yaw: way === 1 ? 0 : Math.PI }, who(m, way === 1 ? 0 : 1).body.hand, 0.03);
      b.cheer(cheers, sulk, (at / sulk.long) * sulk.beats, { x: 0, z: -way * 1.9, yaw: 0 }, who(m, way === 1 ? 1 : 0).body.hand);
      me.figure.sway(1 / 60);
      foe.figure.sway(1 / 60);
      t.mark();
    }
  }
  // 再来一局：还是这两个人，身上还带着上一场的东西
  const again = open({ ...s, seed: s.seed + 1 });
  seat(again);
  for (let i = 0; i < scene.encore; i++) {
    again.step(1 / 60);
    for (const e of again.take()) if (e.type === 'hit') t.people[e.side === 1 ? 0 : 1].struck(e.p, e.grip, e.shot.stroke, again.clock);
    if (again.phase === 'ready' && again.server === 1 && again.wait <= 0) again.press('deep', 0);
    again.wires.length = 0;
    // 隔一阵硬打一下：动作还没挥到就碰球的那条路，正常打很少走到
    if (again.phase === 'rally' && i % 97 === 50) t.people.forEach((x) => x.struck(again.shuttle.p, 'over', 'clear', again.clock));
    t.update(1 / 60, again);
    t.mark();
  }
  const { h: print, steps, prints } = t;
  return { ...s, kind: 'motion', scene, inputs, frames, steps, print: print >>> 0, prints, samples: Buffer.from(new Float64Array(t.samples).buffer).toString('base64') };
}

/** 每场配一套不一样的演法 */
function sceneOf(i: number, small: boolean): Scene {
  const r = seeded(i * 7919 + 3);
  const walk = r() < 0.6;
  return {
    walk: walk ? [Math.floor(r() * 40), Math.floor(r() * 40)] : null, near: r() < 0.2, stop: 1 + Math.floor(r() * 5), often: r(), tall: r() < 0.5,
    dance: cheers.dances.filter((d) => !d.lose)[i % 4].id, party: small ? 120 : 480, encore: small ? 200 : 900, every: small ? 331 : 401,
  };
}

function* everything(small: boolean, part: number, parts: number) {
  let i = 0;
  for (const s of setups(small)) {
    const mine = i % parts === part;
    const scene = sceneOf(i++, small);
    if (!mine || (small && i % 2 === 0)) continue;
    const games = 'pair' in s ? pair(...s.pair, s.loss, s.slow) : [play(s)];
    for (const g of small ? games.slice(0, 1) : games) {
      const { kind: _k, inputs, frames, events: _e, wires: _w, score: _s, print: _p, habit: _h, skills: _x, ...setup } = g;
      yield perform(setup as Setup, inputs as any[][], frames, scene);
    }
  }
}

const { closeSync, openSync, writeSync } = await import('node:fs');
const [part, parts] = process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1].split('/').map(Number) : [1, 1];
const file = openSync(process.argv[2], 'w');
let [size, games, steps] = [0, 0, 0];
for (const x of everything(process.argv.includes('--small'), part - 1, parts)) {
  size += writeSync(file, JSON.stringify(x) + '\n');
  [games, steps] = [games + 1, steps + x.steps];
}
closeSync(file);
console.log(`${games} 场，${steps} 步，${(size / 1e6).toFixed(2)} MB`);
