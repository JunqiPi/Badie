// 新画风里坐着的人：观众、主裁、边裁。和场上的人一样是大头、圆身子、粗鞋，用几个圆球圆柱拼，面数很少。
// 原点在屁股坐的那一点，脸朝 +z

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plum } from './pop.ts';

/** 裤子鞋、衣服、皮肤、头发 */
type Part = 0 | 1 | 2 | 3;
const HEAD = { y: 0.63, r: 0.215 };

type Fine = { round: number; tall: number };
const ball = ({ round, tall }: Fine, x: number, y: number, z: number, rx: number, ry = rx, rz = rx) => new THREE.SphereGeometry(1, round, tall).scale(rx, ry, rz).translate(x, y, z);
/** 一头粗一头细的圆柱，从 a 到 b */
function limb({ round }: Fine, a: number[], b: number[], ra: number, rb: number) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(rb, ra, from.distanceTo(to), round, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}
/** 头上扣一个帽子一样的头发：前面留出脸 */
function cap(f: Fine, grow = 1.1, low = 0.64) {
  const g = new THREE.SphereGeometry(HEAD.r * grow, f.round, f.tall, 0, Math.PI * 2, 0, Math.PI * low);
  // 前面的下沿抬到眉毛上面
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const brow = HEAD.r * 0.34;
    if (z > HEAD.r * 0.25 && y < brow) p.setXYZ(i, p.getX(i) * 0.97, brow + (y - brow) * 0.1, z);
  }
  g.computeVertexNormals();
  return g.translate(0, HEAD.y + 0.012, -0.012);
}

function body(f: Fine): [Part, THREE.BufferGeometry][] {
  const out: [Part, THREE.BufferGeometry][] = [
    [1, new THREE.CylinderGeometry(0.105, 0.165, 0.42, f.round, 2).scale(1, 1, 0.82).translate(0, 0.2, 0)],
    [2, ball(f, 0, HEAD.y, 0, HEAD.r, HEAD.r * 0.93, HEAD.r * 0.95)],
  ];
  for (const s of [-1, 1]) out.push(
    [0, limb(f, [0.085 * s, 0.05, 0], [0.1 * s, 0.045, 0.33], 0.105, 0.092)],
    [0, limb(f, [0.1 * s, 0.06, 0.34], [0.1 * s, -0.33, 0.35], 0.088, 0.07)],
    [0, ball(f, 0.1 * s, -0.37, 0.41, 0.085, 0.065, 0.14)],
    [1, limb(f, [0.13 * s, 0.35, 0], [0.19 * s, 0.17, 0.12], 0.062, 0.078)],
    [2, limb(f, [0.185 * s, 0.17, 0.13], [0.11 * s, 0.15, 0.31], 0.04, 0.036)],
    [2, ball(f, 0.1 * s, 0.15, 0.33, 0.052)],
  );
  return out;
}

/** 三种发型：短发、丸子头、长发 */
const HAIR: ((f: Fine) => THREE.BufferGeometry[])[] = [
  (f) => [cap(f, 1.13, 0.6), ball(f, 0.05, HEAD.y + 0.2, 0.09, 0.12, 0.075, 0.1)],
  (f) => [cap(f), ball(f, -0.17, HEAD.y + 0.2, -0.02, 0.095), ball(f, 0.17, HEAD.y + 0.2, -0.02, 0.095)],
  (f) => [cap(f, 1.12, 0.72), ball(f, 0, HEAD.y - 0.13, -0.13, 0.2, 0.24, 0.11)],
];

/** 只留位置和法线，都不带序号，好拼在一起 */
function plain(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
  return n;
}

/** 观众：一个网格画几百遍。kind.x 是哪一部分（除以 3），kind.y 是哪种发型才画（0 都画） */
export function spectator(): THREE.BufferGeometry {
  const f = { round: 7, tall: 5 };
  const parts: [Part, number, THREE.BufferGeometry][] = body(f).map(([k, g]) => [k, 0, g]);
  HAIR.forEach((make, i) => make(f).forEach((g) => parts.push([3, i + 1, g])));
  const list = parts.map(([k, style, g]) => {
    const n = plain(g);
    const { count } = n.getAttribute('position');
    const kind = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) kind.set([k / 3, style, 0], i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(kind, 3));
    return n;
  });
  return mergeGeometries(list)!;
}

