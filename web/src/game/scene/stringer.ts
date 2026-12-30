// 穿线机：转台夹着球拍，拉线头在靠镜头这边。先竖线，从中间往两边；转台转九十度，再横线，从下往上一上一下地编。
// 顺序照真的来（docs/strings.md）。每拉一根，表上的磅数从 0 走到定好的数，夹子跟上去夹住

import * as THREE from 'three';
import { FRAME_P, HEAD_Y, makeRacket, type RacketColors, RX, RY } from './gear.ts';
import { POP } from '../style.ts';
import { inked, lined, toon } from './toon.ts';
import { CROSSES, MAINS, PULLS } from '../strings.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const ease = (u: number) => u * u * (3 - 2 * u);

/** 台面多高 */
const TABLE = 0.9;
/** 球拍躺在台面上面多高 */
const LIFT = 0.088;
const A = RX * 0.962;
const B = RY * 0.971;
/** 线到拍框为止有多长（一半） */
const half = (at: number, across: number, along: number) => along * Math.max(0, 1 - Math.abs(at / across) ** FRAME_P) ** (1 / FRAME_P);
const mainX = (i: number) => (i - (MAINS - 1) / 2) * 0.0078;
const crossY = (j: number) => (j - (CROSSES - 1) / 2) * 0.0108;
/** 第 n 根拉的是哪一条竖线：从中间往两边，一左一右 */
const mainAt = (n: number) => (n % 2 ? MAINS / 2 + (n - 1) / 2 : MAINS / 2 - 1 - n / 2);

