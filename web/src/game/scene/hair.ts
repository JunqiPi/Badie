// 头发：刘海一块、后发一块，随便搭。每块是一个小文件（scripts/game/hair.py 做的），用到才下载。
// 短的跟着 athlete.ts 里那根弹簧晃；长的有自己的骨头链，算法在 strands.ts。

import * as THREE from 'three';
import { hairOf } from '../features.ts';
import type { Look } from '../rivals.ts';
import { type Athlete, type AthleteAsset, B, type Bone, decode, unzip } from './athlete.ts';
import { CAPSULE, type ChainShape, type Strand, strand, swing, whereabouts } from './strands.ts';

/** 文件头里的一条链子：是第几根到第几根骨头，最后一根指到哪 */
interface Link { bones: number[]; end: [number, number, number]; radius: number[]; speed: number; damp: number; air: number }
export interface HairPiece extends AthleteAsset {
  links: Link[];
  /** 两边推光了：头皮上画青茬 */
  shaved: number;
}

/** 一块头发只下载一次，两个人共用 */
export class HairStore {
  private folder: string;
  private wanted = new Map<string, Promise<HairPiece>>();
  private here = new Map<string, HairPiece>();
  constructor(folder: string) {
    this.folder = folder;
  }
  /** 已经到了的 */
  now = (name: string) => this.here.get(name);
  get(name: string): Promise<HairPiece> {
    let p = this.wanted.get(name);
    if (!p) {
      p = unzip(`${this.folder}${name}.bin`).then((buffer) => {
        const { head, parts, lite } = decode(buffer);
        const { links = [], shaved = 0 } = head as unknown as Partial<HairPiece>;
        const piece = { head, parts, lite, links, shaved };
        this.here.set(name, piece);
        return piece;
      });
      // 没下载成功的不记住，下次再试
      p.catch(() => this.wanted.delete(name));
      this.wanted.set(name, p);
    }
    return p;
  }
}

/** 挡头发的身体：从哪根骨头的哪儿到哪根骨头的哪儿、多粗。坐标是站姿时的（米） */
export type Block = [Bone, number, number, number, Bone, number, number, number, number];
const BLOCKS: Block[] = [
  ['Head', 0, 1.712, -0.022, 'Head', 0, 1.7, 0.01, 0.088],
  ['Neck1', 0, 1.44, -0.075, 'Neck2', 0, 1.575, -0.022, 0.062],
  ['LeftShoulder', 0.145, 1.402, -0.062, 'Neck1', 0.055, 1.452, -0.056, 0.057],
  ['RightShoulder', -0.145, 1.402, -0.062, 'Neck1', -0.055, 1.452, -0.056, 0.057],
  ['Chest', 0.07, 1.375, -0.078, 'Spine2', 0.06, 1.12, -0.066, 0.106],
  ['Chest', -0.07, 1.375, -0.078, 'Spine2', -0.06, 1.12, -0.066, 0.106],
];

interface Chain { strand: Strand; still: Strand; bones: THREE.Bone[]; rest: THREE.Vector3[]; link: Link; spots: number[][] }

const q0 = new THREE.Quaternion();
const v0 = new THREE.Vector3();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const m0 = new THREE.Matrix4();
const back = new THREE.Matrix4();

export class Hair {
  private man: Athlete;
  private store: HairStore;
  private head: THREE.Bone;
  private skin: THREE.Material;
  private line: THREE.Material;
  private thin?: THREE.Material;
  private meshes: { own: THREE.Material; mesh: THREE.SkinnedMesh; ink: THREE.SkinnedMesh; thin?: THREE.SkinnedMesh; full: THREE.BufferGeometry; lite?: THREE.BufferGeometry }[] = [];
  private pieces: { skeleton: THREE.Skeleton; at: number[][] }[] = [];
  private chains: Chain[] = [];
  /** 潮玩人物的身体另有一套，写在模型文件里 */
  private blocks: Block[];
  private caps: Float64Array;
  /** 每根胶囊现在多粗：胖瘦不一样 */
  private thick: number[];
  private ends: { bone: number; at: THREE.Vector3 }[][] = [];
  private frame = new Float64Array(12);
  private key = '';
  private hidden: THREE.Material | null = null;
  private saving = false;
  /** 两边有没有推光；换好以后告诉外面 */
  shaved = 0;
  onChange: () => void = () => {};
  /** 这一次要换的到齐了没有 */
  ready: Promise<void> = Promise.resolve();

  constructor(man: Athlete, store: HairStore, head: THREE.Bone, skin: THREE.Material, line: THREE.Material, thin?: THREE.Material) {
    this.man = man;
    this.store = store;
    this.head = head;
    this.skin = skin;
    this.line = line;
    this.thin = thin;
    this.blocks = man.asset.head.blocks ?? BLOCKS;
    this.caps = new Float64Array(this.blocks.length * CAPSULE);
    this.thick = this.blocks.map((b) => b[8]);
  }