export interface Official { suit: string; trousers: string; skin: string; hair: string; style: number; eye: string; tie?: string; cap?: string }
export const OFFICIALS: Official[] = [
  { suit: '#5b2bb5', trousers: '#2a1454', skin: '#fdc0a5', hair: '#33205f', style: 0, eye: '#b8892a', tie: '#d4f33f' },
  { suit: '#fff3e2', trousers: '#5b2bb5', skin: '#b87552', hair: '#2b1448', style: 1, eye: '#2fa89a', cap: '#d4f33f' },
  { suit: '#fff3e2', trousers: '#5b2bb5', skin: '#f2b48c', hair: '#8a4527', style: 2, eye: '#4a7be0', cap: '#d4f33f' },
  { suit: '#fff3e2', trousers: '#5b2bb5', skin: '#fdc0a5', hair: '#33205f', style: 0, eye: '#eb3f6c', cap: '#d4f33f' },
];

/** 眼睛、眉毛、嘴：贴在脸前面的一片 */
function features(o: Official) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const x = c.getContext('2d')!;
  x.lineCap = 'round';
  x.lineJoin = 'round';
  for (const s of [-1, 1]) {
    x.save();
    x.translate(128 + s * 56, 74);
    x.scale(s, 1);
    x.fillStyle = '#fff6ee';
    x.beginPath(); x.moveTo(-26, -8); x.lineTo(28, -14); x.quadraticCurveTo(26, 22, 2, 23); x.quadraticCurveTo(-22, 22, -26, -8); x.fill();
    x.fillStyle = o.eye;
    x.beginPath(); x.ellipse(1, 3, 15, 19, 0, 0, 7); x.fill();
    x.fillStyle = '#fff6ee';
    x.beginPath(); x.moveTo(1, -7); x.lineTo(4, 1); x.lineTo(12, 4); x.lineTo(4, 7); x.lineTo(1, 15); x.lineTo(-2, 7); x.lineTo(-10, 4); x.lineTo(-2, 1); x.fill();
    x.fillStyle = '#2b1448';
    x.beginPath(); x.moveTo(-31, -4); x.quadraticCurveTo(0, -26, 42, -20); x.lineTo(31, -3); x.quadraticCurveTo(4, -12, -31, -4); x.fill();
    x.strokeStyle = '#2b1448';
    x.lineWidth = 7;
    x.beginPath(); x.moveTo(-22, -34); x.quadraticCurveTo(4, -44, 30, -36); x.stroke();
    x.restore();
  }
  x.strokeStyle = '#8f2f4f';
  x.lineWidth = 5;
  x.beginPath(); x.moveTo(114, 130); x.quadraticCurveTo(128, 137, 143, 129); x.stroke();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

let line: ReturnType<typeof plum> | null = null;

/** 裁判：身子一个网格、黑边一个、脸一片。material 由场馆给（要跟着场馆的灯） */
export function official(o: Official, material: THREE.Material): THREE.Group {
  const f = { round: 16, tall: 12 };
  const group = new THREE.Group();
  const parts: [string, THREE.BufferGeometry][] = body(f).map(([k, g]) => [[o.trousers, o.suit, o.skin, o.hair][k], g]);
  for (const g of HAIR[o.style](f)) parts.push([o.hair, g]);
  for (const s of [-1, 1]) parts.push(['#fff3e2', ball(f, 0.1 * s, -0.4, 0.42, 0.09, 0.04, 0.146)]);
  if (o.tie) parts.push(
    ['#fff3e2', new THREE.CylinderGeometry(0.055, 0.02, 0.17, 8).scale(1, 1, 0.4).translate(0, 0.32, 0.088)],
    [o.tie, new THREE.CylinderGeometry(0.014, 0.026, 0.2, 6).scale(1, 1, 0.5).translate(0, 0.29, 0.113)],
  );
  if (o.cap) parts.push(
    [o.cap, new THREE.SphereGeometry(HEAD.r * 1.17, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.37).translate(0, HEAD.y + 0.014, -0.01)],
    [o.cap, ball(f, 0, HEAD.y + 0.105, 0.24, 0.14, 0.018, 0.12)],
  );
  const c = new THREE.Color();
  const g = mergeGeometries(parts.map(([color, part]) => {
    const n = plain(part);
    const { count } = n.getAttribute('position');
    const tint = new Float32Array(count * 3);
    c.set(color);
    for (let i = 0; i < count; i++) c.toArray(tint, i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    n.setAttribute('line', new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
    return n;
  }))!;
  const skin = new THREE.Mesh(g, material);
  skin.castShadow = true;
  line ??= plum(4.4);
  const patch = new THREE.SphereGeometry(1, 18, 10, Math.PI / 2 - 0.86, 1.72, Math.PI / 2 - 0.42, 1.06).scale(HEAD.r * 1.012, HEAD.r * 0.942, HEAD.r * 0.962).translate(0, HEAD.y, 0);
  const face = new THREE.Mesh(patch, new THREE.MeshBasicMaterial({ map: features(o), transparent: true, depthWrite: false, fog: true }));
  face.renderOrder = 1;
  group.add(skin, new THREE.Mesh(g, line), face);
  group.scale.setScalar(0.87);
  return group;
}
