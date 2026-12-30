// 杀球特效：蓄力收拢 → 碰球那一下定住 → 炸开 → 从中间烂掉；球后面一条有墨边的带子；落地再炸一下。
// 普通的一套，球拍自带的六套。和手机版 Fx.Smash.cs、Fx.shader 一样，为什么这么做见 docs/smash-effects.md。
// 手机版是左手坐标，这里是右手：所有叉乘都换了先后，画面才不是反的

import * as THREE from 'three';
import type { Vec } from '../physics.ts';
import { BLASTS, type Blast, Sheet } from './blasts.ts';
import { screen as paper } from './toon.ts';

/** 和 kit.ts 里球拍的 burst 对应，空的是普通杀球 */
export const KINDS = ['', 'flame', 'bolt', 'petal', 'frost', 'ink', 'star'] as const;
export const kindOf = (burst?: string) => Math.max(0, (KINDS as readonly string[]).indexOf(burst ?? ''));

/** 每套四个颜色：墨线、外层、中层、最亮的芯。最后一行是星星带子多出来的那一条 */
const TONES = [
  '#17140f', '#ff3d8b', '#ffd322', '#fff6e8',
  '#2a0a12', '#ff4a1c', '#ffb01f', '#fff3b0',
  '#1c0f45', '#8a4dff', '#ffe93a', '#ffffff',
  '#4a1030', '#ff7fb4', '#ffc9df', '#fff4c0',
  '#0e1d4a', '#46a8ff', '#c4f4ff', '#ffffff',
  '#fff6e8', '#17140f', '#ff3d8b', '#fff6e8',
  '#17140f', '#ff5fb0', '#ffe14a', '#ffffff',
  '#3fe0ff', '#ffffff', '#ffffff', '#ffffff',
];
/** 这一套的主色：挥拍的弧光跟着它 */
export const glow = (kind: number) => TONES[kind * 4 + (kind === 5 || kind === 1 || kind === 2 ? 2 : 1)];

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const lerp = THREE.MathUtils.lerp;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** 冲过头一点再弹回来 */
const overshoot = (u: number) => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2;

/** 杀得多快，0–1：时速 180 到 430 */
export const power = (kmh: number) => clamp((kmh - 180) / 250);

const vertexShader = `
attribute vec3 tint; attribute vec4 spot;
uniform vec4 ball; uniform vec2 paper;
varying vec3 c; varying vec2 u; flat varying vec2 k; varying vec3 q; flat varying vec3 hole;
void main() {
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  c = tint; u = spot.xy; k = spot.zw; q = gl_Position.xyw;
  vec4 b = projectionMatrix * viewMatrix * vec4(ball.xyz, 1.);
  hole = ball.w > 0. && b.w > .05 ? vec3(b.xy / b.w, ball.w * abs(projectionMatrix[1][1]) / b.w * .5 * paper.y) : vec3(9., 9., -1e4);
}`;

