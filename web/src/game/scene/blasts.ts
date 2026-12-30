// 杀球特效的形状：手画的轮廓，存成“离边多远”。着色器照它勾墨线、分三层颜色，从里往外烂掉的时候墨线跟着边走。
// 红、绿、蓝：外形、中间一层、最里一层各离边多远（0.5 正好在边上，往里大往外小）；透明度：烂掉的先后，小的先没。
// 和手机版 Draw/Blasts.cs 一笔一笔对着，改了要两边一起改

import * as THREE from 'three';

/** 朝右画的（跟着球的方向转）：crash slash sliver zig petal shard drop comma；blaze、tongue 朝上；别的不分方向。次序不能换：烂掉的花纹照它算 */
export const BLASTS = ['crash', 'slash', 'sliver', 'crater', 'blaze', 'tongue', 'thunder', 'zig', 'blossom', 'petal', 'crystal', 'shard', 'splat', 'drop', 'nova', 'star', 'comma', 'corona'] as const;
export type Blast = (typeof BLASTS)[number];

const SIZE = 192;
const FINE = SIZE * 2;
/** 离边多远能分得清：图宽的八分之一。着色器里也是这个数 */
const REACH = 0.125;

type Pen = CanvasRenderingContext2D;

/** 画的时候要用的一堆草稿，全画完就扔 */
function makeDesk() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FINE;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = c.strokeStyle = '#ffffff';
  c.lineJoin = c.lineCap = 'round';
  return {
    c,
    inside: new Float32Array(FINE * FINE),
    outside: new Float32Array(FINE * FINE),
    line: new Float32Array(FINE),
    far: new Float32Array(FINE),
    at: new Int32Array(FINE),
    edge: new Float32Array(FINE + 1),
  };
}
type Desk = ReturnType<typeof makeDesk>;

/** 所有形状叠成一摞贴图。一张一张画，一帧只干几毫秒，不卡；没画好的那几张是 0，画出来什么都没有 */
export class Sheet {
  readonly texture: THREE.DataArrayTexture;
  private readonly data = new Uint8Array(SIZE * SIZE * 4 * BLASTS.length);
  /** 普通杀球的先画，最早用到 */
  private readonly todo = [...new Set<Blast>(['crash', 'slash', 'sliver', 'crater', 'comma', ...BLASTS])];
  private desk: Desk | null = null;
  private work: Generator<void> | null = null;
  private layer = 0;

  constructor() {
    const t = new THREE.DataArrayTexture(this.data, SIZE, SIZE, BLASTS.length);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    this.texture = t;
  }

  /** 接着画，最多花 budget 毫秒。返回 true：这一帧还有新的要传给显卡，或者还没画完 */
  step(budget = 3) {
    if (!this.work && !this.todo.length) return false;
    const end = performance.now() + budget;
    this.desk ??= makeDesk();
    while (performance.now() < end) {
      if (!this.work) {
        const next = this.todo.shift();
        if (!next) {
          this.desk = null;
          break;
        }
        this.layer = BLASTS.indexOf(next);
        const long = SIZE * SIZE * 4;
        this.work = make(next, this.data.subarray(this.layer * long, (this.layer + 1) * long), this.desk);
      }
      if (this.work.next().done) {
        this.work = null;
        // 只传这一张
        this.texture.addLayerUpdate(this.layer);
        this.texture.needsUpdate = true;
      }
    }
    if (!this.work && !this.todo.length) this.desk = null;
    return true;
  }

  dispose() {
    this.todo.length = 0;
    this.work = this.desk = null;
    this.texture.dispose();
  }
}

function* make(kind: Blast, to: Uint8Array, desk: Desk): Generator<void> {
  const { c } = desk;
  for (let zone = 0; zone < 3; zone++) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, FINE, FINE);
    c.translate(FINE / 2, FINE / 2);
    // 画的时候一张图宽 256，四周留一圈给光晕
    c.scale((FINE / 256) * 0.88, (FINE / 256) * 0.88);
    paint(c, kind, zone);
    yield;
    yield* away(to, zone, desk);
  }
  yield* order(kind, to);
}

// ———— 离边多远

