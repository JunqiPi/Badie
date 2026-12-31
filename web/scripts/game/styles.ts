// 给捏人界面拍发型小图：刘海一条、后发一条，每格一款，顺序照 features.ts。用 styles.mjs 跑，存成 public/game/hair/fronts.webp、backs.webp
import * as THREE from 'three';
import { BACKS, BOTTOMS, FRONTS, LEGS, SHOWN, TOPS } from '../../src/game/features.ts';
import { CREW, toy } from '../../src/game/scene/crew.ts';
import type { Look } from '../../src/game/rivals.ts';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import { POP, SIZE } from '../../src/game/style.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

/** 成品一格多大；拍的时候大一倍再缩，线条细一点 */
const CELL = 128;
const BIG = CELL * 2;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(BIG, BIG);
renderer.setClearColor(0, 0);
screen.value.set(BIG, BIG);
const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight('#fff', 1);
sun.position.copy(SUN).multiplyScalar(12);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(14, 1, 0.05, 50);
const asset = POP ? await loadAthlete('/game/pop/athlete.bin') : await loadAthlete('/game/athlete.bin', '/game/shape.bin');
const plain: Look = { skin: '#eec3a0', hair: '#7a4b2a', cut: 'short', shirt: '#fbfaf4', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.775 };

/** turn：从哪边看（度，0 是正面）；high、far：看多高的地方、离多远 */
async function strip(looks: Partial<Look>[], turn: number, high: number, far: number) {
  const out = document.createElement('canvas');
  out.width = CELL * looks.length;
  out.height = CELL;
  const c = out.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  for (const [i, look] of looks.entries()) {
    const man = new Athlete(asset, { ...plain, ...look });
    scene.add(man.root);
    await Promise.all([man.hair.ready, man.clothed]);
    // 转人，不转镜头：光一直从镜头这边来
    man.root.rotation.y = (-turn * Math.PI) / 180;
    man.pos[0].copy(man.rest[0]);
    for (const [side, k] of [['Right', 1], ['Left', -1]] as const) for (const bone of ['Arm', 'ForeArm', 'Hand'] as const) man.rot[B[`${side}${bone}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * 0.5);
    man.chain();
    man.apply();
    man.racket.visible = false;
    man.face.draw('calm', 1, 0);
    // 场上的人缩小了，镜头跟着缩，小图不变
    camera.position.set(0, high + far * 0.1, far).multiplyScalar(SIZE);
    camera.lookAt(0, high * SIZE, 0);
    renderer.render(scene, camera);
    c.drawImage(renderer.domElement, i * CELL, 0, CELL, CELL);
    scene.remove(man.root);
  }
  return out.toDataURL('image/webp', 0.8);
}

/** 头像：每人一格，底色照这个人的主色，带网点 */
async function faces() {
  const out = document.createElement('canvas');
  const names = Object.keys(CREW);
  out.width = CELL * names.length;
  out.height = CELL;
  const c = out.getContext('2d')!;
  const dull = (x: string) => { const n = new THREE.Color(x).getHSL({ h: 0, s: 0, l: 0 }); return n.s < 0.25 || n.l < 0.22 || n.l > 0.8; };
  for (const [i, name] of names.entries()) {
    const me = CREW[name];
    const base = new THREE.Color([me.trim, me.shorts, me.accent, me.shirt].find((x) => x && !dull(x)) ?? '#fc4f90');
    c.fillStyle = `#${base.getHexString()}`;
    c.fillRect(i * CELL, 0, CELL, CELL);
    c.fillStyle = `#${base.clone().lerp(new THREE.Color('#ffffff'), 0.32).getHexString()}`;
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) { const r = 4.6 - (x + y) * 0.24; if (r > 0.5) { c.beginPath(); c.arc(i * CELL + x * 10 + (y % 2) * 5, y * 10, r, 0, 7); c.fill(); } }
    const strip_ = await strip([toy({ ...plain, who: name })], 20, 1.665 * me.height / 1.775 + (['afro', 'flat', 'mohawk', 'tower', 'quiff', 'knot', 'spiky', 'wild', 'mane'].includes(me.back ?? '') || me.front === 'pomp' ? 0.05 : 0), 2.95);
    const img = new Image();
    img.src = strip_;
    await img.decode();
    c.drawImage(img, i * CELL, 0);
  }
  return out.toDataURL('image/webp', 0.86);
}

const wear: Partial<Look> = { skin: '#fdc0a5', hair: '#6b4a8a', front: 'doll', back: 'bob', shirt: '#fc4f90', trim: '#5c225c', shorts: '#7b5cff', accent: '#fde134', shoes: '#ffffff', eye: '#2fa89a' };
if (POP) SUN.set(-2.2, 6.5, 7).normalize();
(window as unknown as { shots: Record<string, string> }).shots = POP ? {
  fronts: await strip(FRONTS.map((front) => ({ ...wear, front, back: 'short' })), 24, 1.735, 2.85),
  backs: await strip(BACKS.map((back) => ({ ...wear, front: 'none', back })), 142, 1.67, 3.5),
  tops: await strip(TOPS.map((top) => ({ ...wear, top, bottom: 'wide' })), 20, 1.225, 2.05),
  faces: await faces(),
  bottoms: await strip(BOTTOMS.map((bottom) => ({ ...wear, top: 'tee', bottom })), 20, 0.60, 3.9),
  legs: await strip(LEGS.map((legs) => ({ ...wear, top: 'tee', bottom: 'puff', legs })), 20, 0.50, 3.6),
} : {
  fronts: await strip(FRONTS.slice(0, SHOWN.front).map((front) => ({ front, back: 'short' })), 24, 1.7, 1.62),
  backs: await strip(BACKS.slice(0, SHOWN.back).map((back) => ({ front: 'none', back })), 142, 1.635, 2.15),
};
document.title = 'ready';
