// 动作的对照数据：让网页版真正的 Mover 跟着真正的比赛跑，把两个人每隔一会儿的全部姿势记下来，给 C# 版逐项比（Tools/MotionCheck）。
//
//   node motion.ts 输出文件.jsonl              全套（很大，不进仓库；要跑十来分钟，可以用下面的办法拆开）
//   node motion.ts 输出文件.jsonl --part 2/8   只跑八份里的第二份
//   node motion.ts 输出文件.jsonl --small      小样（1 MB 以内，仓库里那份就是它）
//
// 比赛和假人的操作借 golden.ts 的。一行一场：出场走过来 → 整场打完（带定帧）→ 回放最后一球 → 庆祝 → 再开一场站一会儿。
// 开头几行是体型：同一组滑杆，网页把每个点挪到了哪、第一视角的手和腕带长什么样。
// 每一步都把全部姿势搅进一个指纹：指纹一样就是从头到尾一位不差；另外每隔几百步存一份原数，对不上时看差多少

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Fighter, Match } from '../../web/src/game/match.ts';
import type { Athlete as Figure } from '../../web/src/game/scene/athlete.ts';
import type { Mover as Actor } from '../../web/src/game/scene/mover.ts';
import type { Look } from '../../web/src/game/rivals.ts';
import { open, pair, play, seeded, setups, type Setup } from './golden.ts';

// 网页的零件里有画布和下载：画布给个空的，下载改成读文件
const nothing: unknown = new Proxy(() => nothing, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
Object.assign(globalThis, {
  document: { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) },
  fetch: async (file: string) => new Response(readFileSync(file)),
});
const { Athlete, decode, loadAthlete } = await import('../../web/src/game/scene/athlete.ts');
const { loadCheers, loadMoves, Mover } = await import('../../web/src/game/scene/mover.ts');
const { Reel } = await import('../../web/src/game/scene/replay.ts');
const { OUTFIT } = await import('../../web/src/game/kit.ts');
const { lookOf, OPPONENTS, playerOf, ROSTER } = await import('../../web/src/game/roster.ts');
const { shuffle, shuffleBody, withFace } = await import('../../web/src/game/features.ts');

