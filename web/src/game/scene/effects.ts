// 球的拖尾、地上的影子、击球的小爆花、时机圈。风格和界面一致：墨色描边、柠檬绿、不发光

import * as THREE from 'three';
import type { Vec } from '../physics.ts';

function sprite(size: number, draw: (x: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 拖尾：一条朝着镜头的带子，头宽尾窄 */
export class Trail {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private points: { p: THREE.Vector3; t: number }[] = [];
  private position: Float32Array;
  private fade: Float32Array;
  private readonly max = 48;
  color = new THREE.Color('#ffffff');
  /** 秒：越快的球留得越短，不然满屏都是线 */
  life = 0.26;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.position = new Float32Array(this.max * 6);
    this.fade = new Float32Array(this.max * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('fade', new THREE.BufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < this.max - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { color: { value: this.color }, strength: { value: 0.6 } },
        vertexShader: 'attribute float fade; varying float f; void main() { f = fade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
        fragmentShader: 'uniform vec3 color; uniform float strength; varying float f; void main() { gl_FragColor = vec4(color, f * f * strength);\n#include <colorspace_fragment>\n}',
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  clear() {
    this.points = [];
  }

  update(p: Vec, now: number, eye: THREE.Vector3, moving: boolean, width: number) {
    if (moving) this.points.push({ p: new THREE.Vector3(p.x, p.y, p.z), t: now });
    this.points = this.points.filter((q) => now - q.t < this.life).slice(-this.max);
    const list = this.points;
    const side = new THREE.Vector3();
    const n = list.length;
    for (let i = 0; i < this.max; i++) {
      const q = list[Math.min(i, n - 1)];
      if (!q) {
        this.fade[i * 2] = this.fade[i * 2 + 1] = 0;
        continue;
      }
      const a = list[Math.max(0, Math.min(i, n - 1) - 1)].p;
      const b = list[Math.min(n - 1, i + 1)].p;
      side.subVectors(b, a).cross(eye.clone().sub(q.p));
      if (side.lengthSq() < 1e-10) side.set(0, 1, 0);
      const age = 1 - (now - q.t) / this.life;
      side.normalize().multiplyScalar(width * (0.12 + 0.88 * age));
      this.position.set([q.p.x + side.x, q.p.y + side.y, q.p.z + side.z, q.p.x - side.x, q.p.y - side.y, q.p.z - side.z], i * 6);
      this.fade[i * 2] = this.fade[i * 2 + 1] = i < n ? age : 0;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.fade.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  }
}

/** 球正下方的影子：判断球有多高、落在哪，全靠它 */
export class Spot {
  mesh: THREE.Mesh;
  private material: THREE.MeshBasicMaterial;
  constructor() {
    const map = sprite(128, (x, s) => {
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(10,8,20,.95)');
      g.addColorStop(0.45, 'rgba(10,8,20,.6)');
      g.addColorStop(1, 'rgba(10,8,20,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
    });
    this.material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.004;
  }
  update(p: Vec) {
    this.mesh.position.x = p.x;
    this.mesh.position.z = p.z;
    this.mesh.scale.setScalar(0.17 + p.y * 0.05);
    this.material.opacity = 0.75 / (1 + p.y * 0.42);
  }
}

/** 击球爆花：几条短线从击球点放射出去，像漫画里的“啪” */
export class Burst {
  group = new THREE.Group();
  private items: { s: THREE.Sprite; t: number; life: number; size: number }[] = [];
  private textures: Record<'clean' | 'good' | 'floor', THREE.Texture>;

  constructor() {
    const rays = (color: string, n: number, from: number, to: number, w: number) => (x: CanvasRenderingContext2D, s: number) => {
      x.translate(s / 2, s / 2);
      x.lineCap = 'round';
      for (const [style, extra] of [['#17140f', w * 0.9], [color, 0]] as const) {
        x.strokeStyle = style;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + 0.2;
          const long = i % 2 ? 0.86 : 1;
          x.lineWidth = w + extra;
          x.beginPath();
          x.moveTo(Math.cos(a) * s * from, Math.sin(a) * s * from);
          x.lineTo(Math.cos(a) * s * to * long, Math.sin(a) * s * to * long);
          x.stroke();
        }
      }
    };
    this.textures = {
      clean: sprite(256, rays('#d4f33f', 12, 0.24, 0.45, 9)),
      good: sprite(256, rays('#ffffff', 8, 0.27, 0.4, 7)),
      floor: sprite(256, rays('#f5f0e6', 7, 0.2, 0.36, 8)),
    };
  }

  pop(p: Vec, kind: 'clean' | 'good' | 'floor', size: number) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.textures[kind], transparent: true, depthTest: kind === 'floor', depthWrite: false, rotation: Math.random() * 6 }));
    s.position.set(p.x, p.y, p.z);
    s.renderOrder = 6;
    this.group.add(s);
    this.items.push({ s, t: 0, life: 0.2, size });
  }

  update(dt: number) {
    this.items = this.items.filter((i) => {
      i.t += dt;
      const u = i.t / i.life;
      if (u >= 1) {
        this.group.remove(i.s);
        i.s.material.dispose();
        return false;
      }
      i.s.scale.setScalar(i.size * (0.55 + 0.65 * (1 - (1 - u) ** 3)));
      i.s.material.opacity = u < 0.4 ? 1 : 1 - (u - 0.4) / 0.6;
      return true;
    });
  }
}

/** 时机圈：一个圈往球上收，合上的那一刻挥 */
export class Ring {
  sprite: THREE.Sprite;
  private hot: THREE.Texture;
  private cool: THREE.Texture;
  /** 0 = 不画 */
  strength = 1;

  constructor() {
    const ring = (color: string) =>
      sprite(256, (x, s) => {
        for (const [style, w] of [['#17140f', 24], [color, 13]] as const) {
          x.strokeStyle = style;
          x.lineWidth = w;
          x.beginPath();
          x.arc(s / 2, s / 2, s / 2 - 14, 0, 7);
          x.stroke();
        }
      });
    this.hot = ring('#d4f33f');
    this.cool = ring('#ffffff');
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.cool, transparent: true, depthTest: false, depthWrite: false }));
    this.sprite.renderOrder = 7;
    this.sprite.visible = false;
  }

  update(p: Vec, due: number | null, camera: THREE.PerspectiveCamera) {
    const on = due !== null && due < 0.62 && due > -0.12 && this.strength > 0;
    this.sprite.visible = on;
    if (!on) return;
    this.sprite.position.set(p.x, p.y, p.z);
    // 屏幕上的大小固定，不受距离影响
    const d = camera.position.distanceTo(this.sprite.position);
    const unit = 2 * d * Math.tan((camera.fov * Math.PI) / 360);
    const m = this.sprite.material;
    const close = Math.max(0, due);
    this.sprite.scale.setScalar(unit * (0.085 + close * 0.42));
    m.map = Math.abs(due) < 0.075 ? this.hot : this.cool;
    m.opacity = this.strength * Math.min(1, (0.62 - due) / 0.18);
  }
}

