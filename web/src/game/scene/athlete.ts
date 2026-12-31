// 球员：读 athlete.bin（scripts/game/athlete.py 做的），搭骨架，上色。姿势由 mover.ts 每帧给。
//
// 每根骨头直接存“从站姿转了多少”（世界朝向），位置从骨盆一路往外算。骨头在 three 里全部平放，不套父子

import * as THREE from 'three';
import { SIZE } from '../style.ts';
import { PRINTS } from '../kit.ts';
import type { Look } from '../rivals.ts';
import { Face } from './face.ts';
import { type Block, Hair, HairStore } from './hair.ts';
import { INNER, outside, palette, dyeHair, plum, pop, PLUM, RIM } from './pop.ts';
import { PopFace } from './popface.ts';
import { Closet, PopShapes } from './popwear.ts';
import { type HemData, Skirt } from './skirt.ts';
import { type Body, Shapes, type Skull, STANDARD } from './shape.ts';
import { inked, toon, type Toon } from './toon.ts';

export const MOVING = [
  'Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightLeg', 'RightShin', 'RightFoot', 'RightToeBase',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase',
] as const;
export type Bone = (typeof MOVING)[number];
export const B = Object.fromEntries(MOVING.map((n, i) => [n, i])) as Record<Bone, number>;

export interface Header {
  bones: { name: string; parent: number; at: [number, number, number] }[];
  moving: number;
  lo: [number, number, number];
  size: number;
  grip: [number, number, number];
  face: { eye: number[]; mouth: number[]; centre: number[]; span?: number };
  parts: { name: string; at: number; count: number; indices: number; lite?: number }[];
  /** 3：每个点多 4 个字节 paint = 折痕、遮蔽、缝线、泛红；多一份省面数的索引；按差值分字节存。观众那个文件没有版本号 */
  version?: number;
  /** 潮玩人物：画法在 pop.ts。base 是录动作的那副标准骨架，blocks 是挡头发的身体，colours 是衣服调色板每一格的名字 */
  pop?: number;
  base?: [number, number, number][];
  blocks?: Block[];
  colours?: string[];
  /** 裙骨排在骨头的最后，每条链子两根 */
  skirt?: HemData;
}

export interface AthleteAsset {
  head: Header;
  parts: Map<string, THREE.BufferGeometry>;
  /** 同样的点，三成的三角形：远处的人和弱一点的手机用 */
  lite: Map<string, THREE.BufferGeometry>;
  /** 头发另外放，用到才下载 */
  hair?: HairStore;
  /** 体型数据；没有就人人一个身材 */
  shapes?: Shapes | PopShapes;
  /** 潮玩人物的衣服 */
  closet?: Closet;
}

/** 一列一列存的差值，加回来 */
function unpack(bytes: Uint8Array, at: number, rows: number, columns: number, wide: 1 | 2, size: number) {
  const out = wide === 2 ? new Uint16Array(rows * size) : new Uint8Array(rows * size);
  for (let k = 0; k < columns; k++) {
    const from = at + k * wide * rows;
    let sum = 0;
    for (let i = 0; i < rows; i++) {
      sum += wide === 2 ? bytes[from + i] | (bytes[from + rows + i] << 8) : bytes[from + i];
      out[i * size + k] = sum;
    }
  }
  return out;
}

/** 三角形：第一个点记和上一行的差，另两个点记和第一个点的差 */
function fans(bytes: Uint8Array, at: number, rows: number) {
  const out = new Uint16Array(rows * 3);
  let first = 0;
  for (let i = 0; i < rows; i++) {
    first += bytes[at + i] | (bytes[at + rows + i] << 8);
    out[i * 3] = first;
    for (let k = 1; k < 3; k++) out[i * 3 + k] = first + (bytes[at + k * 2 * rows + i] | (bytes[at + (k * 2 + 1) * rows + i] << 8));
  }
  return out;
}