  /** 换发型。新的没下载完之前还是旧的，不闪光头 */
  wear(look: Look) {
    const { front, back: behind } = hairOf(look);
    const names = [front && `front-${front}`, behind && `back-${behind}`].filter(Boolean) as string[];
    const key = names.join('/');
    if (key === this.key) return;
    this.key = key;
    const here = names.map(this.store.now);
    if (here.every(Boolean)) {
      this.put(here as HairPiece[], !front, !behind && !!front);
      this.ready = Promise.resolve();
      return;
    }
    this.ready = Promise.all(names.map((n) => this.store.get(n))).then((pieces) => {
      if (this.key === key) this.put(pieces, !front, !behind && !!front);
    }).catch(() => {
      // 断网：头上还是原来的，下次再换时重试
      if (this.key === key) this.key = '';
    });
  }

  /** open：没有刘海，后发自己带的那片头顶要画出来；bare：只有刘海没有后发，两边算推光 */
  private put(pieces: HairPiece[], open: boolean, bare: boolean) {
    const { root } = this.man;
    for (const m of this.meshes) root.remove(m.mesh, m.ink);
    for (const c of this.chains) root.remove(...c.bones);
    for (const p of this.pieces) p.skeleton.dispose();
    this.meshes = [];
    this.chains = [];
    this.pieces = [];
    this.shaved = bare ? 1 : Math.max(0, ...pieces.map((p) => p.shaved));
    for (const piece of pieces) {
      const list = piece.head.bones.map((b, i) => {
        if (!i) return this.head;
        const bone = new THREE.Bone();
        bone.position.fromArray(b.at);
        root.add(bone);
        return bone;
      });
      const skeleton = new THREE.Skeleton(list, list.map(() => new THREE.Matrix4()));
      this.pieces.push({ skeleton, at: piece.head.bones.map((b) => b.at) });
      for (const link of piece.links) {
        const spots = [...link.bones.map((b) => piece.head.bones[b].at), link.end];
        const shape: ChainShape = { at: new Float64Array(spots.length * 3), radius: new Float64Array(spots.length), speed: link.speed, damp: link.damp, air: link.air };
        this.chains.push({ strand: strand(shape), still: strand(shape), bones: link.bones.map((b) => list[b]), rest: link.bones.map((_, i) => v0.fromArray(spots[i + 1]).sub(v1.fromArray(spots[i])).normalize().clone()), link, spots });
      }
      for (const [name, full] of piece.parts) {
        if (name === 'top' && !open) continue;
        const make = (m: THREE.Material) => {
          const mesh = new THREE.SkinnedMesh(full, m);
          mesh.frustumCulled = false;
          root.add(mesh);
          mesh.bind(skeleton, new THREE.Matrix4());
          return mesh;
        };
        const own = this.man.materials[name] ?? this.skin;
        const one: (typeof this.meshes)[number] = { own, mesh: make(own), ink: make(this.line), full, lite: piece.lite.get(name) };
        one.mesh.castShadow = true;
        // 潮玩人物：发束之间再有一层细线，挂在外圈底下
        if (this.thin) {
          one.thin = new THREE.SkinnedMesh(full, this.thin);
          one.thin.frustumCulled = false;
          one.ink.add(one.thin);
          one.thin.bind(skeleton, new THREE.Matrix4());
        }
        this.meshes.push(one);
      }
    }
    this.fit();
    this.hang();
    this.show(this.hidden);
    this.lite = this.saving;
    this.onChange();
  }