// c：形状是（烂掉多少，白不白，墨线粗细），带子是（离球多远，飞了多少米，每一球不一样的数）。k：第几个形状（-1 是带子），哪一套颜色
const fragmentShader = `
uniform highp sampler2DArray shapes; uniform vec3 tones[32]; uniform vec2 paper; uniform float line; uniform float pulse;
varying vec3 c; varying vec2 u; flat varying vec2 k; varying vec3 q; flat varying vec3 hole;

float sat(float x) { return clamp(x, 0., 1.); }
vec3 shown(vec3 x) { return linearToOutputTexel(vec4(x, 1.)).rgb; }
// 离球的边还有几个像素
float room() { return length((q.xy / q.z - hole.xy) * .5 * paper) - hole.z; }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float wave(float x) { float i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(hash(i), hash(i + 1.), f); }

// 手画的形状
vec4 shape(vec4 t, vec2 g) {
  float px = max(g.x, g.y) * .8 + 1e-5;
  vec3 off = (t.rgb - .5) * .25;
  float s = min(min(off.x, (t.a - c.x) * .5), room() * px);
  float ink = min(line * 2.1 * px, .036 * c.z);
  float body = sat(s / px + .5), fill = sat((s - ink) / px + .5);
  int n = int(k.y + .5) * 4;
  // 外层和中层之间用网点过渡
  float grid = max(.036, 7. * px);
  vec2 d = vec2(u.x * .8 + u.y * .6, u.y * .8 - u.x * .6) / grid;
  float dots = sat((sat(1. + off.y / .05) * .62 - length(d - round(d))) * grid / px + .5);
  vec3 tone = mix(tones[n + 1], tones[n + 2], max(dots, sat(off.y / px + .5)));
  tone = mix(tone, tones[n + 3], sat(off.z / px + .5));
  // 墨那一套是黑的，白的一闪换成品红
  tone = mix(tone, n == 20 ? tones[n + 2] : vec3(1., .93, .81), c.y);
  tone = mix(tones[n], tone, fill);
  // 外面一圈霓虹的光：只加亮，不盖东西
  float halo = sat(1. + s / .07);
  vec3 neon = n == 20 ? tones[n + 2] : tones[n + 1];
  return vec4(shown(tone) * body + shown(neon) * (halo * halo * .2 * (1. - body)), body);
}

// 球后面的带子。u.x：横着 -1 到 1
vec4 band(float px) {
  float v = u.x, s = sat(c.x), m = c.y, seed = floor(c.z + .5), a = abs(v), side = v > 0. ? .5 : 0.;
  float rise = sqrt(sat(s / .07)), d = -1., mid = -1., core = -1.;
  int n = int(k.y + .5) * 4;
  vec3 lead = tones[n + 1];
  if (n == 0) {
    // 普通：一笔飞白。中间一道实的，两边甩出细条，尾巴分叉
    float w = .6 * rise * pow(1. - s, .7) * (.86 + .28 * wave(m * 1.7 + seed));
    d = min(w - a, (.45 + .6 * wave(v * 5. + seed * 3.) - s) * 3.);
    d = max(d, .09 * sin(3.14 * sat((s - .05 - side * .1) / .42)) - abs(a - .8));
    mid = .5 * w - a; core = .24 * w * sat(1.6 - s * 2.4) - a;
  } else if (n == 4) {
    // 火：两边的火舌往后卷，一直在跑
    float x = -m * .46 - pulse * 4.4 + side * 1.1 + seed + a * .55, f = fract(x);
    float w = (.28 + (.3 + .45 * hash(floor(x) + side)) * f * f * (1.5 - .5 * f)) * rise * pow(1. - s, .5);
    d = w - a - .5 * sat(s * 1.5 - .5) * wave(m * 3. + pulse * 11. + v * 2.);
    mid = .62 * w - a - .02; core = .32 * w * sat(1.7 - s * 2.) - a;
  } else if (n == 8) {
    // 雷：折线，一秒换二十几个样子；旁边断断续续一根细的
    float beat = floor(fract(pulse * .375) * 64.) * 3. + seed, x = m / .62, i = floor(x), f = x - i, open = smoothstep(0., .12, s);
    float c1 = mix(hash(i + beat) - .5, hash(i + 1. + beat) - .5, f) * 1.15 * open;
    float c2 = mix(hash(i + beat + 41.) - .5, hash(i + 1. + beat + 41.) - .5, f) * 1.7 * open;
    float d1 = .34 * (1. - s * .6) * rise - abs(v - c1) * .85;
    float d2 = hash(i + beat + 80.) > .4 ? .17 * (1. - s * .6) - abs(v - c2) * .85 : -1.;
    d = min(max(d1, d2), (1. - s) * .6);
    mid = d - .06; core = d1 - .2;
  } else if (n == 12) {
    // 樱花：两条细的绕着球路拧
    float w = .52 * smoothstep(0., .16, s), turn = m * 2.1 + seed, thick = .25 * rise * pow(1. - s, .4);
    float d1 = thick - abs(v - sin(turn) * w), d2 = thick - abs(v + sin(turn) * w);
    d = max(d1, d2);
    mid = cos(turn) > 0. ? d1 - .02 : (d1 > d2 ? -1. : d2 - .02);
  } else if (n == 16) {
    // 冰：一节一节的棱，尖朝后；尾巴碎成一块一块
    float x = m / 1.25 + side - a * .4, f = 1. - fract(x), h = hash(floor(x) + seed);
    float w = (.24 + (.35 + .4 * h) * f) * rise * pow(1. - s, .3);
    d = min(w - a, (abs(fract(m / .7 + v * .35) - .5) + .05 - max(0., s - .4) * .95) * .9);
    mid = v > .1 * w ? .9 * w - a : -1.; core = .13 * w - abs(v - .34 * w);
  } else if (n == 20) {
    // 墨：粗细不匀的一笔，后面断成墨点
    float w = (.3 + .55 * wave(m * 1.5 + side * 7. + seed)) * rise * pow(1. - s, .3);
    d = w - a - .85 * smoothstep(.3, 1., s) * wave(m * 3.4 + seed);
    mid = .11 * w - abs(v - .34 * w);
  } else {
    // 星星：三条颜色，长短不一
    float x = v + .1 * sin(m * 2.4 - pulse * 9.), b = floor((x + .63) / .42), wide = .63 * rise;
    float end = b < .5 ? .66 : b < 1.5 ? 1. : .8;
    d = min(wide - abs(x), (end - s) * 9.);
    d = min(d, abs(abs(x) - .21) + line * 1.2 * px);
    lead = b < .5 ? tones[n + 1] : b < 1.5 ? tones[n + 2] : tones[28];
    core = .05 - abs(x) - s * .08;
  }
  d = min(d, room() * px);
  float ink = min(line * 1.9 * px, .2) * (1. - .6 * s);
  float body = sat(d / px + .5), fill = sat((d - ink) / px + .5);
  vec3 tone = mix(lead, tones[n + 2], sat(mid / px + .5));
  tone = mix(tone, tones[n + 3], sat(core / px + .5));
  tone = mix(tones[n], tone, fill);
  return vec4(shown(tone), 1.) * body;
}

void main() {
  // 求导和取贴图放在分岔前面，分岔里面结果不作数
  vec2 g = fwidth(u);
  vec4 t = texture(shapes, vec3(u, max(k.x, 0.)));
  gl_FragColor = k.x < -.5 ? band(g.x + 1e-5) : shape(t, g);
}`;

