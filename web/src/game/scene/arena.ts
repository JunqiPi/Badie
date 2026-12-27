// 场馆：地胶和线、球网、广告牌、看台和观众、灯架、记分屏。全部现场生成，没有外部图片。
//
// 颜色按 Badie 的样子来：地胶绿、墨色描边、柠檬和马卡龙色的牌子；球要看得清，所以对面背后压暗、上面更暗

import * as THREE from 'three';
import { COURT, netHeight } from '../physics.ts';

export const PALETTE = {
  ink: '#17140f', cream: '#f5f0e6', lime: '#d4f33f', lavender: '#c8beff', peach: '#ffc98f', pink: '#ffb3cf', sky: '#a8d8ff', butter: '#ffe36e', mint: '#9fe8c3',
};

const SKINS = ['#f6d3b8', '#eab78f', '#d39a6a', '#b07646', '#8a5631', '#5f3a22'];
const HAIRS = ['#1b1512', '#2a1c14', '#4a2f1d', '#7a4b2a', '#b98a4e', '#8f8a85'];
const PLAIN = ['#f5f0e6', '#d8d2ea', '#8d84c4', '#5b5399', '#3d3a5e', '#2c2a40', '#6f7fae', '#b9a6c9'];

const FONT = '900 100px "Nunito Variable", Nunito, ui-rounded, system-ui, sans-serif';

