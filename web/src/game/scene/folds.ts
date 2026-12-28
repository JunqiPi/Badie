// 衣服上的褶：像动画师那样一笔一笔画，不靠灯。一张小画布，三个颜色通道是三组褶：
//   红 = 一直都有的，绿 = 转身时肚子和背上的斜褶，蓝 = 举手、抬腿时拉出来的长褶
// 每一笔中间高、两头和两边低；着色时按“用了几分”去切，动作越大，褶越长越宽。画布里现画，不用下载

import * as THREE from 'three';

type Stroke = [from: [number, number], to: [number, number], bend: number, width: number];
const both = (list: Stroke[]): Stroke[] => list.flatMap(([a, b, k, w]) => [[a, b, k, w], [[-a[0], a[1]], [-b[0], b[1]], -k, w]] as Stroke[]);

// 上衣：x 是绕身体的角度（0 胸口，90 左侧，180 后背），y 是离地多高
const TORSO: Record<'r' | 'g' | 'b', Stroke[]> = {
  r: [
    ...both([
      [[68, 1.262], [34, 1.232], 0.10, 1], [[66, 1.236], [42, 1.176], 0.14, 0.85], [[74, 1.215], [64, 1.120], 0.10, 0.7],
      [[112, 1.268], [142, 1.236], -0.10, 0.95], [[114, 1.240], [134, 1.168], -0.14, 0.8],
      [[86, 1.030], [44, 0.992], 0.12, 1], [[84, 0.992], [54, 0.948], 0.12, 0.85], [[98, 1.016], [134, 0.978], -0.12, 1], [[96, 0.972], [126, 0.936], -0.12, 0.8],
      [[33, 0.868], [27, 0.948], 0.08, 0.75], [[64, 0.868], [69, 0.922], -0.08, 0.6], [[148, 0.868], [154, 0.956], -0.08, 0.8],
    ]),
    [[8, 0.868], [3, 0.918], 0.1, 0.55], [[172, 1.33], [168, 1.19], 0.06, 0.6], [[-174, 1.08], [-170, 0.985], -0.06, 0.6],
  ],
  // 往自己左边转：褶从右肩下拉到左胯；往右转时左右反过来取
  g: [
    [[-52, 1.215], [34, 1.045], -0.06, 1.15], [[-62, 1.145], [18, 0.965], -0.07, 1.2], [[-20, 1.225], [58, 1.090], -0.05, 0.9], [[-74, 1.060], [-8, 0.905], -0.08, 1], [[10, 1.02], [66, 0.93], -0.06, 0.8],
    [[128, 1.225], [198, 1.060], 0.06, 1.1], [[118, 1.130], [186, 0.965], 0.07, 1.15], [[160, 1.215], [226, 1.10], 0.05, 0.85], [[112, 1.03], [166, 0.905], 0.07, 0.9],
  ],
  // 举手：同侧从腋下一直拉到腰
  b: both([[[60, 1.290], [40, 1.040], 0.10, 1.1], [[72, 1.280], [62, 0.985], 0.06, 1.2], [[86, 1.270], [88, 1.010], 0.03, 1], [[104, 1.280], [116, 0.990], -0.06, 1.2], [[118, 1.290], [138, 1.060], -0.10, 1], [[50, 1.315], [16, 1.170], 0.10, 0.8]]),
};
// 短裤：x 是左右（米），正反两面各一张
const FRONT: Record<'r' | 'b', Stroke[]> = {
  r: both([[[0.012, 0.848], [0.100, 0.800], 0.12, 1], [[0.014, 0.820], [0.078, 0.728], 0.14, 0.9], [[0.158, 0.955], [0.085, 0.905], -0.12, 0.8], [[0.106, 0.618], [0.112, 0.715], 0.06, 0.75], [[0.160, 0.625], [0.150, 0.742], 0.06, 0.8], [[0.062, 0.612], [0.070, 0.678], 0.06, 0.55]]),
  b: both([[[0.030, 0.905], [0.172, 0.872], 0.12, 1.2], [[0.024, 0.880], [0.176, 0.812], 0.12, 1.25], [[0.022, 0.852], [0.160, 0.745], 0.12, 1.1], [[0.060, 0.935], [0.178, 0.925], 0.08, 0.9]]),
};
const BACK: Record<'r' | 'b', Stroke[]> = {
  r: both([[[0.012, 0.850], [0.092, 0.818], -0.14, 1], [[0.014, 0.815], [0.070, 0.720], 0.12, 0.8], [[0.100, 0.618], [0.104, 0.725], 0.06, 0.8], [[0.155, 0.625], [0.146, 0.720], 0.06, 0.6]]),
  b: both([[[0.110, 0.62], [0.088, 0.840], 0.08, 1.1], [[0.150, 0.62], [0.142, 0.860], 0.06, 1], [[0.060, 0.62], [0.044, 0.800], 0.06, 0.9]]),
};
// 袖子：x 是绕手臂的角度（0 朝下、朝腋窝），y 是从肩到袖口 0–1
const SLEEVE: Record<'r' | 'b', Stroke[]> = {
  r: [[[-20, 0.10], [-72, 0.52], 0.12, 1], [[18, 0.10], [74, 0.50], -0.12, 1], [[-46, 0.60], [-96, 0.86], 0.10, 0.7], [[50, 0.62], [104, 0.90], -0.10, 0.7]],
  b: [[[-120, 0.05], [-60, 0.60], 0.1, 1.1], [[120, 0.05], [60, 0.60], -0.1, 1.1], [[170, 0.02], [150, 0.55], 0.1, 1], [[-168, 0.02], [-140, 0.42], 0.1, 0.8]],
};