/** 一批线合成一个网格，按拉的先后排：画到第几根，只要改画多少个三角形 */
function threads(paths: THREE.Vector3[][], radius: number) {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  /** 每一根从第几个下标开始，最后一个是总数 */
  const from = [0];
  for (const path of paths) {
    const along = path[path.length - 1].clone().sub(path[0]).normalize();
    const side = V(-along.y, along.x);
    const base = position.length / 3;
    path.forEach((p, k) => {
      for (const [s, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        position.push(p.x + side.x * s * radius, p.y + side.y * s * radius, p.z + z * radius);
        normal.push(side.x * s, side.y * s, z);
      }
      if (!k) return;
      for (let e = 0; e < 4; e++) {
        const [a, b] = [base + (k - 1) * 4 + e, base + (k - 1) * 4 + ((e + 1) % 4)];
        index.push(a, b, a + 4, b, b + 4, a + 4);
      }
    });
    from.push(index.length);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return { g, from };
}

/** 圆角的板子，躺在 y = 0 上 */
function slab(w: number, l: number, h: number, r: number) {
  const s = new THREE.Shape();
  const [x, y] = [w / 2, l / 2];
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const b = Math.min(0.006, h * 0.2);
  return new THREE.ExtrudeGeometry(s, { depth: h - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, b, 0);
}

export interface Pull {
  /** 第几根，0 起 */
  n: number;
  cross: boolean;
  /** 这根线有多长，0–1：短的音高 */
  long: number;
}

export class Stringer {
  group = new THREE.Group();
  /** 拉到第几根了 */
  at = 0;
  /** 正在穿 */
  busy = false;
  onPull: ((p: Pull) => void) | null = null;
  onTurn: (() => void) | null = null;
  onDone: (() => void) | null = null;
  private table = new THREE.Group();
  private racket: ReturnType<typeof makeRacket>;
  private line = toon('#fbfaf4', { gloss: 0.35, shade: '#8d86b0' });
  private mains: { mesh: THREE.Mesh; from: number[] };
  private crosses: { mesh: THREE.Mesh; from: number[] };
  private tail: THREE.Mesh;
  private hot: THREE.Mesh;
  private head = new THREE.Group();
  private clip = new THREE.Group();
  private lcd: { c: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string };
  private pounds = 24;
  private rate = 0;
  private held = false;
  private turned = 0;
  private wave = { i: -1, a: 0, t: 0 };
  private ray = new THREE.Raycaster();

  constructor() {
    const ink = inked(POP ? 4.4 : 2.4);
    const thin = inked(POP ? 3 : 1.6);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, at = V(), line: THREE.Material | null = ink) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.copy(at);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      if (line) mesh.add(new THREE.Mesh(POP ? lined(g) : g, line));
      return mesh;
    };
    const body = toon('#7b5cff', { gloss: 0.4 });
    const dark = toon('#2b2733', { gloss: 0.3 });
    const steel = toon('#e9e4f0', { gloss: 0.7 });
    const lime = toon('#d4f33f', { gloss: 0.3 });
    const peach = toon('#ff8f6b', { gloss: 0.3 });
    // 底座、柱子、机身
    add(this.group, slab(0.5, 0.56, 0.05, 0.09), dark);
    add(this.group, new THREE.CylinderGeometry(0.055, 0.075, TABLE - 0.1, 20), body, V(0, (TABLE - 0.1) / 2 + 0.04, 0));
    add(this.group, slab(0.3, 0.66, 0.075, 0.075), body, V(0, TABLE - 0.075, 0.12));
    add(this.group, slab(0.18, 0.2, 0.012, 0.04), lime, V(0, TABLE, 0.335), thin);
    // 拉线头走的两根轨
    for (const x of [-0.055, 0.055]) add(this.group, new THREE.CylinderGeometry(0.008, 0.008, 0.24, 10).rotateX(Math.PI / 2), steel, V(x, TABLE + 0.03, 0.33), thin);
    // 转台：圆盘和六个撑脚
    add(this.table, new THREE.CylinderGeometry(0.178, 0.185, 0.022, 44), dark, V(0, 0.018, 0));
    add(this.table, new THREE.TorusGeometry(0.178, 0.005, 6, 48).rotateX(Math.PI / 2), lime, V(0, 0.028, 0), null);
    for (const deg of [90, 270, 38, 142, 218, 322]) {
      const a = (deg * Math.PI) / 180;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const out = 1.075;
      const x = Math.sign(c) * Math.abs(c) ** (2 / FRAME_P) * RX * out;
      const z = Math.sign(s) * Math.abs(s) ** (2 / FRAME_P) * RY * out;
      // 拍柄那头要让开中杆：撑脚放到两边
      for (const dx of deg === 270 ? [-0.022, 0.022] : [0]) {
        const post = add(this.table, slab(0.022, 0.026, LIFT - 0.018, 0.006), deg % 180 === 90 ? steel : body, V(x + dx, 0.028, z), thin);
        post.rotation.y = Math.atan2(c, s);
        const pad = add(this.table, slab(0.026, 0.016, 0.018, 0.005), peach, V(x + dx, LIFT - 0.002, z), thin);
        pad.rotation.y = post.rotation.y;
      }
    }
    this.table.position.y = TABLE;
    this.group.add(this.table);

    // 球拍躺着：拍头顶朝着镜头，拍柄朝里
    this.racket = makeRacket({ frame: '#d4f33f', accent: '#17140f', strings: '#ffffff', grip: '#ffffff' });
    this.racket.bed.visible = false;
    const lying = new THREE.Group();
    lying.rotation.x = Math.PI / 2;
    lying.position.y = LIFT;
    this.racket.group.position.y = -HEAD_Y;
    lying.add(this.racket.group);
    this.table.add(lying);

    // 线：竖线平的，横线一上一下
    const r = 0.00078;
    const v = threads(Array.from({ length: MAINS }, (_, n) => {
      const x = mainX(mainAt(n));
      const y = half(x, A, B);
      return Array.from({ length: 13 }, (_, k) => V(x, -y + (y * 2 * k) / 12));
    }), r);
    const h = threads(Array.from({ length: CROSSES }, (_, j) => {
      const y = crossY(j);
      const x = half(y, B, A);
      const path = [V(-x, y)];
      for (let i = 0; i < MAINS; i++) if (Math.abs(mainX(i)) < x - 0.001) path.push(V(mainX(i), y, (i + j) % 2 ? 0.0013 : -0.0013));
      path.push(V(x, y));
      return j % 2 ? path.reverse() : path;
    }), r);
    const lay = ({ g, from }: ReturnType<typeof threads>) => {
      const mesh = new THREE.Mesh(g, this.line);
      mesh.castShadow = true;
      lying.add(mesh);
      return { mesh, from };
    };
    this.mains = lay(v);
    this.crosses = lay(h);
    // 弹一下，亮着抖的那根
    this.hot = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 1, 0.0022), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.hot.visible = false;
    lying.add(this.hot);

    // 拉线头：夹线的滚筒、磅数表
    add(this.head, slab(0.15, 0.12, 0.062, 0.022), peach, V(0, 0.022, 0.05));
    add(this.head, new THREE.CylinderGeometry(0.021, 0.021, 0.05, 18).rotateZ(Math.PI / 2), steel, V(0, 0.082, 0.006), thin);
    for (const x of [-0.031, 0.031]) add(this.head, new THREE.CylinderGeometry(0.027, 0.027, 0.012, 20).rotateZ(Math.PI / 2), dark, V(x, 0.082, 0.006), thin);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lcd = { c: canvas.getContext('2d')!, tex, text: '' };
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.055), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    face.position.set(0, 0.0855, 0.071);
    face.rotation.x = -Math.PI / 2;
    this.head.add(face);
    this.head.position.set(0, TABLE, 0.27);
    this.group.add(this.head);

    this.tail = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 1, 5).translate(0, 0.5, 0), this.line);
    this.group.add(this.tail);
    // 夹子：夹住刚拉好的那根
    add(this.clip, slab(0.02, 0.03, 0.03, 0.005), lime, V(0, 0, 0), thin);
    add(this.clip, new THREE.CylinderGeometry(0.004, 0.004, 0.034, 8).rotateZ(Math.PI / 2), steel, V(0.012, 0.03, 0), null);
    this.group.add(this.clip);
    this.group.visible = false;
    this.show(0);
  }

  /** 换上哪支拍、哪种线、多少磅。没开始穿的时候，按已经穿好的样子摆着 */
  set(colors: RacketColors, pounds: number) {
    this.racket.paint(colors);
    this.line.uniforms.color.value.set(colors.strings);
    this.pounds = pounds;
    if (!this.busy) this.show(this.at);
  }

  /** 夹着的那支拍，会动的光走到第几秒 */
  tick(seconds: number) {
    this.racket.tick(seconds);
  }

  /** 穿好的样子：放上去看 */
  full() {
    this.busy = false;
    this.at = PULLS;
    this.turned = 0;
    this.show(PULLS);
  }
  /** 剪掉旧线，从头穿 */
  begin() {
    this.busy = true;
    this.held = false;
    this.rate = this.at = this.turned = 0;
    this.show(0);
  }
  /** 按住：一根接一根，越来越快；点一下：拉一根 */
  hold(on: boolean) {
    this.held = on;
    if (on) this.rate = Math.max(this.rate, 3.2);
  }
  /** 不想等：剩下的一下子穿完 */
  finish() {
    if (!this.busy) return;
    this.full();
    this.onDone?.();
  }

  update(dt: number) {
    if (!this.group.visible) return;
    const w = this.wave;
    if (w.a > 0.02) {
      w.t += dt;
      w.a *= Math.exp(-dt * 7);
      this.hot.position.x = mainX(w.i) + Math.sin(w.t * 95) * 0.0024 * w.a;
      this.hot.position.z = -0.0016;
    } else this.hot.visible = false;
    if (!this.busy) {
      // 穿完了，转台转回来
      this.turned += (0 - this.turned) * (1 - Math.exp(-dt * 6));
      this.table.rotation.y = -this.turned * (Math.PI / 2);
      return;
    }
    // 竖线拉完，转台先转过去
    if (this.at >= MAINS && this.turned < 1) {
      if (this.turned === 0) this.onTurn?.();
      this.turned = Math.min(1, this.turned + dt / 0.55);
      this.show(this.at);
      return;
    }
    // 松手：正在拉的这根拉完就停
    if (this.held) this.rate = Math.min(9.5, this.rate + dt * 2.6);
    else if (this.at % 1 < 0.02) this.rate = 0;
    const before = Math.floor(this.at);
    let next = this.at + this.rate * dt;
    if (!this.held) next = Math.min(next, Math.ceil(this.at - 0.02));
    if (before < MAINS) next = Math.min(next, MAINS);
    this.at = Math.min(PULLS, next);
    for (let n = before; n < Math.floor(this.at + 1e-6); n++) {
      const cross = n >= MAINS;
      const long = cross ? half(crossY(n - MAINS), B, A) / A : half(mainX(mainAt(n)), A, B) / B;
      this.onPull?.({ n, cross, long });
    }
    this.show(this.at);
    if (this.at >= PULLS - 1e-6) {
      this.busy = false;
      this.at = PULLS;
      this.onDone?.();
    }
  }

  private show(at: number) {
    this.table.rotation.y = -ease(this.turned) * (Math.PI / 2);
    // 线先穿过去（前四成），再拉紧（到八成五），夹住
    const done = Math.floor(at + 1e-6);
    const u = at - done;
    const feed = clamp(u / 0.4);
    const pull = ease(clamp((u - 0.4) / 0.45));
    const draw = ({ mesh, from }: { mesh: THREE.Mesh; from: number[] }, n: number) => {
      const total = from.length - 1;
      const i = clamp(Math.floor(n), 0, total);
      const part = i < total ? (from[i + 1] - from[i]) * (n - i) : 0;
      mesh.geometry.setDrawRange(0, from[i] + Math.floor(part / 24) * 24);
      mesh.visible = n > 0;
    };
    const n = done + feed;
    draw(this.mains, Math.min(MAINS, n));
    draw(this.crosses, Math.max(0, (done < MAINS ? 0 : n) - MAINS));
    // 从拍框出来，拉到夹线的滚筒上
    const on = this.busy && u > 0.02 && done < PULLS;
    const cross = done >= MAINS;
    const x = cross ? crossY(done - MAINS) : mainX(mainAt(done));
    const edge = cross ? half(x, B, A) : half(x, A, B);
    // 转过去以后，拍头顶朝左：横线从下往上，是从右往左
    const side = cross ? -x : x;
    this.head.position.z = 0.25 + 0.05 * pull;
    this.tail.visible = on;
    if (on) {
      const a = V(side, TABLE + LIFT, edge + 0.004);
      const b = V(clamp(side, -0.02, 0.02), TABLE + 0.103, this.head.position.z + 0.006);
      this.tail.position.copy(a);
      const d = b.sub(a);
      this.tail.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
      this.tail.scale.set(1, d.length() * clamp(u / 0.4), 1);
    }
    this.clip.visible = this.busy;
    if (done > 0 || u > 0.85) {
      const k = Math.max(0, u > 0.85 ? done : done - 1);
      const c = k >= MAINS;
      const cx = c ? -crossY(k - MAINS) : mainX(mainAt(k));
      if (c === cross || this.turned === 0) this.clip.position.set(cx, TABLE + LIFT - 0.044, (c ? half(cx, B, A) : half(cx, A, B)) - 0.02);
    } else this.clip.position.set(0.1, TABLE + 0.03, 0.2);
    this.write(on ? pull * this.pounds : this.busy ? 0 : this.pounds);
  }

  private write(lb: number) {
    const text = lb >= this.pounds - 0.05 ? `${this.pounds}.0` : lb.toFixed(1);
    const { c, tex } = this.lcd;
    const full = lb >= this.pounds - 0.05;
    if (this.lcd.text === text + full) return;
    this.lcd.text = text + full;
    c.fillStyle = full ? '#d4f33f' : '#17140f';
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = full ? '#17140f' : '#d4f33f';
    c.font = '900 92px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 128, 70);
    tex.needsUpdate = true;
  }

  /** 画布上的一点（−1…1）落在哪根竖线上；没碰到拍面返回 −1 */
  touch(x: number, y: number, camera: THREE.Camera) {
    this.ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const lying = this.racket.group.parent!;
    lying.updateWorldMatrix(true, false);
    const back = lying.matrixWorld.clone().invert();
    const o = this.ray.ray.origin.clone().applyMatrix4(back);
    const d = this.ray.ray.direction.clone().transformDirection(back);
    if (Math.abs(d.z) < 1e-4) return -1;
    const p = o.addScaledVector(d, -o.z / d.z);
    if (Math.abs(p.y) > half(p.x, RX, RY) || Math.abs(p.x) > RX) return -1;
    return clamp(Math.round(p.x / 0.0078 + (MAINS - 1) / 2), 0, MAINS - 1);
  }
  /** 弹一下这根 */
  pluck(i: number) {
    this.wave = { i, a: 1, t: 0 };
    this.hot.visible = true;
    this.hot.position.y = 0;
    this.hot.scale.y = half(mainX(i), A, B) * 2;
    return half(mainX(i), A, B) / B;
  }
}
