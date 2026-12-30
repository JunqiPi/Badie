// 带火的球拍杀球：挥拍时拍头拖出一道火弧，碰球那一下火顺着球路喷出去、撕成丝，再剩几点火星。半秒内全没。
// 火是先在电脑上模拟出来的（scripts/game/fire/），一帧一帧存成一张图，这里只管染色。为什么这么做见 docs/smash-effects.md

import * as THREE from 'three';
import type { Vec } from '../physics.ts';

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const lerp = THREE.MathUtils.lerp;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** fire.webp：两组火，每组 16 帧，每行 8 格。喷口在格子横着 0.146、竖着正中 */
const FRAMES = 16;
const NOZZLE = 0.146;
/** 一格高是宽的多少 */
const TALL = 160 / 256;
/** 一秒放几帧：比屏幕慢，才像一张一张画的 */
const RATE = 46;

const vertexShader = `
attribute vec4 a; attribute vec2 b;
varying vec4 c; flat varying vec2 k;
void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); c = a; k = b; }`;

// k.x 是哪一种：0 喷出去的火，1 挥拍的火弧，2 火星，3 碰球那一下的闪光，4 映在周围的光
const fragmentShader = `
uniform sampler2D film; uniform sampler2D noise; uniform float time;
varying vec4 c; flat varying vec2 k;
float sat(float x) { return clamp(x, 0., 1.); }
// 五档颜色，档和档之间只软一点点：平涂的，又不死板。最热的地方再多加一层亮，像在发光
vec4 burn(float h, float px) {
  float e = px * .75 + .012;
  vec3 t = vec3(.66, .05, .25);
  t = mix(t, vec3(.95, .2, .1), smoothstep(.2 - e, .2 + e, h));
  t = mix(t, vec3(1., .53, .08), smoothstep(.38 - e, .38 + e, h));
  t = mix(t, vec3(1., .84, .25), smoothstep(.62 - e, .62 + e, h));
  t = mix(t, vec3(1., .98, .86), smoothstep(.84 - e, .84 + e, h));
  float body = smoothstep(.1 - e, .1 + e, h);
  return vec4(t * body + vec3(.5, .2, .06) * h * h * .35, body * .97);
}
void main() {
  if (k.x < .5) {
    float n = floor(k.y + .5);
    vec2 at = (vec2(mod(n, 8.), 3. - floor(n / 8.)) + clamp(c.xy, .004, .996)) / vec2(8., 4.);
    float h = texture2D(film, at).r - c.z;
    gl_FragColor = burn(h, fwidth(h));
  } else if (k.x < 1.5) {
    // c：x 多久以前扫过的（0 刚扫过，1 烧完），y 横着（0 拍头下沿，1 顶端，两边各多出一截），z 沿着弧走了几米，w 多旺
    float s = c.x, e = c.y;
    float n = texture2D(noise, vec2(c.z * .16 + k.y - time * .35, e * .34 + k.y * 3.)).r;
    float f = texture2D(noise, vec2(c.z * .42 - time * .9, e * .85 + k.y * 7.)).r;
    float far = abs(e - mix(.78, .7, s)) / mix(.42, .72, s);
    float h = 1.25 - s * 1.3 - far * far * 1.1 + (n - .5) * (1. + 2.4 * s) + (f - .5) * (.7 + 1.2 * s);
    h = sat(h) * c.w;
    gl_FragColor = burn(h, fwidth(h));
  } else if (k.x < 2.5) {
    float h = sat(1. - length(c.xy)) * c.w;
    vec3 t = mix(vec3(.95, .22, .06), vec3(1., .9, .5), sat(k.y));
    gl_FragColor = vec4(t * smoothstep(0., .45, h) * (.7 + .6 * k.y), smoothstep(.1, .5, h) * .5);
  } else if (k.x < 3.5) {
    // 顺着球路长、横着短的一道光，中间白透
    vec2 p = abs(c.xy);
    float ray = pow(sat(1. - p.x), 2.) * sat(1. - p.y / (.035 + .1 * (1. - p.x) * (1. - p.x)));
    float cut = pow(sat(1. - p.y), 2.) * sat(1. - p.x / (.03 + .05 * (1. - p.y)));
    float core = sat(1. - length(p * vec2(1.5, 2.6)));
    float h = sat(ray + cut * .8 + core * core * 1.6) * c.w;
    gl_FragColor = vec4(mix(vec3(1., .62, .2), vec3(1., .98, .9), sat(h * 1.4)) * h, h * .6);
  } else {
    float r = sat(1. - length(c.xy));
    gl_FragColor = vec4(vec3(1., .4, .12) * r * r * c.w, 0.);
  }
}`;

