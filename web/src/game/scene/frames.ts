// 球拍的网格，每种外形现搭一份：拍框、三通、中杆、锥帽、手胶，外加翅膀、角、冰晶这些长在外沿上的东西。
// 对应手机版的 Frames.cs，改外形要两边一起改。尺寸和线孔的位置都照 gear.ts，外形只往外长：手感、穿线机都不受影响。
// 手机版是左手坐标，这里是右手：算的时候照手机版的数走，落进网格那一下才把 z 翻过来，左右就不会反；三角形按法线排，正面总是朝外。
// 和 gear.ts 互相引用：那边的尺寸只能在函数里用，提到文件顶层会还没算好

import * as THREE from 'three';
import type { RacketForm } from '../kit.ts';
import { BUTT, FRAME_P, HEAD_Y, RX, RY } from './gear.ts';

/** 第几号颜色，和 racketpaint.ts 的颜色表一个顺序 */
const [BODY, ACCENT, DARK, STEEL, GRIP, THIRD, GLOW] = [0, 1, 2, 3, 4, 5, 6];
/** 拍框、中杆的半宽：只有新画风用，比真的粗一点，远看才看得清花纹 */
const TUBE = 0.0044 * 1.35;
const ROD = 0.0037 * 1.25;
/** 半圈拍框是拍框自己多少倍宽：花纹按这个铺，不会拉长 */
export const LONG = 0.34 / (2.1 * TUBE);

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const U = (x: number, y: number) => new THREE.Vector2(x, y);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const smooth = (n: number) => clamp01(n) ** 2 * (3 - 2 * clamp01(n));
/** 从 p 往 d 走 k */
const go = (p: THREE.Vector2, d: THREE.Vector2, k: number) => p.clone().addScaledVector(d, k);

type Shape = (u: number) => number;
/** 沿着多远、横着多远、是哪一段（1 拍框 2 中杆 3 装饰 4 手胶）、装饰尖上的颜色 */
type Place = [number, number, number, number];
/** 第几号颜色、黑边粗细（0 = 不描）、在哪 */
type Spot = [slot: number, px: number, place?: Place];

