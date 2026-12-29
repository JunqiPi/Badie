// 训练场上才有的东西：对面亮着的那一块地、飞着和落了一地的球、教练脚边的球筐

import * as THREE from 'three';
import type { Zone } from '../drills.ts';
import type { Match } from '../match.ts';
import type { Vec } from '../physics.ts';
import { makeShuttle } from './gear.ts';
import { POP } from '../style.ts';
import { inked, lined, toon } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
/** 最多画几个球：一次训练十个，加上教练手里的 */
const MOST = 18;

/** 要打进去的那一块：柠檬绿的框，里面的斜纹慢慢走；打进去闪一下白的 */
class Lit {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private now = '';
  private pop = 1;
  private on = false;

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
      uniforms: { size: { value: new THREE.Vector2(1, 1) }, o: { value: 0 }, flash: { value: 0 }, clock: { value: 0 } },
      vertexShader: 'uniform vec2 size; varying vec2 p; void main() { p = (uv - .5) * size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec2 size; uniform float o; uniform float flash; uniform float clock; varying vec2 p;
        void main() {
          vec2 q = abs(p) - size * .5 + .2;
          float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .2;
          float e = fwidth(d) + .002;
          float all = 1. - smoothstep(-e, e, d + .01);
          float line = smoothstep(-.17 - e, -.17 + e, d) * (1. - smoothstep(-.065 - e, -.065 + e, d));
          float ink = smoothstep(-.215 - e, -.215 + e, d);
          float s = p.x * .7 + p.y * .7 - clock * .35, w = fwidth(s);
          float band = abs(fract(s / .56) - .5) * .56;
          float stripe = 1. - smoothstep(.14 - w, .14 + w, band);
          vec3 lime = vec3(.655, .905, .048);
          vec3 c = mix(vec3(.009, .007, .005), mix(lime, vec3(1.), .06 + flash), max(line, 1. - ink));
          float a = mix(.36 + .3 * stripe, 1., ink);
          a = mix(a, .92, flash * (1. - ink));
          gl_FragColor = vec4(c, a * all * o);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.007;
    this.mesh.visible = false;
  }

  set(z: Zone | null) {
    const key = z ? [z.r0, z.r1, z.d0, z.d1].join() : '';
    if (z && key !== this.now) {
      this.now = key;
      // 对面的左右和我是反的
      this.mesh.position.set(-(z.r0 + z.r1) / 2, 0.007, -(z.d0 + z.d1) / 2);
      this.mesh.material.uniforms.size.value.set(z.r1 - z.r0, z.d1 - z.d0);
      this.pop = this.on ? 0.86 : 0.7;
    }
    this.on = !!z;
  }

  hit() {
    this.mesh.material.uniforms.flash.value = 1;
  }

  update(dt: number) {
    const u = this.mesh.material.uniforms;
    u.clock.value += dt;
    u.flash.value *= Math.exp(-dt * 5);
    u.o.value += ((this.on ? 1 : 0) - u.o.value) * (1 - Math.exp(-dt * (this.on ? 20 : 9)));
    this.mesh.visible = u.o.value > 0.02;
    this.pop += (1 - this.pop) * (1 - Math.exp(-dt * 13));
    this.mesh.scale.set(u.size.value.x * this.pop, u.size.value.y * this.pop, 1);
  }
}

export class Practice {
  group = new THREE.Group();
  private lit = new Lit();
  private balls: { mesh: THREE.InstancedMesh; at: THREE.Matrix4 }[] = [];
  private bin = new THREE.Group();
  private at = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private turns: THREE.Vector3[] = [];