function canvas(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const sized = (px: number) => FONT.replace('100px', `${px}px`);

let pools = 0;
/**
 * 灯只打在场上：离场地越远、越高，越沉进暗紫色里。真实的大馆就是这样，球和人自然最亮，
 * 观众退到后面去。直接乘在最后的颜色上，不多加一盏灯
 */
function pooled<T extends THREE.Material>(material: T, reach = 1): T {
  const before = material.onBeforeCompile;
  const id = `pool${pools++}`;
  material.onBeforeCompile = (s, r) => {
    before.call(material, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 placed = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        placed = instanceMatrix * placed;
      #endif
      vPlace = (modelMatrix * placed).xyz;`,
    );
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace(
      '#include <opaque_fragment>',
      `float away = length(max(abs(vPlace.xz) - vec2(4.3, 8.4), 0.)) * ${(0.15 / reach).toFixed(3)} + max(vPlace.y - 1.2, 0.) * ${(0.17 / reach).toFixed(3)};
      outgoingLight *= mix(vec3(.13, .11, .27), vec3(1.), exp(-away));
      #include <opaque_fragment>`,
    );
  };
  // three 按函数文本认着色器，包了一层以后文本都一样，得自己给个名字
  material.customProgramCacheKey = () => id;
  return material;
}

/** 地面：线条按真实尺寸在着色器里算，离多近都是清楚的，远了也不闪 */
function floor() {
  const word = canvas(512, 160, (x) => {
    x.fillStyle = '#fff';
    x.font = sized(150);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('badie', 256, 74);
  });
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 });
  material.onBeforeCompile = (s) => {
    s.uniforms.word = { value: word };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGround;
        uniform sampler2D word;
        float band(float c, float a, float b, float w) { return clamp((min(b, c + w * .5) - max(a, c - w * .5)) / w, 0., 1.); }
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float roundBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
        float gScuff;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 g = vGround.xz;
        vec2 a = abs(g);
        float wx = max(fwidth(g.x), 1e-4), wz = max(fwidth(g.y), 1e-4);
        vec3 court = vec3(.030, .335, .190);
        vec3 apron = vec3(.016, .195, .125);
        vec3 hall = vec3(.034, .028, .085);
        float e = roundBox(g, vec2(4.35, 8.3), .12);
        float we = max(fwidth(e), 1e-4);
        vec3 c = mix(apron, court, band(a.x, -1., 3.05, wx) * band(a.y, -1., 6.7, wz));
        // 外圈一道墨线、一道奶白边，像贴纸的边
        c = mix(vec3(.88, .84, .76), c, clamp(.5 - (e + .07) / we, 0., 1.));
        c = mix(vec3(.010, .008, .006), c, clamp(.5 - e / we, 0., 1.));
        vec3 far = mix(hall, hall * 1.5, step(.5, fract(floor(g.x / .9) * .5 + floor(g.y / .9) * .5)) * .55);
        c = mix(far, c, clamp(.5 - (e - .055) / we, 0., 1.));
        // 场地线：全部 4 厘米宽
        float inX = band(a.x, -1., 3.05, wx), inZ = band(a.y, -1., 6.7, wz);
        float line = max(band(a.x, 3.01, 3.05, wx), band(a.x, 2.55, 2.59, wx)) * inZ;
        line = max(line, band(a.x, -.02, .02, wx) * band(a.y, 1.98, 6.7, wz));
        line = max(line, max(max(band(a.y, 6.66, 6.7, wz), band(a.y, 5.90, 5.94, wz)), band(a.y, 1.98, 2.02, wz)) * inX);
        // 每边两处字，朝着自己这边的底线
        float side = sign(g.y);
        vec2 q = vec2(g.x * side, a.y);
        vec2 uv = vec2((abs(q.x) - 1.3) / 1.5 * sign(q.x) + .5, .5 - (q.y - 4.6) / .47);
        float mark = (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) ? texture2D(word, uv).a : 0.;
        float rub = noise(g * 3.1) * .6 + noise(g * 11.) * .4;
        gScuff = noise(vec2(g.x * 90. + noise(g * 4.) * 6., g.y * 5.)) * noise(g * 2.3);
        c *= .95 + .1 * rub;
        // 地胶一卷一卷铺的，接缝很淡
        float seam = band(abs(fract(g.x / 1.45 + .5) - .5) * 1.45, -1., .004, wx);
        c *= 1. - .1 * seam * clamp(.012 / wx, 0., 1.);
        // 灯最亮的地方在中场，四角自然暗下去
        c *= 1.1 - .26 * smoothstep(1.5, 9.5, length(g * vec2(1.5, 1.)));
        // 挡板、网柱脚、裁判椅压在地上的暗影
        float wall = min(abs(a.x - 6.1), abs(a.y - 9.7));
        c *= 1. - .55 * exp(-wall * wall * 7.) * step(a.x, 6.6) * step(a.y, 10.2);
        c *= 1. - .5 * exp(-dot(max(abs(vec2(a.x - 3.34, g.y)) - vec2(.31, .17), 0.), vec2(9.)));
        c = mix(c, vec3(.92), max(line * (.95 - .1 * rub), mark * .88));
        diffuseColor.rgb = c;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // 地胶上的灯影：顺着反射方向找到屋顶那两排灯，边缘被地胶的纹理揉开
        vec3 toEye = normalize(cameraPosition - vGround);
        vec3 bounce = vec3(-toEye.x, toEye.y, -toEye.z);
        vec2 up = vGround.xz + bounce.xz * (12.2 / max(bounce.y, .02));
        float grain = .75 + .5 * noise(vGround.xz * 26.) + .8 * gScuff;
        float spread = .85 + .6 * grain;
        float dx = abs(up.x) - 6.6;
        float glow = exp(-dx * dx / (spread * spread)) * smoothstep(13.6, 11.4, abs(up.y));
        float dz = (fract(up.y / 1.75) - .5) * 1.75;
        glow *= .55 + .45 * exp(-dz * dz / .4);
        float graze = .045 + .955 * pow(1. - toEye.y, 5.);
        totalEmissiveRadiance += vec3(1., .96, .86) * glow * graze * 1.15 * (1. - .35 * rub);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(.36 + .16 * noise(vGround.xz * 6.) + .2 * gScuff + smoothstep(8., 11., length(vGround.xz)) * .3, .05, 1.);');
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(46, 52), pooled(material, 0.6));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

/** 球网：真实网高（中间 1.524、两边 1.55），会被球撞得鼓一下 */
export class Net {
  group = new THREE.Group();
  private hit = { value: new THREE.Vector4(0, 0, 0, 0) };
  private strength = 0;
  private speed = 0;

