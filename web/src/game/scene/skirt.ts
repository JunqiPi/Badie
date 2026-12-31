// 裙子：腰上一圈链子，每条两节。跑起来往后飘，停下来晃一两下，抬腿的时候被大腿顶开。
// 一条链子怎么甩和长头发一样（strands.ts），头换成骨盆，身体换成两条大腿。

import * as THREE from 'three';
import { type Athlete, B, type Bone } from './athlete.ts';
import { CAPSULE, type Strand, strand, swing, whereabouts } from './strands.ts';

/** 模型文件头里的裙子：每条链子末尾（裙边）在哪、每个点多粗、回弹、阻尼、空气阻力 */
export interface HemData { ends: [number, number, number][]; radius: number[]; speed: number; damp: number; air: number }

/** 每条链子几节 */
const LINKS = 2;
/** 旁边两条各带动自己几成：布是连着的 */
const SHARE = 0.28;
/** 大腿多粗，连里面的裤子和布的余量：根上、到膝盖少多少。都是标准身材的几倍 */
const THIGH_TOP = 1.36, THIGH_DROP = 0.24;
/** 一条链子上查四处：上半截偏下、第一节末尾、第二节中间、裙边 */
const SPOTS = 4;
const LEGS: [Bone, Bone][] = [['LeftLeg', 'LeftShin'], ['RightLeg', 'RightShin']];

const v3 = () => new THREE.Vector3();
const [v0, v1, v2, one, two, gap, thigh, knee, joint] = Array.from({ length: 9 }, v3);
const q0 = new THREE.Quaternion();
const back = new THREE.Quaternion();
const m0 = new THREE.Matrix4();
const undo = new THREE.Matrix4();

/** 过了 from 就越来越推不动，最多到 most */
const ease = (x: number, from: number, most: number) => (x <= from ? x : from + (most - from) * (1 - 1 / (1 + (x - from) / (most - from))));

/** 布有自己的硬挺：往外最多掀到 most，往里只让一点，往两边歪一点点。不然跳起来往下落，整圈裙子会翻过去皱成一团 */
function kept(side: THREE.Vector3, rest: THREE.Vector3, now: THREE.Vector3, most: number) {
  const outX = side.z, outZ = -side.x;
  const was = Math.atan2(rest.x * outX + rest.z * outZ, -rest.y);
  let angle = Math.atan2(now.x * outX + now.z * outZ, -now.y) - was;
  // 翻过头顶的算往外翻的
  if (angle < -1.8) angle += 2 * Math.PI;
  angle = was + (angle > 0 ? ease(angle, most * 0.5, most) : -ease(-angle, 0.06, 0.16));
  const lean = now.dot(side), sway = Math.sign(lean) * ease(Math.abs(lean), 0.1, 0.26), flat = Math.sqrt(1 - sway * sway);
  return now.set(side.x * sway + outX * flat * Math.sin(angle), side.y * sway - flat * Math.cos(angle), side.z * sway + outZ * flat * Math.sin(angle));
}

export class Skirt {
  private man: Athlete;
  private bones: THREE.Bone[];
  private many: number;
  private data: HemData;
  private loose: Strand[];
  private still: Strand[];
  /** 站姿时裙骨在哪 */
  readonly rest: THREE.Vector3[];
  /** 第几条第几节，站姿时朝哪、现在相对骨盆转了多少、带上旁边的以后 */
  private way: THREE.Vector3[];
  private turn: THREE.Quaternion[];
  private rot: THREE.Quaternion[];
  /** 每条链子往外掀的轴（相对骨盆），这一刻至少要掀多少（弧度） */
  private hinge: THREE.Vector3[];
  private need: Float64Array;
  /** 站着的时候本来就贴着腿的地方，按站着的时候算 */
  private close: Float64Array;
  private caps = new Float64Array(2 * CAPSULE);
  private frame = new Float64Array(12);
  private thick = 0;
  /** 穿着会晃的下装 */
  on = false;

