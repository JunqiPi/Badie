// 球拍和羽毛球。尺寸按真的来：拍长 675 毫米、拍头 255 × 198、羽毛 16 根、球托直径 26 毫米

import * as THREE from 'three';
import { type Toon, inked, toon } from './toon.ts';

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** 握拍点（离拍柄底 6.5 厘米）到拍面甜点的距离 */
export const SWEET = 0.475;
const BUTT = -0.065;
const HEAD_Y = 0.675 - 0.1295 + BUTT;
const RX = 0.0925;
const RY = 0.1215;

/** 沿一圈闭合曲线扫出管子（截面是压扁的椭圆，拍框侧面比正面厚） */
function hoop(points: THREE.Vector3[], width: number, depth: number, sides = 8) {
  const n = points.length;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = points[(i + 1) % n].clone().sub(points[(i + n - 1) % n]).normalize();
    const out = V(t.y, -t.x);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      position.push(points[i].x + out.x * c * width, points[i].y + out.y * c * width, s * depth);
      const nx = c / width;
      const nz = s / depth;
      const l = Math.hypot(nx, nz);
      normal.push((out.x * nx) / l, (out.y * nx) / l, nz / l);
      const j = ((i + 1) % n) * sides;
      const q = i * sides;
      const k2 = (k + 1) % sides;
      index.push(q + k, j + k, q + k2, j + k, j + k2, q + k2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

/** 拍线画在贴图上，远看靠 mipmap 自然变成一层薄纱，不闪 */
let strings: THREE.CanvasTexture | null = null;
function stringTexture() {
  if (strings) return strings;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, 1024, 1024);
  x.beginPath();
  x.ellipse(512, 512, 511, 511, 0, 0, Math.PI * 2);
  x.clip();
  const draw = (dx: number, dy: number, color: string, w: number) => {
    x.strokeStyle = color;
    x.lineWidth = w;
    for (let i = 0; i < 22; i++) {
      const p = ((i + 0.5) / 22) * 1024 + dx;
      x.beginPath();
      x.moveTo(p, 0);
      x.lineTo(p, 1024);
      x.stroke();
    }
    for (let i = 0; i < 23; i++) {
      const p = ((i + 0.5) / 23) * 1024 + dy;
      x.beginPath();
      x.moveTo(0, p);
      x.lineTo(1024, p);
      x.stroke();
    }
  };
  draw(1.5, 2, 'rgba(23,20,15,.35)', 5);
  draw(0, 0, '#fbfaf4', 4.6);
  strings = new THREE.CanvasTexture(c);
  strings.colorSpace = THREE.SRGBColorSpace;
  strings.anisotropy = 8;
  return strings;
}

export interface Racket {
  group: THREE.Group;
  frame: Toon;
  grip: Toon;
}

export function makeRacket(color: string, wrap: string): Racket {
  const group = new THREE.Group();
  const frame = toon(color, { gloss: 0.4 });
  const dark = toon('#1b1813', { gloss: 0.3 });
  const grip = toon(wrap);
  const ink = inked(2);
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    group.add(mesh);
    if (m !== dark) {
      g.setAttribute('line', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
      mesh.add(new THREE.Mesh(g, ink));
    }
    return mesh;
  };
  // 拍框：上圆下略方（等距拍框），不是正椭圆
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const p = 2.22;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ring.push(V(Math.sign(c) * Math.abs(c) ** (2 / p) * RX, HEAD_Y + Math.sign(s) * Math.abs(s) ** (2 / p) * RY));
  }
  add(hoop(ring, 0.0042, 0.0056), frame);
  // 三角接头、中杆、锥帽、手胶
  const throat = add(new THREE.CylinderGeometry(0.0048, 0.0042, 0.026, 10), frame);
  throat.position.y = HEAD_Y - RY - 0.011;
  const shaftFrom = 0.142 + BUTT;
  const shaftTo = HEAD_Y - RY - 0.02;
  const shaft = add(new THREE.CylinderGeometry(0.0036, 0.0036, shaftTo - shaftFrom, 10), dark);
  shaft.position.y = (shaftFrom + shaftTo) / 2;
  const collar = add(new THREE.CylinderGeometry(0.0042, 0.0122, 0.034, 12), dark);
  collar.position.y = shaftFrom + 0.004;
  // 手胶：八角柄，缠出来的斜棱
  const wrapG = new THREE.CylinderGeometry(0.0128, 0.0134, 0.142, 16, 48);
  const pos = wrapG.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const ridge = 1 + 0.045 * Math.max(0, Math.sin(pos.getY(i) * 290 + a)) ** 6;
    pos.setX(i, pos.getX(i) * ridge);
    pos.setZ(i, pos.getZ(i) * ridge * 0.92);
  }
  wrapG.computeVertexNormals();
  const handle = add(wrapG, grip);
  handle.position.y = BUTT + 0.071;
  const cap = add(new THREE.CylinderGeometry(0.0146, 0.0152, 0.008, 16), dark);
  cap.position.y = BUTT;
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(RX * 2, RY * 2),
    new THREE.MeshStandardMaterial({ map: stringTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false }),
  );
  bed.position.y = HEAD_Y;
  bed.renderOrder = 2;
  group.add(bed);
  return { group, frame, grip };
}