  constructor() {
    const { group } = this;
    const mesh = canvas(128, 128, (x) => {
      x.clearRect(0, 0, 128, 128);
      x.strokeStyle = 'rgba(28,22,18,1)';
      x.lineWidth = 11;
      x.strokeRect(0, 0, 128, 128);
    });
    mesh.wrapS = mesh.wrapT = THREE.RepeatWrapping;
    mesh.repeat.set(6.1 / 0.02 / 2, 0.76 / 0.02 / 2);
    const bulge = (m: THREE.Material) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.hit = this.hit;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nuniform vec4 hit;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += hit.z * exp(-dot(position.xy - hit.xy, position.xy - hit.xy) * 7.) * smoothstep(3.05, 2.5, abs(position.x));');
      };
      return m;
    };
    const shape = (top: number, bottom: number) => {
      const g = new THREE.PlaneGeometry(6.1, 1, 60, 8);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const u = p.getY(i) + 0.5;
        const h = netHeight(x);
        p.setY(i, h - bottom + (bottom - top) * u);
      }
      g.computeVertexNormals();
      return g;
    };
    const net = new THREE.Mesh(shape(0.03, 0.76), bulge(new THREE.MeshStandardMaterial({ map: mesh, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false })));
    net.renderOrder = 1;
    group.add(net);
    const white = bulge(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.3 }));
    for (const z of [-0.004, 0.004]) {
      const band = new THREE.Mesh(shape(0, 0.075), white);
      band.position.z = z;
      band.castShadow = z > 0;
      group.add(band);
    }
    const post = new THREE.MeshStandardMaterial({ color: PALETTE.lime, roughness: 0.35 });
    const base = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.5 });
    for (const s of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 1.56, 16), post);
      pole.position.set(s * 3.075, 0.78, 0);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.035, 16), base);
      cap.position.set(s * 3.075, 1.565, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.075, 0.34), base);
      foot.position.set(s * 3.34, 0.0375, 0);
      const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 20), post);
      weight.position.set(s * 3.48, 0.11, 0);
      for (const m of [pole, cap, foot, weight]) {
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
    }
  }

  /** 球碰到网：往球飞的方向鼓起来，再晃回来 */
  strike(x: number, y: number, push: number) {
    this.hit.value.set(x, y, 0, 0);
    this.speed = push;
  }

  update(dt: number) {
    this.speed += (-this.strength * 420 - this.speed * 9) * dt;
    this.strength += this.speed * dt;
    this.hit.value.z = this.strength;
  }
}

/** 每一面挡板同样大的字，连成一条；裁判坐的地方不放字。两头是墨色底：白球和人从那前面过，要看得清 */
function boards(accent: string) {
  const group = new THREE.Group();
  const ink = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.7 });
  const H = 0.86;
  const strip = (length: number, fill: string, type: string, words: [string, number][], x: number, z: number, ry: number) => {
    const px = Math.min(230, 4096 / length);
    const map = canvas(Math.round(length * px), Math.round(H * px), (c) => {
      const W = c.canvas.width;
      const h = c.canvas.height;
      c.fillStyle = fill;
      c.fillRect(0, 0, W, h);
      c.fillStyle = type;
      c.font = sized(h * 0.58);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const [text, u] of words) c.fillText(text, (u / length + 0.5) * W, h * 0.485);
      // 一块一块拼的缝
      c.fillStyle = fill === PALETTE.ink ? PALETTE.cream : PALETTE.ink;
      c.globalAlpha = 0.16;
      for (let i = 1; i < Math.round(length / 2.35); i++) c.fillRect((i / Math.round(length / 2.35)) * W - 1.5, 0, 3, h);
      c.globalAlpha = 1;
      c.fillStyle = fill === PALETTE.ink ? type : PALETTE.ink;
      c.fillRect(0, 0, W, h * 0.055);
      c.fillRect(0, h * 0.945, W, h * 0.055);
    });
    const front = pooled(new THREE.MeshStandardMaterial({ map, roughness: 0.55, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.34 }), 2);
    const m = new THREE.Mesh(new THREE.BoxGeometry(length, H, 0.08), [ink, ink, ink, ink, front, ink]);
    m.position.set(x, H / 2, z);
    m.rotation.order = 'YXZ';
    m.rotation.set(-0.09, ry, 0);
    m.castShadow = true;
    group.add(m);
  };
  // 边裁坐在 ±2.57，字让开他们
  strip(12.1, PALETTE.ink, accent, [['badie', 0], ['badie.rsvp', -4.3], ['badie.rsvp', 4.2]], 0, -9.7, 0);
  strip(12.1, PALETTE.ink, PALETTE.lime, [['badie', 0], ['badie.rsvp', -4.3], ['badie.rsvp', 4.2]], 0, 9.7, Math.PI);
  strip(19.3, PALETTE.lavender, PALETTE.ink, [['find your court', -4.6], ['badie.rsvp', 0], ['find your court', 4.6]], -6.1, 0, Math.PI / 2);
  strip(19.3, PALETTE.sky, PALETTE.ink, [['put your name down', -4.4], ['badie.rsvp', 0], ['put your name down', 4.4]], 6.1, 0, -Math.PI / 2);
  return group;
}

