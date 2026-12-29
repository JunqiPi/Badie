// 看潮玩人物：正、侧、背、斜和头部近景。node scripts/game/pop.mjs 输出文件夹（在 web/ 下跑）
import * as THREE from 'three';
import type { Look } from '../../src/game/rivals.ts';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import { makeRacket } from '../../src/game/scene/gear.ts';
import { CAST } from '../../src/game/scene/pop.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

const HIGH = 1100;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setClearColor('#b3bafd');
const scene = new THREE.Scene();
const asset = await loadAthlete('/game/pop/athlete.bin');
SUN.set(-2.2, 6.5, 7).normalize();
const q = new URLSearchParams(location.search);
const look: Look = { ...CAST[(q.get('who') ?? 'girl') as keyof typeof CAST], ...JSON.parse(q.get('look') ?? '{}') };
const man = new Athlete(asset, look);
scene.add(man.root);
man.racket.add(makeRacket({ frame: '#5c225c', accent: '#fc4f90', strings: '#ffffff', grip: '#5c225c' }).group);
await Promise.all([man.hair.ready.catch(() => {}), man.clothed]);

function pose(bend: number) {
  for (const q of man.rot) q.identity();
  man.pos[0].copy(man.rest[0]);
  for (const [side, k] of [['Right', 1], ['Left', -1]] as const) for (const bone of ['Arm', 'ForeArm', 'Hand'] as const) man.rot[B[`${side}${bone}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * bend);
  man.racket.quaternion.copy(man.rot[B.RightHand]).multiply(new THREE.Quaternion(0.594016, 0.297572, 0.240561, 0.707621));
  man.chain();
  man.apply();
}
function shot(turn: number, y: number, tall: number, wide: number, mood: 'calm' | 'effort' | 'happy' = 'calm', high = HIGH) {
  const w = Math.round((high * wide) / tall);
  renderer.setSize(w, high);
  screen.value.set(w, high);
  const far = 7;
  const camera = new THREE.PerspectiveCamera((Math.atan(tall / 2 / far) * 360) / Math.PI, w / high, 0.05, 50);
  camera.position.set(0, y + 0.25, far);
  camera.lookAt(0, y, 0);
  man.root.rotation.y = (-turn * Math.PI) / 180;
  man.face.draw(mood, 1, 0);
  man.apply();
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
}
pose(0.42);
const w = window as unknown as { shots: Record<string, string>; info: unknown };
w.shots = { a0: shot(0, 0.98, 2.1, 1.15), a1: shot(40, 0.98, 2.1, 1.15), a2: shot(90, 0.98, 2.1, 1.05), a3: shot(180, 0.98, 2.1, 1.15) };
Object.assign(w.shots, { h0: shot(0, 1.70, 0.80, 0.98, 'calm', 760), h1: shot(35, 1.70, 0.80, 0.98, 'effort', 760), h2: shot(-60, 1.70, 0.80, 0.98, 'happy', 760) });
Object.assign(w.shots, { s0: shot(0, 0.2, 0.46, 0.6, 'calm', 700), s1: shot(55, 0.2, 0.46, 0.6, 'calm', 700), s2: shot(-120, 0.2, 0.46, 0.6, 'calm', 700), g0: shot(-30, 0.95, 0.42, 1.1, 'calm', 700), g1: shot(-120, 0.95, 0.42, 1.0, 'calm', 700) });
w.info = renderer.info.render;
document.title = 'ready';
