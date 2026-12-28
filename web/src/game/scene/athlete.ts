// 球员：读 athlete.bin（scripts/game/athlete.py 做的），搭骨架，上色。姿势由 mover.ts 每帧给。
//
// 每根骨头直接存“从站姿转了多少”（世界朝向），位置从骨盆一路往外算。骨头在 three 里全部平放，不套父子

import * as THREE from 'three';
import type { Look } from '../rivals.ts';
import { Face } from './face.ts';
import { inked, toon, type Toon } from './toon.ts';

export const MOVING = [
  'Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightLeg', 'RightShin', 'RightFoot', 'RightToeBase',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase',
] as const;
export type Bone = (typeof MOVING)[number];
export const B = Object.fromEntries(MOVING.map((n, i) => [n, i])) as Record<Bone, number>;

interface Header {
  bones: { name: string; parent: number; at: [number, number, number] }[];
  moving: number;
  lo: [number, number, number];
  size: number;
  grip: [number, number, number];
  face: { eye: number[]; mouth: number[]; centre: number[] };
  parts: { name: string; at: number; count: number; indices: number }[];
}

export interface AthleteAsset {
  head: Header;
  parts: Map<string, THREE.BufferGeometry>;
}

/** 文件自己压过（gzip），到浏览器里再解 */
export async function unzip(url: string): Promise<ArrayBuffer> {
  const reply = await fetch(url);
  if (!reply.ok || !reply.body) throw new Error(`${url} ${reply.status}`);
  return new Response(reply.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function loadAthlete(url: string): Promise<AthleteAsset> {
  const buffer = await unzip(url);
  const length = new DataView(buffer).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as Header;
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const p of head.parts) {
    let at = 8 + length + p.at;
    const n = p.count;
    const packed = new Uint16Array(buffer.slice(at, (at += n * 8)));
    const normal = new Int8Array(buffer.slice(at, (at += n * 4)));
    const joints = new Uint8Array(buffer.slice(at, (at += n * 4)));
    const weights = new Uint8Array(buffer.slice(at, (at += n * 4)));
    const index = new Uint16Array(buffer.slice(at, at + p.indices * 2));
    const position = new Float32Array(n * 3);
    const line = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) position[i * 3 + k] = head.lo[k] + (packed[i * 4 + k] / 65535) * head.size;
      line[i] = packed[i * 4 + 3] / 65535;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute('line', new THREE.BufferAttribute(line, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    // 观众没有描边，这一格记的是“裤子 / 衣服 / 皮肤 / 头发”
    if (p.name === 'fan') g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => line[Math.floor(i / 3)]), 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    parts.set(p.name, g);
  }
  return { head, parts };
}

const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion();
const v0 = new THREE.Vector3();

export class Athlete {
  /** 放到场上的位置和朝向；左手的人整个左右镜像 */
  root = new THREE.Group();
  /** 每根骨头现在的朝向（相对站姿）和关节位置，人自己的坐标 */
  rot = MOVING.map(() => new THREE.Quaternion());
  pos = MOVING.map(() => new THREE.Vector3());
  rest: THREE.Vector3[] = [];
  parent: number[] = [];
  /** 拍子：原点是握拍点，+y 指向拍头，+z 是拍面 */
  racket = new THREE.Group();
  gripAt = new THREE.Vector3();
  materials: Record<string, Toon> = {};
  private lines: THREE.ShaderMaterial[] = [];
  private bones: THREE.Bone[] = [];
  private twists: { bone: THREE.Bone; at: number; from: number; child: number; axis: THREE.Vector3; part: number; reverse: boolean; state: { angle: number } }[] = [];
  private meshes: Record<string, THREE.SkinnedMesh[]> = {};
  face: Face;
  private look: Look;
  private hidden = false;

  constructor(asset: AthleteAsset, look: Look) {
    const { head } = asset;
    this.look = look;
    this.face = new Face(look, head.face);
    const inverse: THREE.Matrix4[] = [];
    const list: THREE.Bone[] = [];
    head.bones.forEach((b, i) => {
      const bone = new THREE.Bone();
      bone.name = b.name;
      const at = new THREE.Vector3(...b.at);
      bone.position.copy(at);
      this.root.add(bone);
      list.push(bone);
      inverse.push(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
      if (i < head.moving) {
        this.rest.push(at);
        this.parent.push(b.parent);
        this.bones.push(bone);
      }
    });
    const next = { Arm: 'ForeArm', ForeArm: 'Hand', Leg: 'Shin', Shin: 'Foot' } as Record<string, string>;
    const states: Record<string, { angle: number }> = {};
    head.bones.slice(head.moving).forEach((b, i) => {
      const [name, k] = b.name.split('~');
      const side = name.startsWith('Right') ? 'Right' : 'Left';
      const kind = name.slice(side.length);
      const at = b.parent;
      const child = B[(side + next[kind]) as Bone];
      const reverse = kind === 'Arm' || kind === 'Leg';
      const f = Number(k) / 2;
      this.twists.push({
        bone: list[head.moving + i], at, from: this.parent[at], child, reverse,
        axis: this.rest[child].clone().sub(this.rest[at]).normalize(),
        part: reverse ? f - 1 + (f === 0 ? 0.12 : 0) : kind === 'Shin' ? f * 0.6 : f,
        state: (states[name] ??= { angle: 0 }),
      });
    });
    this.gripAt.set(...head.grip);
    const skeleton = new THREE.Skeleton(list, inverse);
    const skin = '#a57a92';
    const cloth = '#8f86b4';
    const make: Record<string, () => Toon> = {
      skin: () => toon('#fff', { shade: skin }), head: () => {
        const m = toon('#fff', { shade: skin, face: this.face.map, wrap: 0.31 });
        m.uniforms.eye = { value: head.face.eye[1] };
        return m;
      }, shirt: () => toon('#fff', { shade: cloth }), trim: () => toon('#fff', { shade: cloth }),
      hem: () => toon('#fff', { shade: cloth }), shorts: () => toon('#fff', { shade: cloth }), shortsTrim: () => toon('#fff', { shade: cloth }), sock: () => toon('#fff', { shade: cloth }),
      upper: () => toon('#fff', { shade: cloth, gloss: 0.25 }), sole: () => toon('#fff', { shade: cloth }), lace: () => toon('#fff', { shade: cloth }), band: () => toon('#fff', { shade: cloth }), hair: () => toon('#fff', { shade: '#6f6794', wrap: 0.5, gloss: 0.035 }),
    };
    for (const [name, geometry] of asset.parts) {
      const kind = name.startsWith('hair-') ? 'hair' : name;
      const material = (this.materials[kind] ??= make[kind]());
      const mesh = new THREE.SkinnedMesh(geometry, material);
      // 鞋带、滚边这些小件的影子落在大件的影子里，不用再画一遍
      mesh.castShadow = kind === 'hair' || ['skin', 'head', 'shirt', 'shorts', 'upper'].includes(kind);
      // 身上不接影子：平涂的明暗只看朝向，干净
      mesh.frustumCulled = false;
      this.root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      this.meshes[name] = [mesh];
      if (name === 'lace') continue;
      const line = inked();
      this.lines.push(line);
      const ink = new THREE.SkinnedMesh(geometry, line);
      ink.frustumCulled = false;
      this.root.add(ink);
      ink.bind(skeleton, new THREE.Matrix4());
      this.meshes[name].push(ink);
    }
    this.root.add(this.racket);
    this.dress(look);
  }

  dress(look: Look) {
    this.look = this.face.look = look;
    const set = (name: string, color: string) => this.materials[name].uniforms.color.value.set(color);
    set('skin', look.skin);
    set('head', look.skin);
    set('shirt', look.shirt === '#17140f' ? '#2b2733' : look.shirt);
    set('hem', look.shirt === '#17140f' ? '#2b2733' : look.shirt);
    set('trim', look.trim);
    set('shorts', look.shorts === '#17140f' ? '#2b2733' : look.shorts);
    set('shortsTrim', look.shorts === look.trim ? look.shirt : look.trim);
    set('sock', '#ffffff');
    set('upper', look.shoes);
    set('sole', look.shoes === '#ffffff' ? look.shirt : '#ffffff');
    set('lace', look.shoes === '#17140f' ? '#ffffff' : '#17140f');
    // 纯黑的头发会和墨线糊成一团：提亮一点，留出一道高光
    const hair = new THREE.Color(look.hair);
    const l = { h: 0, s: 0, l: 0 };
    hair.getHSL(l);
    if (l.l < 0.05) hair.set('#3d3239');
    this.materials.hair.uniforms.color.value.copy(hair);
    set('band', look.trim === '#17140f' ? look.shirt : look.trim);
    this.face.draw('calm', 1, 0);
    this.show();
    this.root.scale.setScalar(look.height / 1.775);
  }

  /** 从骨盆往外，算出每个关节在哪 */
  chain() {
    for (let i = 1; i < MOVING.length; i++) {
      const p = this.parent[i];
      this.pos[i].copy(this.rest[i]).sub(this.rest[p]).applyQuaternion(this.rot[p]).add(this.pos[p]);
    }
  }

  /** 把姿势写进骨头。先调 chain() */
  apply() {
    for (let i = 0; i < MOVING.length; i++) {
      this.bones[i].position.copy(this.pos[i]);
      this.bones[i].quaternion.copy(this.rot[i]);
    }
    for (const t of this.twists) {
      // 绕骨头自己拧了多少：上臂、大腿看相对肩和髋，小臂、小腿看手和脚
      if (t.part === (t.reverse ? -0.88 : 0) || t.state.angle !== t.state.angle) {
        q0.copy(this.rot[t.reverse ? t.from : t.at]).invert().multiply(this.rot[t.reverse ? t.at : t.child]);
        let a = 2 * Math.atan2(q0.x * t.axis.x + q0.y * t.axis.y + q0.z * t.axis.z, q0.w);
        a -= Math.round((a - t.state.angle) / (2 * Math.PI)) * 2 * Math.PI;
        if (Math.abs(a) > 4.2) a -= Math.sign(a) * 2 * Math.PI;
        t.state.angle = a;
      }
      t.bone.quaternion.copy(this.rot[t.at]).multiply(q1.setFromAxisAngle(t.axis, t.state.angle * t.part));
      t.bone.position.copy(this.pos[t.at]);
    }
    this.racket.position.copy(this.gripAt).applyQuaternion(this.rot[B.RightHand]).add(this.pos[B.RightHand]);
  }

  /** 第一人称：不画自己的头和躯干，影子还在 */
  headless(on: boolean) {
    this.hidden = on;
    this.show();
  }

  private show() {
    for (const name in this.meshes) {
      const hair = name.startsWith('hair-');
      const worn = hair ? name === `hair-${this.look.cut}` : name === 'band' ? this.look.cut === 'band' : true;
      const off = this.hidden && (hair || name === 'head' || name === 'band' || name === 'shirt' || name === 'trim' || name === 'hem');
      const [mesh, ink] = this.meshes[name];
      mesh.visible = worn;
      mesh.material = off ? HIDDEN : this.materials[hair ? 'hair' : name];
      if (ink) ink.visible = worn && !off;
    }
  }

  /** 拍子上离握拍点 reach 米的地方，人自己的坐标 */
  sweet(out = v0, reach = 0.47) {
    return out.set(0, reach, 0).applyQuaternion(this.racket.quaternion).add(this.racket.position);
  }

  /** 同上，换成场地坐标 */
  world(out: THREE.Vector3, reach: number) {
    this.root.updateMatrix();
    return this.sweet(out, reach).applyMatrix4(this.root.matrix);
  }
}

const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
