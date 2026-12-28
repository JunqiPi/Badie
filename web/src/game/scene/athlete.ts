// 球员：读 athlete.bin（scripts/game/athlete.py 做的），搭骨架，上色。姿势由 mover.ts 每帧给。
//
// 每根骨头直接存“从站姿转了多少”（世界朝向），位置从骨盆一路往外算。骨头在 three 里全部平放，不套父子

import * as THREE from 'three';
import { PRINTS } from '../kit.ts';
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
  private arms: THREE.SkinnedMesh[] = [];
  private cut: () => void;
  face: Face;
  look: Look;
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
      }, shirt: () => toon('#fff', { shade: cloth, dyed: 1 }), trim: () => toon('#fff', { shade: cloth }),
      hem: () => toon('#fff', { shade: cloth }), shorts: () => toon('#fff', { shade: cloth }), shortsTrim: () => toon('#fff', { shade: cloth }), sock: () => toon('#fff', { shade: cloth }),
      upper: () => toon('#fff', { shade: cloth, gloss: 0.25, dyed: 2 }), sole: () => toon('#fff', { shade: cloth, dyed: 3 }), lace: () => toon('#fff', { shade: cloth }), band: () => toon('#fff', { shade: cloth }), hair: () => toon('#fff', { shade: '#6f6794', wrap: 0.5, gloss: 0.035 }),
    };
    // 第一人称只画手臂：把手臂和袖子单独切出来。用不到第一人称就不做
    this.cut = () => {
      for (const name of ['skin', 'shirt', 'trim']) {
        const g = limbs(asset.parts.get(name)!, head, name === 'shirt');
        const line = inked();
        this.lines.push(line);
        for (const m of [this.materials[name], line]) {
          const arm = new THREE.SkinnedMesh(g, m);
          arm.frustumCulled = false;
          this.root.add(arm);
          arm.bind(skeleton, new THREE.Matrix4());
          this.arms.push(arm);
        }
      }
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
    const dye = (name: string, color: string) => this.materials[name].uniforms.dye.value.set(color);
    // 纯黑的布会和墨线糊成一团：提亮一点
    const lift = (color: string) => (color === '#17140f' ? '#2b2733' : color);
    const print = look.dye ? PRINTS.indexOf(look.print ?? 'plain') : 0;
    set('shirt', lift(look.shirt));
    dye('shirt', look.dye || look.shirt);
    this.materials.shirt.uniforms.print.value = print;
    set('hem', print === 1 ? look.dye! : lift(look.shirt));
    set('trim', look.trim);
    set('shorts', lift(look.shorts));
    set('shortsTrim', look.shorts === look.trim ? look.shirt : look.trim);
    set('sock', '#ffffff');
    // 没有专门配过色的鞋：第二个颜色跟着球衣走，和鞋面一样就换成墨色
    const second = [look.accent, look.dye, look.shirt, look.trim, '#17140f'].find((c) => c && c !== look.shoes)!;
    set('upper', lift(look.shoes));
    dye('upper', lift(second));
    set('sole', '#ffffff');
    dye('sole', look.gum ?? '#e0a15e');
    set('lace', look.shoes === '#17140f' || look.shoes === '#7b5cff' ? '#ffffff' : '#17140f');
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

  /** 第一人称：只画自己的手臂和球拍，影子还是整个人的 */
  headless(on: boolean) {
    this.hidden = on;
    if (on && !this.arms.length) this.cut();
    this.show();
  }

  private show() {
    for (const name in this.meshes) {
      const hair = name.startsWith('hair-');
      const worn = hair ? name === `hair-${this.look.cut}` : name === 'band' ? this.look.cut === 'band' : true;
      const off = this.hidden;
      const [mesh, ink] = this.meshes[name];
      mesh.visible = worn;
      mesh.material = off ? HIDDEN : this.materials[hair ? 'hair' : name];
      if (ink) ink.visible = worn && !off;
    }
    for (const a of this.arms) a.visible = this.hidden;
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

/** 把两只手臂从身上切下来：上臂三成的地方一刀切齐，lid 给断口封上底 */
function limbs(g: THREE.BufferGeometry, head: Header, lid: boolean) {
  const { position: from, skinIndex: bone, skinWeight: weight } = g.attributes;
  const n = from.count;
  const spots: number[] = [...(from.array as Float32Array)];
  const index: number[] = [];
  const rides = new Map<number, number>();
  const lids: { ids: number[]; at: THREE.Vector3; axis: THREE.Vector3 }[] = [];
  const p = new THREE.Vector3();
  for (const side of ['Left', 'Right']) {
    const mine = head.bones.map((b) => b.name.startsWith(side) && /^(Left|Right)(Arm|ForeArm|Hand)/.test(b.name));
    const at = new THREE.Vector3(...head.bones.find((b) => b.name === `${side}Arm`)!.at);
    const axis = new THREE.Vector3(...head.bones.find((b) => b.name === `${side}ForeArm`)!.at).sub(at);
    at.addScaledVector(axis, 0.3);
    axis.normalize();
    const past = (v: number) => p.fromBufferAttribute(from, v).sub(at).dot(axis);
    const held = (v: number) => {
      let sum = 0;
      for (let k = 0; k < 4; k++) if (mine[bone.getComponent(v, k)]) sum += weight.getComponent(v, k);
      return sum > 0.2;
    };
    // 刀口上的点 → 跟着哪个手臂上的点动
    const edge = new Map<number, number>();
    const tri = g.index!.array;
    for (let i = 0; i < tri.length; i += 3) {
      const t = [tri[i], tri[i + 1], tri[i + 2]];
      if (!t.every(held) || t.every((v) => past(v) <= 0)) continue;
      index.push(...t);
      // 跨在刀口上的三角形：里面那头挪到刀口上，边就是齐的
      const arm = t.reduce((a, b) => (past(b) > past(a) ? b : a));
      for (const v of t) if (past(v) < 0 && !(past(edge.get(v) ?? v) > past(arm))) edge.set(v, arm);
    }
    // 腋下那几个点离手臂远，收回来，断口才是圆的
    const off = [...edge.keys()].map((v) => {
      const short = past(v);
      return [v, p.fromBufferAttribute(from, v).addScaledVector(axis, -short).sub(at).clone()] as const;
    });
    const wide = off.map(([, q]) => q.length()).sort((a, b) => a - b)[off.length >> 1] * 1.15;
    for (const [v, q] of off) q.clampLength(0, wide).add(at).toArray(spots, v * 3);
    for (const [v, arm] of edge) rides.set(v, arm);
    lids.push({ ids: [...edge.keys()], at, axis });
  }
  const source = Array.from({ length: n }, (_, i) => i);
  const flat = new Map<number, THREE.Vector3>();
  if (lid) {
    for (const { ids, at, axis } of lids) {
      if (ids.length < 3) continue;
      const u = new THREE.Vector3(0, 0, 1).cross(axis).normalize();
      const w = u.clone().cross(axis);
      const spot = (v: number) => new THREE.Vector3().fromArray(spots, v * 3);
      const angle = (v: number) => Math.atan2(spot(v).sub(at).dot(w), spot(v).sub(at).dot(u));
      const round = ids.map((v) => [angle(v), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      const middle = round.reduce((s, v) => s.add(spot(v)), new THREE.Vector3()).divideScalar(round.length);
      const out = axis.clone().negate();
      const add = (v: number, q: THREE.Vector3) => {
        flat.set(source.length, out);
        spots.push(q.x, q.y, q.z);
        return source.push(v) - 1;
      };
      const hub = add(round[0], middle);
      const rim = round.map((v) => add(v, spot(v)));
      rim.forEach((a, i) => {
        const b = rim[(i + 1) % rim.length];
        const [A, C] = [a, b].map((v) => new THREE.Vector3().fromArray(spots, v * 3).sub(middle));
        if (A.cross(C).dot(out) > 0) index.push(hub, a, b);
        else index.push(hub, b, a);
      });
    }
  }
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(spots), 3));
  for (const name in g.attributes) {
    if (name === 'position') continue;
    const a = g.attributes[name] as THREE.BufferAttribute;
    const size = a.itemSize;
    const data = new (a.array.constructor as Float32ArrayConstructor)(source.length * size);
    const bones = name.startsWith('skin');
    source.forEach((v, i) => {
      const u = bones ? (rides.get(v) ?? v) : v;
      for (let k = 0; k < size; k++) data[i * size + k] = a.array[u * size + k];
      const f = flat.get(i);
      if (f && name === 'normal') [f.x, f.y, f.z].forEach((x, k) => (data[i * size + k] = Math.round(x * 127)));
      if (f && name === 'line') data[i] = 0;
    });
    cut.setAttribute(name, new THREE.BufferAttribute(data, size, a.normalized));
  }
  cut.setIndex(index);
  return cut;
}

const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