/** 羽毛球：球托朝 +y（飞的方向），羽毛在后面张开 */
export function makeShuttle() {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const push = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => {
    position.push(p.x, p.y, p.z);
    normal.push(n.x, n.y, n.z);
    color.push(c.r, c.g, c.b);
    return position.length / 3 - 1;
  };
  const white = new THREE.Color('#ffffff');
  const shade = new THREE.Color('#d9d6cb');
  const quill = new THREE.Color('#f3ead2');
  // 羽毛：16 片，每片带一点弧度和扭角，一片压着下一片
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const dir = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const rows = 7;
    const base = position.length / 3;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const y = -0.006 - 0.064 * t;
      const radius = 0.0112 + 0.0215 * t;
      // 羽片从中段开始张开，尖端收圆
      const w = t < 0.36 ? 0.0011 : 0.0078 * Math.sin(Math.min(1, (t - 0.32) / 0.3) * (Math.PI / 2)) * (t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.17) ** 2)) : 1);
      for (const k of [-1, 0, 1]) {
        const p = dir.clone().multiplyScalar(radius + (k === 0 ? 0.0008 : 0) + k * 0.0016).addScaledVector(side, k * w);
        p.y = y;
        const n = dir.clone().multiplyScalar(0.94).addScaledVector(side, k * 0.3);
        n.y = 0.32;
        push(p, n.normalize(), k === 0 ? quill : t > 0.3 ? white : shade);
      }
      if (r) {
        const q = base + (r - 1) * 3;
        for (const k of [0, 1]) index.push(q + k, q + k + 3, q + k + 1, q + k + 1, q + k + 3, q + k + 4);
      }
    }
  }
  const feathers = new THREE.BufferGeometry();
  feathers.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  feathers.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  feathers.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  feathers.setIndex(index);
  const group = new THREE.Group();
  const feather = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7, emissive: '#ffffff', emissiveIntensity: 0.32 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  add(feathers, feather);
  // 两道缠线
  for (const [y, r] of [[-0.024, 0.0178], [-0.034, 0.0213]]) {
    const ring = add(new THREE.TorusGeometry(r, 0.0006, 5, 32), new THREE.MeshStandardMaterial({ color: '#efe9da', roughness: 0.8 }), y);
    ring.rotation.x = Math.PI / 2;
  }
  const cork = new THREE.MeshStandardMaterial({ color: '#fbf6e8', roughness: 0.55, emissive: '#fff6df', emissiveIntensity: 0.2 });
  add(new THREE.SphereGeometry(0.013, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), cork, 0.008);
  add(new THREE.CylinderGeometry(0.013, 0.0128, 0.015, 18), cork, 0.0005);
  // 球托上的柠檬色带子
  add(new THREE.CylinderGeometry(0.01325, 0.01325, 0.0036, 18, 1, true), new THREE.MeshStandardMaterial({ color: '#d4f33f', roughness: 0.6 }), -0.004);
  return group;
}