function* away(to: Uint8Array, zone: number, desk: Desk): Generator<void> {
  const N = FINE;
  const { inside, outside } = desk;
  const ink = desk.c.getImageData(0, 0, N, N).data;
  for (let y = 0; y < N; y++) {
    // 画布第一行在最上面，贴图第一行在最下面：倒过来存
    const from = (N - 1 - y) * N;
    for (let x = 0; x < N; x++) {
      const on = ink[(from + x) * 4 + 3] > 127;
      inside[y * N + x] = on ? 1e9 : 0;
      outside[y * N + x] = on ? 0 : 1e9;
    }
  }
  yield;
  yield* spread(inside, desk);
  yield* spread(outside, desk);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const i = (y * 2 + (k >> 1)) * N + x * 2 + (k & 1);
        sum += Math.sqrt(inside[i]) - Math.sqrt(outside[i]);
      }
      to[(y * SIZE + x) * 4 + zone] = Math.max(0, Math.min(255, 127.5 + (sum / 4 / N / REACH) * 127.5 + 0.5));
    }
    if (y % 32 === 31) yield;
  }
}

/** 每一格到最近的 0 有多远（平方）：先竖后横各扫一遍抛物线的下包络 */
function* spread(f: Float32Array, { line, far, at, edge }: Desk): Generator<void> {
  const N = FINE;
  for (let pass = 0; pass < 2; pass++) {
    for (let row = 0; row < N; row++) {
      const from = pass ? row * N : row;
      const step = pass ? 1 : N;
      for (let q = 0; q < N; q++) line[q] = f[from + q * step];
      let k = 0;
      at[0] = 0;
      edge[0] = -Infinity;
      edge[1] = Infinity;
      for (let q = 1; q < N; q++) {
        let s = 0;
        for (;;) {
          const p = at[k];
          s = (line[q] + q * q - line[p] - p * p) / (2 * q - 2 * p);
          if (s > edge[k] || k === 0) break;
          k--;
        }
        if (s <= edge[k]) s = edge[k];
        k++;
        at[k] = q;
        edge[k] = s;
        edge[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < N; q++) {
        while (edge[k + 1] < q) k++;
        const d = q - at[k];
        far[q] = d * d + line[at[k]];
      }
      for (let q = 0; q < N; q++) f[from + q * step] = far[q];
      if (row % 32 === 31) yield;
    }
  }
}

// ———— 烂掉的先后：大形状从中间空出来（球和场地先露出来），带尖的从尾巴收上去，边上咬得不齐

function* order(kind: Blast, to: Uint8Array): Generator<void> {
  const seed = BLASTS.indexOf(kind) * 37 + 5;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = ((x + 0.5) / SIZE) * 2 - 1;
      const v = ((y + 0.5) / SIZE) * 2 - 1;
      const way = first(kind, u, v);
      const rough = noise(u * 3.2, v * 3.2, seed) * 0.65 + noise(u * 7.5, v * 7.5, seed + 9) * 0.35;
      to[(y * SIZE + x) * 4 + 3] = 255 * Math.max(0.02, Math.min(1, way * 0.72 + rough * 0.28));
    }
    if (y % 16 === 15) yield;
  }
}
function first(kind: Blast, u: number, v: number) {
  switch (kind) {
    case 'sliver': case 'zig': case 'drop': case 'comma': case 'shard': case 'slash':
      return u * 0.5 + 0.5;
    case 'tongue':
      return v * 0.5 + 0.5;
    case 'blaze':
      return Math.sqrt(u * u + (v + 0.3) * (v + 0.3)) * 0.8;
    default:
      return Math.sqrt(u * u + v * v);
  }
}
/** 和 C# 的 32 位整数乘法一样，花纹才对得上 */
function hash(a: number, b: number, seed: number) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 0xffff) / 65535;
}
function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return (hash(ix, iy, seed) * (1 - fx) + hash(ix + 1, iy, seed) * fx) * (1 - fy) + (hash(ix, iy + 1, seed) * (1 - fx) + hash(ix + 1, iy + 1, seed) * fx) * fy;
}

// ———— 笔

const rad = (deg: number) => (deg * Math.PI) / 180;

