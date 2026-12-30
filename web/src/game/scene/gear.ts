// 球拍和羽毛球。尺寸按真的来：拍长 675 毫米、拍头 255 × 198、羽毛 16 根、球托直径 26 毫米

import * as THREE from 'three';
import type { Racket as Design, RacketForm } from '../kit.ts';
import { POP } from '../style.ts';
import { frameOf, inkOf } from './frames.ts';
import { racketPaint } from './racketpaint.ts';
import { type Toon, inked, toon } from './toon.ts';

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** 握拍点（离拍柄底 6.5 厘米）到拍面甜点的距离 */
export const SWEET = 0.475;
/** 拍柄底在哪 */
export const BUTT = -0.065;
/** 拍头的中心和半径：穿线机照着它拉线 */
export const HEAD_Y = 0.675 - 0.1295 + BUTT;
export const RX = 0.0925;
export const RY = 0.1215;
/** 拍框的形状，上圆下略方 */
export const FRAME_P = 2.22;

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

export interface RacketColors {
  frame: string;
  /** 拍框上的第二个颜色，也用在接头、锥帽和手胶收口 */
  accent: string;
  strings: string;
  grip: string;
  /** 这支拍的外形、花纹、漆面，新画风才画；没有就是平常的那一支 */
  design?: Design;
}

export interface Racket {
  group: THREE.Group;
  paint: (c: RacketColors) => void;
  /** 拍线那一层 */
  bed: THREE.Object3D;
  /** 会动的光走到第几秒；平常的拍子不理它 */
  tick: (seconds: number) => void;
}

/** 每种外形只搭一次，外形一样的拍子共用 */
const forms = new Map<RacketForm | '', { body: THREE.BufferGeometry; ink: THREE.BufferGeometry }>();
function formOf(form: RacketForm | '') {
  let made = forms.get(form);
  if (!made) {
    const body = frameOf(form);
    made = { body, ink: inkOf(body) };
    forms.set(form, made);
  }
  return made;
}

/** 有外形、有花纹的那一支：整支一个网格，加一圈墨线 */
function makeFancy() {
  const { material, paint, tick } = racketPaint();
  const { body, ink } = formOf('');
  const mesh = new THREE.Mesh(body, material);
  mesh.castShadow = true;
  // 每个点推多远已经写在网格里了，这里就是一倍
  const line = new THREE.Mesh(ink, inked(1));
  mesh.add(line);
  return {
    mesh,
    tick,
    wear(c: RacketColors, design: Design) {
      const shape = formOf(design.form ?? '');
      mesh.geometry = shape.body;
      line.geometry = shape.ink;
      paint(c, design);
    },
  };
}

/** 拍框上换颜色的几段，按角度（正右是 0，逆时针）：拍头顶上一段，下面两边各一段 */
const TWO_TONE = [[62, 118], [202, 238], [302, 338]];

