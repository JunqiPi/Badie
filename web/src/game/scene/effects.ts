// 球的拖尾、地上的影子、击球的小爆花、时机圈。风格和界面一致：墨色描边、柠檬绿、不发光

import * as THREE from 'three';
import { vigour } from '../body.ts';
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

  /** 多亮，0–1 */
  set strength(n: number) {
    this.mesh.material.uniforms.strength.value = n;
  }

  clear() {
    this.points = [];
  }

  add(p: Vec, now: number) {
    this.points.push({ p: new THREE.Vector3(p.x, p.y, p.z), t: now });
  }

  update(p: Vec, now: number, eye: THREE.Vector3, moving: boolean, width: number) {
    if (moving) this.add(p, now);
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

/** 追光：从屋顶斜着打下来的一束，落在地上一圈亮 */
export class Beam {
  group = new THREE.Group();
  private glow: { value: THREE.Color };
  private pool: THREE.MeshBasicMaterial;
  /** tint：光的颜色；wide：光圈多大 */
  constructor(private tint = '#fff2d1', wide = 1) {
    const cone = new THREE.CylinderGeometry(0.16, 1.05, 7, 40, 1, true).translate(0, 3.5, 0);
    const light = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying float h; varying vec3 n; varying vec3 v; void main() { h = position.y / 7.0; n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      // 边上淡、中间亮，越往下越散
      uniforms: { glow: { value: new THREE.Color(tint) } },
      fragmentShader: 'uniform vec3 glow; varying float h; varying vec3 n; varying vec3 v; void main() { float k = pow(abs(dot(normalize(n), v)), 2.2) * (0.05 + 0.2 * h) * smoothstep(0.0, 0.12, h); gl_FragColor = vec4(glow * k, k); }',
    });
    this.glow = light.uniforms.glow;
    const map = sprite(256, (x, s) => {
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,248,226,.62)');
      g.addColorStop(0.78, 'rgba(255,244,214,.4)');
      g.addColorStop(0.9, 'rgba(255,244,214,.1)');
      g.addColorStop(1, 'rgba(255,244,214,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.7 * wide, 2.7 * wide), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.006;
    this.pool = pool.material;
    this.group.add(new THREE.Mesh(cone.scale(wide, 1, wide), light), pool);
    this.group.visible = false;
  }
  /** 多亮：1 = 出场时那么亮 */
  power(cone: number, floor = cone) {
    this.glow.value.set(this.tint).multiplyScalar(cone);
    this.pool.color.set(this.tint).multiplyScalar(floor);
  }
  /** 照着这个人；toward：光从哪一侧来 */
  aim(p: { x: number; z: number }, toward: number) {
    this.group.position.set(p.x, 0, p.z);
    this.group.children[0].rotation.set(toward * 0.24, 0, -0.16);
  }
}

/** 彩纸：从两边喷上去，慢慢翻着飘下来，落在地上就躺着，下一次再喷上去 */
export class Confetti {
  mesh: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; spin: number; drift: number; down: boolean }[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private turn = new THREE.Quaternion();
  private size = new THREE.Vector3(1, 1, 1);

  constructor(n: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.075), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    const colors = ['#d4f33f', '#ffe36e', '#ff7d6b', '#8fcdf7', '#9fe8c3', '#c8beff', '#ff9ac4', '#ffffff'].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      this.mesh.setColorAt(i, colors[i % colors.length]);
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 0, drift: 0, down: true });
    }
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  clear() {
    this.mesh.visible = false;
    for (const b of this.bits) b.p.set(0, -5, 0), (b.down = true);
  }

  /** 从 at 两边往上喷 n 片 */
  fire(at: { x: number; z: number }, n: number, high = 1) {
    this.mesh.visible = true;
    const r = Math.random;
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next];
      this.next = (this.next + 1) % this.bits.length;
      const side = i % 2 ? 1 : -1;
      b.p.set(at.x + side * 1.75, 0.1, at.z - 0.5 + (r() - 0.5) * 0.3);
      b.v.set(-side * (0.2 + r() * 1.9), (5.6 + r() * 4.4) * high, (r() - 0.45) * 2.2);
      b.q.set(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      b.axis.set(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5).normalize();
      b.spin = 6 + r() * 9;
      b.drift = r() * 7;
      b.down = false;
    }
  }

  update(dt: number) {
    if (!this.mesh.visible) return;
    this.bits.forEach((b, i) => {
      if (!b.down) {
        // 冲上去很快被空气拖住，然后一秒落一米左右，左右晃着下来
        b.v.multiplyScalar(Math.exp(-dt * 2.1));
        b.v.y -= dt * 2.5;
        b.drift += dt * 3.4;
        b.p.addScaledVector(b.v, dt);
        b.p.x += Math.sin(b.drift) * 0.35 * dt;
        b.q.premultiply(this.turn.setFromAxisAngle(b.axis, b.spin * dt));
        if (b.p.y < 0.012) {
          b.p.y = 0.008 + (i % 9) * 0.0006;
          b.q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, b.drift));
          b.down = true;
        }
      }
      this.mesh.setMatrixAt(i, this.m.compose(b.p, b.q, this.size));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

type Pop = 'clean' | 'good' | 'floor' | 'smash' | 'shock' | 'feather';

/** 击球爆花：几条短线从击球点放射出去，像漫画里的“啪”。完美杀球是一颗大的，带一圈冲击和几片羽毛 */
export class Burst {
  group = new THREE.Group();
  private items: { s: THREE.Sprite; t: number; life: number; size: number; v?: THREE.Vector3; spin: number; grow: number }[] = [];
  private textures: Record<Pop, THREE.Texture>;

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
      smash: sprite(512, (x, s) => {
        // 长短不齐的尖角，外面一圈墨线，中间留白
        x.translate(s / 2, s / 2);
        x.lineJoin = 'round';
        const star = (n: number, out: number, inn: number, turn: number) => {
          x.beginPath();
          for (let i = 0; i < n * 2; i++) {
            const a = (i / (n * 2)) * Math.PI * 2 + turn;
            const r = s * (i % 2 ? inn : out * (0.74 + 0.26 * Math.abs(Math.sin(i * 2.4))));
            x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          x.closePath();
        };
        star(13, 0.47, 0.25, 0.1);
        x.strokeStyle = '#17140f';
        x.lineWidth = 20;
        x.stroke();
        x.fillStyle = '#ff7d6b';
        x.fill();
        star(11, 0.34, 0.18, 0.4);
        x.fillStyle = '#ffe36e';
        x.fill();
        star(9, 0.2, 0.1, 0.2);
        x.fillStyle = '#ffffff';
        x.fill();
      }),
      shock: sprite(256, (x, s) => {
        for (const [style, w] of [['#17140f', 20], ['#ffffff', 11]] as const) {
          x.strokeStyle = style;
          x.lineWidth = w;
          x.beginPath();
          x.arc(s / 2, s / 2, s / 2 - 14, 0, 7);
          x.stroke();
        }
      }),
      feather: sprite(64, (x, s) => {
        x.translate(s / 2, s / 2);
        x.beginPath();
        x.ellipse(0, 0, 8, 24, 0, 0, 7);
        x.fillStyle = '#ffffff';
        x.strokeStyle = '#17140f';
        x.lineWidth = 4;
        x.fill();
        x.stroke();
      }),
    };
  }

  /** 完美杀球打在球上的那一下 */
  smash(p: Vec, way: Vec, size: number) {
    this.pop(p, 'smash', size, 0.26);
    this.pop(p, 'shock', size * 1.25, 0.2, 0.2);
    const n = Math.hypot(way.x, way.y, way.z) || 1;
    for (let i = 0; i < 6; i++) {
      const v = new THREE.Vector3((way.x / n) * 2.4 + (Math.random() - 0.5) * 3, 0.6 + Math.random() * 1.6, (way.z / n) * 2.4 + (Math.random() - 0.5) * 3);
      this.pop(p, 'feather', 0.13, 0.75, 1, v);
    }
  }

  pop(p: Vec, kind: Pop, size: number, life = 0.2, grow = 0.55, v?: THREE.Vector3) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.textures[kind], transparent: true, depthTest: kind === 'floor', depthWrite: false, rotation: Math.random() * 6 }));
    s.position.set(p.x, p.y, p.z);
    s.renderOrder = 6;
    this.group.add(s);
    this.items.push({ s, t: 0, life, size, v, grow, spin: v ? (Math.random() - 0.5) * 14 : 0 });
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
      i.s.scale.setScalar(i.size * (i.v ? 1 : i.grow + (1.2 - i.grow) * (1 - (1 - u) ** 3)));
      if (i.v) {
        i.v.multiplyScalar(Math.exp(-dt * 3.2));
        i.v.y -= dt * 2.2;
        i.s.position.addScaledVector(i.v, dt);
        i.s.material.rotation += i.spin * dt;
      }
      i.s.material.opacity = u < 0.4 ? 1 : 1 - (u - 0.4) / 0.6;
      return true;
    });
  }
}