/** 一根尖刺：两边往里凹，像毛笔甩出去的一笔 */
function spike(c: Pen, deg: number, from: number, to: number, wide: number, bend = 0) {
  const dx = Math.cos(rad(deg));
  const dy = Math.sin(rad(deg));
  const half = wide / 2;
  const mid = from + (to - from) * 0.42;
  const [l, r] = [half * 0.5 + bend * 0.3, -half * 0.5 + bend * 0.3];
  c.beginPath();
  c.moveTo(dx * from - dy * half, dy * from + dx * half);
  c.quadraticCurveTo(dx * mid - dy * l, dy * mid + dx * l, dx * to - dy * bend, dy * to + dx * bend);
  c.quadraticCurveTo(dx * mid - dy * r, dy * mid + dx * r, dx * from + dy * half, dy * from - dx * half);
  c.fill();
}

/** 一条火舌：根上鼓、尖上卷 */
function lick(c: Pen, x: number, y: number, deg: number, tall: number, wide: number, curl: number) {
  const dx = Math.cos(rad(deg));
  const dy = Math.sin(rad(deg));
  const h = wide / 2;
  const px = (along: number, side: number) => x + dx * along - dy * side;
  const py = (along: number, side: number) => y + dy * along + dx * side;
  const curve = (a: number, b: number, d: number, e: number, f: number, g: number) => c.bezierCurveTo(px(a, b), py(a, b), px(d, e), py(d, e), px(f, g), py(f, g));
  c.beginPath();
  c.moveTo(px(0, h), py(0, h));
  curve(tall * 0.34, h * 1.5, tall * 0.55, h * 0.1 - curl * 0.5, tall, curl);
  curve(tall * 0.72, -h * 0.5 - curl * 0.25, tall * 0.4, -h * 1.7 - curl * 0.2, 0, -h);
  c.fill();
}

function dot(c: Pen, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
}

/** 一弯月牙：两头尖、中间厚 */
function moon(c: Pen, x: number, y: number, r: number, fat: number, from: number, to: number) {
  const N = 16;
  c.beginPath();
  for (let i = 0; i <= N; i++) {
    const a = rad(from + ((to - from) * i) / N);
    c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  for (let i = N; i >= 0; i--) {
    const a = rad(from + ((to - from) * i) / N);
    const thin = r - fat * Math.sin((Math.PI * i) / N);
    c.lineTo(x + Math.cos(a) * thin, y + Math.sin(a) * thin);
  }
  c.fill();
}

/** 挖一个圆洞 */
function hole(c: Pen, r: number) {
  c.globalCompositeOperation = 'destination-out';
  dot(c, 0, 0, r);
  c.globalCompositeOperation = 'source-over';
}

function points(c: Pen, ...xy: number[]) {
  c.beginPath();
  c.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) c.lineTo(xy[i], xy[i + 1]);
  c.fill();
}

/** 五角星。soft：角磨圆多少，墨线才不会断在尖上 */
function fiveStar(c: Pen, outer: number, inner: number, soft: number, y = 0) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    c.lineTo(Math.cos(a) * r, y + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
  c.lineWidth = soft;
  c.stroke();
}

/** 一段一段折着走的闪电，越往外越细 */
function fork(c: Pen, deg: number, to: number, wide: number, zig: number, grow: number) {
  const dx = Math.cos(rad(deg));
  const dy = Math.sin(rad(deg));
  const N = 4;
  const side = (i: number) => (i === 0 || i === N ? 0 : (i % 2 ? zig : -zig) * (0.7 + (0.3 * i) / N));
  for (let i = 0; i < N; i++) {
    const r0 = (to * i) / N;
    const [s0, s1] = [side(i), side(i + 1)];
    const w0 = (wide * (1 - (0.8 * i) / N) * grow) / 2;
    const w1 = i === N - 1 ? 0.5 : (wide * (1 - (0.8 * (i + 1)) / N) * grow) / 2;
    // 拐弯的地方往前多伸一点，才是折的不是弯的
    const r1 = (to * (i + 1)) / N + (i === N - 1 ? 0 : w1 * 0.9);
    points(c, dx * r0 - dy * (s0 - w0), dy * r0 + dx * (s0 - w0), dx * r1 - dy * (s1 - w1), dy * r1 + dx * (s1 - w1), dx * r1 - dy * (s1 + w1), dy * r1 + dx * (s1 + w1), dx * r0 - dy * (s0 + w0), dy * r0 + dx * (s0 + w0));
  }
}

// ———— 十八个形状