export function makeRacket(colors: RacketColors): Racket {
  const group = new THREE.Group();
  const frame = toon(colors.frame, { gloss: 0.5 });
  const accent = toon(colors.accent, { gloss: 0.5 });
  const dark = toon('#2b2733', { gloss: 0.5 });
  const steel = toon('#e9e4f0', { gloss: 0.6 });
  const grip = toon(colors.grip);
  const ink = inked(2);
  const thin = inked(1.3);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, line: THREE.Material | null = ink) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.position.y = y;
    group.add(mesh);
    if (line) {
      g.setAttribute('line', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
      mesh.add(new THREE.Mesh(g, line));
    }
    return mesh;
  };
  // 拍框：上圆下略方（等距拍框），不是正椭圆
  const N = 96;
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const p = FRAME_P;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ring.push(V(Math.sign(c) * Math.abs(c) ** (2 / p) * RX, HEAD_Y + Math.sign(s) * Math.abs(s) ** (2 / p) * RY));
  }
  const whole = hoop(ring, 0.0044, 0.0058);
  const second = (i: number) => TWO_TONE.some(([from, to]) => (i / N) * 360 >= from && (i / N) * 360 < to);
  const per = whole.index!.count / N;
  const tris = whole.index!.array;
  const some = (pick: (i: number) => boolean) => {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) g.setAttribute(name, whole.attributes[name]);
    const index: number[] = [];
    for (let i = 0; i < N; i++) if (pick(i)) for (let k = 0; k < per; k++) index.push(tris[i * per + k]);
    g.setIndex(index);
    return g;
  };
  add(some((i) => !second(i)), frame, 0, null);
  add(some(second), accent, 0, null);
  whole.setAttribute('line', new THREE.Float32BufferAttribute(new Float32Array(whole.attributes.position.count).fill(1), 1));
  group.add(new THREE.Mesh(whole, ink));
  // 线孔那一圈：拍框里侧一道细的深色
  add(hoop(ring.map((q) => V(q.x * 0.962, HEAD_Y + (q.y - HEAD_Y) * 0.971)), 0.0012, 0.0022, 5), dark, 0, null);
  // T 型接头：上面张开贴住拍框，往下收进中杆
  const joint = HEAD_Y - RY;
  const lathe = (points: [number, number][], sides = 14) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);
  const tee = add(lathe([[0.0001, 0.004], [0.0118, 0.003], [0.0092, -0.004], [0.0056, -0.012], [0.0046, -0.03], [0.0001, -0.0301]]), accent, joint, thin);
  tee.scale.z = 0.62;
  // 中杆：细，中间一段亮的
  const shaftFrom = 0.142 + BUTT;
  const shaftTo = joint - 0.026;
  const long = shaftTo - shaftFrom;
  add(new THREE.CylinderGeometry(0.0037, 0.0037, long, 10), dark, (shaftFrom + shaftTo) / 2);
  add(new THREE.CylinderGeometry(0.0039, 0.0039, long * 0.16, 10), frame, shaftFrom + long * 0.62, null);
  add(new THREE.CylinderGeometry(0.00395, 0.00395, 0.0025, 10), steel, shaftFrom + long * 0.53, null);
  add(new THREE.CylinderGeometry(0.00395, 0.00395, 0.0025, 10), steel, shaftFrom + long * 0.71, null);
  // 锥帽：喇叭形，上面一道第二色
  add(lathe([[0.0001, 0.04], [0.0046, 0.0395], [0.0056, 0.026], [0.0082, 0.012], [0.0126, 0], [0.0001, -0.0001]], 18), frame, shaftFrom - 0.01, thin);
  add(lathe([[0.0001, 0.013], [0.0088, 0.0125], [0.0118, 0.0045], [0.0001, 0.004]], 18), accent, shaftFrom - 0.0095, null).scale.setScalar(1.02);
  // 手胶：八角柄，缠出来的斜棱
  const wrapG = new THREE.CylinderGeometry(0.0128, 0.0134, 0.142, 16, 56);
  const pos = wrapG.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const ridge = 1 + 0.06 * Math.max(0, Math.sin(pos.getY(i) * 270 + a)) ** 8;
    pos.setX(i, pos.getX(i) * ridge);
    pos.setZ(i, pos.getZ(i) * ridge * 0.92);
  }
  wrapG.computeVertexNormals();
  add(wrapG, grip, BUTT + 0.071);
  // 手胶收口的胶带、拍柄底盖
  add(new THREE.CylinderGeometry(0.0134, 0.0136, 0.0075, 18), accent, BUTT + 0.1385, null);
  add(lathe([[0.0001, 0.006], [0.0142, 0.0055], [0.0156, 0.0005], [0.0156, -0.0035], [0.0128, -0.0055], [0.0001, -0.0056]], 18), frame, BUTT, thin);
  add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.001, 18), accent, BUTT - 0.0058, null);
  // 平常的那一支到这里齐了。有设计的整支换掉，只共用拍线；先做好藏着，着色器才能一起提前编译
  const plain = [...group.children];
  const fancy = POP ? makeFancy() : null;
  if (fancy) group.add(fancy.mesh);
  const dress = (c: RacketColors) => {
    if (!fancy) return;
    fancy.mesh.visible = !!c.design;
    for (const o of plain) o.visible = !c.design;
    if (c.design) fancy.wear(c, c.design);
  };
  dress(colors);
  const net = new THREE.MeshStandardMaterial({ map: stringTexture(), color: colors.strings, transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false });
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(RX * 2, RY * 2), net);
  bed.position.y = HEAD_Y;
  bed.renderOrder = 2;
  group.add(bed);
  return {
    group,
    bed,
    paint(c) {
      const lift = (x: string) => (x === '#17140f' ? '#2b2733' : x);
      frame.uniforms.color.value.set(lift(c.frame));
      accent.uniforms.color.value.set(lift(c.accent));
      grip.uniforms.color.value.set(lift(c.grip));
      net.color.set(c.strings);
      dress(c);
    },
    tick(seconds) {
      if (fancy?.mesh.visible) fancy.tick(seconds);
    },
  };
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
