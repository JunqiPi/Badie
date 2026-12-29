// 霓虹场馆：深青场地、紫地面、品红和青色的灯带、窗外的夜景。只在新画风（style.ts 的 POP）里用
import * as THREE from 'three';

export const NEON = { ours: '#b0409c', theirs: '#3f74c4', pink: '#ff4fd8', cyan: '#3df2ff', deep: '#2a0f55', wall: '#1b0d3f', panel: '#35125f', lime: '#c8f21c' };

/** 观众退成一片紫色的影子，衣服只剩几种暗调子 */
export const DUSK = {
  skins: ['#a868b0', '#9058a4', '#bc78b8', '#7c4a98'],
  hairs: ['#1c0b38', '#241046', '#2d1452'],
  plain: ['#8a6ad8', '#7354c8', '#b08cf0', '#d054b8', '#6248b8', '#a04cc0', '#7c82e8'],
};

/** 地面的颜色，给 arena.ts 的地面着色器用（线性值） */
export const GROUND = {
  court: 'mix(vec3(.0035, .225, .330), vec3(.020, .085, .300), smoothstep(3.2, 7.4, length(g * vec2(1.35, .92))) * .75)', apron: 'vec3(.036, .017, .178)', hall: 'vec3(.036, .017, .178)',
};

/** 灯带在地上的倒影：把视线照镜子一样弹出去，看打到四面挡板的哪个高度 */
export const REFLECT = `
  vec3 pinkGlow = vec3(1., .10, .62), cyanGlow = vec3(.06, .80, 1.);
  vec3 seen = normalize(cameraPosition - vGround);
  vec3 off = vec3(-seen.x, seen.y, -seen.z);
  float rough = .75 + .5 * noise(vGround.xz * vec2(9., 2.5)) + .4 * gScuff;
  vec3 shine = vec3(0.);
  {
    float run = (off.z < 0. ? -9.7 - vGround.z : 9.7 - vGround.z) / (abs(off.z) < .001 ? .001 : off.z);
    vec3 at = vGround + off * run;
    float strip = exp(-pow((at.y - .86) / (.16 + .055 * run) / rough, 2.)) / (1. + run * .22);
    float ends = smoothstep(4.6, 5.6, abs(at.x));
    shine += mix(pinkGlow, cyanGlow, ends) * strip * smoothstep(8.2, 5.8, abs(at.x)) * step(0., run);
    run = (off.x < 0. ? -6.1 - vGround.x : 6.1 - vGround.x) / (abs(off.x) < .001 ? .001 : off.x);
    at = vGround + off * run;
    strip = exp(-pow((at.y - .86) / (.16 + .07 * run) / rough, 2.)) / (1. + run * .5);
    shine += mix(pinkGlow, cyanGlow, smoothstep(-.4, .4, sin(at.z * .62 + 1.))) * strip * smoothstep(10.4, 8.6, abs(at.z)) * step(0., run);
  }
  float onHall = 1. - band(a.x, -1., 3.05, wx) * band(a.y, -1., 6.7, wz);
  float edge = .10 + .9 * pow(1. - seen.y, 3.);
  totalEmissiveRadiance += shine * edge * mix(.22, 1.6, onHall);
  // 场边两团灯光落在地上：品红在左右，青在底线外
  float pool = exp(-pow((a.x - 4.5) / .85, 2.) - pow((abs(a.y - 4.9) - 1.7) / 1.9, 2.));
  float far2 = exp(-pow((a.y - 8.2) / .8, 2.) - pow((a.x - 2.5) / 1.2, 2.));
  totalEmissiveRadiance += (pinkGlow * pool * .16 + mix(vec3(.22, .10, 1.), pinkGlow, .7) * far2 * .16) * rough;`;

const glowMap = () => {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 64);
  for (let i = 0; i <= 16; i++) {
    const d = Math.abs(i / 8 - 1);
    const v = Math.round(255 * Math.pow(1 - d, 2.6));
    g.addColorStop(i / 16, `rgb(${v},${v},${v})`);
  }
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
};

/** 一批灯带：中间一条亮芯，外面一圈光晕。全部合起来只画四次 */
export class Tubes {
  group = new THREE.Group();
  private list: { m: THREE.Matrix4; long: number; thick: number; color: 'pink' | 'cyan'; halo: number }[] = [];

  /** 从中心 (x,y,z) 横着放一根；ry 转向，rz 立起来 */
  add(x: number, y: number, z: number, long: number, color: 'pink' | 'cyan', { ry = 0, rz = 0, thick = 0.045, halo = 0.62 } = {}) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz, 'YXZ'));
    this.list.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)), long, thick, color, halo });
    return this;
  }

  done() {
    const map = glowMap();
    for (const color of ['pink', 'cyan'] as const) {
      const set = this.list.filter((t) => t.color === color);
      if (!set.length) continue;
      const base = new THREE.Color(NEON[color]);
      const core = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: base.clone().lerp(new THREE.Color('#ffffff'), 0.42), toneMapped: false }), set.length);
      const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(0.62), map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }), set.length);
      const s = new THREE.Matrix4();
      set.forEach((t, i) => {
        core.setMatrixAt(i, s.makeScale(t.long, t.thick, t.thick).premultiply(t.m));
        halo.setMatrixAt(i, s.makeScale(t.long * 1.01, t.halo, 1).setPosition(0, 0, 0.05).premultiply(t.m));
      });
      halo.renderOrder = 2;
      core.frustumCulled = halo.frustumCulled = false;
      this.group.add(core, halo);
    }
    return this.group;
  }
}