/** 朝哪、多长、多宽 */
const SPIKES = [[0, 124, 34], [17, 96, 26], [-15, 106, 28], [36, 112, 27], [-40, 88, 26], [61, 74, 24], [-64, 97, 26], [90, 66, 24], [-95, 70, 24], [124, 56, 24], [-128, 60, 24], [158, 46, 26], [-163, 52, 26]];
/** 朝哪、多高、多宽、尖上卷多少 */
const LICKS = [[-90, 132, 62, 20], [-56, 112, 48, 26], [-126, 108, 50, -20], [-22, 88, 40, 24], [-160, 84, 40, -22], [14, 54, 30, 14], [168, 50, 30, -12]];
/** 朝哪、多长、多宽、折多少 */
const FORKS = [[-8, 126, 44, 17], [47, 92, 36, -13], [96, 118, 42, 15], [151, 84, 34, 12], [203, 122, 42, -16], [252, 90, 36, 14], [301, 114, 42, -12]];
/** 朝哪、多远、墨头多大、脖子多粗 */
const ARMS = [[4, 104, 12, 15], [-24, 86, 9, 11], [30, 92, 10, 12], [62, 70, 8, 11], [-58, 78, 11, 13], [98, 76, 9, 11], [-96, 66, 8, 11], [138, 66, 8, 12], [-134, 74, 9, 12], [176, 62, 9, 13]];

