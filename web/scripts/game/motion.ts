// 量动作：不看画面，直接算拍面离球多远、踩住的脚滑多少、骨头有没有突跳、拍子有没有穿过身体。用 motion.mjs 跑
import * as THREE from 'three';
import { Match, learn } from '../../src/game/match.ts';
import { RIVALS } from '../../src/game/rivals.ts';
import { Athlete, B, MOVING, loadAthlete } from '../../src/game/scene/athlete.ts';
import { Mover, loadMoves } from '../../src/game/scene/mover.ts';
import type { Intent } from '../../src/game/strokes.ts';

// 固定的随机数：同一份代码每次量出来都一样，改前改后才能比
let dice = 7;
Math.random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;

const D = 1 / 120;
const SECONDS = 25;
/** 相邻两帧角速度差超过这个（度/秒）算突跳；击球前后本来就快，不算 */
const JERK = 700;
const at = (a: number[], p: number) => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;
const near = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
  const d = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(d) / d.lengthSq(), 0, 1);
  return p.distanceTo(a.clone().addScaledVector(d, t));
};

learn(RIVALS);
const [asset, library] = await Promise.all([loadAthlete(new URLSearchParams(location.search).get('look') === 'pop' ? '/game/pop/athlete.bin' : '/game/athlete.bin'), loadMoves('/game/moves.bin')]);
const misses: number[] = [];
const serves: number[] = [];
const slides: number[] = [];
const hips: number[] = [];
const pops: string[] = [];
const runs: [number, string][] = [];
const far: [number, string][] = [];
let through = 0;
/** 玩家那个人每一拍用的是谁的动作 */
const own: Record<string, string[]> = {};
let frames = 0;

/** human：一个会按早按晚的玩家；不然两边都是电脑 */
function watch(start: number, human: boolean) {
  let seed = start;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const rival = RIVALS[(start * 5) % 9];
  const match = new Match(rival, human ? { random } : { random, demo: RIVALS[(start * 7 + 3) % 9] });
  const people = [match.me, match.foe].map((f, i) => ({
    f, mover: new Mover(new Athlete(asset, i ? rival.look : RIVALS[3].look), library),
    rot: null as THREE.Quaternion[] | null, speed: [] as number[], hip: new THREE.Vector3(), toe: [new THREE.Vector3(), new THREE.Vector3()], held: [false, false], since: 0,
  }));
  // 玩家默认用的那个人：先用 U 开头的动作
  if (human) people[0].mover.style = 3;
  let wait = 0;
  let phase = '';
  for (let i = 0; i < SECONDS / D; i++) {
    if (human) {
      if (match.phase === 'ready' && match.server === 1 && match.wait <= 0) match.press('deep', 0);
      const { due } = match;
      if (due === null) wait = 0;
      else {
        if (!wait) wait = 0.02 + (random() - 0.5) * 0.22;
        if (due < wait) match.press((['deep', 'attack', 'soft'] as Intent[])[Math.floor(random() * 3)], random() * 2 - 1);
      }
    }
    match.step(D);
    // 新的一分直接站好（画面上盖着转场），不算跳
    const cut = phase === 'dead' && match.phase === 'ready';
    phase = match.phase;
    for (const e of match.take()) {
      if (e.type === 'point') people.forEach((w) => w.mover.react(e.to === w.f.side, match.clock));
      if (e.type !== 'hit') continue;
      const w = people[e.side === 1 ? 0 : 1];
      const stream = w.mover.drag?.id.split(' ')[1] ?? 0;
      if (human && e.side === 1) (own[library.streams[+stream].id[0] === 'U' ? library.streams[+stream].id : '借的'] ??= []).push(e.shot.stroke);
      w.mover.struck(e.p, e.grip, e.shot.stroke, match.clock);
      if (match.shots.length < 2) {
        w.mover.update(0, match, w.f);
        serves.push(w.mover.miss ?? 0);
        continue;
      }
      w.mover.update(0, match, w.f);
      misses.push(w.mover.miss ?? 0);
      const from = match.shots.at(-2)!;
      far.push([w.mover.miss ?? 0, `${start} ${match.clock.toFixed(2)}s ${w.f.side === 1 ? '我' : '他'} 差 ${((w.mover.miss ?? 0) * 100).toFixed(0)} 厘米 ${e.shot.stroke} 接 ${from.stroke} ${e.dive ? '鱼跃' : ''}${e.cut ? '截' : ''}${e.held ? '停' : ''} 难 ${e.hard.toFixed(2)} 高 ${e.p.y.toFixed(2)} 片段 ${w.mover.playing}`]);
    }
    for (const w of people) {
      const a = w.mover.figure;
      w.mover.update(D, match, w.f);
      w.mover.steps.length = 0;
      if (cut) w.since = 0;
      w.since++;
      const swinging = Math.abs(w.mover.sinceHit) < 0.17;
      const speed = a.rot.map((q, j) => (w.rot ? (q.angleTo(w.rot[j]) / D) * 57.3 : 0));
      const v = Math.hypot(a.pos[0].x - w.hip.x, a.pos[0].z - w.hip.z) / D;
      if (w.since > 3) {
        hips.push(v);
        if (v > 7) runs.push([v, `${start} ${match.clock.toFixed(2)}s ${w.f.side === 1 ? '我' : '他'} ${v.toFixed(1)} ${match.phase} 离击球 ${w.mover.sinceHit.toFixed(2)} ${w.mover.playing}`]);
        speed.forEach((s, j) => !swinging && Math.abs(s - w.speed[j]) > JERK && pops.push(`${start} ${match.clock.toFixed(2)}s ${w.f.side === 1 ? '我' : '他'} ${MOVING[j]} ${w.speed[j].toFixed(0)}→${s.toFixed(0)} ${match.phase} ${w.mover.playing}`));
        [B.RightToeBase, B.LeftToeBase].forEach((bone, k) => {
          const down = w.mover.planted(k as 0 | 1);
          if (down && w.held[k]) slides.push(Math.hypot(a.pos[bone].x - w.toe[k].x, a.pos[bone].z - w.toe[k].z) / D);
          w.held[k] = down;
        });
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(a.racket.quaternion);
        frames++;
        if ([0.2, 0.3, 0.4, 0.5, 0.6].some((r) => {
          const p = a.racket.position.clone().addScaledVector(up, r);
          return near(p, a.pos[B.Hips], a.pos[B.Neck1]) < 0.09 || p.distanceTo(a.pos[B.Head]) < 0.09;
        })) through++;
      }
      w.rot = a.rot.map((q) => q.clone());
      w.speed = speed;
      w.hip.copy(a.pos[0]);
      [B.RightToeBase, B.LeftToeBase].forEach((bone, k) => w.toe[k].copy(a.pos[bone]));
    }
  }
}