// 锁骨和脖子上的筋：x 是离中线多远，y 是离颈根多高
const COLLAR: Stroke[] = [[[0.018, 0.0], [0.082, 0.024], -0.1, 1.1], [[0.01, 0.012], [0.024, 0.088], 0.06, 0.8]];

const SIZE = 1024;
let made: THREE.CanvasTexture | null = null;

const LEVELS = 24;
/** 一笔：一层比一层短、一层比一层窄，叠出中间高的小山脊 */
function brush(c: CanvasRenderingContext2D, color: string, [a, b, bend, w]: Stroke, put: (x: number, y: number) => [number, number], wide: number) {
  const [ax, ay] = put(...a), [bx, by] = put(...b);
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
  const cx = (ax + bx) / 2 + nx * bend * len * 2, cy = (ay + by) / 2 + ny * bend * len * 2;
  const at = (t: number): [number, number] => [(1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t * t * bx, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t * t * by];
  c.fillStyle = color;
  for (let i = 0; i < LEVELS; i++) {
    const k = i / LEVELS;
    const t0 = 0.02 + 0.1 * k, t1 = 1 - 0.72 * k;
    const left: [number, number][] = [], right: [number, number][] = [];
    for (let j = 0; j <= 14; j++) {
      const s = j / 14, t = t0 + (t1 - t0) * s, [x, y] = at(t), [x2, y2] = at(Math.min(1, t + 0.01)), [x0, y0] = at(Math.max(0, t - 0.01));
      const l = Math.hypot(x2 - x0, y2 - y0) || 1;
      // 起笔重、收笔尖
      const half = wide * w * (1 - k) * Math.min(1, s * 7) * (1 - s) ** 0.8;
      left.push([x - ((y2 - y0) / l) * half, y + ((x2 - x0) / l) * half]);
      right.unshift([x + ((y2 - y0) / l) * half, y - ((x2 - x0) / l) * half]);
    }
    c.beginPath();
    [...left, ...right].forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fill();
  }
}

let body: THREE.CanvasTexture | null = null;
/** 皮肤上的线，也是所有人共用 */
export function lines(): THREE.CanvasTexture {
  if (body) return body;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 256, 256);
  c.globalCompositeOperation = 'lighter';
  const k = Math.floor(255 / LEVELS);
  for (const s of COLLAR) brush(c, `rgb(${k},${k},${k})`, s, (x, y) => [(0.5 + x / 0.24) * 256, (0.5 - y / 0.24) * 256], 7);
  body = new THREE.CanvasTexture(canvas);
  body.anisotropy = 8;
  body.flipY = false;
  return body;
}

/** 所有人共用一张 */
export function folds(): THREE.CanvasTexture {
  if (made) return made;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, SIZE, SIZE);
  c.globalCompositeOperation = 'lighter';
  const ink = { r: (k: number) => `rgb(${k},0,0)`, g: (k: number) => `rgb(0,${k},0)`, b: (k: number) => `rgb(0,0,${k})` };
  const draw = (channel: 'r' | 'g' | 'b', s: Stroke, put: (x: number, y: number) => [number, number], wide: number) => brush(c, ink[channel](Math.floor(255 / LEVELS)), s, put, wide);
  const torso = (off: number) => (x: number, y: number): [number, number] => [((x + 180) / 360 + off) * SIZE, (1.5 - y) / 0.65 * 0.5 * SIZE];
  for (const k of ['r', 'g', 'b'] as const) for (const s of TORSO[k]) for (const off of [-1, 0, 1]) draw(k, s, torso(off), 13);
  const pants = (base: number) => (x: number, y: number): [number, number] => [(base + (x + 0.22) / 0.44 * 0.5) * SIZE, (0.5 + (1 - y) / 0.4 * 0.3) * SIZE];
  for (const k of ['r', 'b'] as const) { for (const s of FRONT[k]) draw(k, s, pants(0), 15); for (const s of BACK[k]) draw(k, s, pants(0.5), 15); }
  const sleeve = (x: number, y: number): [number, number] => [((x + 180) / 360) * SIZE, (0.8 + y * 0.2) * SIZE];
  for (const k of ['r', 'b'] as const) for (const s of SLEEVE[k]) draw(k, s, sleeve, 17);
  made = new THREE.CanvasTexture(canvas);
  made.anisotropy = 8;
  made.wrapS = THREE.RepeatWrapping;
  made.flipY = false;
  return made;
}