/** 一片一片铺进一个网格 */
class Layer {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly buffer: THREE.InterleavedBuffer;
  private readonly data: Float32Array;
  private n = 0;

  constructor(private readonly max: number, material: THREE.ShaderMaterial, order: number) {
    this.data = new Float32Array(max * 4 * 9);
    this.buffer = new THREE.InterleavedBuffer(this.data, 9).setUsage(THREE.DynamicDrawUsage) as THREE.InterleavedBuffer;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    g.setAttribute('a', new THREE.InterleavedBufferAttribute(this.buffer, 4, 3));
    g.setAttribute('b', new THREE.InterleavedBufferAttribute(this.buffer, 2, 7));
    const index = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = order;
  }

  get full() {
    return this.n >= this.max;
  }

  corner(i: number, p: THREE.Vector3, x: number, y: number, z: number, w: number, kind: number, more: number) {
    const o = (this.n * 4 + i) * 9;
    const d = this.data;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z;
    d[o + 3] = x; d[o + 4] = y; d[o + 5] = z; d[o + 6] = w;
    d[o + 7] = kind; d[o + 8] = more;
  }

  next() {
    this.n++;
  }

  /** 中心在 at、半边是 x 和 y 的一片。lo：四角从 lo 到 1 */
  face(at: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, lo: number, z: number, w: number, kind: number, more: number) {
    if (this.full) return;
    for (let i = 0; i < 4; i++) {
      const sx = i === 0 || i === 3 ? -1 : 1;
      const sy = i < 2 ? -1 : 1;
      P.copy(at).addScaledVector(x, sx).addScaledVector(y, sy);
      this.corner(i, P, sx < 0 ? lo : 1, sy < 0 ? lo : 1, z, w, kind, more);
    }
    this.next();
  }

  send() {
    const g = this.mesh.geometry;
    this.mesh.visible = this.n > 0;
    g.setDrawRange(0, this.n * 6);
    if (this.n) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, this.n * 4 * 9);
      this.buffer.needsUpdate = true;
    }
    this.n = 0;
  }
}

/** 能四面接起来的噪声，三层叠起来 */
function noise() {
  const size = 128;
  const sum = new Float32Array(size * size);
  let seed = 7;
  const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [cells, much] of [[6, 0.5], [13, 0.3], [27, 0.2]]) {
    const grid = Float32Array.from({ length: cells * cells }, dice);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [gx, gy] = [(x / size) * cells, (y / size) * cells];
      const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
      const [fx, fy] = [gx - ix, gy - iy].map((f) => f * f * (3 - 2 * f));
      const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
      sum[y * size + x] += much * lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
    }
  }
  // 拉开对比：最暗的到 0，最亮的到 1
  let [lo, hi] = [1, 0];
  for (const v of sum) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  const t = new THREE.DataTexture(Uint8Array.from(sum, (v) => ((v - lo) / (hi - lo)) * 255), size, size, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** 拍头扫过的一点。hot：这一点着没着 */
type Stop = { a: THREE.Vector3; b: THREE.Vector3; t: number; m: number; fast: number; hot: number };
/** 火弧烧多久 */
const ARC = 0.12;
const STOPS = 40;

const makeJet = () => ({ p: new THREE.Vector3(), turn: 0, t: 9, wide: 0, set: 0, flip: 1, hold: 0 });
const makeSpark = () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 9, life: 0, size: 0, spin: 0 });