const folder = new URL('../../web/public/game/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const [asset, moves, cheers] = await Promise.all([loadAthlete(`${folder}athlete.bin`, `${folder}shape.bin`), loadMoves(`${folder}moves.bin`), loadCheers(`${folder}cheers.bin`)]);

// 头发直接从文件里读，不用等下载
const locks = new Map<string, unknown>();
const lock = (name: string) => {
  if (!locks.has(name)) {
    const file = gunzipSync(readFileSync(`${folder}hair/${name}.bin`));
    const { head, parts, lite } = decode(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    const { links = [], shaved = 0 } = head as any;
    locks.set(name, { head, parts, lite, links, shaved });
  }
  return locks.get(name);
};
Object.assign(asset, { hair: { now: lock, get: async (name: string) => lock(name) } });

// 脚步表整个动作库只切一次，借的是头一个人的骨架：找个不上场的来
new Mover(new Athlete(asset, lookOf(OUTFIT)), moves);

const MOODS = ['calm', 'focus', 'effort', 'happy', 'tired'];

// ———— 体型

type Build = Pick<Look, 'height' | 'shape'>;
/** 走到头的几副身材：标准、最胖、两米长腿、一米五五短手、最瘦、最壮、头最大脸最宽 */
const EXTREMES: Build[] = [
  { height: 1.775 },
  { height: 1.7, shape: { weight: 1, muscle: 1, chest: 1, waist: 1, hips: 1, arms: 1, forearms: 1, thighs: 1, calves: 1, neck: 1 } },
  { height: 2, shape: { legs: 1, reach: 1 } },
  { height: 1.55, shape: { legs: -1, reach: -1 } },
  { height: 1.9, shape: { weight: -1, muscle: -1, shoulders: -1, chest: -1, waist: -1, hips: -1, arms: -1, forearms: -1, thighs: -1, calves: -1, legs: 1, reach: 1, neck: -1, head: -1 } },
  { height: 1.6, shape: { weight: 0.4, muscle: 1, shoulders: 1, reach: -1 } },
  { height: 1.8, shape: { weight: 1, legs: -1, reach: -1, head: 1, face: 1, jaw: 1, chin: 1 } },
];

/** 有骨头链的后发 */
const TAILS = ['long', 'pony', 'braids', 'dreads', 'wave', 'twin', 'braid', 'half', 'lob', 'low', 'sidepony', 'wolf'];

const packed = (a: Float32Array | Int8Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
/** 同一组滑杆，网页算出来的：骨架、粗细、每个点和法线（每隔 every 个存一个）、第一视角的手和腕带（一个角一个角地存） */
function* bodies(every: number, more: Build[]) {
  const man = new Athlete(asset, lookOf(OUTFIT)) as any;
  for (const { height, shape } of [...EXTREMES, ...more]) {
    man.dress({ ...lookOf(OUTFIT), height, shape });
    const take = (array: ArrayLike<number>, size: number, wide: number, at: number[]) => at.flatMap((i) => Array.from({ length: wide }, (_, k) => array[i * size + k]));
    const parts = [...man.shaped].map(([name, g]: [string, any]) => {
      const { position, normal } = g.attributes;
      const at = Array.from({ length: Math.ceil(position.count / every) }, (_, i) => i * every);
      return { name, spots: packed(Float32Array.from(take(position.array, 3, 3, at))), facing: packed(Int8Array.from(take(normal.array, 4, 3, at))) };
    });
    man.headless(true);
    const arms = ['skin', 'wrist'].map((name, i) => {
      const { attributes: a, index } = man.arms[i * 2].geometry;
      const at = Array.from({ length: Math.ceil(index.count / every) }, (_, k) => index.array[k * every]);
      return { name, corners: index.count, spots: packed(Float32Array.from(take(a.position.array, 3, 3, at))), facing: packed(name === 'skin' ? Int8Array.from(take(a.normal.array, 4, 3, at)) : Float32Array.from(take(a.normal.array, 3, 3, at))), line: packed(Float32Array.from(take(a.line.array, 1, 1, at))), joints: packed(Int8Array.from(take(a.skinIndex.array, 4, 4, at))) };
    });
    man.headless(false);
    const { scale, x, y, z } = man.skull;
    yield { kind: 'body', height, shape: shape ?? {}, every, rest: man.rest.flatMap((v: any) => v.toArray()), skull: [scale, x, y, z], thick: man.thick, parts, arms };
  }
}

/** 一场里除了比赛本身还演些什么 */
interface Scene {
  /** 我、对手换成什么身材；null = 本来那副 */
  builds: (Build | null)[];
  /** 后发换成哪种长的；null = 本来那副 */
  tails: (string | null)[];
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
  // 长头发的每一节：最多十节，短头发的全是 0
  const links = a.hair.chains.flatMap((c: any) => c.bones);
  for (let i = 0; i < 10; i++) {
    q(links[i]?.quaternion ?? { x: 0, y: 0, z: 0, w: 0 });
    v(links[i]?.position ?? null);
  }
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
      // 先站好：头发要有个头可挂
      figure.fit();
      figure.apply();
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
    const dress = (figure: Figure, look: Look, i: number) => {
      const worn = { ...look, ...(scene.builds[i] && { ...scene.builds[i], shape: scene.builds[i]!.shape }), ...(scene.tails[i] && { back: scene.tails[i]! }) };
      // 换头发要造骨头，three 造东西时会用掉几个随机数：换的时候借它一个假的
      const dice = Math.random;
      Math.random = () => 0.5;
      figure.dress(worn);
      Math.random = dice;
    };
    dress(foe.figure, m.rival.look, 1);
    foe.style = m.rival.style ?? null;
    dress(me.figure, m.demo ? m.demo.look : lookOf(outfit), 0);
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
  // 一半的人照名单上的身材，一半走极端
  const build = (k: number) => (k % 2 ? null : EXTREMES[(k >> 1) % EXTREMES.length]);
  return {
    builds: small ? [EXTREMES[1 + (i % 6)], EXTREMES[1 + ((i + 2) % 6)]] : [build(i), build(i * 3 + 1)],
    tails: small ? [TAILS[(i * 2) % TAILS.length], TAILS[(i * 2 + 1) % TAILS.length]] : [i % 3 ? TAILS[i % TAILS.length] : null, i % 4 ? TAILS[(i * 5 + 2) % TAILS.length] : null],
    walk: walk ? [Math.floor(r() * 40), Math.floor(r() * 40)] : null, near: r() < 0.2, stop: 1 + Math.floor(r() * 5), often: r(), tall: r() < 0.5,
    dance: cheers.dances.filter((d) => !d.lose)[i % 4].id, party: small ? 120 : 480, encore: small ? 200 : 900, every: small ? 331 : 401,
  };
}

function* everything(small: boolean, part: number, parts: number) {
  let i = 0;
  // 体型只在头一份里：名单上的每个人，再随便捏一些
  if (part === 0) {
    const dice = seeded(9);
    yield* small ? bodies(211, OPPONENTS.slice(0, 2).map((o) => o.look)) : bodies(1, [...ROSTER.map((p) => p.look), ...OPPONENTS.map((o) => o.look), ...Array.from({ length: 12 }, () => withFace(lookOf(OUTFIT), shuffleBody(shuffle(dice), dice)))]);
  }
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
  if ('steps' in x) [games, steps] = [games + 1, steps + x.steps];
}
closeSync(file);
console.log(`${games} 场，${steps} 步，${(size / 1e6).toFixed(2)} MB`);