/** 看台：四面台阶、座椅、观众。观众是一个网格画很多遍，颜色每人不同，起伏在着色器里做 */
export class Stands {
  group = new THREE.Group();
  private uniforms = { time: { value: 0 }, excite: { value: 0 } };
  private fans: THREE.InstancedMesh;
  private all: number;
  private want = 0;

  constructor(fan: THREE.BufferGeometry, detail: number, accent: string) {
    const rows = 9;
    const step = { up: 0.42, back: 0.82 };
    const concrete = pooled(new THREE.MeshStandardMaterial({ color: '#3a3266', roughness: 0.95 }));
    // 每排台阶一道浅边，看台的形状一眼就清楚
    const nose = pooled(new THREE.MeshStandardMaterial({ color: '#a99fe0', roughness: 0.8 }));
    const rail = pooled(new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.6 }), 2);
    const seatG = new THREE.BoxGeometry(0.46, 0.07, 0.42);
    const backG = new THREE.BoxGeometry(0.46, 0.42, 0.06);
    const spots: { x: number; y: number; z: number; ry: number }[] = [];
    // front = 第一排离中心多远；half = 半边长
    const side = (front: number, half: number, ry: number, from = 0) => {
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      for (let r = 0; r < rows; r++) {
        const y = 1.15 + r * step.up;
        const far = front + r * step.back;
        const wide = half + r * step.back * 0.9;
        const box = new THREE.Mesh(new THREE.BoxGeometry(wide * 2, y, step.back), concrete);
        box.position.set(s * (far + step.back / 2), y / 2, c * (far + step.back / 2));
        box.rotation.y = ry;
        box.receiveShadow = false;
        this.group.add(box);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(wide * 2, r ? 0.035 : 0.09, 0.05), r ? nose : rail);
        edge.position.set(s * far, y - 0.01, c * far);
        edge.rotation.y = ry;
        this.group.add(edge);
        const n = Math.floor((wide * 2 - 0.4) / 0.6);
        for (let i = 0; i < n; i++) {
          const u = (i - (n - 1) / 2) * 0.6;
          // 过道
          if (Math.abs(((u + 40) % 6) - 3) < 0.36) continue;
          if (r < from) continue;
          spots.push({ x: c * u + s * (far + 0.4), y, z: -s * u + c * (far + 0.4), ry: ry + Math.PI });
        }
      }
    };
    side(11.6, 7.4, Math.PI);
    side(11.6, 7.4, 0);
    side(8.1, 10.2, Math.PI / 2);
    side(8.1, 10.2, -Math.PI / 2);
    const seatM = pooled(new THREE.MeshStandardMaterial({ roughness: 0.7 }));
    const seats = new THREE.InstancedMesh(seatG, seatM, spots.length);
    const backs = new THREE.InstancedMesh(backG, seatM, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();
    const rand = mulberry(11);
    const Y = new THREE.Vector3(0, 1, 0);
    spots.forEach((p, i) => {
      q.setFromAxisAngle(Y, p.ry);
      const fx = Math.sin(p.ry);
      const fz = Math.cos(p.ry);
      seats.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y + 0.4, p.z), q, one));
      backs.setMatrixAt(i, m.compose(new THREE.Vector3(p.x - fx * 0.22, p.y + 0.66, p.z - fz * 0.22), q, one));
      // 座椅两种蓝紫，远看是一片，不抢球
      color.set((Math.floor(i / 7) + Math.floor(p.y * 2)) % 5 === 0 ? '#6d62c9' : '#4b4391');
      seats.setColorAt(i, color);
      backs.setColorAt(i, color);
    });
    this.group.add(seats, backs);

    // 观众：随机挑座位坐，按等级决定坐多满
    const order = spots.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    this.all = Math.floor(order.length * detail);
    const g = fan.clone();
    g.deleteAttribute('skinIndex');
    g.deleteAttribute('skinWeight');
    const skin = new Float32Array(this.all * 3);
    const hair = new Float32Array(this.all * 3);
    const phase = new Float32Array(this.all);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aSkin; attribute vec3 aHair; attribute float aPhase; attribute vec3 kind; uniform float time; uniform float excite; varying vec3 vWear;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float k = kind.x * 3.;
          vWear = k < .5 ? vec3(.055, .05, .10) : k < 1.5 ? instanceColor : k < 2.5 ? aSkin : aHair;
          vWear *= .8;
          float beat = sin(time * (5. + 3. * aPhase) + aPhase * 40.);
          transformed.y += excite * max(0., beat) * .16 * step(.35, aPhase) + .006 * sin(time * 1.4 + aPhase * 30.);
          // 兴奋时手举起来
          float hand = smoothstep(.2, .34, position.z) * step(1.5, k) * step(k, 2.5) * step(position.y, .45);
          transformed.y += hand * excite * (.45 + .2 * beat) * step(.5, aPhase);
          transformed.x += position.y * .04 * sin(time * .7 + aPhase * 20.);`,
        )
        .replace('#include <color_vertex>', '');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWear;').replace('#include <color_fragment>', 'diffuseColor.rgb = vWear;');
    };
    this.fans = new THREE.InstancedMesh(g, pooled(material), this.all);
    for (let i = 0; i < this.all; i++) {
      const p = spots[order[i]];
      q.setFromAxisAngle(Y, p.ry + (rand() - 0.5) * 0.5);
      const scale = 0.94 + rand() * 0.14;
      this.fans.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y + 0.43, p.z), q, new THREE.Vector3(scale, scale, scale)));
      // 自己这头的球迷多半穿柠檬绿，对面那头穿对手城市的颜色；其余的人穿平常衣服
      const ours = p.z / 9 + (rand() - 0.5) * 0.9;
      const fan = rand() < 0.3 && Math.abs(ours) > 0.25;
      this.fans.setColorAt(i, color.set(fan ? (ours > 0 ? PALETTE.lime : accent) : PLAIN[Math.floor(rand() * PLAIN.length)]));
      color.set(SKINS[Math.floor(rand() * SKINS.length)]).toArray(skin, i * 3);
      color.set(HAIRS[Math.floor(rand() * HAIRS.length)]).toArray(hair, i * 3);
      phase[i] = rand();
    }
    g.setAttribute('kind', g.getAttribute('color'));
    g.deleteAttribute('color');
    g.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
    g.setAttribute('aHair', new THREE.InstancedBufferAttribute(hair, 3));
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    this.fans.frustumCulled = false;
    this.group.add(this.fans);
  }

  /** 坐多满，0–1 */
  fill(share: number) {
    this.fans.count = Math.round(this.all * share);
  }

  cheer(amount: number) {
    this.want = Math.max(this.want, amount);
  }

  update(dt: number) {
    this.uniforms.time.value += dt;
    this.want *= Math.exp(-dt * 0.9);
    const e = this.uniforms.excite;
    e.value += (this.want - e.value) * (1 - Math.exp(-dt * 6));
  }
}

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 屋顶：桁架和两排方灯。灯在场地两边，不在头顶正上方，抬头找球不晃眼 */
function roof() {
  const group = new THREE.Group();
  const lid = new THREE.Mesh(new THREE.PlaneGeometry(46, 52), new THREE.MeshBasicMaterial({ color: '#0d0a18' }));
  lid.rotation.x = Math.PI / 2;
  lid.position.y = 14.5;
  group.add(lid);
  const steel = new THREE.MeshBasicMaterial({ color: '#241d3d' });
  const bars: [number, number, number, number, number, number, number][] = [];
  for (let i = -4; i <= 4; i++) {
    const z = i * 4.6;
    for (const y of [12.6, 13.7]) bars.push([0, y, z, 40, 0.1, 0.1, 0]);
    for (let k = -13; k < 13; k++) bars.push([k * 1.5 + 0.75, 13.15, z, 1.86, 0.055, 0.055, k % 2 ? 0.64 : -0.64]);
  }
  for (const x of [-12, -6.6, 6.6, 12]) bars.push([x, 12.5, 0, 0.09, 0.09, 42, 0]);
  const beams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, bars.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  bars.forEach(([x, y, z, sx, sy, sz, r], i) => beams.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(new THREE.Euler(0, 0, r)), new THREE.Vector3(sx, sy, sz))));
  group.add(beams);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.05, 2.8), toneMapped: true });
  const frame = new THREE.MeshBasicMaterial({ color: '#0a0812' });
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.04, 0.95), lamp, 28);
  const frames = new THREE.InstancedMesh(new THREE.BoxGeometry(1.12, 0.12, 1.12), frame, 28);
  let n = 0;
  for (const x of [-6.6, 6.6]) {
    for (let i = 0; i < 14; i++) {
      const z = (i - 6.5) * 1.75;
      const tilt = x < 0 ? -0.16 : 0.16;
      q.setFromEuler(new THREE.Euler(0, 0, tilt));
      lamps.setMatrixAt(n, m.compose(new THREE.Vector3(x, 12.22, z), q, new THREE.Vector3(1, 1, 1)));
      frames.setMatrixAt(n++, m.compose(new THREE.Vector3(x, 12.3, z), q, new THREE.Vector3(1, 1, 1)));
    }
  }
  group.add(frames, lamps);
  return group;
}

/** 灯光穿过馆里的薄尘：两排灯各垂下一道很淡的光幕 */
function haze() {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; varying vec3 vView; varying vec3 vN; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vView = -p.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vView; varying vec3 vN;
      void main() {
        float ends = smoothstep(0., .22, vUv.x) * smoothstep(1., .78, vUv.x);
        float lamps = .72 + .28 * cos((vUv.x * 14. - .5) * 6.2832);
        float down = pow(vUv.y, 1.9);
        float facing = abs(dot(normalize(vN), normalize(vView)));
        gl_FragColor = vec4(vec3(1., .95, .84) * ends * mix(1., lamps, vUv.y) * down * facing * .13, 1.);
        #include <colorspace_fragment>
      }`,
  });
  for (const s of [-1, 1]) {
    for (const lean of [0, 0.16]) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(25, 10.6), material);
      sheet.rotation.order = 'YXZ';
      sheet.rotation.set(s * lean, Math.PI / 2, 0);
      sheet.position.set(s * (6.6 - lean * 5.3), 6.95, 0);
      sheet.renderOrder = 3;
      group.add(sheet);
    }
  }
  return group;
}