  /** 头的大小、身子的胖瘦变了：发型套到新的头上，挡头发的身体也重新量一遍 */
  fit() {
    const { skull, rest, own, shaped } = this.man;
    const onto = (out: THREE.Vector3, at: ArrayLike<number>) => out.set(at[0] * skull.scale + skull.x, at[1] * skull.scale + skull.y, at[2] * skull.scale + skull.z);
    m0.makeScale(skull.scale, skull.scale, skull.scale).setPosition(skull.x, skull.y, skull.z);
    for (const { mesh, ink, thin } of this.meshes) for (const m of [mesh, ink, thin]) m?.bindMatrix.copy(m0);
    for (const { skeleton, at } of this.pieces) skeleton.boneInverses.forEach((m, i) => (i ? onto(v0, at[i]) : v0.copy(rest[B.Head]), m.makeTranslation(-v0.x, -v0.y, -v0.z)));
    for (const { strand: s, link, spots } of this.chains) {
      spots.forEach((p, i) => {
        onto(v0, p).sub(rest[B.Head]).toArray(s.shape.at as Float64Array, i * 3);
        (s.shape.radius as Float64Array)[i] = link.radius[i] * skull.scale;
      });
      s.fresh = true;
    }
    this.ends = this.blocks.map(([a, ax, ay, az, b, bx, by, bz], i) => ([[a, ax, ay, az], [b, bx, by, bz]] as [Bone, number, number, number][]).map(([bone, x, y, z]) => {
      const at = new THREE.Vector3(x, y, z);
      return { bone: B[bone], at: i ? at.sub(own[B[bone]]) : onto(at, [x, y, z]).sub(rest[B.Head]) };
    }));
    // 身上贴着每根胶囊的那些点，比标准身材往外挪了多少。挪得多的说话份量重，头发才不会陷进最鼓的那块
    const sum = this.blocks.map(() => [0, 0]);
    if (this.blocks === BLOCKS) for (const name of ['shirt', 'skin']) {
      const g = shaped.get(name);
      if (!g) continue;
      const from = g.attributes.still.array, to = g.attributes.position.array;
      for (let p = 0; p < from.length; p += 3) {
        if (from[p + 1] < 1.1) continue;
        for (let i = 1; i < BLOCKS.length; i++) {
          const [a, ax, ay, az, , bx, by, bz, wide] = BLOCKS[i];
          const lx = bx - ax, ly = by - ay, lz = bz - az;
          const u = Math.min(1, Math.max(0, ((from[p] - ax) * lx + (from[p + 1] - ay) * ly + (from[p + 2] - az) * lz) / (lx * lx + ly * ly + lz * lz)));
          v0.set(from[p] - ax - lx * u, from[p + 1] - ay - ly * u, from[p + 2] - az - lz * u);
          const far = v0.length();
          if (Math.abs(far - wide) > 0.015 || v0.z > 0) continue;
          v1.set(to[p] - from[p], to[p + 1] - from[p + 1], to[p + 2] - from[p + 2]).sub(rest[B[a]]).add(own[B[a]]);
          const more = v0.dot(v1) / far;
          sum[i][0] += more * Math.abs(more);
          sum[i][1] += Math.abs(more);
        }
      }
    }
    this.thick = this.blocks.map((b, i) => (i ? b[8] + (sum[i][1] ? sum[i][0] / sum[i][1] : 0) : b[8] * skull.scale));
  }

  /** 第一人称：不画，只留影子 */
  show(hidden: THREE.Material | null) {
    this.hidden = hidden;
    for (const m of this.meshes) {
      m.mesh.material = hidden ?? m.own;
      m.ink.visible = !hidden;
    }
  }

  set lite(on: boolean) {
    this.saving = on;
    for (const m of this.meshes) {
      m.mesh.geometry = m.ink.geometry = (on && m.lite) || m.full;
      if (m.thin) m.thin.geometry = m.ink.geometry;
    }
  }

  /** 站着不动会垂成什么样，直接摆好：拍照、出小图用。不碰正在晃的那一份，拍完调 place() 摆回来 */
  hang() {
    if (!this.chains.length) return;
    this.man.root.updateMatrix();
    this.gauge();
    for (const { still } of this.chains) {
      still.fresh = true;
      swing(still, this.frame, this.caps, this.blocks.length, 0);
    }
    this.place(true);
  }

  /** 往前走 dt 秒。人的姿势和位置都定好以后调；root 的矩阵要是新的 */
  sway(dt: number) {
    if (!this.chains.length) return;
    this.gauge();
    for (const c of this.chains) swing(c.strand, this.frame, this.caps, this.blocks.length, dt);
    this.place();
  }

  /** 头和身体现在在哪（世界坐标） */
  private gauge() {
    const { root, pos, rot } = this.man;
    m0.compose(this.head.position, this.head.quaternion, v0.set(1, 1, 1)).premultiply(root.matrix);
    const e = m0.elements;
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) this.frame[k * 3 + j] = e[k * 4 + j];
    for (let i = 0; i < this.blocks.length; i++) {
      for (let k = 0; k < 2; k++) {
        const { bone, at } = this.ends[i][k];
        v0.copy(at).applyQuaternion(rot[bone]).add(pos[bone]).applyMatrix4(root.matrix).toArray(this.caps, i * CAPSULE + k * 3);
      }
      this.caps[i * CAPSULE + 6] = this.thick[i] * root.scale.y;
    }
  }

  /** 算好的位置写进骨头 */
  place(still = false) {
    back.copy(this.man.root.matrix).invert();
    for (const c of this.chains) {
      const s = still ? c.still : c.strand;
      if (s.fresh) continue;
      whereabouts(s, 0, v1).applyMatrix4(back);
      for (let i = 0; i < c.bones.length; i++) {
        whereabouts(s, i + 1, v2).applyMatrix4(back);
        const bone = c.bones[i];
        bone.position.copy(v1);
        // 这一节原来朝哪、现在朝哪，差的那一点转角加在头的朝向上
        v0.copy(c.rest[i]).applyQuaternion(this.head.quaternion);
        q0.setFromUnitVectors(v0, v1.subVectors(v2, v1).normalize());
        bone.quaternion.copy(q0).multiply(this.head.quaternion);
        v1.copy(v2);
      }
    }
  }
}