/** 拍框中线上的一点，t 从三通往右绕一圈回来；out 朝外 */
function rim(t: number) {
  const at = (u: number) => {
    const a = ((270 + 360 * u) * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return U(Math.sign(c) * Math.abs(c) ** (2 / FRAME_P) * RX, HEAD_Y + Math.sign(s) * Math.abs(s) ** (2 / FRAME_P) * RY);
  };
  const d = at(t + 0.004).sub(at(t - 0.004)).normalize();
  return { p: at(t), out: U(d.y, -d.x) };
}

const hill = (x: number, from: number, to: number, soft: number) => smooth((x - from + soft) / soft) * smooth((to + soft - x) / soft);

// ———— 一片叶子从根到尖有多宽

const feather: Shape = (u) => Math.sqrt(clamp01(u * 4 + 0.25)) * (1 - u) ** 0.55;
/** 翎毛：边上开两道口子 */
const barbs: Shape = (u) => feather(u) * Math.min(1, 0.62 + 5 * Math.min(Math.abs(u - 0.38), Math.abs(u - 0.66)));
const thorn: Shape = (u) => 1 - u;
const tusk: Shape = (u) => (1 - u) ** 0.7;
const flare: Shape = (u) => (1 - u) ** 1.7;
const petal: Shape = (u) => Math.sin(Math.PI * clamp01(u * 0.93 + 0.07) ** 0.8);
const ear: Shape = (u) => (1 - u) ** 0.8;
const crystal: Shape = (u) => Math.min(1, (1 - u) * 2.6);

class Frame {
  private at: number[] = [];
  private way: number[] = [];
  private slot: number[] = [];
  private place: number[] = [];
  private tris: number[] = [];
  private form: RacketForm | '';

  constructor(form: RacketForm | '') {
    this.form = form;
    this.ring();
    this.stick();
    this.extra();
  }

  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.way, 3));
    g.setAttribute('slot', new THREE.Float32BufferAttribute(this.slot, 2));
    g.setAttribute('away', new THREE.Float32BufferAttribute(rounded(this.at, this.way), 3));
    g.setAttribute('place', new THREE.Float32BufferAttribute(this.place, 4));
    g.setIndex(this.tris);
    return g;
  }

  // ———— 拍框

  /** 这一处的截面：往外多宽、多厚（拍框半宽的几倍）、方不方、外沿收不收尖 */
  private cut(t: number): { out: number; deep: number; square: number; keen: number } {
    const h = 1 - Math.abs(2 * t - 1);
    switch (this.form) {
      case 'box':
        return { out: 1.2, deep: 1.5, square: 4.5, keen: 0 };
      case 'armor':
        return { out: 1.15 + 1.15 * hill(h, 0.26, 0.4, 0.02) + 0.85 * hill(h, 0.66, 0.76, 0.02), deep: 1.55 + 0.3 * hill(h, 0.26, 0.4, 0.02), square: 5, keen: 0 };
      case 'blade':
      case 'fin':
        return { out: 1 + 0.75 * hill(h, 0.16, 0.5, 0.2), deep: 1.25, square: 2, keen: 0.75 };
      case 'node':
        return { out: 1 + 0.42 * Math.exp(-((((h * 5 + 0.5) % 1 - 0.5) / 0.075) ** 2)), deep: 1.3, square: 2, keen: 0 };
      case 'zig':
        return { out: 1.15, deep: 1.4, square: 3.4, keen: 0.4 };
      case 'horn':
      case 'star':
      case 'wing':
        return { out: 1.2, deep: 1.45, square: 2.6, keen: 0.25 };
      default:
        return { out: 1.02, deep: 1.3, square: 2, keen: 0 };
    }
  }

  private ring() {
    const [n, m] = [88, 8];
    const grid: THREE.Vector3[][] = [];
    const core: THREE.Vector3[] = [];
    const hole: THREE.Vector3[][] = [];
    const inner: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const { p, out } = rim(i / n);
      const c = this.cut(i / n);
      const [mid, wide] = [((c.out - 1) / 2) * TUBE, ((c.out + 1) / 2) * TUBE];
      const spot = (d: number, z: number) => V(p.x + out.x * d, p.y + out.y * d, z);
      const fat = (x: number) => (Math.abs(x) < 1e-5 ? 0 : Math.sign(x) * Math.abs(x) ** (2 / c.square));
      core.push(spot(mid, 0));
      grid.push(Array.from({ length: m + 1 }, (_, k) => {
        const a = (k * Math.PI * 2) / m;
        const x = fat(Math.cos(a));
        const z = fat(Math.sin(a)) * (1 - c.keen * Math.max(0, x) ** 1.6);
        return spot(mid + wide * x, z * c.deep * TUBE);
      }));
      // 线孔那一圈：拍框里侧一道细的深色
      inner.push(spot(-TUBE * 0.96, 0));
      hole.push(Array.from({ length: 6 }, (_, k) => {
        const a = (k * Math.PI * 2) / 5;
        return spot(-TUBE * 0.96 + Math.cos(a) * 0.0012, Math.sin(a) * TUBE * 0.5);
      }));
    }
    this.skin(grid, core, true, true, (i, k) => [BODY, 2, [i / n, (Math.cos((k * Math.PI * 2) / m) + 1) / 2, 1, 0]]);
    this.skin(hole, inner, true, true, () => [DARK, 0]);
  }

  // ———— 三通、中杆、锥帽、手胶

  private stick() {
    const joint = HEAD_Y - RY;
    const f = ROD / 0.0037;
    this.lathe(joint, 0.62, ACCENT, 1.3, 16, [[0, 0.004], [0.0118 * f, 0.003], [0.0092 * f, -0.004], [0.0056 * f, -0.012], [0.0046 * f, -0.03], [0, -0.0301]]);
    const from = 0.142 + BUTT;
    const to = joint - 0.02;
    const [rows, turn] = [16, 10];
    const shaft = Array.from({ length: rows + 1 }, (_, i) => V(0, mix(to, from, i / rows), 0));
    const tube = shaft.map((c) => Array.from({ length: turn + 1 }, (_, k) => {
      const a = (k * Math.PI * 2) / turn;
      return V(Math.cos(a) * ROD, c.y, -Math.sin(a) * ROD);
    }));
    this.skin(tube, shaft, false, true, (i, k) => [DARK, 2, [i / rows, Math.abs(Math.cos((k * Math.PI * 2) / turn)), 2, 0]]);

    // 锥帽：喇叭形，下沿一道第二色。最贵的几把锥帽是一节一节的
    const cone = from - 0.01;
    const grand = this.form === 'wing' || this.form === 'zig' || this.form === 'horn' || this.form === 'star';
    if (grand) {
      this.lathe(cone, 1, ACCENT, 1.6, 18, [[0, 0.05], [ROD * 1.25, 0.05], [ROD * 1.7, 0.042], [ROD * 1.3, 0.038], [ROD * 1.5, 0.026], [0.0125, 0.018], [0.0095, 0.013], [0.0145, 0.002], [0.0135, 0], [0, -0.0001]]);
      this.lathe(cone - 0.001, 1, GLOW, 0, 18, [[0, 0.0172], [0.0118, 0.0165], [0.0118, 0.0135], [0, 0.013]]);
    } else {
      this.lathe(cone, 1, BODY, 1.3, 18, [[0, 0.04], [ROD * 1.24, 0.0395], [ROD * 1.45, 0.026], [0.0088, 0.012], [0.0126, 0], [0, -0.0001]]);
      this.lathe(cone + 0.0005, 1, ACCENT, 0, 18, [[0, 0.013], [0.0091, 0.0125], [0.0121, 0.0045], [0, 0.004]]);
    }

    // 手胶：缠出来的斜棱
    const [up, round] = [44, 12];
    const hold = Array.from({ length: up + 1 }, (_, i) => V(0, BUTT + (0.142 * i) / up, 0));
    const wrap = hold.map(({ y }, i) => Array.from({ length: round + 1 }, (_, k) => {
      const a = (k * Math.PI * 2) / round;
      const r = mix(0.0134, 0.0128, i / up) * (1 + 0.06 * Math.max(0, Math.sin(y * 270 + a)) ** 8);
      return V(Math.cos(a) * r, y, Math.sin(a) * r * 0.92);
    }));
    this.skin(wrap, hold, false, true, (i, k) => [GRIP, 2, [hold[i].y, k / round, 4, 0]]);
    this.lathe(BUTT + 0.1385, 1, ACCENT, 0, 18, [[0, 0.0038], [0.0135, 0.0037], [0.0137, -0.0037], [0, -0.0038]]);
    this.lathe(BUTT, 1, grand ? ACCENT : BODY, 1.3, 18, [[0, 0.006], [0.0142, 0.0055], [0.0156, 0.0005], [0.0156, -0.0035], [0.0128, -0.0055], [0, -0.0056]]);
    if (grand) this.ball(V(0, BUTT - 0.0075, 0), 0.0098, GLOW, 1.6);
    else this.lathe(BUTT - 0.0056, 1, ACCENT, 0, 18, [[0, 0.0002], [0.0085, 0], [0.0084, -0.0008], [0, -0.0009]]);
  }

  // ———— 长在外面的东西

  /** 从拍框外沿长出来的一片：在 t 这儿，顺着拍框往上斜 lean（0 = 直着往外，1 = 贴着拍框走），多长、多宽、往里还是往外弯 */
  private sprout(t: number, lean: number, length: number, wide: number, curl: number, shape: Shape, a: number, b: number, deep = 0.5, z = 0) {
    const { p, out } = rim(t);
    // 顺着拍框朝上：右半边是逆时针，左半边反过来
    const along = U(-out.y, out.x).multiplyScalar(t < 0.5 ? 1 : -1);
    const way = out.clone().multiplyScalar(1 - lean).addScaledVector(along, lean).normalize();
    const bent = go(way, along, curl).normalize();
    const from = go(p, out, (this.cut(t).out - 0.55) * TUBE);
    this.leaf(from, go(from, way, length * 0.55), go(from, way, length * 0.5).addScaledVector(bent, length * 0.5), wide, shape, wide * deep, a, b, z);
  }

  private flower(on: THREE.Vector2, size: number, turn: number, z: number) {
    for (let i = 0; i < 5; i++) {
      const a = ((turn + i * 72) * Math.PI) / 180;
      const way = U(-Math.sin(a), Math.cos(a));
      this.leaf(go(on, way, size * 0.1), go(on, way, size * 0.55), go(on, way, size), size * 0.42, petal, size * 0.14, THIRD, ACCENT, z);
    }
    this.ball(V(on.x, on.y, z), size * 0.27, GLOW, 1.2);
  }

  private extra() {
    const low = HEAD_Y - RY;
    /** 离三通多远的一点 */
    const by = (x: number, y: number) => U(x, low + y);
    /** 左右各来一份：h 从三通 0 到拍头顶 1 */
    const both = (put: (t: (h: number) => number, s: 1 | -1) => void) => {
      put((h) => h / 2, 1);
      put((h) => 1 - h / 2, -1);
    };
    switch (this.form) {
      case 'ears':
        both((t) => {
          this.sprout(t(0.77), 0.12, 0.046, 0.0235, 0.15, ear, BODY, BODY, 0.32);
          this.sprout(t(0.775), 0.12, 0.032, 0.0125, 0.15, ear, THIRD, THIRD, 0.95);
        });
        break;
      case 'node':
        this.leaf(by(0.004, -0.012), by(0.026, -0.012), by(0.044, -0.034), 0.0085, petal, 0.003, ACCENT, BODY, 0);
        this.leaf(by(-0.004, -0.018), by(-0.02, -0.022), by(-0.034, -0.044), 0.0072, petal, 0.003, ACCENT, BODY, 0);
        break;
      case 'fang':
        both((t) => this.sprout(t(0.13), 0.5, 0.03, 0.0068, -0.9, tusk, THIRD, THIRD));
        break;
      case 'armor':
        both((t) => {
          for (let i = 0; i < 3; i++) this.sprout(t(0.45 + i * 0.055), 0.45, 0.017 - i * 0.003, 0.0075, 0.4, thorn, BODY, GLOW);
        });
        break;
      case 'fin':
        both((t) => {
          this.sprout(t(0.3), 0.72, 0.1, 0.0165, 0.15, tusk, ACCENT, THIRD, 0.22);
          this.sprout(t(0.2), 0.6, 0.056, 0.0115, 0.1, tusk, THIRD, GLOW, 0.25);
          this.sprout(t(0.62), 0.76, 0.058, 0.0105, 0.1, tusk, ACCENT, THIRD, 0.25);
        });
        break;
      case 'plume':
        // 一根翎毛从一边肩上长出来，中杆上还有几片
        this.leaf(U(-0.066, 0.385), U(-0.158, 0.5), U(-0.112, 0.668), 0.024, barbs, 0.005, BODY, THIRD, -TUBE * 0.3);
        this.leaf(U(-0.052, 0.378), U(-0.132, 0.416), U(-0.152, 0.505), 0.016, barbs, 0.004, THIRD, ACCENT, TUBE * 0.4);
        for (let i = 0; i < 4; i++) {
          for (const s of [-1, 1]) {
            const [x, y] = [s * ROD * 0.5, 0.142 + BUTT + 0.045 + i * 0.017];
            this.leaf(U(x, y), U(x + s * 0.014, y + 0.01), U(x + s * 0.019, y + 0.03), 0.006, feather, 0.0016, i % 2 === 0 ? BODY : THIRD, THIRD, 0);
          }
        }
        break;
      case 'flower': {
        const [a, b, c] = [rim(0.365), rim(0.43), rim(0.8)];
        for (const z of [-1, 1]) {
          this.flower(by(0, 0.001), 0.036, 0, z * TUBE * 0.7);
          this.flower(go(a.p, a.out, TUBE * 1.1), 0.043, 20, z * TUBE * 0.7);
          this.flower(go(b.p, b.out, TUBE * 1.8), 0.027, 50, z * TUBE * 0.6);
          this.flower(go(c.p, c.out, TUBE * 0.8), 0.026, 10, z * TUBE * 0.6);
        }
        this.sprout(0.3, 0.45, 0.046, 0.0115, 0.3, petal, THIRD, ACCENT, 0.3);
        this.sprout(0.845, 0.1, 0.036, 0.009, -0.6, petal, THIRD, ACCENT, 0.3);
        break;
      }
      case 'shard':
        for (const [t, k] of [[0.36, 0.6], [0.385, 0.95], [0.412, 1.25], [0.437, 0.85], [0.46, 0.5]]) this.sprout(t, 0.1 + (t - 0.4) * 2, 0.07 * k, 0.0115 * Math.sqrt(k), 0, crystal, k > 0.9 ? ACCENT : BODY, GLOW, 0.8);
        for (const [t, k] of [[0.86, 0.55], [0.888, 0.95], [0.915, 0.6]]) this.sprout(t, 0.1, 0.062 * k, 0.0105 * Math.sqrt(k), 0, crystal, k > 0.9 ? ACCENT : BODY, GLOW, 0.8);
        break;
      case 'studs':
        for (let i = 0; i < 26; i++) {
          const { p, out } = rim((i + 0.5) / 26);
          const at = go(p, out, TUBE * 1.55);
          this.ball(V(at.x, at.y, 0), 0.0062, [GLOW, ACCENT, THIRD][i % 3], 1.2);
        }
        this.ball(V(0, low - 0.012, 0), 0.0165, STEEL, 2);
        break;
      case 'wing':
        both((t, s) => {
          // 从下往上一根比一根长，像张开的翅膀
          for (let i = 0; i < 7; i++) this.sprout(t(0.15 + i * 0.055), 0.45 + i * 0.035, 0.042 + i * 0.0125, 0.0098 + i * 0.001, 0.75, feather, i % 2 === 0 ? BODY : ACCENT, THIRD, 0.35, ((i % 2) - 0.5) * 0.003);
          this.sprout(t(0.91), 0.3, 0.046, 0.0105, -0.5, feather, ACCENT, THIRD, 0.4);
          // 三通两边垂下来的尾羽
          this.leaf(by(s * 0.005, -0.006), by(s * 0.042, -0.018), by(s * 0.03, -0.092), 0.0098, feather, 0.002, BODY, THIRD, 0);
        });
        this.sprout(0.5, 0, 0.064, 0.0135, 0, feather, ACCENT, GLOW, 0.4);
        break;
      case 'zig':
        both((t) => {
          this.bolt(t(0.29), 0.5, 0.098, GLOW, GLOW);
          this.bolt(t(0.6), 0.5, 0.066, GLOW, GLOW);
        });
        this.bolt(0.5, 0, 0.068, GLOW, GLOW);
        break;
      case 'horn':
        both((t, s) => {
          this.sprout(t(0.83), 0.05, 0.098, 0.0098, 1.5, tusk, ACCENT, ACCENT, 0.85);
          this.sprout(t(0.77), 0, 0.036, 0.0065, 0.5, tusk, ACCENT, ACCENT, 0.85);
          for (let i = 0; i < 6; i++) this.sprout(t(0.24 + i * 0.082), 0.42, 0.014 + 0.0026 * i, 0.0072 + 0.0005 * i, 0.7, thorn, BODY, THIRD, 0.5);
          this.leaf(by(s * 0.004, -0.004), by(s * 0.05, -0.004), by(s * 0.044, -0.056), 0.0036, tusk, 0.0028, ACCENT, ACCENT, 0);
        });
        this.ball(V(0, low - 0.01, 0), 0.0145, GLOW, 2);
        break;
      case 'star': {
        for (const t of [0.5, 0.292, 0.708, 0.125, 0.875]) this.sprout(t, 0, t === 0.5 ? 0.05 : 0.044, 0.031, 0, flare, ACCENT, GLOW, 0.2);
        // 一圈行星环套在三通下面
        const n = 40;
        const tilt = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI / 10).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), (68 * Math.PI) / 180));
        const up = V(0, 0, 1).applyQuaternion(tilt);
        const hub = V(0, low - 0.03, 0);
        const ring: THREE.Vector3[][] = [];
        const core: THREE.Vector3[] = [];
        for (let i = 0; i <= n; i++) {
          const a = (i * Math.PI * 2) / n;
          const out = V(Math.cos(a), Math.sin(a), 0).applyQuaternion(tilt);
          const c = hub.clone().addScaledVector(out, 0.036);
          core.push(c);
          ring.push(Array.from({ length: 7 }, (_, k) => c.clone().addScaledVector(out, Math.cos((k * Math.PI) / 3) * 0.0042).addScaledVector(up, Math.sin((k * Math.PI) / 3) * 0.0014)));
        }
        this.skin(ring, core, true, true, () => [GLOW, 1.6]);
        this.ball(hub, 0.0135, THIRD, 2);
        break;
      }
    }
  }

  /** 一道闪电：底下宽，折两折，尖朝外 */
  private bolt(t: number, lean: number, length: number, a: number, b: number) {
    const { p, out } = rim(t);
    const s = t < 0.5 ? 1 : -1;
    const along = U(-out.y, out.x).multiplyScalar(s);
    const way = out.clone().multiplyScalar(1 - lean).addScaledVector(along, lean).normalize();
    const across = U(way.y, -way.x).multiplyScalar(s);
    const from = go(p, out, TUBE * 0.4);
    const line = [[-0.2, -0.05], [-0.09, 0.44], [-0.29, 0.4], [0.1, 1], [0.03, 0.58], [0.25, 0.63], [0.2, -0.05]].map(([x, y]) => go(from, across, x * length).addScaledVector(way, y * length));
    this.plate(line, TUBE * 0.62, a, b, (q) => q.clone().sub(from).dot(way) / length);
  }

  // ———— 基本的几样

  /** 加一个点。左手坐标换右手坐标只在这一处：位置和法线的 z 一起翻 */
  private add(p: THREE.Vector3, n: THREE.Vector3, s: number, px: number, place: Place = [0, 0, 0, 0]) {
    this.at.push(p.x, p.y, -p.z);
    this.way.push(n.x, n.y, -n.z);
    this.slot.push(s, px);
    this.place.push(...place);
    return this.at.length / 3 - 1;
  }

  /** 一个三角形，正面朝着法线那边 */
  private tri(a: number, b: number, c: number) {
    const { at, way } = this;
    const [p, q, r] = [a, b, c].map((i) => V(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]));
    const n = q.sub(p).cross(r.sub(p));
    if (n.lengthSq() < 1e-16) return;
    let facing = 0;
    for (const i of [a, b, c]) facing += n.x * way[i * 3] + n.y * way[i * 3 + 1] + n.z * way[i * 3 + 2];
    if (facing > 0) this.tris.push(a, b, c);
    else this.tris.push(a, c, b);
  }

  /** 一张网铺成的面，法线是圆滑的；core 是每一排的中心，法线背着它 */
  private skin(g: THREE.Vector3[][], core: THREE.Vector3[], loop: boolean, round: boolean, of: (i: number, k: number) => Spot) {
    const [n, m] = [g.length - 1, g[0].length - 1];
    const first = this.at.length / 3;
    const row = (x: number) => (loop ? (x + n) % n : Math.max(0, Math.min(n, x)));
    const col = (x: number) => (round ? (x + m) % m : Math.max(0, Math.min(m, x)));
    for (let i = 0; i <= n; i++) {
      for (let k = 0; k <= m; k++) {
        const d = g[row(i + 1)][k].clone().sub(g[row(i - 1)][k]).cross(g[i][col(k + 1)].clone().sub(g[i][col(k - 1)]));
        const o = g[i][k].clone().sub(core[i]);
        // 收成一个点的地方算不出面，就背着中心
        if (d.lengthSq() < 1e-18) d.copy(o.lengthSq() > 1e-12 ? o : i === 0 ? g[0][0].clone().sub(g[1][0]) : g[n][0].clone().sub(g[n - 1][0]));
        else if (d.dot(o) < 0) d.negate();
        const [s, px, place] = of(i, k);
        this.add(g[i][k], d.normalize(), s, px, place);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < m; k++) {
        const a = first + i * (m + 1) + k;
        this.tri(a, a + 1, a + m + 1);
        this.tri(a + 1, a + m + 2, a + m + 1);
      }
    }
  }

  /** 转一圈车出来的：从上往下一串（半径，高度） */
  private lathe(y: number, flat: number, s: number, px: number, sides: number, line: [number, number][]) {
    // 上下的盖子不能照“背着中心”算，中心往里挪到整件的当中
    const middle = line.reduce((sum, q) => sum + (y + q[1]) / line.length, 0);
    const core = line.map(([, h]) => V(0, mix(y + h, middle, 0.5), 0));
    const g = line.map(([r, h]) => Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k * Math.PI * 2) / sides;
      return V(Math.cos(a) * r, y + h, Math.sin(a) * r * flat);
    }));
    this.skin(g, core, false, true, () => [s, px]);
  }

  private ball(on: THREE.Vector3, r: number, s: number, px: number) {
    const [up, round] = [8, 12];
    const g = Array.from({ length: up + 1 }, (_, i) => Array.from({ length: round + 1 }, (_, k) => {
      const [a, b] = [(i * Math.PI) / up, (k * Math.PI * 2) / round];
      return V(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)).multiplyScalar(r).add(on);
    }));
    this.skin(g, g.map(() => on), false, true, () => [s, px]);
  }

  /** 一片叶子：顺着一条弯线，中间有一道脊，两边收成刃。羽毛、角、花瓣、冰晶都是它 */
  private leaf(from: THREE.Vector2, mid: THREE.Vector2, to: THREE.Vector2, wide: number, shape: Shape, deep: number, a: number, b: number, z: number) {
    const n = 10;
    const spine: THREE.Vector3[] = [];
    const edge: [THREE.Vector3, THREE.Vector3][] = [];
    const ridge: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const [q, r] = [from.clone().lerp(mid, u), mid.clone().lerp(to, u)];
      const p = q.clone().lerp(r, u);
      const d = r.sub(q).normalize();
      const k = Math.max(0, shape(u));
      const [x, y] = [d.y * wide * k, -d.x * wide * k];
      spine.push(V(p.x, p.y, z));
      edge.push([V(p.x - x, p.y - y, z), V(p.x + x, p.y + y, z)]);
      ridge.push(Math.max(deep * Math.sqrt(k), 0.0002));
    }
    for (const face of [-1, 1]) {
      const top = spine.map((p, i) => V(p.x, p.y, p.z + face * ridge[i]));
      for (const s of [0, 1]) {
        const first = this.at.length / 3;
        for (let i = 0; i <= n; i++) {
          const j = Math.min(i, n - 1);
          const o = spine[j + 1].clone().sub(spine[j]).cross(edge[j][s].clone().sub(top[j])).normalize();
          if (o.z * face < 0) o.negate();
          this.add(edge[i][s], o, a, 1.7, [i / n, 0, 3, b]);
          this.add(top[i], o, a, 1.7, [i / n, 1, 3, b]);
        }
        for (let i = 0; i < n; i++) {
          const q = first + i * 2;
          this.tri(q, q + 1, q + 2);
          this.tri(q + 1, q + 3, q + 2);
        }
      }
    }
  }

  /** 一块照轮廓切出来的板 */
  private plate(line: THREE.Vector2[], thick: number, a: number, b: number, along: (p: THREE.Vector2) => number) {
    const next = (i: number) => line[(i + 1) % line.length];
    const sign = Math.sign(line.reduce((sum, p, i) => sum + p.x * next(i).y - next(i).x * p.y, 0));
    /** q 在 i → j 这条边的里面多少 */
    const turn = (i: number, j: number, q: number) => ((line[j].x - line[i].x) * (line[q].y - line[i].y) - (line[j].y - line[i].y) * (line[q].x - line[i].x)) * sign;
    // 一个角一个角地切下来，直到剩一个三角形
    const left = line.map((_, i) => i);
    const cuts: [number, number, number][] = [];
    for (let guard = 0; left.length > 3 && guard < 200; guard++) {
      for (let i = 0; i < left.length; i++) {
        const [x, y, z] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]];
        if (turn(x, y, z) <= 0) continue;
        if (left.some((q) => q !== x && q !== y && q !== z && turn(x, y, q) >= 0 && turn(y, z, q) >= 0 && turn(z, x, q) >= 0)) continue;
        cuts.push([x, y, z]);
        left.splice(i, 1);
        break;
      }
    }
    cuts.push([left[0], left[1], left[2]]);
    for (const face of [-1, 1]) {
      const first = this.at.length / 3;
      for (const p of line) this.add(V(p.x, p.y, face * thick), V(0, 0, face), a, 1.7, [along(p), 1, 3, b]);
      for (const [x, y, z] of cuts) this.tri(first + x, first + y, first + z);
    }
    line.forEach((p, i) => {
      const q = next(i);
      const o = V(q.y - p.y, p.x - q.x, 0).normalize().multiplyScalar(sign);
      const first = this.at.length / 3;
      for (const v of [p, q]) for (const face of [-1, 1]) this.add(V(v.x, v.y, face * thick), o, a, 1.7, [along(v), 0, 3, b]);
      this.tri(first, first + 1, first + 2);
      this.tri(first + 1, first + 3, first + 2);
    });
  }
}