/** 四周的墙和对面墙上的大屏：城市名和比分 */
export class Screen {
  mesh: THREE.Mesh;
  private x: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private last = '';

  constructor() {
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 360;
    this.x = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 2.7), new THREE.MeshBasicMaterial({ map: this.texture }));
    this.mesh.position.set(0, 7.5, -19.4);
  }

  /** a 为空：正在玩，比分在界面上已经有了，这里只写谁对谁 */
  show(title: string, left: string, right: string, a: number | null, b: number, accent: string, serving: number) {
    const id = [title, left, right, a, a === null ? 0 : b, accent, serving].join('|');
    if (id === this.last) return;
    this.last = id;
    const { x } = this;
    x.fillStyle = '#17140f';
    x.fillRect(0, 0, 1280, 360);
    x.fillStyle = accent;
    x.fillRect(0, 0, 1280, 92);
    x.fillStyle = '#17140f';
    x.textBaseline = 'middle';
    x.textAlign = 'center';
    x.font = sized(62);
    x.fillText(title, 640, 49);
    x.font = sized(84);
    x.fillStyle = '#f5f0e6';
    if (a === null) {
      x.font = sized(118);
      x.fillText(`${left} – ${right}`, 640, 232, 1160);
      this.texture.needsUpdate = true;
      return;
    }
    x.textAlign = 'left';
    x.fillText(left, 70, 226, 340);
    x.textAlign = 'right';
    x.fillText(right, 1210, 226, 340);
    x.textAlign = 'center';
    x.font = sized(190);
    x.fillStyle = '#d4f33f';
    x.fillText(String(a), 520, 234);
    x.fillStyle = '#f5f0e6';
    x.fillText(String(b), 760, 234);
    x.fillRect(618, 226, 44, 14);
    if (serving) {
      x.fillStyle = '#ffe36e';
      x.beginPath();
      x.arc(serving === 1 ? 420 : 860, 234, 15, 0, 7);
      x.fill();
    }
    this.texture.needsUpdate = true;
  }
}