  constructor() {
    // 十几个球用实例画：一共就几次绘制
    for (const part of makeShuttle().children as THREE.Mesh[]) {
      part.updateMatrix();
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, MOST);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.balls.push({ mesh, at: part.matrix.clone() });
      this.group.add(mesh);
    }
    this.fillBin();
    this.group.add(this.lit.mesh, this.bin);
  }

  /** 球筐：上宽下窄的桶，球冒出尖来 */
  private fillBin() {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = y;
      mesh.castShadow = shadow;
      this.bin.add(mesh);
      return mesh;
    };
    const tub = new THREE.CylinderGeometry(0.25, 0.19, 0.4, 22, 1);
    add(tub, toon('#ff8f6b'), 0.2);
    if (POP) lined(tub);
    add(tub, inked(POP ? 4.4 : 2.2), 0.2, false);
    const rim = new THREE.TorusGeometry(0.25, 0.022, 8, 28).rotateX(Math.PI / 2);
    add(rim, toon('#fff7e6'), 0.4);
    if (POP) lined(rim);
    add(rim, inked(POP ? 3.4 : 1.6), 0.4, false);
    for (let i = 0; i < 9; i++) {
      const s = makeShuttle();
      const a = i * 2.4;
      const r = 0.055 * Math.sqrt(i) * 1.15;
      s.position.set(Math.cos(a) * r, 0.43 - r * 0.16, Math.sin(a) * r);
      s.rotation.set(Math.sin(a * 3) * 0.7, a, Math.PI + Math.cos(a * 2) * 0.6);
      s.scale.setScalar(1.5);
      this.bin.add(s);
    }
  }

  set zone(z: Zone | null) {
    this.lit.set(z);
  }
  hit() {
    this.lit.hit();
  }

  private put(i: number, p: Vec, dir: THREE.Vector3, scale: number, lift: number) {
    this.q.setFromUnitVectors(UP, dir);
    this.at.compose(V(p.x, p.y + lift, p.z), this.q, V(scale, scale, scale));
    for (const b of this.balls) b.mesh.setMatrixAt(i, this.m.multiplyMatrices(this.at, b.at));
  }

  update(dt: number, match: Match, camera: THREE.PerspectiveCamera, on: boolean) {
    this.group.visible = on;
    if (!on) return;
    this.lit.update(dt);
    const { stand } = match.coach!;
    this.bin.visible = match.multi;
    // 放在他不拿拍的那只手旁边
    if (stand) this.bin.position.set(-(stand.r - match.foe.body.hand * 0.72), 0, -(stand.d + 0.1));
    let n = 0;
    const near = (p: Vec) => 1.35 * Math.max(1, Math.min(1.9, (camera.position.distanceTo(V(p.x, p.y, p.z)) * camera.fov) / 300));
    for (const b of match.loose) {
      const v = V(b.v.x, b.v.y, b.v.z);
      const s = near(b.p);
      const dir = (this.turns[n] ??= V(0, -1, 0));
      if (b.flight && v.length() > 0.4) dir.copy(v.normalize());
      else {
        // 躺在地上：球托和羽毛尖着地
        const flat = V(dir.x, 0, dir.z);
        if (flat.length() < 0.05) flat.set(0.6, 0, -0.8);
        dir.lerp(flat.normalize().setY(-0.32).normalize(), 1 - Math.exp(-dt * 16)).normalize();
      }
      this.put(n++, b.p, dir, s, b.flight ? 0 : 0.02 * s);
    }
    this.turns.length = n;
    // 教练手里的下一个：松手让它掉到拍面上；要杀的往上抛
    const { swing, contact } = match.foe;
    const left = match.multi && match.hitter === 1 && swing && contact ? swing.t - match.since : 9;
    if (left < 0.42 && contact && n < MOST) {
      const high = contact.p.y > 2;
      const y = high ? contact.p.y + 0.12 * Math.sin((left / 0.42) * Math.PI) - 0.9 * Math.max(0, left / 0.42 - 0.35) : contact.p.y + 4.9 * Math.min(0.24, left) ** 2 + 0.02;
      this.put(n++, { ...contact.p, y }, V(0, -1, 0), near(contact.p), 0);
    }
    for (const b of this.balls) {
      b.mesh.count = n;
      b.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