const P = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const V = new THREE.Vector3();
const [C0, D0, C1, D1] = [0, 0, 0, 0].map(() => new THREE.Vector3());

export class Fire {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    film: { value: null as THREE.Texture | null },
    noise: { value: noise() },
    time: { value: 0 },
  };
  private readonly floor = new Layer(4, this.material(true), 0.1);
  private readonly air = new Layer(420, this.material(false), 0.2);
  private readonly right = new THREE.Vector3(1, 0, 0);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly eye = new THREE.Vector3();
  private lens = 0.5;

  private readonly jets = Array.from({ length: 6 }, makeJet);
  private nextJet = 0;
  private readonly sparks = Array.from({ length: 72 }, makeSpark);
  private nextSpark = 0;
  private readonly flash = { p: new THREE.Vector3(), turn: 0, t: 9, size: 0, much: 0 };
  /** 两个人各一道火弧 */
  private readonly arcs = [0, 1].map(() => ({
    stops: Array.from({ length: STOPS }, (): Stop => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), t: 0, m: 0, fast: 0, hot: 0 })),
    head: 0, count: 0, until: -1, seed: 0,
  }));

  constructor() {
    this.group.add(this.floor.mesh, this.air.mesh);
    new THREE.TextureLoader().load('/game/pop/fire.webp', (t) => {
      // 直接当数用，不当颜色转；格子挨着，不做缩小图
      t.colorSpace = THREE.NoColorSpace;
      t.generateMipmaps = false;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      this.uniforms.film.value = t;
    });
  }

  private material(floor: boolean) {
    return new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: floor, polygonOffsetFactor: floor ? -4 : 0,
    });
  }

  look(camera: THREE.PerspectiveCamera) {
    this.eye.copy(camera.position);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.lens = Math.tan((camera.fov * Math.PI) / 360);
  }

  /** 拍头着火：从现在起 long 秒。挥得够快才看得见 */
  light(who: number, now: number, long: number) {
    const arc = this.arcs[who];
    if (arc.until < now) arc.seed = Math.random();
    arc.until = Math.max(arc.until, now + long);
  }

  /** 这个人的拍头着着，或者还没烧完 */
  lit(who: number, now: number) {
    return now < this.arcs[who].until + ARC;
  }

  /** 每帧记一下拍头在哪：tip 顶端，low 下沿 */
  sweep(who: number, tip: THREE.Vector3, low: THREE.Vector3, now: number, dt: number) {
    if (dt <= 0) return;
    const arc = this.arcs[who];
    const last = arc.stops[arc.head];
    const far = arc.count ? tip.distanceTo(last.a) : 0;
    // 换人、换位的那一帧会瞬移，从头记
    if (far / dt > 160) arc.count = 0;
    arc.head = (arc.head + 1) % STOPS;
    arc.count = Math.min(STOPS, arc.count + 1);
    const s = arc.stops[arc.head];
    s.a.copy(tip);
    s.b.copy(low);
    s.t = now;
    s.m = arc.count > 1 ? last.m + far : 0;
    s.fast = clamp((far / dt - 7) / 12);
    s.hot = now < arc.until ? 1 : 0;
  }

  /** 碰球。power 0–1 越快越大；perfect 再大一档 */
  strike(who: number, p: Vec, way: Vec, now: number, power: number, perfect: boolean) {
    V.set(way.x, way.y, way.z).normalize();
    const span = 2 * Math.hypot(this.eye.x - p.x, this.eye.y - p.y, this.eye.z - p.z) * this.lens;
    const wide = clamp(lerp(1.25, 1.75, power) * (perfect ? 1.3 : 1), span * (perfect ? 0.24 : 0.19), span * (perfect ? 0.33 : 0.26));
    // 火往球在画面上飞去的那边冲：要按透视算，往远处打的球在画面上不是往上走
    const seen = (q: Vec) => {
      X.set(q.x, q.y, q.z).sub(this.eye);
      const deep = Math.max(0.3, X.dot(Y.crossVectors(this.up, this.right)));
      return [X.dot(this.right) / deep, X.dot(this.up) / deep];
    };
    const [x0, y0] = seen(p);
    const [x1, y1] = seen({ x: p.x + V.x * 3, y: p.y + V.y * 3, z: p.z + V.z * 3 });
    const turn = Math.atan2(y1 - y0, x1 - x0);
    const hold = perfect ? 0.05 : 0.033;
    // 完美的两股叠着，一长一短，岔开一点
    const set = Math.random() < 0.5 ? 0 : 1;
    if (perfect) this.jet(p, turn + rand(0.22, 0.34) * (x1 > x0 ? 1 : -1), wide * 0.66, 1 - set, hold);
    this.jet(p, turn, wide, set, hold);
    const f = this.flash;
    f.p.set(p.x, p.y, p.z);
    f.turn = turn;
    f.t = 0;
    f.size = wide * (perfect ? 0.8 : 0.6);
    f.much = perfect ? 1 : 0.8;
    // 已经扫过的那一段也着起来；碰到球就不再续了，收拍不带火
    const arc = this.arcs[who];
    if (arc.until < now) arc.seed = Math.random();
    arc.until = now;
    // 拍子刚走过的那一段，再铺一股真的火：从后面往击球点卷
    let k = 0;
    while (k < arc.count - 1 && now - arc.stops[(arc.head - k + STOPS) % STOPS].t < 0.075) k++;
    if (k > 1) {
      const from = arc.stops[(arc.head - k + STOPS) % STOPS];
      X.set(p.x, p.y, p.z).sub(from.a);
      const [rx, ry] = [X.dot(this.right), X.dot(this.up)];
      const far = Math.hypot(rx, ry);
      if (far > 0.15) this.jet(from.a, Math.atan2(ry, rx), clamp(far * 1.5, wide * 0.5, wide * 0.8), 1 - set, 0);
    }
    for (let i = 0; i < arc.count; i++) {
      const s = arc.stops[(arc.head - i + STOPS) % STOPS];
      if (now - s.t < 0.12) s.hot = 1;
    }
    for (let i = 0, n = (perfect ? 26 : 12) + Math.round(6 * power); i < n; i++) {
      const s = this.sparks[(this.nextSpark = (this.nextSpark + 1) % this.sparks.length)];
      s.p.set(p.x + rand(-0.1, 0.1), p.y + rand(-0.1, 0.1), p.z + rand(-0.1, 0.1));
      s.v.set(rand(-1, 1), rand(-0.7, 1), rand(-1, 1)).multiplyScalar(2.6).addScaledVector(V, rand(1, 8.5));
      s.t = -rand(0, 0.05) - hold;
      s.life = rand(0.22, 0.62);
      s.size = rand(0.4, 1);
      s.spin = rand(0, 6);
    }
  }

  private jet(p: Vec, turn: number, wide: number, set: number, hold: number) {
    const j = this.jets[(this.nextJet = (this.nextJet + 1) % this.jets.length)];
    j.p.set(p.x, p.y, p.z);
    j.turn = turn;
    j.t = 0;
    j.wide = wide;
    j.set = set;
    j.flip = Math.random() < 0.5 ? 1 : -1;
    j.hold = hold;
  }

  /** real：真实过了多久；now：和 sweep 同一个钟（定格的时候不走） */
  update(real: number, now: number) {
    this.uniforms.time.value = (this.uniforms.time.value + real) % 600;
    if (!this.uniforms.film.value) return;
    const f = this.flash;
    f.t += real;
    // 映在地上和周围的光：先有光，火才像真的
    const glow = f.much * (f.t < 0.05 ? 1 : Math.max(0, 1 - (f.t - 0.05) / 0.3) ** 2);
    if (glow > 0.01) {
      X.copy(this.right).multiplyScalar(f.size * 2.1);
      Y.copy(this.up).multiplyScalar(f.size * 2.1);
      this.air.face(f.p, X, Y, -1, 0, glow * 0.42, 4, 0);
      P.set(f.p.x, 0.012, f.p.z);
      this.floor.face(P.clone(), X.set(2.3, 0, 0), Y.set(0, 0, -2.3), -1, 0, glow * 0.5, 4, 0);
    }
    this.arcs.forEach((arc) => this.arc(arc, now));
    for (const j of this.jets) {
      if (j.t > 2) continue;
      j.t += real;
      const n = j.t < j.hold ? 1 : 2 + Math.floor((j.t - j.hold) * RATE);
      if (n >= FRAMES) {
        j.t = 9;
        continue;
      }
      const wide = j.wide * 0.5 * (j.t < j.hold ? 0.8 : 1);
      const [cos, sin] = [Math.cos(j.turn), Math.sin(j.turn)];
      X.copy(this.right).multiplyScalar(cos * wide).addScaledVector(this.up, sin * wide);
      Y.copy(this.up).multiplyScalar(cos * wide * TALL * j.flip).addScaledVector(this.right, -sin * wide * TALL * j.flip);
      // 喷口对着击球点，稍微往后缩一点，把球包进去
      this.air.face(V.copy(j.p).addScaledVector(X, 1 - 2 * NOZZLE - 0.1), X, Y, 0, 0, 0, 0, j.set * FRAMES + n);
    }
    for (const s of this.sparks) {
      if (s.t > 2) continue;
      s.t += real;
      if (s.t < 0) continue;
      const u = s.t / s.life;
      if (u >= 1) {
        s.t = 9;
        continue;
      }
      // 冲出去就被空气拽住，剩下的时间打着转往上飘
      s.v.multiplyScalar(Math.exp(-real * 7.5));
      s.v.y += real * 2.2;
      s.v.x += Math.sin(s.t * 21 + s.spin) * real * 9;
      s.v.z += Math.cos(s.t * 17 + s.spin) * real * 9;
      s.p.addScaledVector(s.v, real);
      const span = 2 * this.eye.distanceTo(s.p) * this.lens;
      // 再远也有一两个像素，再近也只是一点
      const r = clamp(0.034 * s.size, span * 0.0026, span * 0.006) * (1 - 0.5 * u);
      const pace = s.v.length();
      X.copy(s.v).multiplyScalar(1 / (pace + 1e-6));
      Y.copy(this.eye).sub(s.p).cross(X).normalize().multiplyScalar(r);
      X.multiplyScalar(r + pace * 0.013);
      this.air.face(s.p, X, Y, -1, 0, 1 - u * u * 0.4, 2, 1 - u * 1.15);
    }
    if (f.t < 0.085) {
      const u = f.t < 0.034 ? 1 : 1 - (f.t - 0.034) / 0.051;
      const [cos, sin] = [Math.cos(f.turn) * f.size, Math.sin(f.turn) * f.size];
      X.copy(this.right).multiplyScalar(cos).addScaledVector(this.up, sin);
      Y.copy(this.up).multiplyScalar(cos).addScaledVector(this.right, -sin).multiplyScalar(0.55 * (0.4 + 0.6 * u));
      this.air.face(f.p, X, Y, -1, 0, f.much * u, 3, 0);
    }
    this.floor.send();
    this.air.send();
  }

  /** 一道火弧：每两帧之间补几段，是圆的不是折线 */
  private arc(arc: Fire['arcs'][number], now: number) {
    const { stops, head, count } = arc;
    const at = (i: number) => stops[(head - Math.max(0, Math.min(count - 1, i)) + STOPS * 2) % STOPS];
    const cubic = (key: 'a' | 'b', i: number, u: number, out: THREE.Vector3) => {
      const u2 = u * u;
      const u3 = u2 * u;
      return out.set(0, 0, 0)
        .addScaledVector(at(i - 1)[key], -0.5 * u3 + u2 - 0.5 * u).addScaledVector(at(i)[key], 1.5 * u3 - 2.5 * u2 + 1)
        .addScaledVector(at(i + 1)[key], -1.5 * u3 + 2 * u2 + 0.5 * u).addScaledVector(at(i + 2)[key], 0.5 * u3 - 0.5 * u2);
    };
    let [s0, m0, w0] = [0, 0, -1];
    // 撑哪一边：整条加起来看拍头在哪边多；top：着火的那一段到哪为止
    let lean = 0;
    let top = -1;
    for (let i = 0; i < count - 1 && now - at(i).t < ARC; i++) {
      const [q, p] = [at(i), at(i + 1)];
      if (q.hot * q.fast < 0.01) continue;
      if (top < 0) top = q.m;
      lean += Y.copy(this.eye).sub(q.a).cross(X.copy(q.a).sub(p.a)).dot(V.copy(q.a).sub(q.b));
    }
    if (top < 0) return;
    const side = lean < 0 ? -1 : 1;
    for (let i = 0; i < count - 1 && now - at(i).t < ARC; i++) {
      const [p, q] = [at(i), at(i + 1)];
      for (let k = 0; k <= 4; k++) {
        if (k === 4 && i < count - 2) break;
        const u = k / 4;
        const s = clamp((now - lerp(p.t, q.t, u)) / ARC);
        const w = lerp(p.hot * p.fast, q.hot * q.fast, u);
        cubic('a', i, u, C1);
        cubic('b', i, u, D1);
        // 越往后越散：外沿甩出去，整条往上飘一点
        V.copy(C1).sub(D1);
        C1.addScaledVector(V, 0.18 + 0.5 * s);
        D1.addScaledVector(V, -0.1 - 0.15 * s);
        C1.y += 0.16 * s * s;
        D1.y += 0.1 * s * s;
        const m = lerp(p.m, q.m, u);
        // 从后面看，拍子扫过的面几乎是侧着的，会薄成一条线：往两边撑开。
        // 整条只往一边撑，不然会拧成麻花；越靠近拍头越收，头是尖的
        cubic('a', i, Math.min(1, u + 0.05), X).sub(cubic('a', i, u, Y));
        Y.copy(this.eye).sub(C1).cross(X);
        if (Y.lengthSq() > 1e-12) {
          Y.normalize();
          V.copy(C1).sub(D1);
          const want = (0.3 + 0.24 * s) * clamp((top - m) / 0.9);
          const more = (want - V.dot(Y) * side) / 2;
          if (more > 0) {
            C1.addScaledVector(Y, more * side);
            D1.addScaledVector(Y, -more * side);
          }
        }
        if (w0 >= 0 && (w > 0.01 || w0 > 0.01) && !this.air.full) {
          this.air.corner(0, D0, s0, -0.1, m0, w0, 1, arc.seed);
          this.air.corner(1, C0, s0, 1.35, m0, w0, 1, arc.seed);
          this.air.corner(2, C1, s, 1.35, m, w, 1, arc.seed);
          this.air.corner(3, D1, s, -0.1, m, w, 1, arc.seed);
          this.air.next();
        }
        C0.copy(C1);
        D0.copy(D1);
        [s0, m0, w0] = [s, m, w];
      }
    }
  }

  /** 全部收走 */
  calm() {
    for (const j of this.jets) j.t = 9;
    for (const s of this.sparks) s.t = 9;
    for (const a of this.arcs) (a.count = 0), (a.until = -1);
    this.flash.t = 9;
    this.floor.send();
    this.air.send();
  }

  dispose() {
    for (const l of [this.floor, this.air]) {
      l.mesh.geometry.dispose();
      l.mesh.material.dispose();
    }
    this.uniforms.film.value?.dispose();
    this.uniforms.noise.value.dispose();
  }
}