  constructor(man: Athlete, bones: THREE.Bone[], data: HemData) {
    this.man = man;
    this.bones = bones;
    this.data = data;
    const many = (this.many = data.ends.length);
    const all = <T>(make: () => T) => Array.from({ length: many * LINKS }, make);
    this.rest = all(v3);
    this.way = all(v3);
    this.turn = all(() => new THREE.Quaternion());
    this.rot = all(() => new THREE.Quaternion());
    this.hinge = Array.from({ length: many }, v3);
    this.need = new Float64Array(many);
    this.close = new Float64Array(many * 2 * SPOTS);
    const make = () => {
      const made = Array.from({ length: many }, () => strand({ at: new Float64Array((LINKS + 1) * 3), radius: data.radius, speed: data.speed, damp: data.damp, air: data.air }));
      made.forEach((s, k) => { if (k) s.by = made[k - 1]; });
      return made;
    };
    this.loose = make();
    this.still = make();
  }

  wear(bottom?: string) {
    this.on = bottom === 'skirt' || bottom === 'swing' || bottom === 'bubble';
  }

  /** 身材变了：裙子套到新的胯上，大腿重新量一遍。hem：一圈的点（腰、中间、裙边挨着放） */
  fit(hem: Float64Array, thick: number) {
    const { rest } = this.man;
    const hips = rest[B.Hips];
    const at = (k: number, i: number, out: THREE.Vector3) => out.fromArray(hem, (k * (LINKS + 1) + i) * 3);
    this.thick = thick;
    for (let k = 0; k < this.many; k++) {
      for (let i = 0; i <= LINKS; i++) {
        at(k, i, v0);
        if (i < LINKS) this.rest[k * LINKS + i].copy(v0);
        if (i) this.way[k * LINKS + i - 1].copy(v0).sub(at(k, i - 1, v1)).normalize();
        for (const s of [this.loose[k], this.still[k]]) v1.copy(v0).sub(hips).toArray(s.shape.at as Float64Array, i * 3);
      }
      this.loose[k].fresh = this.still[k].fresh = true;
      at(k, 1, v0).sub(hips);
      // 绕着裙子这一处的切线往外掀
      this.hinge[k].set(-v0.z, 0, v0.x).normalize();
      at(k, 0, joint);
      at(k, 1, one).sub(joint);
      at(k, 2, two).sub(at(k, 1, v0));
      LEGS.forEach(([a, b], leg) => {
        for (let i = 0; i < SPOTS; i++) this.close[(k * 2 + leg) * SPOTS + i] = Math.min(0, this.clear(this.spot(i, one, two), rest[B[a]], rest[B[b]]));
      });
    }
  }

  /** 离大腿表面多远（算上里面的裤子和布的余量） */
  private clear(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
    const l = gap.copy(b).sub(a);
    const u = Math.min(1, Math.max(0, ((p.x - a.x) * l.x + (p.y - a.y) * l.y + (p.z - a.z) * l.z) / l.lengthSq()));
    return Math.hypot(p.x - a.x - l.x * u, p.y - a.y - l.y * u, p.z - a.z - l.z * u) - this.thick * (THIGH_TOP - THIGH_DROP * u);
  }
  private spot(i: number, u: THREE.Vector3, w: THREE.Vector3) {
    v2.copy(joint).addScaledVector(u, i ? 1 : 0.6);
    return i > 1 ? v2.addScaledVector(w, i === 2 ? 0.5 : 1) : v2;
  }

  private worst(k: number, leg: number, angle: number) {
    q0.setFromAxisAngle(this.hinge[k], angle);
    const u = v0.copy(one).applyQuaternion(q0), w = v1.copy(two).applyQuaternion(q0);
    let least = 1;
    for (let i = 0; i < SPOTS; i++) least = Math.min(least, this.clear(this.spot(i, u, w), thigh, knee) - this.close[(k * 2 + leg) * SPOTS + i]);
    return least;
  }
  /** 大腿抬起来，这一条至少要往外掀多少才在大腿外面：物理那一步追不上抬得快的腿，最后再照这个数保一次底 */
  private lift(k: number, leg: number) {
    if (this.worst(k, leg, 0) >= -1e-9) return 0;
    const stride = 0.14;
    for (let i = 1; i <= 14; i++) {
      if (this.worst(k, leg, i * stride) < 0 && i < 14) continue;
      let low = (i - 1) * stride, high = i * stride;
      for (let j = 0; j < 5; j++) {
        const half = (low + high) / 2;
        if (this.worst(k, leg, half) < 0) low = half;
        else high = half;
      }
      return high;
    }
    return 0;
  }