function walls() {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: '#171230', side: THREE.BackSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(46, 15, 52), m);
  box.position.y = 7.4;
  g.add(box);
  return g;
}

/** 裁判台 */
function chair() {
  const g = new THREE.Group();
  const ink = new THREE.MeshStandardMaterial({ color: '#2f2a6b', roughness: 0.5 });
  const pad = new THREE.MeshStandardMaterial({ color: PALETTE.butter, roughness: 0.7 });
  const bar = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r = 0.022) => {
    const a = new THREE.Vector3(x1, y1, z1);
    const b = new THREE.Vector3(x2, y2, z2);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), ink);
    c.position.copy(a).add(b).multiplyScalar(0.5);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    c.castShadow = true;
    g.add(c);
  };
  for (const z of [-0.3, 0.3]) {
    bar(-0.42, 0, z * 1.35, -0.2, 1.5, z);
    bar(0.42, 0, z * 1.35, 0.2, 1.5, z);
  }
  for (let i = 1; i < 5; i++) bar(-0.42 + i * 0.044, i * 0.3, -0.36, -0.42 + i * 0.044, i * 0.3, 0.36, 0.016);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.6), pad);
  seat.position.y = 1.53;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.55, 0.6), pad);
  back.position.set(-0.24, 1.84, 0);
  g.add(seat, back);
  return g;
}