/** 墨线要的：同一个地方的几个点，法线合成一个方向往外推，圆角和棱上的黑边才连得上 */
function rounded(at: number[], way: number[]) {
  const key = (list: number[], i: number, k: number) => `${Math.round(list[i * 3] * k)},${Math.round(list[i * 3 + 1] * k)},${Math.round(list[i * 3 + 2] * k)}`;
  const sum = new Map<string, THREE.Vector3>();
  // 一个面切成好几个三角形，朝向一样的只算一次
  const seen = new Set<string>();
  const n = at.length / 3;
  for (let i = 0; i < n; i++) {
    const spot = key(at, i, 10000);
    const id = `${spot}|${key(way, i, 50)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const s = sum.get(spot) ?? V();
    sum.set(spot, s.add(V(way[i * 3], way[i * 3 + 1], way[i * 3 + 2])));
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = sum.get(key(at, i, 10000))!;
    const l = s.length();
    // 两面正好抵消的，照它自己的法线
    if (l > 0.01) out.push(s.x / l, s.y / l, s.z / l);
    else out.push(way[i * 3], way[i * 3 + 1], way[i * 3 + 2]);
  }
  return out;
}

/**
 * 一种外形的整支球拍（不带拍线）。除了位置和法线，还有：
 * slot = 第几号颜色、黑边粗细；away = 黑边往哪推；place = 沿着多远、横着多远、是哪一段、装饰尖上的颜色
 */
export const frameOf = (form: RacketForm | '') => new Frame(form).done();

/** 描边用的那一份：点是同一批，法线换成合过的，line 是每个点推多远。不描边的零件整个不要 */
export function inkOf(body: THREE.BufferGeometry) {
  const slot = body.getAttribute('slot');
  const all = body.index!.array;
  const index: number[] = [];
  for (let i = 0; i < all.length; i += 3) if (slot.getY(all[i]) > 0) index.push(all[i], all[i + 1], all[i + 2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', body.getAttribute('position'));
  g.setAttribute('normal', body.getAttribute('away'));
  g.setAttribute('line', new THREE.Float32BufferAttribute(Array.from({ length: slot.count }, (_, i) => slot.getY(i)), 1));
  g.setIndex(index);
  return g;
}