function paint(c: Pen, kind: Blast, zone: number) {
  /** 外、中、芯各是多少 */
  const z = (outer: number, middle: number, core: number) => (zone === 0 ? outer : zone === 1 ? middle : core);
  // 里面两层：短一点、窄一点
  const far = z(1, 0.62, 0.36);
  const fat = z(1, 0.7, 0.5);
  switch (kind) {
    case 'crash':
      dot(c, 0, 0, z(46, 25, 14));
      for (const [deg, to, wide] of SPIKES) spike(c, deg, 12 * far, to * far * (zone === 1 ? 0.84 : 1), wide * fat * (zone === 1 ? 1.5 : 1.95));
      break;

    case 'slash': {
      const l = z(124, 96, 50);
      const w = z(27, 11, 4);
      c.beginPath();
      c.moveTo(-l, w * 0.3);
      c.quadraticCurveTo(-l * 0.1, -w * 1.1, l, -w * 0.2);
      c.quadraticCurveTo(l * 0.05, w * 1.1, -l, w * 0.3);
      c.fill();
      break;
    }

    case 'sliver': {
      const l = z(118, 84, 46);
      const w = z(30, 17, 8);
      const x = z(0, 10, 24);
      c.beginPath();
      c.moveTo(x - l, 0);
      c.bezierCurveTo(x - l * 0.2, -w * 0.3, x + l * 0.4, -w, x + l, 0);
      c.bezierCurveTo(x + l * 0.4, w, x - l * 0.2, w * 0.3, x - l, 0);
      c.fill();
      break;
    }

    case 'crater':
      // 砸在地上：一圈往外翻的尖，中间是空的
      if (zone === 2) {
        dot(c, 0, 0, 55);
        hole(c, 50);
        break;
      }
      dot(c, 0, 0, z(72, 60, 0));
      for (let i = 0; i < 15; i++) {
        const tall = [124, 94, 106][i % 3];
        spike(c, i * 24 + (i % 2) * 6, 48, zone === 0 ? tall : 54 + (tall - 54) * 0.45, z(40, 21, 0), 9);
      }
      hole(c, 46);
      break;

    case 'blaze':
      dot(c, 0, 44, z(50, 36, 21));
      for (const [deg, tall, wide, curl] of LICKS) lick(c, Math.cos(rad(deg)) * 14, 40 + Math.sin(rad(deg)) * 14, deg, tall * z(1, 0.68, 0.4), wide * fat, curl * far);
      if (zone > 1) break;
      // 甩出去的两朵小的
      lick(c, 74, -72, -62, z(34, 20, 0), z(17, 9, 0), 8);
      lick(c, -84, -62, -118, z(30, 18, 0), z(15, 8, 0), -8);
      break;

    case 'tongue': {
      const k = z(1, 0.64, 0.34);
      const y = z(0, 32, 58);
      c.beginPath();
      c.moveTo(0, y + 112 * k);
      c.bezierCurveTo(-82 * k, y + 112 * k, -78 * k, y + 22 * k, -34 * k, y - 16 * k);
      c.bezierCurveTo(-12 * k, y - 38 * k, -30 * k, y - 78 * k, 10 * k, y - 122 * k);
      c.bezierCurveTo(4 * k, y - 74 * k, 34 * k, y - 62 * k, 44 * k, y - 26 * k);
      c.quadraticCurveTo(58 * k, y - 34 * k, 58 * k, y - 56 * k);
      c.bezierCurveTo(92 * k, y + 6 * k, 84 * k, y + 112 * k, 0, y + 112 * k);
      c.fill();
      break;
    }

    case 'thunder': {
      const g = z(1, 0.6, 0.26);
      for (const [deg, to, wide, zig] of FORKS) fork(c, deg, to * z(1, 0.94, 0.8), wide, zig, g);
      for (let i = 0; i < 9; i++) spike(c, i * 40 + 12, 8, z(46, 34, 19), 26 * g + 4);
      break;
    }

    case 'zig': {
      const long = z(1, 0.8, 0.5);
      const k = z(1, 0.7, 0.36);
      points(c, ...[-120, 8, -8, -44, -18, -8, 52, -30, 34, 2, 120, -8, 2, 46, 16, 12, -52, 32, -34, 2].map((n, i) => n * (i % 2 ? k : long)));
      break;
    }

    case 'blossom':
      for (let i = 0; i < 5; i++) {
        c.save();
        c.rotate(rad(-90 + i * 72));
        if (zone < 2) {
          const k = z(1, 0.74, 0);
          const w = z(1, 0.62, 0);
          const x = z(0, 7, 0);
          c.beginPath();
          c.moveTo(x + 6 * k, 0);
          c.bezierCurveTo(x + 28 * k, -34 * w, x + 66 * k, -62 * w, x + 104 * k, -36 * w);
          c.quadraticCurveTo(x + 122 * k, -22 * w, x + 122 * k, -12 * w);
          c.lineTo(x + 98 * k, 0);
          c.lineTo(x + 122 * k, 12 * w);
          c.quadraticCurveTo(x + 122 * k, 22 * w, x + 104 * k, 36 * w);
          c.bezierCurveTo(x + 66 * k, 62 * w, x + 28 * k, 34 * w, x + 6 * k, 0);
          c.fill();
        } else {
          points(c, 4, -2.5, 46, -2, 46, 2, 4, 2.5);
          dot(c, 50, 0, 6);
        }
        c.restore();
      }
      if (zone === 2) dot(c, 0, 0, 11);
      break;

    case 'petal': {
      if (zone === 2) {
        spike(c, 0, -70, 44, 13);
        break;
      }
      const k = z(1, 0.68, 0);
      const x = z(0, 4, 0);
      c.beginPath();
      c.moveTo(x - 118 * k, 0);
      c.bezierCurveTo(x - 58 * k, -84 * k, x + 44 * k, -92 * k, x + 98 * k, -44 * k);
      c.quadraticCurveTo(x + 116 * k, -26 * k, x + 118 * k, -14 * k);
      c.lineTo(x + 80 * k, 0);
      c.lineTo(x + 118 * k, 16 * k);
      c.quadraticCurveTo(x + 112 * k, 40 * k, x + 88 * k, 52 * k);
      c.bezierCurveTo(x + 30 * k, 86 * k, x - 62 * k, 66 * k, x - 118 * k, 0);
      c.fill();
      break;
    }

    case 'crystal':
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate(rad(-90 + i * 60));
        const l = i % 2 ? 104 : 124;
        const s = l / 124;
        if (zone === 0) {
          points(c, 0, -15, 62 * s, -19, l, 0, 62 * s, 19, 0, 15);
          points(c, 42 * s, 0, 66 * s, -48, 82 * s, -40, 74 * s, 0);
          points(c, 74 * s, 0, 82 * s, 40, 66 * s, 48, 42 * s, 0);
        } else if (zone === 1) {
          // 只亮一半的面，才像切出来的
          points(c, 6, 0, 10, -11, 62 * s, -14, l * 0.92, 0);
          points(c, 64 * s, 4, 76 * s, 34, 68 * s, 40, 54 * s, 8);
        } else points(c, 20, -3, 60 * s, -9, 84 * s, -3, 60 * s, -3);
        c.restore();
      }
      if (zone === 0) dot(c, 0, 0, 27);
      break;

    case 'shard':
      if (zone === 0) points(c, -122, 4, -36, -42, 58, -33, 122, 0, 40, 38, -52, 30);
      else if (zone === 1) points(c, -100, 1, -32, -34, 54, -26, 104, -2, 16, -3);
      else points(c, -34, -26, 44, -20, 26, -13, -40, -17);
      break;

    case 'splat':
      if (zone === 0) {
        dot(c, 0, 0, 46);
        dot(c, 22, -18, 32);
        dot(c, 20, 20, 32);
        dot(c, -26, 12, 32);
        dot(c, -18, -24, 30);
        for (const [deg, r, head, neck] of ARMS) {
          const dx = Math.cos(rad(deg));
          const dy = Math.sin(rad(deg));
          const n = neck / 2;
          c.beginPath();
          c.moveTo(dx * 30 - dy * n * 2.4, dy * 30 + dx * n * 2.4);
          c.quadraticCurveTo(dx * r * 0.7 - dy * n * 0.5, dy * r * 0.7 + dx * n * 0.5, dx * r - dy * head * 0.8, dy * r + dx * head * 0.8);
          c.lineTo(dx * r + dy * head * 0.8, dy * r - dx * head * 0.8);
          c.quadraticCurveTo(dx * r * 0.7 + dy * n * 0.5, dy * r * 0.7 - dx * n * 0.5, dx * 30 + dy * n * 2.4, dy * 30 - dx * n * 2.4);
          c.fill();
          dot(c, dx * r, dy * r, head);
        }
        dot(c, 112, -40, 7);
        dot(c, 106, 62, 9);
        dot(c, -4, 112, 7);
        dot(c, -92, -84, 6);
        dot(c, 34, -110, 8);
      } else if (zone === 1) {
        // 墨面上的反光：弯的，靠左上
        moon(c, 0, 0, 47, 12, 168, 296);
        moon(c, 26, 22, 22, 6, -20, 80);
        moon(c, 104, 7, 8, 3, 170, 300);
        moon(c, 80, 46, 7, 3, 170, 300);
      } else {
        dot(c, 30, -30, 7);
        dot(c, 43, -20, 4);
        dot(c, 104, 3, 4);
      }
      break;

    case 'drop':
      if (zone === 0) {
        c.beginPath();
        c.moveTo(-120, 0);
        c.bezierCurveTo(-46, -8, 0, -52, 58, -54);
        c.arc(62, 0, 54, -Math.PI / 2, Math.PI / 2);
        c.bezierCurveTo(0, 52, -46, 8, -120, 0);
        c.fill();
      } else if (zone === 1) moon(c, 60, 0, 38, 11, -60, 75);
      else moon(c, 58, 0, 36, 8, 200, 262);
      break;

    case 'nova': {
      const k = z(1, 0.66, 0.32);
      fiveStar(c, 92 * k, 46 * k, z(10, 6, 6));
      if (zone > 1) break;
      // 星星外面一圈短线，漫画里“啪”的那种
      for (let i = 0; i < 5; i++) spike(c, -54 + i * 72, z(122, 114, 0), z(62, 80, 0), z(25, 11, 0));
      break;
    }

    case 'star':
      if (zone < 2) fiveStar(c, z(112, 70, 0), z(58, 36, 0), z(10, 6, 0), 4);
      else {
        dot(c, -22, -16, 9);
        dot(c, -8, -38, 6);
      }
      break;

    case 'comma': {
      const k = z(1, 0.6, 0.28);
      const tail = -118 * (0.4 + 0.6 * k);
      c.beginPath();
      c.moveTo(tail, 34 * k);
      c.quadraticCurveTo(-6, -46 * k - 6, 92, -30 * k);
      c.quadraticCurveTo(128, -14 * k, 96, 12 * k);
      c.quadraticCurveTo(-2, 4 * k - 6, tail, 34 * k);
      c.fill();
      break;
    }

    case 'corona':
      if (zone === 2) {
        dot(c, 0, 0, 57);
        hole(c, 50);
        break;
      }
      dot(c, 0, 0, z(66, 59, 0));
      for (let i = 0; i < 11; i++) {
        const deg = (i * 360) / 11;
        lick(c, Math.cos(rad(deg)) * 52, Math.sin(rad(deg)) * 52, deg, (i % 2 ? 48 : 66) * z(1, 0.58, 0), z(34, 20, 0), z(26, 13, 0));
      }
      hole(c, 46);
      break;
  }
}