  private gauge() {
    const { root, pos, rot } = this.man;
    m0.compose(pos[B.Hips], rot[B.Hips], v0.set(1, 1, 1)).premultiply(root.matrix);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) this.frame[k * 3 + j] = m0.elements[k * 4 + j];
    LEGS.forEach(([a, b], i) => {
      const c = i * CAPSULE;
      v0.copy(pos[B[a]]).lerp(pos[B[b]], 0.12).applyMatrix4(root.matrix).toArray(this.caps, c);
      v0.copy(pos[B[b]]).applyMatrix4(root.matrix).toArray(this.caps, c + 3);
      this.caps[c + 6] = this.thick * root.scale.y;
    });
  }

  /** 站着不动会垂成什么样，直接摆好：拍照用 */
  hang() {
    if (!this.on) return;
    this.man.root.updateMatrix();
    this.gauge();
    for (const s of this.still) {
      s.fresh = true;
      swing(s, this.frame, this.caps, 2, 0);
    }
    this.place(this.still);
  }

  /** 往前走 dt 秒。人的姿势和位置都定好以后调；root 的矩阵要是新的 */
  sway(dt: number) {
    if (!this.on) return;
    this.gauge();
    for (const s of this.loose) swing(s, this.frame, this.caps, 2, dt);
    this.place(this.loose);
  }

  private place(from: Strand[]) {
    const { root, pos, rot, rest } = this.man;
    const { many, turn, need } = this;
    undo.copy(root.matrix).invert();
    const hips = rot[B.Hips];
    back.copy(hips).invert();
    for (let k = 0; k < many; k++) {
      whereabouts(from[k], 0, v0).applyMatrix4(undo);
      for (let i = 0; i < LINKS; i++) {
        whereabouts(from[k], i + 1, v1).applyMatrix4(undo);
        const n = k * LINKS + i;
        turn[n].setFromUnitVectors(this.way[n], kept(this.hinge[k], this.way[n], v2.copy(v1).sub(v0).normalize().applyQuaternion(back), i ? 0.86 : 0.62));
        v0.copy(v1);
      }
      need[k] = 0;
    }
    // 旁边的也带上几成：布是连着的
    for (let n = 0; n < many * LINKS; n++) {
      const q = turn[n], a = turn[(n + (many - 1) * LINKS) % (many * LINKS)], b = turn[(n + LINKS) % (many * LINKS)];
      this.rot[n].set(q.x + SHARE * (a.x + b.x), q.y + SHARE * (a.y + b.y), q.z + SHARE * (a.z + b.z), q.w + SHARE * (a.w + b.w)).normalize();
    }
    LEGS.forEach(([a, b], leg) => {
      thigh.copy(pos[B[a]]).sub(pos[B.Hips]).applyQuaternion(back);
      knee.copy(pos[B[b]]).sub(pos[B.Hips]).applyQuaternion(back);
      for (let k = 0; k < many; k++) {
        const n = k * LINKS, at = from[k].shape.at;
        joint.copy(this.rest[n]).sub(rest[B.Hips]);
        one.copy(this.rest[n + 1]).sub(this.rest[n]).applyQuaternion(this.rot[n]);
        two.set(at[6] - at[3], at[7] - at[4], at[8] - at[5]).applyQuaternion(this.rot[n + 1]);
        need[k] = Math.max(need[k], this.lift(k, leg));
      }
    });
    for (let k = 0; k < many; k++) {
      const left = need[(k + many - 1) % many], right = need[(k + 1) % many];
      const up = q0.setFromAxisAngle(this.hinge[k], Math.max(need[k], Math.max(left, right) * 0.72, (left + right) * 0.5));
      joint.copy(this.rest[k * LINKS]).sub(rest[B.Hips]).applyQuaternion(hips).add(pos[B.Hips]);
      for (let i = 0; i < LINKS; i++) {
        const n = k * LINKS + i, bone = this.bones[n];
        bone.quaternion.copy(hips).multiply(up).multiply(this.rot[n]);
        bone.position.copy(joint);
        if (i + 1 < LINKS) joint.add(v0.copy(this.rest[n + 1]).sub(this.rest[n]).applyQuaternion(bone.quaternion));
      }
    }
  }
}