for (let s = 1; s < 5; s++) watch(s, false);
for (let s = 5; s < 17; s++) watch(s, true);
const dives = far.filter((r) => r[1].includes('鱼跃'));
const cm = (x: number) => (x * 100).toFixed(1);
console.log(`拍面离球：中位 ${cm(at(misses, 0.5))}，90% ${cm(at(misses, 0.9))}，最大 ${cm(at(misses, 1))} 厘米（${misses.length} 拍）；鱼跃 ${dives.length} 拍，其中超过 30 厘米 ${dives.filter((r) => r[0] > 0.3).length}`);
console.log(`发球拍面离球：中位 ${cm(at(serves, 0.5))}，90% ${cm(at(serves, 0.9))}，最大 ${cm(at(serves, 1))} 厘米（${serves.length} 拍）`);
console.log(far.toSorted((a, b) => b[0] - a[0]).slice(0, 9).map((r) => r[1]).join('\n'));
console.log(`踩住的脚滑动：中位 ${at(slides, 0.5).toFixed(3)}，90% ${at(slides, 0.9).toFixed(2)} 米/秒`);
const quick = runs.filter((r) => r[0] > 8 && r[1].includes(" rally "));
console.log(`回合里一帧挪得太快（超过 8 米/秒）：${quick.length} 帧`);
console.log(`跑动：99% ${at(hips, 0.99).toFixed(1)}，最大 ${at(hips, 1).toFixed(1)} 米/秒\n${runs.toSorted((a, b) => b[0] - a[0]).slice(0, 8).map((r) => r[1]).join('\n')}`);
console.log(`拍子穿过身体：${((through / frames) * 100).toFixed(2)}% 的帧`);
const where: Record<string, number> = {};
for (const p of pops) where[p.split(' ')[3]] = (where[p.split(' ')[3]] ?? 0) + 1;
console.log(`突跳都在：${Object.entries(where).toSorted((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('，')}`);
console.log(`突跳 ${pops.length} 次\n${pops.filter((_, i) => i % Math.ceil(pops.length / 14) === 0).join('\n')}`);
console.log(`玩家用自己的动作：${Object.entries(own).map(([k, v]) => `${k} ${v.length} 拍（${[...new Set(v)].join('、')}）`).join('，')}`);
document.title = 'ready';