/** 一个角几个数：位置 3、tint 3、spot 4 */
const STRIDE = 10;

/** 一层：每帧把方片重新铺一遍，一次画完 */
class Layer {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly list: Float32Array;
  private readonly data: THREE.InterleavedBuffer;
  /** 只传铺了的那一截；一直用同一个，不每帧新建 */
  private readonly range = { start: 0, count: 0 };
  private readonly max: number;
  private n = 0;

  constructor(quads: number, material: THREE.ShaderMaterial, order: number) {
    this.max = quads * 4;
    const list = new Float32Array(this.max * STRIDE);
    this.list = list;
    this.data = new THREE.InterleavedBuffer(list, STRIDE);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(this.data, 3, 0));
    g.setAttribute('tint', new THREE.InterleavedBufferAttribute(this.data, 3, 3));
    g.setAttribute('spot', new THREE.InterleavedBufferAttribute(this.data, 4, 6));
    const index: number[] = [];
    for (let i = 0; i < this.max; i += 4) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    g.setIndex(index);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  private corner(x: number, y: number, z: number, a: number, b: number, c: number, u: number, v: number, shape: number, kind: number) {
    const { list } = this;
    const i = this.n++ * STRIDE;
    list[i] = x;
    list[i + 1] = y;
    list[i + 2] = z;
    list[i + 3] = a;
    list[i + 4] = b;
    list[i + 5] = c;
    list[i + 6] = u;
    list[i + 7] = v;
    list[i + 8] = shape;
    list[i + 9] = kind;
  }

  /** 一片形状：x、y 是两条边。gone 烂掉多少，flash 白不白，line 墨线多粗 */
  face(at: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, gone: number, flash: number, line: number, shape: Blast, kind: number) {
    if (this.n + 4 > this.max) return;
    const layer = BLASTS.indexOf(shape);
    for (let i = 0; i < 4; i++) {
      const u = i & 1;
      const v = i >> 1;
      const s = u - 0.5;
      const t = v - 0.5;
      this.corner(at.x + x.x * s + y.x * t, at.y + x.y * s + y.y * t, at.z + x.z * s + y.z * t, gone, flash, line, u, v, layer, kind);
    }
  }

  /** 带子的一节：a、b 是前一头的两边，c、d 是后一头的；age 多旧，far 飞了多少米 */
  band(a: THREE.Vector3, b: THREE.Vector3, age0: number, far0: number, c: THREE.Vector3, d: THREE.Vector3, age1: number, far1: number, seed: number, kind: number) {
    if (this.n + 4 > this.max) return;
    this.corner(a.x, a.y, a.z, age0, far0, seed, 1, 0, -1, kind);
    this.corner(b.x, b.y, b.z, age0, far0, seed, -1, 0, -1, kind);
    this.corner(c.x, c.y, c.z, age1, far1, seed, 1, 0, -1, kind);
    this.corner(d.x, d.y, d.z, age1, far1, seed, -1, 0, -1, kind);
  }

  /** 铺完了，交给显卡。keep：没东西也走一遍，让新画好的贴图传上去 */
  send(keep = false) {
    const { n, data, range, mesh } = this;
    mesh.visible = n > 0 || keep;
    mesh.geometry.setDrawRange(0, (n / 4) * 6);
    if (n) {
      range.count = n * STRIDE;
      data.clearUpdateRanges();
      data.updateRanges.push(range);
      data.needsUpdate = true;
    }
    this.n = 0;
  }

  drop() {
    this.n = 0;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** 大形状，一次一两个。hold：白着定住多久；from：定住的时候多大（1 = 炸开以后）；thin：压扁到几成；floor 贴地；aim 顺着 way 转；stands 竖着站在地上 */
const makeBig = () => ({ p: new THREE.Vector3(), way: new THREE.Vector3(), shape: 'crash' as Blast, kind: 0, t: 0, life: 0, size: 0, turn: 0, spin: 0, from: 1, hold: 0, thin: 1, floor: false, aim: false, stands: false });
type Big = ReturnType<typeof makeBig>;

type Move = 'dart' | 'lick' | 'jump' | 'flutter' | 'chip' | 'drip' | 'stain' | 'bounce' | 'grow' | 'burn';
/** 小碎片 */
const makeMote = () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), shape: 'sliver' as Blast, kind: 0, move: 'dart' as Move, t: 0, life: 0, size: 0, turn: 0, spin: 0 });
type Mote = ReturnType<typeof makeMote>;

/** 带子上的一点。m：从出手到这里飞了多少米 */
const makeBead = () => ({ p: new THREE.Vector3(), t: 0, m: 0 });
const BEADS = 64;
/** 两点至少隔多少秒：高刷新率的屏幕上 64 个点也够铺完最长的带子（0.42 秒） */
const APART = 0.007;

const GATHER: Blast[] = ['comma', 'tongue', 'zig', 'petal', 'shard', 'drop', 'star'];