/** 文件自己压过（gzip），到浏览器里再解 */
export async function unzip(url: string): Promise<ArrayBuffer> {
  const reply = await fetch(url);
  if (!reply.ok || !reply.body) throw new Error(`${url} ${reply.status}`);
  return new Response(reply.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** shape：体型文件的地址；观众用不着 */
export async function loadAthlete(url: string, shape?: string): Promise<AthleteAsset> {
  const [buffer, form] = await Promise.all([unzip(url), shape ? unzip(shape) : null]);
  const asset = decode(buffer);
  const hair = new HairStore(url.replace(/[^/]*$/, 'hair/'));
  if (!asset.head.pop) return { ...asset, shapes: form ? new Shapes(form) : undefined, hair };
  const piece = (name: string) => (asset.parts.has(name) ? { full: asset.parts.get(name)!, few: asset.lite.get(name) } : undefined);
  return { ...asset, shapes: new PopShapes(asset.head), hair, closet: new Closet(new HairStore(url.replace(/[^/]*$/, 'wear/')), asset.parts.get('wear')!, asset.lite.get('wear'), piece('shoulders'), piece('arms')) };
}

/** 解开的文件 → 一块一块的模型 */
export function decode(buffer: ArrayBuffer): AthleteAsset {
  const length = new DataView(buffer).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as Header;
  const parts = new Map<string, THREE.BufferGeometry>();
  const lite = new Map<string, THREE.BufferAttribute>();
  for (const p of head.parts) {
    let at = 8 + length + p.at;
    const n = p.count;
    let packed: Uint16Array, normal: Int8Array, joints: Uint8Array, weights: Uint8Array, index: Uint16Array;
    let paint: Uint8Array | null = null;
    if (head.version === 3) {
      const bytes = new Uint8Array(buffer);
      const next = (rows: number, columns: number, wide: 1 | 2, size = columns) => {
        const out = unpack(bytes, at, rows, columns, wide, size);
        at += rows * columns * wide;
        return out;
      };
      packed = next(n, 4, 2) as Uint16Array;
      normal = new Int8Array(next(n, 3, 1, 4).buffer);
      joints = next(n, 4, 1) as Uint8Array;
      weights = next(n, 4, 1) as Uint8Array;
      paint = next(n, 4, 1) as Uint8Array;
      index = fans(bytes, at, p.indices / 3);
      if (p.lite) lite.set(p.name, new THREE.BufferAttribute(fans(bytes, at + p.indices * 2, p.lite / 3), 1));
    } else {
      packed = new Uint16Array(buffer.slice(at, (at += n * 8)));
      normal = new Int8Array(buffer.slice(at, (at += n * 4)));
      joints = new Uint8Array(buffer.slice(at, (at += n * 4)));
      weights = new Uint8Array(buffer.slice(at, (at += n * 4)));
      index = new Uint16Array(buffer.slice(at, at + p.indices * 2));
    }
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
    if (paint) g.setAttribute('paint', new THREE.BufferAttribute(paint, 4, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    // 观众没有描边，这一格记的是“裤子 / 衣服 / 皮肤 / 头发”
    if (p.name === 'fan') g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => line[Math.floor(i / 3)]), 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    parts.set(p.name, g);
  }
  const small = [...lite].map(([name, index]) => {
    const g = parts.get(name)!;
    const s = new THREE.BufferGeometry();
    for (const k in g.attributes) s.setAttribute(k, g.attributes[k]);
    return [name, s.setIndex(index)] as const;
  });
  return { head, parts, lite: new Map(small) };
}

/** 跟着体型变的零件，每个人各有一份点和法线。头发、发带只跟着头放大，不在这儿 */
const SHAPED = ['skin', 'head', 'wear', 'legs', 'shirt', 'trim', 'hem', 'shorts', 'shortsTrim', 'sock', 'upper', 'sole', 'lace'];
/** 权重、三角形、标准站姿的坐标（still）大家共用 */
function ownCopy(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  const { position, normal } = g.attributes;
  out.setAttribute('still', position);
  out.setAttribute('position', new THREE.BufferAttribute((position.array as Float32Array).slice(), 3));
  out.setAttribute('normal', new THREE.BufferAttribute((normal.array as Int8Array).slice(), 4, true));
  return out.setIndex(g.index);
}

/** 衣服上印的字：背后名字和号码，胸口一行小字 */
class Plate {
  private canvas = document.createElement('canvas');
  map: THREE.CanvasTexture;
  private key = '-';
  constructor() {
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.anisotropy = 8;
  }
  draw(name: string, number: string) {
    if (this.key === name + number) return;
    this.key = name + number;
    const c = this.canvas.getContext('2d')!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const font = (px: number) => { c.font = `900 ${px}px Nunito, 'PingFang SC', 'Microsoft YaHei', sans-serif`; };
    font(76);
    c.letterSpacing = '6px';
    c.fillText(name.toUpperCase(), 259, 118, 380);
    c.letterSpacing = '0px';
    font(250);
    c.fillText(number, 256, 300, 330);
    font(44);
    c.fillText('badie', 768 + 118, 118);
    this.map.needsUpdate = true;
  }
}

/** 印字用什么颜色：浅衣服上用墨色，深衣服上用白色 */
const contrast = (shirt: string) => {
  const c = new THREE.Color(shirt);
  return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b > 0.18 ? '#17140f' : '#ffffff';
};

const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion();
const v0 = new THREE.Vector3();
const v1 = new THREE.Vector3();
const m3 = new THREE.Matrix3();
const m4 = new THREE.Matrix4();
const v2 = new THREE.Color();
const v2a = new THREE.Vector3();
const LEGS = [[B.Hips, B.RightLeg, B.RightShin, B.RightFoot], [B.Hips, B.LeftLeg, B.LeftShin, B.LeftFoot]] as const;
const ARMS = [[B.RightArm, B.RightForeArm, B.RightHand], [B.LeftArm, B.LeftForeArm, B.LeftHand]] as const;

/** 会晃的六处：跟得多快（弧度/秒）、最多落后多远（米） */
const LOOSE: [speed: number, most: number][] = [[16, 0.06], [21, 0.032], [21, 0.032], [19, 0.042], [19, 0.042], [23, 0.034]];
const SWAYS: Record<string, 1 | 2 | 3> = { shirt: 1, trim: 1, shorts: 2, shortsTrim: 2, hair: 3 };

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
  private plate = new Plate();
  look: Look;
  hair: Hair;
  private hidden = false;
  /** 标准身材的肩、肘（左边）：贴图和布都按它对位置 */
  private wide = [new THREE.Vector3(), new THREE.Vector3()];
  /** 标准身材的站姿：动作都是这样的人录的 */
  base: THREE.Vector3[] = [];
  /** 模型自己的站姿。潮玩人物腿长头大，和录动作的人不一样；原来的人物就是 base */
  own: THREE.Vector3[] = [];
  /** 脖子短了多少：看脸的镜头是照标准身材的头定的，要往上补这么多 */
  get neck() {
    return this.base[B.Head].y - this.own[B.Head].y;
  }
  /** 自己这副身材的零件，和省面数的那一档 */
  shaped = new Map<string, THREE.BufferGeometry>();
  private slim = new Map<string, THREE.BufferGeometry>();
  /** 潮玩人物现在穿的那一身（没变体型的），和到齐了没有 */
  private worn = new Map<string, THREE.BufferGeometry>();
  private outfit = '';
  clothed: Promise<void> = Promise.resolve();
  private skeleton: THREE.Skeleton;
  private form = '';
  /** 头放大、挪了多少：头发、发带照这个套 */
  skull: Skull = { scale: 1, x: 0, y: 0, z: 0 };
  /** 比标准身材粗了多少（米）：躯干两侧、肚子、后背、大腿、小腿、上臂 */
  thick = [0, 0, 0, 0, 0, 0];
  /** 戴没戴发带 */
  private band = { value: 0 };
  /** 裙子；没有裙骨的模型是空的 */
  private skirt?: Skirt;
  /** 布和头发：六个小弹簧，各追着身上的一个点 */
  private bobs = LOOSE.map(() => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), to: new THREE.Vector3(), lag: new THREE.Vector3(), fresh: true }));

  asset: AthleteAsset;
  private pop: boolean;

  constructor(asset: AthleteAsset, look: Look) {
    this.asset = asset;
    const { head } = asset;
    this.look = look;
    this.pop = Boolean(head.pop);
    this.face = this.pop ? new PopFace(look, { ...head.face, span: head.face.span! }) : new Face(look, head.face);
    const ink = this.pop ? () => plum(7.2, RIM) : inked;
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
    this.own = this.rest.map((v) => v.clone());
    this.base = head.base ? head.base.map((v) => new THREE.Vector3(...v)) : this.own;
    [B.LeftArm, B.LeftForeArm].forEach((b, i) => this.wide[i].copy(this.own[b]));
    const next = { Arm: 'ForeArm', ForeArm: 'Hand', Leg: 'Shin', Shin: 'Foot' } as Record<string, string>;
    const states: Record<string, { angle: number }> = {};
    const hem = head.skirt ? head.bones.length - head.skirt.ends.length * head.skirt.links : head.bones.length;
    if (head.skirt) this.skirt = new Skirt(this, list.slice(hem), head.skirt);
    head.bones.slice(head.moving, hem).forEach((b, i) => {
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
    const skeleton = (this.skeleton = new THREE.Skeleton(list, inverse));
    for (const name of SHAPED) {
      const g = asset.parts.get(name);
      if (!g) continue;
      const mine = ownCopy(g);
      this.shaped.set(name, mine);
      const few = asset.lite.get(name);
      if (!few) continue;
      const lite = new THREE.BufferGeometry();
      for (const k in mine.attributes) lite.setAttribute(k, mine.attributes[k]);
      this.slim.set(name, lite.setIndex(few.index));
    }
    const skin = '#a57a92';
    const cloth = '#8f86b4';
    const make: Record<string, () => Toon> = this.pop ? {
      skin: () => pop('#fff', 'skin'), head: () => pop('#fff', 'skin', { face: { map: this.face.map, eye: head.face.eye[1], span: head.face.span! } }),
      legs: () => this.materials.skin, wear: () => pop('#fff', 'cloth', { wear: head.colours!.length, plate: this.plate.map }), hair: () => pop('#fff', 'hair', { face: { map: this.face.map, eye: head.face.eye[1], span: head.face.span! }, over: true, locks: true }), tip: () => pop('#fff', 'hair', { locks: true }), under: () => pop('#fff', 'hair'), tie: () => pop('#fff', 'cloth'), clip: () => pop('#fff', 'cloth'), band: () => pop('#fff', 'cloth'),
    } : {
      skin: () => toon('#fff', { shade: skin, paint: 1, lined: true }), head: () => {
        const m = toon('#fff', { shade: skin, face: this.face.map, paint: 1 });
        m.uniforms.eye = { value: head.face.eye[1] };
        return m;
      }, shirt: () => toon('#fff', { shade: cloth, dyed: 1, paint: 2, plate: this.plate.map, folded: 1 }), trim: () => toon('#fff', { shade: cloth, paint: 2 }),
      hem: () => toon('#fff', { shade: cloth }), shorts: () => toon('#fff', { shade: cloth, paint: 2, folded: 2 }), shortsTrim: () => toon('#fff', { shade: cloth, paint: 2 }), sock: () => toon('#fff', { shade: cloth, paint: 2 }),
      upper: () => toon('#fff', { shade: cloth, gloss: 0.25, dyed: 2 }), sole: () => toon('#fff', { shade: cloth, dyed: 3 }), lace: () => toon('#fff', { shade: cloth }), band: () => toon('#fff', { shade: cloth }), hair: () => toon('#fff', { shade: '#5d5470', paint: 3 }),
    };
    // 第一人称只画两只手和腕带。用不到第一人称就不做
    this.cut = () => {
      const old = this.arms;
      this.arms = [];
      const made = hands(this.shaped.get('skin')!, head, this.rest);
      ['skin', 'wrist'].forEach((name, i) => {
        const was = old.splice(0, 2);
        if (was.length) {
          was[0].geometry.dispose();
          for (const arm of was) arm.geometry = made[i];
          this.arms.push(...was);
          return;
        }
        const line = this.pop ? plum(2.7) : inked();
        this.lines.push(line);
        for (const m of [this.materials[name], line]) {
          const arm = new THREE.SkinnedMesh(made[i], m);
          arm.frustumCulled = false;
          this.root.add(arm);
          arm.bind(skeleton, new THREE.Matrix4());
          this.arms.push(arm);
        }
      });
      this.cutFor = this.form;
    };
    for (const [name, common] of this.pop ? [...[...asset.parts].filter(([k]) => k !== 'shoulders' && k !== 'arms'), ['legs', asset.parts.get('wear')!] as const] : asset.parts) {
      const geometry = this.shaped.get(name) ?? common;
      const material = (this.materials[name] ??= make[name]());
      const mesh = new THREE.SkinnedMesh(geometry, material);
      // 鞋带、滚边这些小件的影子落在大件的影子里，不用再画一遍
      mesh.castShadow = ['skin', 'head', 'wear', 'legs', 'shirt', 'shorts', 'upper'].includes(name);
      // 身上不接影子：平涂的明暗只看朝向，干净
      mesh.frustumCulled = false;
      this.root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      this.meshes[name] = [mesh];
      if (name === 'lace') continue;
      const line = ink();
      this.lines.push(line);
      this.loosen(line, name);
      const edge = new THREE.SkinnedMesh(geometry, line);
      edge.frustumCulled = false;
      this.root.add(edge);
      edge.bind(skeleton, new THREE.Matrix4());
      this.meshes[name].push(edge);
      if (!this.pop) continue;
      // 里面细的那一层，挂在外圈底下：一起显示、一起藏
      const thin = new THREE.SkinnedMesh(geometry, plum(3.75, INNER[name] ?? 0.018));
      thin.frustumCulled = false;
      edge.add(thin);
      thin.bind(skeleton, new THREE.Matrix4());
      this.meshes[name].push(thin);
      if (name === 'wear' && this.skirt) for (const m of [material, line, thin.material as THREE.ShaderMaterial]) outside(m, this.skirt.legs);
    }
    this.materials.hair = make.hair();
    this.materials.wrist = make.band();
    if (this.pop) for (const name of ['tip', 'tie', 'clip', 'under']) this.materials[name] = make[name]();
    const line = ink();
    this.lines.push(line);
    this.loosen(line, 'hair');
    this.hair = new Hair(this, asset.hair!, this.bones[B.Head], this.materials.hair, line, this.pop ? plum(3.75, INNER.hair) : undefined);
    this.hair.onChange = () => this.show();
    for (const kind in this.materials) this.loosen(this.materials[kind], kind);
    const own = this.materials.skin.uniforms;
    own.collar?.value.copy(this.rest[B.Neck1]).add(v0.set(0, -0.005, 0.05));
    this.materials.shirt?.uniforms.shoulder?.value.copy(this.wide[0]);
    this.materials.shirt?.uniforms.elbow?.value.copy(this.wide[1]);
    this.root.add(this.racket);
    this.racket.scale.setScalar(1 / SIZE);
    this.dress(look);
  }

  /** 会晃的、跟体型走的，都在这儿挂上 */
  private loosen(m: THREE.ShaderMaterial, kind: string) {
    if (this.pop) return;
    if (SHAPED.includes(kind)) m.defines = { ...m.defines, STILL: '' };
    if (!SWAYS[kind]) return;
    m.defines = { ...m.defines, SWAY: SWAYS[kind] };
    m.uniforms.sway = { value: this.bobs.map((b) => b.lag) };
    m.uniforms.swayFrom = { value: this.wide[0] };
    m.uniforms.swayTo = { value: this.wide[1] };
    if (kind === 'hair') m.uniforms.band = this.band;
  }

  /** 布和头发往前走 dt 秒。姿势和位置都定好以后调；一下子换了地方就从头来 */
  sway(dt: number) {
    if (dt <= 0) return;
    this.moving = true;
    this.root.updateMatrix();
    const spots: [at: Bone, to: Bone, far: number][] = [['Hips', 'Spine1', 0], ['LeftArm', 'LeftForeArm', 0.6], ['RightArm', 'RightForeArm', 0.6], ['LeftLeg', 'LeftShin', 0.5], ['RightLeg', 'RightShin', 0.5], ['Head', 'Neck2', -1.4]];
    const steps = Math.min(8, Math.ceil(dt / 0.006));
    const h = Math.min(dt, 0.05) / steps;
    m3.setFromMatrix4(this.root.matrix).invert();
    this.bobs.forEach((b, i) => {
      const [at, to, far] = spots[i];
      const [speed, most] = LOOSE[i];
      v0.lerpVectors(this.pos[B[at]], this.pos[B[to]], far).applyMatrix4(this.root.matrix);
      if (b.fresh || b.to.distanceToSquared(v0) > 0.36) {
        b.p.copy(b.to.copy(v0));
        b.v.set(0, 0, 0);
        b.fresh = false;
      }
      v1.copy(v0).sub(b.to).divideScalar(dt);
      b.to.copy(v0);
      for (let k = 0; k < steps; k++) {
        // 弹簧拉着；阻尼大半跟着身体走、一小半是空气，跑起来衣服才会往后飘
        const q = (x: 'x' | 'y' | 'z') => { b.v[x] += h * (speed * speed * (b.to[x] - v1[x] * h * (steps - 1 - k) - b.p[x]) - 0.8 * speed * (b.v[x] - 0.8 * v1[x])); b.p[x] += h * b.v[x]; };
        q('x'); q('y'); q('z');
      }
      b.lag.copy(b.p).sub(b.to);
      b.lag.multiplyScalar(most / (most + b.lag.length())).applyMatrix3(m3);
    });
    this.hair.sway(dt);
    this.skirt?.sway(dt);
  }

  dress(look: Look) {
    this.look = this.face.look = look;
    this.skirt?.wear(look.bottom);
    this.reshape(look);
    const set = (name: string, color: string) => this.materials[name].uniforms.color.value.set(color);
    set('skin', look.skin);
    set('head', look.skin);
    if (this.pop) {
      const colours = palette(look);
      this.asset.head.colours!.forEach((name, i) => this.materials.wear.uniforms.colours.value[i].set(colours[name]));
      dyeHair(this.materials.hair, look.hair);
      dyeHair(this.materials.tip, look.streak?.replace('tip:', '') ?? look.hair);
      set('tie', look.trim);
      set('clip', colours.patch);
      // 推短的两边：发色往深紫里压
      this.materials.under.uniforms.color.value.set(look.hair).lerp(v2.set('#33163f'), 0.95);
      set('wrist', look.accent ?? look.trim);
      const u = this.materials.wear.uniforms;
      u.print.value = look.dye ? PRINTS.indexOf(look.print ?? 'plain') : 0;
      u.dye.value.set(look.dye || look.shirt);
      u.plateColor.value.set(contrast(look.shirt) === '#ffffff' ? '#fff1e2' : PLUM);
      this.plate.draw(look.name ?? '', look.number ?? '');
      this.put(look);
      this.hair.wear(look);
      this.face.draw('calm', 1, 0);
      this.show();
      this.root.scale.setScalar((look.height / STANDARD) * SIZE);
      return;
    }
    const dye = (name: string, color: string) => this.materials[name].uniforms.dye.value.set(color);
    // 纯黑的布会和墨线糊成一团：提亮一点
    const lift = (color: string) => (color === '#17140f' ? '#2b2733' : color);
    const print = look.dye ? PRINTS.indexOf(look.print ?? 'plain') : 0;
    set('shirt', lift(look.shirt));
    dye('shirt', look.dye || look.shirt);
    this.materials.shirt.uniforms.print.value = print;
    if (this.materials.hem) set('hem', print === 1 ? look.dye! : lift(look.shirt));
    set('trim', look.trim);
    this.plate.draw(look.name ?? '', look.number ?? '');
    this.materials.shirt.uniforms.plateColor.value.set(contrast(look.shirt));
    set('shorts', lift(look.shorts));
    set('shortsTrim', look.shorts === look.trim ? look.shirt : look.trim);
    set('wrist', lift(look.shirt));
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
    // 金发、棕发的暗面偏暖，黑发、灰发、蓝发绿发的暗面偏紫
    hair.getHSL(l);
    const warm = l.h < 0.17 || l.h > 0.95 ? Math.min(1, l.s * 1.6) * Math.min(1, l.l * 6) : 0;
    this.materials.hair.uniforms.shade.value.set('#a79fcb').lerp(v2.set('#c07f63'), warm);
    // 挑染：直接写颜色是挑几束，前面带 tip: 是染发梢
    const [dyed, tips] = look.streak?.startsWith('tip:') ? [look.streak.slice(4), 2] : [look.streak, 1];
    this.materials.hair.uniforms.streaks.value = dyed ? tips : 0;
    if (dyed) this.materials.hair.uniforms.streak.value.set(dyed);
    this.materials.head.uniforms.stubble.value.copy(hair);
    this.band.value = look.cut === 'band' ? 1 : 0;
    this.hair.wear(look);
    set('band', look.trim === '#17140f' ? look.shirt : look.trim);
    this.face.draw('calm', 1, 0);
    this.show();
    this.root.scale.setScalar((look.height / STANDARD) * SIZE);
  }

  /** 潮玩人物换衣服：没下载完之前还穿着旧的（刚开始是只有鞋） */
  private put(look: Look) {
    const closet = this.asset.closet!;
    const key = Closet.key(look);
    if (key === this.outfit) return;
    this.outfit = key;
    const wear = (o: NonNullable<ReturnType<Closet['now']>>) => {
      for (const [name, full, few] of [['wear', o.wear, o.wearLite], ['legs', o.legs, o.legsLite]] as const) {
        this.shaped.get(name)?.dispose();
        this.slim.get(name)?.dispose();
        if (full) {
          const mine = ownCopy(full);
          const lite = new THREE.BufferGeometry();
          for (const k in mine.attributes) lite.setAttribute(k, mine.attributes[k]);
          this.shaped.set(name, mine);
          this.slim.set(name, lite.setIndex(few!.index));
          this.worn.set(name, full);
          for (const m of this.meshes[name]) m.geometry = this.saving ? lite : mine;
        } else this.worn.delete(name);
      }
      this.form = '';
      this.reshape(this.look);
      this.show();
    };
    const here = closet.now(key);
    if (here) return wear(here);
    this.clothed = closet.get(key).then((o) => { if (this.outfit === key) wear(o); }).catch(() => { if (this.outfit === key) this.outfit = ''; });
  }

  /** 换体型：自己那份点、法线、骨架重算一遍，原地写，不另占内存。和上次一样就不算 */
  private reshape(look: Look) {
    const { shapes, head, parts } = this.asset;
    const form = JSON.stringify([look.height, look.shape ?? 0]);
    if (!shapes || form === this.form) return;
    this.form = form;
    const body = shapes.body(look) as Body;
    this.skull = body.skull;
    this.thick = body.thick;
    this.rest.forEach((r, i) => r.fromArray(body.rest, i * 3).add(this.own[i]));
    if (body.hem) this.skirt?.fit(body.hem, body.thigh!);
    const first = head.bones.length - (this.skirt?.rest.length ?? 0);
    head.bones.forEach((b, i) => {
      const at = i >= first ? this.skirt!.rest[i - first] : this.rest[i < head.moving ? i : b.parent];
      this.skeleton.boneInverses[i].makeTranslation(-at.x, -at.y, -at.z);
    });
    for (const [name, g] of this.shaped) {
      if (name === 'legs' && !this.worn.has(name)) continue;
      const { position, normal, still } = g.attributes;
      const from = still.array as Float32Array;
      const to = position.array as Float32Array;
      const source = this.worn.get(name) ?? parts.get(name)!;
      if (shapes.has(name, still.count)) shapes.carve(name, body, from, source.attributes.normal.array as Int8Array, to, normal.array as Int8Array, g);
      else if (name === 'upper' || name === 'sole' || name === 'lace') {
        // 鞋不变形，整只跟着脚踝挪
        const k = B.LeftFoot * 3;
        for (let p = 0; p < to.length; p += 3) {
          to[p] = from[p] + body.rest[k] * (from[p] < 0 ? -1 : 1);
          to[p + 1] = from[p + 1] + body.rest[k + 1];
          to[p + 2] = from[p + 2] + body.rest[k + 2];
        }
      }
      position.needsUpdate = normal.needsUpdate = true;
    }
    // 发带是一整块，跟着头放大；头发在 hair.ts 里自己套
    const { scale, x, y, z } = this.skull;
    m4.makeScale(scale, scale, scale).setPosition(x, y, z);
    for (const name in this.meshes) if (!this.shaped.has(name) && !this.pop) for (const m of this.meshes[name]) m.bindMatrix.copy(m4);
    this.materials.head.uniforms.skull.value.set(scale, x, y);
    this.hair.fit();
    if (this.arms.length && this.hidden) this.cut();
  }
  /** 第一人称的手臂是照哪副身材切的 */
  private cutFor = '';

  /** 从骨盆往外，算出每个关节在哪。from：照谁的长短，默认是自己 */
  chain(from = this.rest) {
    for (let i = 1; i < MOVING.length; i++) {
      const p = this.parent[i];
      this.pos[i].copy(from[i]).sub(from[p]).applyQuaternion(this.rot[p]).add(this.pos[p]);
    }
  }

  /** 标准身材的人摆这个姿势，两只脚踝在哪（0 右 1 左） */
  trod = [new THREE.Vector3(), new THREE.Vector3()];
  /** 标准身材的握拍手比自己的手多出去多少：击球前后补上，拍子才碰得到球 */
  gap = new THREE.Vector3();
  /** 代替 chain()：动作是标准身材的人录的，换到自己身上。腿长骨盆就抬高，肚子大手臂就让开。swing：正在击球几成 */
  fit(swing = 0) {
    const { pos, rest, rot, trod, gap } = this;
    this.chain(this.base);
    trod[0].copy(pos[B.RightFoot]);
    trod[1].copy(pos[B.LeftFoot]);
    // 厚底鞋：脚踝比标准身材高
    if (this.pop) trod.forEach((t, k) => { const foot = LEGS[k][3]; t.y += rest[foot].y - this.base[foot].y; });
    gap.copy(pos[B.RightHand]);
    const arms = ARMS.map(([, elbow, hand]) => [this.beside(pos[elbow], new THREE.Vector3(), this.thick[5]), this.beside(pos[hand], new THREE.Vector3(), 0)]);
    // 踩得低的那只脚说了算；两只脚差不多高就各算一半
    let sum = 0;
    let up = 0;
    LEGS.forEach(([hip, leg, shin, foot], k) => {
      const w = Math.exp(-(trod[k].y - Math.min(trod[0].y, trod[1].y)) / 0.06);
      const y = v0.copy(rest[leg]).sub(rest[hip]).applyQuaternion(rot[hip]).y + v0.copy(rest[shin]).sub(rest[leg]).applyQuaternion(rot[leg]).y + v0.copy(rest[foot]).sub(rest[shin]).applyQuaternion(rot[shin]).y;
      up += w * (trod[k].y - pos[0].y - y);
      sum += w;
    });
    pos[0].y += up / sum;
    this.chain();
    ARMS.forEach(([arm, elbow, hand], k) => {
      const [out, far] = arms[k];
      if (out.lengthSq() + far.lengthSq() < 1e-8) return;
      const wrist = v1.copy(pos[hand]).add(far);
      this.aim(arm, elbow, v0.copy(pos[elbow]).add(out));
      pos[elbow].copy(rest[elbow]).sub(rest[arm]).applyQuaternion(rot[arm]).add(pos[arm]);
      this.aim(elbow, hand, wrist);
      pos[hand].copy(rest[hand]).sub(rest[elbow]).applyQuaternion(rot[elbow]).add(pos[elbow]);
    });
    gap.sub(pos[B.RightHand]);
    // 手臂短，伸直了也够不着：差的那截身子送过去
    const line = v0.copy(pos[B.RightHand]).add(gap).sub(pos[B.RightArm]);
    const lack = line.length() - (rest[B.RightArm].distanceTo(rest[B.RightForeArm]) + rest[B.RightForeArm].distanceTo(rest[B.RightHand])) * 0.995;
    if (lack <= 0 || gap.lengthSq() < 1e-8) return;
    line.setLength(Math.min(lack, gap.length()));
    gap.sub(line);
    for (const p of pos) p.addScaledVector(line, swing);
  }
  /** 转一转骨头 i，让它的下一节朝着 to */
  private aim(i: number, next: number, to: THREE.Vector3) {
    v2a.copy(this.rest[next]).sub(this.rest[i]).applyQuaternion(this.rot[i]).normalize();
    this.rot[i].premultiply(q0.setFromUnitVectors(v2a, to.sub(this.pos[i]).normalize()));
  }
  /** 标准身材的人手臂离躯干多近，自己就照样多近：躯干粗了多少，贴着的手臂就往外让多少，离得远的不用让 */
  private beside(p: THREE.Vector3, out: THREE.Vector3, own: number) {
    const [side, front, back] = this.thick;
    if (side + own <= 0 && front <= 0) return out;
    const { pos, rot } = this;
    const low = v0.copy(pos[B.Spine1]).sub(pos[B.Chest]);
    const t = Math.min(1.9, Math.max(0, v1.copy(p).sub(pos[B.Chest]).dot(low) / low.lengthSq()));
    out.copy(p).sub(pos[B.Chest]).addScaledVector(low, -t).applyQuaternion(q0.copy(rot[B.Spine2]).invert());
    out.z += 0.02;
    const far = Math.hypot(out.x / 0.19, out.z / (out.z > 0 ? 0.13 : 0.15)) - 1;
    const near = 1 - Math.min(1, Math.max(0, far / 0.75));
    const w = near * near * (3 - 2 * near);
    const l = Math.hypot(out.x, out.z) || 1;
    return out.set((out.x / l) * Math.max(0, side + own) * w, 0, (out.z / l) * Math.max(0, out.z > 0 ? front : back) * w).applyQuaternion(rot[B.Spine2]);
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
    if (!this.moving) {
      this.hair.hang();
      this.skirt?.hang();
    }
    this.wrinkle();
    this.racket.position.copy(this.gripAt).applyQuaternion(this.rot[B.RightHand]).add(this.pos[B.RightHand]);
  }

  /** 动作拉出来的褶：转身、举手、抬腿各多少 */
  private wrinkle() {
    if (this.pop) return;
    const turned = (from: number, at: number, child: number) => v1.copy(this.rest[child]).sub(this.rest[at]).normalize().applyQuaternion(this.rot[at]).applyQuaternion(q0.copy(this.rot[from]).invert());
    const step = (x: number) => Math.min(1, Math.max(0, x));
    // 胸口的朝向相对骨盆转了多少
    v1.set(0, 0, 1).applyQuaternion(this.rot[B.Chest]).applyQuaternion(q0.copy(this.rot[B.Hips]).invert());
    const twist = Math.max(-1, Math.min(1, Math.atan2(v1.x, v1.z) / 0.62));
    const left = step((turned(B.Chest, B.LeftArm, B.LeftForeArm).y + 0.25) / 0.95), right = step((turned(B.Chest, B.RightArm, B.RightForeArm).y + 0.25) / 0.95);
    const hip = step(Math.max(turned(B.Hips, B.LeftLeg, B.LeftShin).z, turned(B.Hips, B.RightLeg, B.RightShin).z) / 0.7);
    for (const m of [this.materials.shirt, this.materials.shorts]) m.uniforms.pull?.value.set(twist, left, right, hip);
  }

  /** 离得远、机器弱：换成省面数的那一档 */
  set lite(on: boolean) {
    if (on === this.saving) return;
    this.saving = on;
    for (const name in this.meshes) for (const m of this.meshes[name]) m.geometry = (on && (this.slim.get(name) ?? this.asset.lite.get(name))) || (this.shaped.get(name) ?? this.asset.parts.get(name)!);
    this.hair.lite = on;
  }
  private saving = false;
  /** 晃过没有：没有的话（拍小图）头发跟着头原样转 */
  private moving = false;

  /** 第一人称：只画自己的两只手和球拍，影子还是整个人的 */
  headless(on: boolean) {
    this.hidden = on;
    if (on && (!this.arms.length || this.cutFor !== this.form)) this.cut();
    this.show();
  }

  private show() {
    for (const name in this.meshes) {
      const worn = name === 'legs' ? this.worn.has(name) : name !== 'band' || this.look.cut === 'band';
      const off = this.hidden;
      const [mesh, ink] = this.meshes[name];
      mesh.visible = worn;
      mesh.material = off ? HIDDEN : this.materials[name];
      if (ink) ink.visible = worn && !off;
    }
    for (const a of this.arms) a.visible = this.hidden;
    this.hair.show(this.hidden ? HIDDEN : null);
    if (!this.pop) this.materials.head.uniforms.shaved.value = this.hair.shaved;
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

/** 腕带从哪到哪：手肘 = 0，手腕 = 1。手的断口藏在腕带里面 */
const WRIST = [0.66, 0.9] as const;

/** 第一人称只画两只手：小臂在腕带里面切断。镜头在头后面一点，整条手臂会露出断口，像飘着的 */
function hands(g: THREE.BufferGeometry, head: Header, rest: THREE.Vector3[]) {
  const { position: from, skinIndex: bone, skinWeight: weight } = g.attributes;
  const spots = (from.array as Float32Array).slice();
  const index: number[] = [];
  const bands: Bands = { spots: [], bones: [], weights: [], index: [] };
  const p = new THREE.Vector3();
  for (const side of ['Left', 'Right']) {
    const mine = head.bones.map((b) => b.name.startsWith(side) && /^(Left|Right)(ForeArm|Hand)/.test(b.name));
    const elbow = rest[B[`${side}ForeArm` as Bone]];
    const axis = rest[B[`${side}Hand` as Bone]].clone().sub(elbow);
    const at = elbow.clone().addScaledVector(axis, WRIST[0] * 0.6 + WRIST[1] * 0.4);
    const long = axis.length();
    axis.normalize();
    const past = (v: number) => p.fromBufferAttribute(from, v).sub(at).dot(axis);
    const held = (v: number) => {
      let sum = 0;
      for (let k = 0; k < 4; k++) if (mine[bone.getComponent(v, k)]) sum += weight.getComponent(v, k);
      return sum > 0.5;
    };
    const tri = g.index!.array;
    const near = new Set<number>();
    for (let i = 0; i < tri.length; i += 3) {
      const t = [tri[i], tri[i + 1], tri[i + 2]];
      if (!t.every(held)) continue;
      for (const v of t) if (Math.abs(past(v)) < long * 0.3) near.add(v);
      if (t.every((v) => past(v) <= 0)) continue;
      index.push(...t);
      // 跨在刀口上的三角形：里面那头挪到刀口上，边就是齐的
      for (const v of t) {
        const short = past(v);
        if (short < 0) p.fromBufferAttribute(from, v).addScaledVector(axis, -short).toArray(spots, v * 3);
      }
    }
    wrap(bands, g, [...near], elbow, axis, long);
  }
  const cut = new THREE.BufferGeometry();
  for (const name in g.attributes) if (name !== 'position') cut.setAttribute(name, g.attributes[name].clone());
  cut.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  cut.setIndex(index);
  const band = new THREE.BufferGeometry();
  band.setAttribute('position', new THREE.Float32BufferAttribute(bands.spots, 3));
  band.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(bands.bones, 4));
  band.setAttribute('skinWeight', new THREE.Float32BufferAttribute(bands.weights, 4));
  band.setAttribute('line', new THREE.Float32BufferAttribute(new Float32Array(bands.spots.length / 3).fill(1), 1));
  band.setIndex(bands.index);
  band.computeVertexNormals();
  return [cut, band];
}

type Bands = Record<'spots' | 'bones' | 'weights' | 'index', number[]>;
const ROUND = 20;
/** 照着手腕的粗细套一圈毛巾料的腕带：两头收圆，手肘那头封底。每个点跟着最近的皮肤动 */
function wrap(out: Bands, g: THREE.BufferGeometry, near: number[], elbow: THREE.Vector3, axis: THREE.Vector3, long: number) {
  const { position, skinIndex, skinWeight } = g.attributes;
  const u = new THREE.Vector3(0, 0, 1).cross(axis).normalize();
  const w = u.clone().cross(axis);
  // 皮肤上的点：沿着小臂多远、往两边多远
  const spots = near.map((v) => {
    const q = new THREE.Vector3().fromBufferAttribute(position, v).sub(elbow);
    return { v, s: q.dot(axis), x: q.dot(u), y: q.dot(w) };
  });
  const ring = (s: number, thick: number, shrink = 1) => {
    const close = spots.filter((q) => Math.abs(q.s - s) < 0.014);
    const some = close.length > 7 ? close : [...spots].sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s)).slice(0, 12);
    const span = (k: 'x' | 'y') => (Math.min(...some.map((q) => q[k])) + Math.max(...some.map((q) => q[k]))) / 2;
    const [cx, cy] = [span('x'), span('y')];
    const start = out.spots.length / 3;
    for (let i = 0; i < ROUND; i++) {
      const [c, n] = [Math.cos((i / ROUND) * Math.PI * 2), Math.sin((i / ROUND) * Math.PI * 2)];
      const r = (Math.max(...some.map((q) => (q.x - cx) * c + (q.y - cy) * n)) + thick) * shrink;
      const [x, y] = [cx + c * r, cy + n * r];
      const by = some.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b)).v;
      const at = elbow.clone().addScaledVector(axis, s).addScaledVector(u, x).addScaledVector(w, y);
      out.spots.push(at.x, at.y, at.z);
      for (let k = 0; k < 4; k++) {
        out.bones.push(skinIndex.getComponent(by, k));
        out.weights.push(skinWeight.getComponent(by, k));
      }
    }
    return start;
  };
  const [from, to] = [WRIST[0] * long, WRIST[1] * long];
  const rings = [ring(from, 0.002, 0.02), ring(from, 0.002, 0.8), ring(from + 0.002, 0.004), ring(from + 0.008, 0.0075), ring((from + to) / 2, 0.0085), ring(to - 0.008, 0.0075), ring(to - 0.002, 0.004), ring(to, -0.003)];
  for (let k = 1; k < rings.length; k++)
    for (let i = 0; i < ROUND; i++) {
      const j = (i + 1) % ROUND;
      const [a, b, c, d] = [rings[k - 1] + i, rings[k - 1] + j, rings[k] + i, rings[k] + j];
      out.index.push(a, c, b, b, c, d);
    }
}

const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