/** 时机圈：外圈往里收，和里面的小圈合上的那一刻挥。球越难接，收得越快、颜色越红 */
export class Ring {
  group = new THREE.Group();
  private outer: THREE.Sprite;
  private inner: THREE.Sprite;
  private maps: Record<'easy' | 'firm' | 'hard' | 'now', THREE.Texture>;
  /** 0 = 不画 */
  strength = 1;
  /** 这一拍的圈从什么时候开始收 */
  private lead = 0.7;
  private last = -1;
  /** 现在画着没有：标签跟着它 */
  on = false;

  constructor() {
    const ring = (color: string, line = 13, ink = 24) =>
      sprite(256, (x, s) => {
        for (const [style, w] of [['#17140f', ink], [color, line]] as const) {
          x.strokeStyle = style;
          x.lineWidth = w;
          x.beginPath();
          x.arc(s / 2, s / 2, s / 2 - 14, 0, 7);
          x.stroke();
        }
      });
    this.maps = { easy: ring('#ffffff'), firm: ring('#ffe36e'), hard: ring('#ff7d6b'), now: ring('#d4f33f', 22, 34) };
    const make = (map: THREE.Texture, order: number) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
      s.renderOrder = order;
      this.group.add(s);
      return s;
    };
    this.inner = make(ring('#ffffff', 10, 22), 7);
    this.outer = make(this.maps.easy, 8);
    this.group.visible = false;
  }

  /** hard：这一拍多难接；clean：差多少秒以内算完美 */
  update(p: Vec, due: number | null, hard: number, clean: number, camera: THREE.PerspectiveCamera) {
    if (due === null || due < -0.14 || this.strength <= 0) {
      this.on = this.group.visible = false;
      this.last = -1;
      return;
    }
    const most = 0.78 - 0.44 * hard;
    // 新的一拍：剩的时间不够，圈就从现在开始收，收得更快。停顿把时间推后了，也重新算
    if (this.last < 0 || due > this.last + 0.02) this.lead = Math.max(0.12, Math.min(most, due));
    this.last = Math.max(0, due);
    this.on = this.group.visible = due <= this.lead;
    if (!this.on) return;
    this.group.position.set(p.x, p.y, p.z);
    // 屏幕上的大小固定，不受距离影响
    const unit = 2 * camera.position.distanceTo(this.group.position) * Math.tan((camera.fov * Math.PI) / 360);
    const small = 0.088;
    const now = Math.abs(due) <= clean;
    this.inner.scale.setScalar(unit * small);
    this.outer.scale.setScalar(unit * (small + 0.2 * Math.max(0, due / this.lead)));
    this.outer.material.map = now ? this.maps.now : hard > 0.66 ? this.maps.hard : hard > 0.36 ? this.maps.firm : this.maps.easy;
    this.outer.material.opacity = this.strength * Math.min(1, 0.35 + (this.lead - due) / 0.1);
    this.inner.material.opacity = this.strength * 0.85;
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
  private scale = 1;
  private shown = 1;

  constructor(size: number, cross: boolean) {
    this.size = size;
    const map = sprite(256, (x, s) => {
      if (cross) {
        // 圈里铺一层淡的底色：一眼看出球会落在多大一片里
        x.fillStyle = 'rgb(255 255 255 / 0.3)';
        x.beginPath();
        x.arc(s / 2, s / 2, s / 2 - 20, 0, 7);
        x.fill();
      }
      for (const [style, w] of [['#17140f', cross ? 38 : 30], ['#ffffff', cross ? 21 : 15]] as const) {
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
    // 贴在地上斜着看，不多取几次样就糊
    map.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.006;
    // 对面场上的那个要隔着球网看，画在网的前面
    this.mesh.renderOrder = cross ? 5 : 2;
    this.mesh.visible = false;
  }

  /** scale：圈放大几倍，慢慢变过去 */
  set(at: { x: number; z: number } | null, color = '#ffffff', scale = 1) {
    if (at) {
      this.scale = scale;
      this.want.set(at.x, 0.006, at.z);
      if (!this.on) {
        this.mesh.position.copy(this.want);
        this.shown = scale;
      }
      this.mesh.material.color.set(color);
    }
    this.on = !!at;
  }

  update(dt: number) {
    const m = this.mesh.material;
    m.opacity += ((this.on ? 1 : 0) - m.opacity) * (1 - Math.exp(-dt * 18));
    this.mesh.visible = m.opacity > 0.03;
    this.mesh.position.lerp(this.want, 1 - Math.exp(-dt * 30));
    this.shown += (this.scale - this.shown) * (1 - Math.exp(-dt * 14));
    this.mesh.scale.setScalar(this.size * this.shown * (1.25 - 0.25 * m.opacity));
  }
}

/** 脚下的体力弧：朝镜头的大半圈，从左往右剩多少亮多少；刚花掉的那一截先变白，再慢慢缩回去 */
export class Gauge {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private late = 1;
  private hold = 0;
  private now = 1;

  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.34, 1.34),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
        uniforms: { v: { value: 1 }, g: { value: 1 }, m: { value: 1 }, tone: { value: new THREE.Color('#d4f33f') }, o: { value: 0 } },
        vertexShader: 'varying vec2 p; void main() { p = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float v; uniform float g; uniform float m; uniform vec3 tone; uniform float o; varying vec2 p;
          void main() {
            const float H = 1.95;
            float r = length(p), a = atan(p.x, -p.y), e = fwidth(r) * 1.2 + .001;
            float ink = smoothstep(.70 - e, .70 + e, r) * (1. - smoothstep(.985 - e, .985 + e, r)) * (1. - smoothstep(H - .01, H + .02, abs(a)));
            float bar = smoothstep(.765 - e, .765 + e, r) * (1. - smoothstep(.92 - e, .92 + e, r)) * (1. - smoothstep(H - .10, H - .07, abs(a)));
            float t = (a + H - .08) / (2. * H - .16);
            vec3 c = t < v ? tone : t < g ? vec3(1.) : t < m ? vec3(.2, .18, .155) : vec3(.009, .007, .005);
            gl_FragColor = vec4(mix(vec3(.009, .007, .005), c, bar), ink * o);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.008;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** legs：回合体力，亮的那截；tank：总体力，灰底有多长 */
  update(at: { x: number; z: number }, legs: number, tank: number, on: boolean, dt: number, clock: number) {
    const u = this.mesh.material.uniforms;
    u.m.value = tank;
    if (legs < this.now - 0.004) this.hold = 0.35;
    this.now = legs;
    this.hold = Math.max(0, this.hold - dt);
    if (legs > this.late) this.late = legs;
    else if (!this.hold) this.late += (legs - this.late) * (1 - Math.exp(-dt * 7));
    u.v.value += (legs - u.v.value) * (1 - Math.exp(-dt * 16));
    u.g.value = Math.max(this.late, u.v.value);
    (u.tone.value as THREE.Color).set(vigour(legs));
    // 快没力的时候一闪一闪
    const full = legs < 0.28 ? 0.72 + 0.28 * Math.sin(clock * 9) : 1;
    u.o.value += ((on ? full : 0) - u.o.value) * (1 - Math.exp(-dt * 14));
    this.mesh.visible = u.o.value > 0.02;
    this.mesh.position.x = at.x;
    this.mesh.position.z = at.z;
  }
}

/** 地上炸开的一圈：完美杀球落地 */
export class Shock {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private t = 9;
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffe36e', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }
  pop(p: Vec) {
    this.mesh.position.set(p.x, 0.008, p.z);
    this.t = 0;
  }
  update(dt: number) {
    this.t += dt;
    const u = this.t / 0.42;
    this.mesh.visible = u < 1;
    if (u >= 1) return;
    this.mesh.scale.setScalar(0.2 + 1.5 * (1 - (1 - u) ** 3));
    this.mesh.material.opacity = 0.9 * (1 - u) ** 1.2;
  }
}