/** 主裁坐在高椅上，六个边裁坐在线的延长线上，都穿橙色 */
function judges(fan: THREE.BufferGeometry) {
  const group = new THREE.Group();
  const g = fan.clone();
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  const kind = g.getAttribute('color');
  const tint = new Float32Array(kind.count * 3);
  const wear = ['#1d1a33', '#ff9a52', '#d39a6a', '#1f1713'].map((c) => new THREE.Color(c));
  for (let i = 0; i < kind.count; i++) wear[Math.round(kind.getX(i) * 3)].toArray(tint, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const body = pooled(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 2.4);
  const seat = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.6 });
  const put = (x: number, y: number, z: number, ry: number, chair = true) => {
    const m = new THREE.Mesh(g, body);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = true;
    group.add(m);
    if (!chair) return;
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.42), seat);
    s.position.set(x, y - 0.06, z);
    s.rotation.y = ry;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.04), seat);
    b.position.set(x - Math.sin(ry) * 0.22, y + 0.26, z - Math.cos(ry) * 0.22);
    b.rotation.y = ry;
    group.add(s, b);
    for (const [dx, dz] of [[-0.2, -0.17], [0.2, -0.17], [-0.2, 0.17], [0.2, 0.17]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, y - 0.06, 6), seat);
      leg.position.set(x + dx * Math.cos(ry) + dz * Math.sin(ry), (y - 0.06) / 2, z - dx * Math.sin(ry) + dz * Math.cos(ry));
      group.add(leg);
    }
  };
  put(-4.18, 1.6, 0, Math.PI / 2, false);
  for (const s of [1, -1]) {
    put(-2.57 * s, 0.47, -8.85 * s, s === 1 ? 0 : Math.PI);
    put(2.57 * s, 0.47, -8.85 * s, s === 1 ? 0 : Math.PI);
    put(4.95, 0.47, -6.68 * s, -Math.PI / 2);
  }
  return group;
}

export interface Arena {
  group: THREE.Group;
  net: Net;
  stands: Stands;
  screen: Screen;
  environment: THREE.Texture;
  dispose(): void;
}

/** detail：0–1，手机上观众少一点 */
export function buildArena(renderer: THREE.WebGLRenderer, fan: THREE.BufferGeometry, accent: string, detail: number): Arena {
  const group = new THREE.Group();
  const net = new Net();
  const stands = new Stands(fan, detail, accent);
  const screen = new Screen();
  const umpire = chair();
  umpire.position.set(-4.15, 0, 0);
  const officials = judges(fan);
  const lamps = roof();
  group.add(officials, floor(), net.group, boards(accent), stands.group, lamps, haze(), walls(), screen.mesh, umpire);

  // 反光用的环境：同样的灯、暗场馆，拍成一张全景
  const pmrem = new THREE.PMREMGenerator(renderer);
  const sky = new THREE.Scene();
  const mirror = roof();
  mirror.position.y = -5;
  sky.add(mirror, walls());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(46, 52), new THREE.MeshBasicMaterial({ color: '#1c5c42' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.6;
  sky.add(ground);
  const environment = pmrem.fromScene(sky, 0.02, 0.1, 100).texture;
  pmrem.dispose();
  void COURT;
  return {
    group, net, stands, screen, environment,
    dispose() {
      environment.dispose();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        for (const m of [mesh.material ?? []].flat()) {
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        }
      });
    },
  };
}
