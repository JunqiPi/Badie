// 看潮玩发型：每一款正面、斜、背后、身后上方四个角度，排成一张大表。用 pophair.mjs 跑
import * as THREE from 'three';
import type { Look } from '../../src/game/rivals.ts';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

const q = new URLSearchParams(location.search);
const SIZE = Number(q.get('size') ?? 230);
const ACROSS = Number(q.get('across') ?? 2);
/** 刘海+后发，或者只写一边 */
const list = (q.get('show') ?? 'doll:horns').split(',').map((s) => s.split(':'));
const HAIR = (q.get('hair') ?? '#cfe3da,#fd5f91,#8f7bff,#ffc36b').split(',');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setClearColor('#b3bafd');
renderer.setSize(SIZE, SIZE);
screen.value.set(SIZE, SIZE);
const scene = new THREE.Scene();
const asset = await loadAthlete('/game/pop/athlete.bin');
const base: Look = { skin: '#f3b48c', hair: '#cfe3da', cut: 'short', front: 'doll', back: 'horns', eye: '#2fa89a', top: 'tee', bottom: 'bubble', shirt: '#8fe3b4', trim: '#5c225c', shorts: '#5c225c', shoes: '#8fe3b4', accent: '#8fe3b4', height: 1.775 };
SUN.set(-2.2, 6.5, 7).normalize();
const man = new Athlete(asset, base);
scene.add(man.root);
for (const r of man.rot) r.identity();
man.pos[0].copy(man.rest[0]);
for (const [side, k] of [['Right', 1], ['Left', -1]] as const) for (const bone of ['Arm', 'ForeArm', 'Hand'] as const) man.rot[B[`${side}${bone}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * 0.42);
man.chain();
const views: [turn: number, up: number, y: number, tall: number][] = [[0, 0.06, 1.68, 1], [38, 0.1, 1.68, 1], [180, 0.08, 1.64, 1.04], [180, 0.65, 1.66, 1.04]];
if (q.has('body')) for (const v of views) { v[2] = 1.35; v[3] = 1.7; } // 看长头发：连身子一起
const rows = Math.ceil(list.length / ACROSS);
const sheet = document.createElement('canvas');
sheet.width = ACROSS * views.length * SIZE;
sheet.height = rows * SIZE;
const x = sheet.getContext('2d')!;
x.font = `700 ${Math.round(SIZE / 13)}px system-ui`;
for (let i = 0; i < list.length; i++) {
  const [front, back] = list[i];
  const tint = HAIR[i % HAIR.length];
  man.dress({ ...base, hair: tint, streak: q.has('tip') ? `tip:${q.get('tip')}` : undefined, front, back: back ?? 'none' });
  await man.hair.ready;
  man.hair.lite = q.has('lite'); // lite：省面数的那一档
  views.forEach(([turn, up, y, tall], k) => {
    const far = 4;
    const camera = new THREE.PerspectiveCamera((Math.atan(tall / 2 / far) * 360) / Math.PI, 1, 0.05, 50);
    camera.position.set(0, y + Math.sin(up) * far, Math.cos(up) * far);
    camera.lookAt(0, y, 0);
    // 太阳在比赛里在头顶偏后，这里跟着镜头，看得清形状
    man.root.rotation.y = (-turn * Math.PI) / 180;
    man.face.draw('calm', 1, 0);
    man.apply();
    // run：横着跑过来（每秒 4 米）停在镜头前，看头发往后甩成什么样
    if (q.has('run')) {
      for (let f = 45; f >= 0; f--) { man.root.position.x = (-4 * f) / 60; man.root.updateMatrix(); man.hair.sway(1 / 60); }
    }
    renderer.render(scene, camera);
    x.drawImage(renderer.domElement, ((i % ACROSS) * views.length + k) * SIZE, Math.floor(i / ACROSS) * SIZE);
  });
  x.fillStyle = '#2a1238';
  x.fillText(`${front} + ${back ?? '-'}`, (i % ACROSS) * views.length * SIZE + 6, Math.floor(i / ACROSS) * SIZE + SIZE / 12);
}
Object.assign(window, { man, THREE, sheet: sheet.toDataURL('image/jpeg', 0.92) });
document.title = 'ready';