// 算的时候借用的，不每帧新建。X、Y 只在铺一片的那几个函数里用
const DIR = new THREE.Vector3();
const AT = new THREE.Vector3();
const TO = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const KEPT = new THREE.Vector3();
const [A, B, C, D] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** 每帧的次序：look、ball，再 gather、ribbon，最后 update 一起交出去 */
export class Smash {
  readonly group = new THREE.Group();
  /** 带子留多少秒：出手时照快慢定，回放里另外给 */
  life = 0.3;

  private readonly sheet = new Sheet();
  private readonly uniforms = {
    shapes: { value: this.sheet.texture },
    tones: { value: TONES.map((c) => new THREE.Color(c)) },
    ball: { value: new THREE.Vector4() },
    paper,
    line: { value: 1 },
    pulse: { value: 0 },
  };
  /** 地上的先画，站着的盖在上面。都照深度挡：人在前面就被人挡住；网比它们后画（0.3，见 stage.ts），体力弧、时机圈那些从 1 起，还在最上面 */
  private readonly floor = new Layer(128, this.material(true), 0.1);
  private readonly air = new Layer(224, this.material(false), 0.2);

  private readonly eye = new THREE.Vector3();
  private readonly right = new THREE.Vector3(1, 0, 0);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private lens = 0.5;

  private readonly bigs = Array.from({ length: 14 }, makeBig);
  private nextBig = 0;
  /** 数量封顶，满了就顶掉最早的 */
  private readonly motes = Array.from({ length: 96 }, makeMote);
  private nextMote = 0;

  /** 绕着圈用；head 是最新的那一点 */
  private readonly beads = Array.from({ length: BEADS }, makeBead);
  private head = 0;
  private count = 0;
  private seed = 0;

  constructor() {
    this.group.add(this.floor.mesh, this.air.mesh);
  }