/** 挥拍的弧光：拍头扫过的面，只在真的挥快了才有 */
export class Swoosh {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  color = new THREE.Color('#ffffff');
  private list: { a: THREE.Vector3; b: THREE.Vector3; t: number; w: number }[] = [];
  private readonly max = 72;
  private position = new Float32Array(this.max * 6);
  private fade = new Float32Array(this.max * 2);
  private readonly life = 0.1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('fade', new THREE.BufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(this.max * 2);
    const index: number[] = [];
    for (let i = 0; i < this.max; i++) {
      uv[i * 2] = 0;
      uv[i * 2 + 1] = 1;
      if (i < this.max - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('edge', new THREE.BufferAttribute(uv, 1));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { color: { value: this.color } },
        vertexShader: 'attribute float fade; attribute float edge; varying float f; varying float e; void main() { f = fade; e = edge; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
        // 外沿一道实边，往里淡下去：像漫画里的速度线
        fragmentShader: 'uniform vec3 color; varying float f; varying float e; void main() { float a = smoothstep(.86, .9, e) * .9 + e * e * .34; gl_FragColor = vec4(color, a * f);\n#include <colorspace_fragment>\n}',
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  clear() {
    this.list = [];
    this.mesh.geometry.setDrawRange(0, 0);
  }

  /** tip = 拍头顶端，low = 拍头下沿（场地坐标） */
  update(tip: THREE.Vector3, low: THREE.Vector3, now: number, dt: number) {
    const last = this.list[this.list.length - 1];
    if (dt > 0) {
      const v = last ? tip.distanceTo(last.a) / dt : 0;
      const w = Math.max(0, Math.min(1, (v - 13) / 16));
      if (v > 160) this.list = [];
      this.list.push({ a: tip.clone(), b: low.clone(), t: now, w: last ? w : 0 });
    }
    this.list = this.list.filter((q) => now - q.t < this.life);
    const n = this.list.length;
    let k = 0;
    // 每两帧之间补几段，弧线是圆的，不是折线
    const pick = (i: number) => this.list[Math.max(0, Math.min(n - 1, i))];
    const cubic = (key: 'a' | 'b', i: number, u: number, out: THREE.Vector3) => {
      const [p0, p1, p2, p3] = [pick(i - 1)[key], pick(i)[key], pick(i + 1)[key], pick(i + 2)[key]];
      const u2 = u * u;
      const u3 = u2 * u;
      return out.set(0, 0, 0)
        .addScaledVector(p0, -0.5 * u3 + u2 - 0.5 * u).addScaledVector(p1, 1.5 * u3 - 2.5 * u2 + 1)
        .addScaledVector(p2, -1.5 * u3 + 2 * u2 + 0.5 * u).addScaledVector(p3, 0.5 * u3 - 0.5 * u2);
    };
    const p = new THREE.Vector3();
    for (let i = 0; i < n - 1 && k < this.max - 1; i++) {
      for (let s = 0; s < 6 && k < this.max - 1; s++) {
        const u = s / 6;
        cubic('b', i, u, p).toArray(this.position, k * 6);
        cubic('a', i, u, p).toArray(this.position, k * 6 + 3);
        const q = this.list[i];
        const r = this.list[i + 1];
        const age = 1 - (now - (q.t + (r.t - q.t) * u)) / this.life;
        this.fade[k * 2] = this.fade[k * 2 + 1] = Math.max(0, age) * (q.w + (r.w - q.w) * u);
        k++;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.fade.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, k - 1) * 6);
  }
}

/** 地上的圈：对面的落点、自己等球的位置。画在地胶上，和界面一样墨色描边 */
export class Marker {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private want = new THREE.Vector3();
  private on = false;
  private size: number;

  constructor(size: number, cross: boolean) {
    this.size = size;
    const map = sprite(256, (x, s) => {
      for (const [style, w] of [['#17140f', 30], ['#ffffff', 15]] as const) {
        x.strokeStyle = style;
        x.lineWidth = w;
        x.lineCap = 'round';
        x.beginPath();
        x.arc(s / 2, s / 2, s / 2 - 20, 0, 7);
        x.stroke();
        if (!cross) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          x.beginPath();
          x.moveTo(s / 2 + dx * 26, s / 2 + dy * 26);
          x.lineTo(s / 2 + dx * 58, s / 2 + dy * 58);
          x.stroke();
        }
      }
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.006;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  set(at: { x: number; z: number } | null, color = '#ffffff') {
    if (at) {
      this.want.set(at.x, 0.006, at.z);
      if (!this.on) this.mesh.position.copy(this.want);
      this.mesh.material.color.set(color);
    }
    this.on = !!at;
  }

  update(dt: number) {
    const m = this.mesh.material;
    m.opacity += ((this.on ? 1 : 0) - m.opacity) * (1 - Math.exp(-dt * 18));
    this.mesh.visible = m.opacity > 0.03;
    this.mesh.position.lerp(this.want, 1 - Math.exp(-dt * 30));
    this.mesh.scale.setScalar(this.size * (1.25 - 0.25 * m.opacity));
  }
}