const seeded = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 窗外的夜景：三层楼，越远越蓝越淡；窗户亮着品红、青和暖黄 */
function skyline(w: number, h: number, seed: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  const rand = seeded(seed);
  const sky = x.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#150a3c');
  sky.addColorStop(0.55, '#2c1468');
  sky.addColorStop(1, '#6a1f8c');
  x.fillStyle = sky;
  x.fillRect(0, 0, w, h);
  const layers: [string, number, number, number, string[]][] = [
    ['#2b1a6e', 0.62, 0.22, 0.25, ['#5a4fc0', '#7a55c8']],
    ['#1f1257', 0.5, 0.3, 0.4, ['#3fc7e8', '#d94fc0', '#7d6be0']],
    ['#130a3d', 0.3, 0.42, 0.55, ['#ff5fd0', '#46e6ff', '#ffc27a', '#ff5fd0']],
  ];
  for (const [fill, low, more, lit, lamps] of layers) {
    let at = -20;
    while (at < w) {
      const bw = 60 + rand() * 130;
      const bh = h * (low + rand() * more);
      const top = h - bh;
      x.fillStyle = fill;
      x.fillRect(at, top, bw, bh);
      if (rand() < 0.3) x.fillRect(at + bw * 0.45, top - 22 - rand() * 40, 5, 64);
      const lamp = lamps[Math.floor(rand() * lamps.length)];
      const [gx, gy] = [14 + Math.floor(rand() * 8), 17 + Math.floor(rand() * 8)];
      const style = rand();
      for (let yy = top + 10; yy < h; yy += gy)
        for (let xx = at + 6; xx < at + bw - 7; xx += gx) {
          if (rand() > lit * (style < 0.3 ? 1.1 : 0.5)) continue;
          x.fillStyle = rand() < 0.8 ? lamp : lamps[Math.floor(rand() * lamps.length)];
          x.globalAlpha = 0.25 + rand() * 0.5;
          x.fillRect(xx, yy, gx * 0.55, gy * 0.42);
        }
      x.globalAlpha = 1;
      if (style > 0.86) {
        x.fillStyle = lamp;
        x.fillRect(at, top, bw, 5);
      }
      at += bw + (rand() < 0.35 ? rand() * 26 : 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 看台后面的一圈落地窗：窗格、斜撑的钢梁、梁上的灯 */
export function windows(far: { x: number; z: number }, from: number) {
  const group = new THREE.Group();
  const H = 6.4;
  const frame = new THREE.MeshBasicMaterial({ color: '#160a35' });
  const steel = new THREE.MeshBasicMaterial({ color: '#3a1a78' });
  const tubes = new Tubes();
  const bars: THREE.Matrix4[] = [];
  const beams: THREE.Matrix4[] = [];
  const put = (list: THREE.Matrix4[], wall: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number, r = 0) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, r)), new THREE.Vector3(sx, sy, sz)).premultiply(wall));
  const view = [skyline(2048, 420, 5), skyline(2048, 420, 23)];
  ([[0, -far.z, 0, far.x * 2], [0, far.z, Math.PI, far.x * 2], [-far.x, 0, Math.PI / 2, far.z * 2], [far.x, 0, -Math.PI / 2, far.z * 2]] as const).forEach(([x, z, ry, long], i) => {
    const wall = new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(long, H), new THREE.MeshBasicMaterial({ map: view[i % 2], fog: false, color: '#b9b0d8' }));
    pane.applyMatrix4(wall.clone().multiply(new THREE.Matrix4().makeTranslation(0, from + H / 2, 0)));
    group.add(pane);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(long, from), frame);
    under.applyMatrix4(wall.clone().multiply(new THREE.Matrix4().makeTranslation(0, from / 2, 0.02)));
    group.add(under);
    for (let k = 0, n = Math.round(long / 2.1); k <= n; k++) put(bars, wall, (k / n - 0.5) * long, from + H / 2, 0.06, 0.13, H, 0.1);
    for (const y of [0, 1.9, 3.8, H]) put(bars, wall, 0, from + y, 0.06, long, 0.13, 0.1);
    for (const s of [-1, 1]) {
      put(beams, wall, s * long * 0.2, from + 2.6, 0.5, 0.42, 7.4, 0.3, s * -0.42);
      put(beams, wall, s * long * 0.2 + s * 2.1, from + 2.6, 0.5, 0.42, 7.4, 0.3, s * 0.16);
      const lamp = new THREE.Vector3(s * long * 0.2, from + 2.2, 0.7).applyMatrix4(wall);
      tubes.add(lamp.x, lamp.y, lamp.z, 6, 'pink', { ry, rz: Math.PI / 2 + s * -0.42, thick: 0.06, halo: 0.9 });
    }
  });
  for (const [list, material] of [[bars, frame], [beams, steel]] as const) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  group.add(tubes.done());
  return group;
}

/** 场边挡板上的灯带、看台过道的台阶灯 */
export function strips(rows: number) {
  const t = new Tubes();
  for (const s of [-1, 1]) {
    const ry = s < 0 ? 0 : Math.PI;
    t.add(0, 0.9, s * 9.66, 9.6, 'pink', { ry });
    for (const e of [-1, 1]) t.add(e * 5.45, 0.9, s * 9.66, 1.2, 'cyan', { ry });
    for (let k = 0; k < 4; k++) t.add(s * 6.06, 0.9, (k - 1.5) * 4.85, 4.7, k % 2 ? 'cyan' : 'pink', { ry: (-s * Math.PI) / 2 });
    for (let r = 0; r < rows; r++)
      for (const a of [-3, 3]) t.add(a, 1.17 + r * 0.42, s * (11.58 + r * 0.82), 0.86, 'pink', { ry, thick: 0.03, halo: 0.26 });
  }
  return t.done();
}