  private material(floor: boolean) {
    return new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader,
      // 颜色已经乘过透明度：光晕透明度是 0，就只加亮
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: floor, polygonOffsetFactor: floor ? -4 : 0,
    });
  }

  /** 镜头在哪 */
  look(camera: THREE.PerspectiveCamera) {
    this.eye.copy(camera.position);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.lens = Math.tan((camera.fov * Math.PI) / 360);
    // 画布的像素多，墨线也跟着粗，看着才一样
    this.uniforms.line.value = Math.max(1, Math.min(paper.value.x, paper.value.y) / 700);
  }

  /** 球在哪、多大：特效在这里留一个洞，球永远看得见。0 = 没有球 */
  ball(p: Vec, radius: number) {
    this.uniforms.ball.value.set(p.x, p.y, p.z, radius);
  }

  /** 这一点上，画面从上到下是多少米 */
  private span(p: Vec) {
    return 2 * Math.hypot(this.eye.x - p.x, this.eye.y - p.y, this.eye.z - p.z) * this.lens;
  }

  /** 这个方向在画面上朝哪（弧度） */
  private heading(way: THREE.Vector3) {
    return Math.atan2(way.dot(this.up), way.dot(this.right));
  }

  // ———— 铺一片

  /** 正对镜头，转 turn */
  private board(at: THREE.Vector3, size: number, turn: number, gone: number, flash: number, line: number, shape: Blast, kind: number, thin = 1) {
    const cos = Math.cos(turn) * size;
    const sin = Math.sin(turn) * size;
    X.copy(this.right).multiplyScalar(cos).addScaledVector(this.up, sin);
    Y.copy(this.up).multiplyScalar(cos * thin).addScaledVector(this.right, -sin * thin);
    this.air.face(at, X, Y, gone, flash, line, shape, kind);
  }

  /** 顺着 way 摆、面朝镜头 */
  private along(at: THREE.Vector3, way: THREE.Vector3, tall: number, wide: number, gone: number, flash: number, line: number, shape: Blast, kind: number) {
    Y.copy(this.eye).sub(at).cross(way);
    if (Y.lengthSq() < 1e-8) return;
    Y.normalize().multiplyScalar(wide);
    X.copy(way).multiplyScalar(tall);
    this.air.face(at, X, Y, gone, flash, line, shape, kind);
  }

  /** 贴在地上：右边朝 (wx, wz) 再转 turn。从上往下看不是反的 */
  private lay(at: THREE.Vector3, wx: number, wz: number, turn: number, size: number, gone: number, flash: number, line: number, shape: Blast, kind: number) {
    const cos = Math.cos(turn) * size;
    const sin = Math.sin(turn) * size;
    X.set(wx * cos + wz * sin, 0, wz * cos - wx * sin);
    Y.set(X.z, 0, -X.x);
    this.floor.face(at, X, Y, gone, flash, line, shape, kind);
  }

  // ———— 蓄力：碰球前 0.15 秒，几笔往击球点收

  /** left：还有多少秒碰到球（真实时间）。每帧叫一次 */
  gather(p: Vec, left: number, kind: number) {
    const long = 0.15;
    if (left <= 0 || left >= long) return;
    const u = 1 - left / long;
    const span = this.span(p);
    const wide = clamp(0.62, span * 0.07, span * 0.13);
    const n = kind === 0 ? 5 : 6;
    const size = wide * (kind === 0 ? 0.62 : 0.42) * Math.sin(Math.PI * (0.12 + 0.8 * u));
    for (let i = 0; i < n; i++) {
      const turn = (i * 2 * Math.PI) / n + 0.5 + (1 - u) * 1.1;
      const far = wide * (i % 2 ? 0.76 : 1) * (1 - u * u * 0.86);
      AT.set(p.x, p.y, p.z).addScaledVector(this.right, Math.cos(turn) * far).addScaledVector(this.up, Math.sin(turn) * far);
      this.board(AT, size, kind === 1 ? Math.sin(i * 3 + u * 5) * 0.4 : turn + Math.PI - 0.55, -0.1, u > 0.8 ? 1 : 0, 1, GATHER[kind], kind);
    }
  }

  // ———— 碰球

  private big(shape: Blast, p: Vec, way: THREE.Vector3, kind: number, size: number, life: number, hold: number, from: number) {
    const b = this.bigs[this.nextBig];
    this.nextBig = (this.nextBig + 1) % this.bigs.length;
    b.p.set(p.x, p.y, p.z);
    b.way.copy(way);
    b.shape = shape;
    b.kind = kind;
    b.size = size;
    b.life = life;
    b.hold = hold;
    b.from = from;
    b.t = b.turn = b.spin = 0;
    b.thin = 1;
    b.floor = b.aim = b.stands = false;
    return b;
  }

  /** power：0–1，越快越大；perfect：时机正好的那种，更大、多一道长的横切、碎片翻倍 */
  strike(p: Vec, way: Vec, kind: number, power: number, perfect: boolean) {
    const dir = DIR.set(way.x, way.y, way.z).normalize();
    const span = this.span(p);
    // 按画面高限住：近处不许糊一脸，远处也要看得见
    const size = clamp(lerp(0.95, 1.45, power) * (perfect ? 1.35 : 1), span * (perfect ? 0.2 : 0.14), span * (perfect ? 0.32 : 0.24));
    const hold = perfect ? 0.05 : 0.033;
    const life = (perfect ? 0.34 : 0.26) + 0.04 * power;
    this.life = lerp(0.24, 0.34, power) + (perfect ? 0.08 : 0);
    // 拍面切过去的那一道：和球路垂直。普通的每次都有，自带特效的只有完美的才有，不抢形状
    if (kind === 0 || perfect) {
      const s = this.big('slash', p, dir, kind, size * (perfect ? 1.75 : 1.4), hold + 0.13, hold, 0.6);
      s.aim = true;
      s.turn = Math.PI / 2 + 0.12;
      s.thin = kind === 0 ? 0.8 : 0.5;
    }
    const n = (perfect ? 9 : 4) + Math.floor(3 * power);
    const b = this.big('crash', p, dir, kind, size, life, hold, 0.6);
    switch (kind) {
      case 0:
        b.aim = true;
        b.size = size * 1.3;
        this.spray(p, dir, size, n, 'sliver', kind, 'dart', size * 0.42, 9, 0.55, 0.24);
        break;
      case 1:
        b.shape = 'blaze';
        b.size = size * 1.12;
        b.life = life + 0.06;
        this.spray(p, dir, size, n, 'tongue', kind, 'lick', size * 0.34, 3.2, 1.2, 0.42);
        break;
      case 2:
        b.shape = 'thunder';
        b.size = size * 1.15;
        b.life = life - 0.04;
        b.turn = rand(0, 6);
        this.spray(p, dir, size, n, 'zig', kind, 'jump', size * 0.36, 5, 1.6, 0.24);
        break;
      case 3:
        b.shape = 'blossom';
        b.turn = rand(0, 1.2);
        b.spin = 2.6;
        this.spray(p, dir, size, n + 4, 'petal', kind, 'flutter', size * 0.17, 4.2, 1.1, 0.85);
        break;
      case 4:
        b.shape = 'crystal';
        b.size = size * 1.08;
        b.from = 0.42;
        this.spray(p, dir, size, n, 'shard', kind, 'chip', size * 0.26, 6.5, 0.9, 0.42);
        break;
      case 5:
        b.shape = 'splat';
        b.aim = true;
        b.size = size * 1.1;
        this.spray(p, dir, size, n + 2, 'drop', kind, 'drip', size * 0.18, 4.6, 0.9, 0.7);
        break;
      default:
        b.shape = 'nova';
        b.turn = -0.5;
        b.spin = 3;
        this.spray(p, dir, size, n, 'star', kind, 'bounce', size * 0.2, 4.2, 1, 0.8);
    }
  }

  /** 不是杀球、但打正了：一小下，两三帧就没 */
  tick(p: Vec, way: Vec, size: number) {
    const dir = DIR.set(way.x, way.y, way.z).normalize();
    this.big('crash', p, dir, 0, clamp(size, 0, this.span(p) * 0.12), 0.17, 0.017, 0.6).aim = true;
  }

  /** 拿一片碎片来用，位置和速度由叫的人填。t 是负的：晚一点才出来 */
  private mote(shape: Blast, kind: number, move: Move, size: number, life: number, t: number, i: number) {
    const m = this.motes[this.nextMote];
    this.nextMote = (this.nextMote + 1) % this.motes.length;
    m.shape = shape;
    m.kind = kind;
    m.move = move;
    m.size = size;
    m.life = life;
    m.t = t;
    m.turn = rand(0, 6);
    m.spin = rand(5, 11) * (i % 2 ? -1 : 1);
    return m;
  }

  /** 从一点往前撒。wild：散得多开 */
  private spray(p: Vec, way: THREE.Vector3, reach: number, n: number, shape: Blast, kind: number, move: Move, size: number, speed: number, wild: number, life: number) {
    for (let i = 0; i < n; i++) {
      // 在画面上均匀散开，不全挤在球路上
      const turn = i * 2.4 + rand(-0.3, 0.3);
      const m = this.mote(shape, kind, move, size * rand(0.7, 1.2), life * rand(0.75, 1.1), -0.07, i);
      m.v.copy(way).multiplyScalar(0.75).addScaledVector(this.right, Math.cos(turn) * wild).addScaledVector(this.up, Math.sin(turn) * wild).normalize();
      // 从大形状的边上冒出来，不压在它脸上
      m.p.set(p.x, p.y, p.z).addScaledVector(m.v, reach * rand(0.3, 0.46));
      m.v.multiplyScalar(speed * rand(0.6, 1.15));
    }
  }

  // ———— 落地

  /** 贴着地炸一圈，中间空着：看得见球、看得见线。旁边站起来几样矮的 */
  land(p: Vec, way: Vec, kind: number, power: number, perfect: boolean) {
    const at = AT.set(p.x, 0, p.z);
    const dir = DIR.set(way.x, 0, way.z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    else dir.normalize();
    // 对面底线那么远也看得清；贴在地上是扁的，可以比碰球那下大
    const span = this.span(at);
    const size = clamp(lerp(1.15, 1.6, power) * (perfect ? 1.35 : 1), span * (perfect ? 0.27 : 0.2), span * (perfect ? 0.5 : 0.38));
    const n = (perfect ? 7 : 4) + Math.floor(2 * power);
    // 从上面劈下来的一道，只亮一下
    if (kind === 2) this.big('zig', at, dir, kind, size * (perfect ? 1.25 : 0.95), 0.17, 0.033, 0.8).stands = true;
    const b = this.big('crater', at, dir, kind, size, perfect ? 0.38 : 0.3, 0.033, 0.45);
    b.p.y = 0.012;
    b.floor = b.aim = true;
    switch (kind) {
      case 0:
        this.crown(at, dir, n, 'sliver', kind, 'dart', size * 0.24, 4.4, 0.26);
        break;
      case 1:
        b.shape = 'corona';
        b.spin = 2.2;
        this.circle(at, n, 'tongue', kind, 'burn', size * 0.33, size * 0.33, 0.5);
        break;
      case 2:
        b.shape = 'thunder';
        b.turn = rand(0, 6);
        this.crown(at, dir, n - 1, 'zig', kind, 'jump', size * 0.24, 2.6, 0.26);
        break;
      case 3:
        b.shape = 'blossom';
        b.spin = 1.8;
        this.crown(at, dir, n + 4, 'petal', kind, 'flutter', size * 0.13, 3.4, 0.9);
        break;
      case 4:
        b.shape = 'crystal';
        this.circle(at, n, 'shard', kind, 'grow', size * 0.32, size * 0.42, 0.44);
        break;
      case 5:
        b.shape = 'splat';
        b.life += 0.16;
        this.crown(at, dir, n + 2, 'drop', kind, 'drip', size * 0.13, 3.6, 0.6);
        break;
      default:
        b.shape = 'nova';
        b.spin = 2.4;
        this.crown(at, dir, n, 'star', kind, 'bounce', size * 0.17, 3.4, 0.85);
    }
  }

  /** 像水冠一样往上往外溅 */
  private crown(p: THREE.Vector3, way: THREE.Vector3, n: number, shape: Blast, kind: number, move: Move, size: number, speed: number, life: number) {
    for (let i = 0; i < n; i++) {
      const turn = (i * 2 * Math.PI) / n + rand(-0.2, 0.2);
      const m = this.mote(shape, kind, move, size * rand(0.75, 1.15), life * rand(0.75, 1.1), -0.02, i);
      m.v.set(Math.cos(turn), rand(0.8, 1.5), Math.sin(turn)).addScaledVector(way, 0.45).multiplyScalar((speed * rand(0.7, 1.05)) / 1.5);
      m.p.set(m.v.x, 0, m.v.z).normalize().multiplyScalar(size * 1.1).add(p);
      m.p.y += 0.04;
    }
  }

  /** 绕着落点站一圈：火苗、冰锥 */
  private circle(p: THREE.Vector3, n: number, shape: Blast, kind: number, move: Move, ring: number, size: number, life: number) {
    for (let i = 0; i < n; i++) {
      const turn = (i * 2 * Math.PI) / n + rand(-0.25, 0.25);
      const x = Math.cos(turn);
      const z = Math.sin(turn);
      const m = this.mote(shape, kind, move, size * rand(0.7, 1.2), life * rand(0.8, 1.1), -0.016 * (i % 3), i);
      m.p.set(p.x + x * ring, p.y, p.z + z * ring);
      m.v.set(x * 0.55, 1, z * 0.55).normalize();
    }
  }

  // ———— 球后面的带子：每套一种，花样在着色器里

  /** 从新到旧的第 i 点 */
  private nth(i: number) {
    return this.beads[(this.head - i + BEADS) % BEADS];
  }

  private bead(p: Vec, now: number) {
    const last = this.nth(0);
    const before = this.nth(1);
    let b = last;
    let from = before;
    // 离上一点太近就只挪最前面那一点，不多放
    if (this.count < 2 || last.t - before.t >= APART) {
      this.head = (this.head + 1) % BEADS;
      this.count = Math.min(BEADS, this.count + 1);
      b = this.nth(0);
      from = last;
    }
    b.p.set(p.x, p.y, p.z);
    b.t = now;
    b.m = this.count > 1 ? from.m + b.p.distanceTo(from.p) : 0;
  }

  /** 每帧叫一次。moving：球在飞，不飞就只等它收完；width：最宽的地方离中线多少米 */
  ribbon(p: Vec, now: number, moving: boolean, kind: number, width: number) {
    if (moving) this.bead(p, now);
    while (this.count > 0 && now - this.nth(this.count - 1).t >= this.life) this.count--;
    const n = this.count;
    KEPT.set(0, 1, 0);
    let age0 = 0;
    let far0 = 0;
    for (let i = 0; i < n; i++) {
      const b = this.nth(i);
      X.copy(this.nth(Math.max(0, i - 1)).p).sub(this.nth(Math.min(n - 1, i + 1)).p);
      TO.copy(this.eye).sub(b.p).cross(X);
      if (TO.lengthSq() < 1e-8) TO.copy(KEPT);
      else KEPT.copy(TO.normalize());
      // 远近差很多，粗细只差一点：对面杀过来的看得清，到眼前也不糊脸
      TO.multiplyScalar(Math.min(width * clamp(this.eye.distanceTo(b.p) / 7, 0.3, 1.3), this.span(b.p) * 0.04));
      C.copy(b.p).add(TO);
      D.copy(b.p).sub(TO);
      const age = (now - b.t) / this.life;
      if (i) this.air.band(A, B, age0, far0, C, D, age, b.m, this.seed, kind);
      A.copy(C);
      B.copy(D);
      age0 = age;
      far0 = b.m;
    }
  }

  clearRibbon() {
    this.count = 0;
    this.seed = Math.floor(Math.random() * 50);
  }

  // ———— 每帧

  update(dt: number) {
    const { pulse } = this.uniforms;
    pulse.value = (pulse.value + dt) % 600;
    // 形状一帧画一点，画好的跟着这一帧传上去
    const fresh = this.sheet.step();
    // 从最早的画起：后放的盖在先放的上面
    for (let i = 0; i < this.bigs.length; i++) {
      const b = this.bigs[(this.nextBig + i) % this.bigs.length];
      if (b.t < b.life) this.drawBig(b, dt);
    }
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      if (m.t < m.life) this.drawMote(m, dt);
    }
    this.floor.send();
    this.air.send(fresh);
  }

  /** 全部收走 */
  calm() {
    for (const b of this.bigs) b.t = b.life = 0;
    for (const m of this.motes) m.t = m.life = 0;
    this.clearRibbon();
    this.floor.drop();
    this.air.drop();
  }

  dispose() {
    this.floor.dispose();
    this.air.dispose();
    this.sheet.dispose();
  }

  private drawBig(b: Big, dt: number) {
    b.t += dt;
    if (b.t >= b.life) return;
    const past = b.t - b.hold;
    let flash = past < 0 ? 1 : 0;
    const size = b.size * (past < 0 ? b.from : lerp(b.from, 1, overshoot(clamp(past / 0.07))) * (1 + (0.05 * past) / b.life));
    // 炸到头就开始从中间空：四分之一的时间到顶，剩下的都在退。先快后慢，后面的球和对手马上露出来
    const gone = -0.08 + 1.08 * clamp((past - 0.02) / (b.life - b.hold - 0.02)) ** 0.72;
    // 花和星星：转得快、停得也快
    let turn = b.turn + b.spin * 0.3 * (1 - Math.exp(-b.t * 9));
    // 闪电一格一格地换样子，不是转过去的
    if (b.shape === 'thunder') {
      const frame = Math.floor(b.t / 0.042);
      turn += frame * 2.17;
      if (frame % 3 === 2) flash = 1;
    }
    if (b.stands) {
      // 闪电：尖朝下插在落点上
      AT.copy(b.p);
      AT.y += size * 0.46;
      X.set(0, -size, 0);
      Y.copy(this.right).multiplyScalar(size * 0.8);
      this.air.face(AT, X, Y, gone, flash, 1, b.shape, b.kind);
    } else if (b.floor) this.lay(b.p, b.aim ? b.way.x : 1, b.aim ? b.way.z : 0, turn, size, gone, flash, 1, b.shape, b.kind);
    else this.board(b.p, size, b.aim ? turn + this.heading(b.way) : turn, gone, flash, 1, b.shape, b.kind, b.thin);
  }

  private drawMote(m: Mote, dt: number) {
    m.t += dt;
    if (m.t < 0 || m.t >= m.life) return;
    const { p, v, t, shape, kind } = m;
    const u = t / m.life;
    // 出来得快，收得也干脆：不淡出，烂掉或者缩没
    let size = m.size * Math.min(1, 0.35 + t / 0.05);
    const flash = t < 0.017 ? 1 : 0;
    const late = -0.1 + 1.1 * clamp((u - 0.45) / 0.55);
    switch (m.move) {
      case 'dart':
        v.multiplyScalar(Math.exp(-dt * 7));
        p.addScaledVector(v, dt);
        this.along(p, TO.copy(v).normalize(), size, size * 0.8, -0.1 + 1.1 * clamp((u - 0.2) / 0.8), flash, 0.8, shape, kind);
        break;
      case 'lick':
        v.multiplyScalar(Math.exp(-dt * 4));
        v.y += dt * 9;
        p.addScaledVector(v, dt);
        this.board(p, size * (1 - 0.35 * u), Math.sin(m.turn + t * 16) * 0.35, late, flash, 1.4, shape, kind);
        break;
      case 'jump': {
        // 一格一跳：0.04 秒换一个地方、换一个角度
        const frame = Math.floor(t / 0.042);
        p.addScaledVector(v, dt);
        if (frame % 3 === 2) break;
        const a = m.turn + frame * 2.3;
        AT.copy(p).addScaledVector(this.right, Math.cos(a * 3) * size * 0.4).addScaledVector(this.up, Math.sin(a * 3) * size * 0.4);
        this.board(AT, size * (1 - 0.4 * u), a, -0.1, frame % 2 ? 0 : 1, 0.8, shape, kind);
        break;
      }
      case 'flutter': {
        v.multiplyScalar(Math.exp(-dt * 3.4));
        v.y -= dt * 2.6;
        p.addScaledVector(v, dt).addScaledVector(this.right, Math.sin(t * 7 + m.turn) * 0.5 * dt);
        p.y = Math.max(0.02, p.y);
        // 花瓣是翻着落的：有时候正着、有时候侧着
        const tip = lerp(0.3, 1, Math.abs(Math.cos(t * m.spin * 0.8 + m.turn)));
        size *= Math.min(1, (1 - u) / 0.25);
        this.board(p, size, m.turn + m.spin * 0.35 * t, -0.1, flash, 1.4, shape, kind, tip);
        break;
      }
      case 'chip':
        v.multiplyScalar(Math.exp(-dt * 2.4));
        v.y -= dt * 7;
        p.addScaledVector(v, dt);
        this.board(p, size, this.heading(v) + m.spin * 0.12 * t, late, flash, 1.4, shape, kind);
        break;
      case 'drip':
        v.multiplyScalar(Math.exp(-dt * 1.2));
        v.y -= dt * 11;
        p.addScaledVector(v, dt);
        if (p.y < 0.02) {
          // 落在地上变成一个点
          p.y = 0.014;
          m.move = 'stain';
          m.shape = 'splat';
          m.t = 0.03;
          m.life = 0.34;
          m.size *= 1.5;
          break;
        }
        size *= Math.min(1, (1 - u) / 0.2);
        this.along(p, TO.copy(v).normalize(), size * (1 + v.length() * 0.08), size * 0.8, -0.1, flash, 1.4, shape, kind);
        break;
      case 'stain':
        this.lay(p, 1, 0, m.turn, size, late, flash, 1.4, shape, kind);
        break;
      case 'bounce':
        v.y -= dt * 10;
        p.addScaledVector(v, dt);
        if (p.y < size * 0.4 && v.y < 0) {
          p.y = size * 0.4;
          v.set(v.x * 0.7, -v.y * 0.6, v.z * 0.7);
        }
        size *= Math.min(1, (1 - u) / 0.22);
        this.board(p, size, m.turn + m.spin * 0.6 * t, -0.1, flash, 1.4, shape, kind);
        break;
      case 'grow': {
        // 冰锥：一下子顶出来，停住，再从根上碎掉
        const tall = m.size * overshoot(clamp(t / 0.07));
        AT.copy(p).addScaledVector(v, tall * 0.44);
        this.along(AT, v, tall, tall * 0.72, -0.1 + 1.1 * clamp((u - 0.5) / 0.5), flash, 1.4, shape, kind);
        break;
      }
      case 'burn': {
        // 火苗：原地窜上来，左右晃着烧完
        const tall = m.size * overshoot(clamp(t / 0.09)) * (1 + 0.16 * Math.sin(t * 34 + m.turn));
        AT.copy(p);
        AT.y += tall * 0.4;
        X.copy(this.right).multiplyScalar(tall * 0.86);
        Y.copy(this.up).addScaledVector(this.right, Math.sin(t * 18 + m.turn) * 0.18).multiplyScalar(tall);
        this.air.face(AT, X, Y, late, flash, 1.4, shape, kind);
        break;
      }
    }
  }
}
