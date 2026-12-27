// 量动作：不看画面，直接算骨头转得多快、踩住的脚滑多少、碰球那一刻拍心离球多远。用 motion.mjs 跑
import * as THREE from 'three';
import { Match, learn } from '../../src/game/match.ts';
import type { Fighter } from '../../src/game/match.ts';
import type { Vec } from '../../src/game/physics.ts';
import { RIVALS } from '../../src/game/rivals.ts';
import { SWEET } from '../../src/game/scene/gear.ts';
import { Animator } from '../../src/game/scene/pose.ts';
import { Figure, loadPlayer } from '../../src/game/scene/rig.ts';

const D = 1 / 60;
const SECONDS = 45;
/** 超过这个角速度（弧度/秒）算“突跳”：手臂挥拍本来就快，腿和躯干慢 */
const limit = (bone: string) => (/hand|fore|arm/.test(bone) ? 60 : /foot|toe|shin/.test(bone) ? 30 : 20);
const at = (a: number[], p: number) => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;

interface Actor {
  f: Fighter;
  a: Animator;
  turned: Map<string, THREE.Quaternion>;
  feet: { p: THREE.Vector3; held: boolean }[];
}

learn(RIVALS);
const asset = await loadPlayer('/game/player.bin');
const speeds = new Map<string, number[]>();
const pops: string[] = [];
const misses: number[] = [];
const slides: number[] = [];
let held = 0;
let frames = 0;

for (const start of [5, 9, 21]) {
  let seed = start;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const match = new Match(RIVALS[5], { random, demo: RIVALS[7] });
  const actors: Actor[] = [match.me, match.foe].map((f) => ({ f, a: new Animator(new Figure(asset, RIVALS[5].look)), turned: new Map(), feet: [] }));
  let last = '';
  for (let i = 0; i < 60 * SECONDS; i++) {
    match.step(D / 2);
    match.step(D / 2);
    const hits: { side: number; p: Vec }[] = [];
    for (const e of match.take()) {
      if (e.type === 'hit') {
        actors[e.side === 1 ? 0 : 1].a.struck(e.p, e.grip, e.shot.stroke, match.clock);
        last = `${e.shot.stroke}/${e.grip}`;
        hits.push({ side: e.side, p: e.p });
      }
      if (e.type === 'point') actors.forEach((w) => w.a.react(e.to === w.f.side, match.clock));
    }
    for (const w of actors) {
      const { a, f } = w;
      a.update(D, match, f);
      const fig = a.figure;
      fig.root.updateMatrixWorld(true);
      for (const [bone, q] of Object.entries(fig.world)) {
        const old = w.turned.get(bone);
        if (old && i > 5) {
          const v = q.angleTo(old) / D;
          if (!speeds.has(bone)) speeds.set(bone, []);
          speeds.get(bone)!.push(v);
          if (v > limit(bone)) pops.push(`${start} ${(i * D).toFixed(2)}s ${f.side === 1 ? '我' : '他'} ${bone} ${v.toFixed(0)} ${match.phase} ${last}`);
        }
        w.turned.set(bone, q.clone());
      }
      for (const h of hits) {
        if (h.side !== f.side) continue;
        misses.push(new THREE.Vector3(0, SWEET, 0).applyMatrix4(fig.racket.matrixWorld).distanceTo(new THREE.Vector3(h.p.x, h.p.y, h.p.z)));
      }
      a.feet.forEach((foot, k) => {
        frames++;
        const p = new THREE.Vector3().setFromMatrixPosition(fig.bones[k ? 'footL' : 'footR'].matrixWorld);
        const down = foot.t >= 1 && f.air < 0.02;
        const old = w.feet[k];
        if (down) held++;
        if (down && old?.held) slides.push(Math.hypot(p.x - old.p.x, p.z - old.p.z) / D);
        w.feet[k] = { p, held: down };
      });
    }
  }
}

const count: Record<string, number> = {};
for (const p of pops) count[p.split(' ')[3]] = (count[p.split(' ')[3]] ?? 0) + 1;
console.log(`角速度 弧度/秒（中位 / 99.5% / 最大）\n${[...speeds].map(([b, v]) => `  ${b} ${at(v, 0.5).toFixed(1)} / ${at(v, 0.995).toFixed(0)} / ${at(v, 1).toFixed(0)}`).join('\n')}`);
console.log(`踩住的脚：${((held / frames) * 100).toFixed(0)}% 的帧；滑动 平均 ${(slides.reduce((a, b) => a + b, 0) / slides.length).toFixed(3)}，99% ${at(slides, 0.99).toFixed(2)} 米/秒`);
console.log(`拍心离球：中位 ${(at(misses, 0.5) * 100).toFixed(1)}，最大 ${(at(misses, 1) * 100).toFixed(1)} 厘米（${misses.length} 拍）`);
console.log(`突跳 ${pops.length} 次 ${JSON.stringify(count)}\n${pops.filter((_, i) => i % Math.ceil(pops.length / 12) === 0).join('\n')}`);
document.title = 'ready';
