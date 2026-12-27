// 球员模型：读 player.bin（scripts/game/sculpt.py 雕出来的），搭骨架，配颜色。姿势由 pose.ts 每帧给

import * as THREE from 'three';
import type { Look } from '../rivals.ts';

interface Header {
  bones: { name: string; parent: number; at: [number, number, number] }[];
  lo: [number, number, number];
  size: number;
  grip: { at: [number, number, number]; axis: [number, number, number] };
  parts: { name: string; at: number; count: number; indices: number }[];
}

export interface PlayerAsset {
  head: Header;
  parts: Map<string, THREE.BufferGeometry>;
}

export async function loadPlayer(url: string): Promise<PlayerAsset> {
  const buffer = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buffer);
  const length = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as Header;
  const start = 8 + length;
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const p of head.parts) {
    let at = start + p.at;
    const n = p.count;
    const packed = new Uint16Array(buffer.slice(at, (at += n * 8)));
    const normal = new Int8Array(buffer.slice(at, (at += n * 4)));
    const joints = new Uint8Array(buffer.slice(at, (at += n * 4)));
    const weights = new Uint8Array(buffer.slice(at, (at += n * 4)));
    const index = new Uint16Array(buffer.slice(at, at + p.indices * 2));
    const position = new Float32Array(n * 3);
    const color = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) position[i * 3 + k] = head.lo[k] + (packed[i * 4 + k] / 65535) * head.size;
      // 遮蔽压在顶点色里：暗处偏暖，像皮肤和布互相映的光
      const ao = packed[i * 4 + 3] / 65535;
      if (p.name === 'fan') {
        // 观众：这一格记的是“裤子 / 衣服 / 皮肤 / 头发”
        color[i * 3] = color[i * 3 + 1] = color[i * 3 + 2] = Math.round(ao * 255);
        continue;
      }
      color[i * 3] = 255 * (0.42 + 0.58 * ao);
      color[i * 3 + 1] = 255 * (0.37 + 0.63 * ao);
      color[i * 3 + 2] = 255 * (0.37 + 0.63 * ao);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(color, 3, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    if (p.name === 'head') {
      // 脸从正面投上去：眼睛、眉毛、嘴画在一张小图上，能眨眼、能换表情
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const front = position[i * 3 + 2] > 0.035;
        uv[i * 2] = front ? 0.5 + position[i * 3] / 0.26 : 0.01;
        uv[i * 2 + 1] = front ? 0.5 + (position[i * 3 + 1] - 1.62) / 0.26 : 0.01;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    parts.set(p.name, g);
  }
  return { head, parts };
}

export type Face = 'calm' | 'focus' | 'effort' | 'happy' | 'tired';

/** 在小画布上画脸。风格和徽章插画一致：墨色、圆头线条 */
function drawFace(ctx: CanvasRenderingContext2D, look: Look, face: Face, blink: number, gaze: number) {
  const S = ctx.canvas.width;
  const u = (m: number) => (m / 0.26) * S;
  ctx.fillStyle = look.skin;
  ctx.fillRect(0, 0, S, S);
  const x0 = S / 2;
  const y0 = S / 2 - u(0.012);
  // 脸颊一点血色
  for (const s of [-1, 1]) {
    const g = ctx.createRadialGradient(x0 + s * u(0.052), y0 + u(0.037), 0, x0 + s * u(0.052), y0 + u(0.037), u(0.03));
    g.addColorStop(0, 'rgba(226,84,66,.26)');
    g.addColorStop(1, 'rgba(226,84,66,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  ctx.lineCap = 'round';
  const ink = '#1d1512';
  const open = blink * (face === 'happy' ? 0 : face === 'effort' ? 0.55 : face === 'tired' ? 0.6 : 1);
  for (const s of [-1, 1]) {
    const x = x0 + s * u(0.0365);
    const y = y0 - u(0.001);
    if (open < 0.16) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = u(0.0048);
      ctx.beginPath();
      const up = face === 'happy' ? -1 : 1;
      ctx.moveTo(x - u(0.0125), y + (up < 0 ? u(0.003) : 0));
      ctx.quadraticCurveTo(x, y + up * u(0.008), x + u(0.0125), y + (up < 0 ? u(0.003) : 0));
      ctx.stroke();
      continue;
    }
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, u(0.0145), u(0.0145) * open, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#4a2c1b';
    ctx.beginPath();
    ctx.ellipse(x + gaze * u(0.004), y, u(0.0098), u(0.0112), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(x + gaze * u(0.004), y, u(0.0056), u(0.0066), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x + gaze * u(0.004) - u(0.0036), y - u(0.0042), u(0.0027), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 上眼线
    ctx.strokeStyle = ink;
    ctx.lineWidth = u(0.0044);
    ctx.beginPath();
    ctx.ellipse(x, y, u(0.0148), u(0.0148) * open, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  // 眉毛
  const tilt = face === 'focus' ? 0.0045 : face === 'effort' ? 0.007 : face === 'tired' ? -0.004 : face === 'happy' ? -0.002 : 0.001;
  const lift = face === 'happy' ? 0.005 : face === 'effort' ? -0.004 : 0;
  ctx.strokeStyle = look.hair === '#17110e' || look.hair.startsWith('#1') || look.hair.startsWith('#2') ? '#211815' : look.hair;
  ctx.lineWidth = u(0.0062);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x0 + s * u(0.0225), y0 - u(0.0235 + lift - tilt));
    ctx.quadraticCurveTo(x0 + s * u(0.038), y0 - u(0.0315 + lift), x0 + s * u(0.0525), y0 - u(0.0235 + lift + tilt * 0.6));
    ctx.stroke();
  }
  // 嘴
  const my = y0 + u(0.0575);
  ctx.strokeStyle = '#7c2f28';
  ctx.lineWidth = u(0.0046);
  ctx.beginPath();
  if (face === 'happy') {
    ctx.fillStyle = '#7c2f28';
    ctx.moveTo(x0 - u(0.021), my - u(0.006));
    ctx.quadraticCurveTo(x0, my + u(0.026), x0 + u(0.021), my - u(0.006));
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(x0 - u(0.014), my - u(0.006), u(0.028), u(0.0042));
  } else if (face === 'effort') {
    ctx.fillStyle = '#7c2f28';
    ctx.ellipse(x0, my, u(0.0115), u(0.0095), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (face === 'tired') {
    ctx.fillStyle = '#7c2f28';
    ctx.ellipse(x0, my, u(0.0095), u(0.0062), 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(x0 - u(0.013), my);
    ctx.quadraticCurveTo(x0, my + u(face === 'focus' ? 0.001 : 0.006), x0 + u(0.013), my);
    ctx.stroke();
  }
}

export type BoneName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'clavR' | 'armR' | 'foreR' | 'handR' | 'thighR' | 'shinR' | 'footR' | 'toeR'
  | 'clavL' | 'armL' | 'foreL' | 'handL' | 'thighL' | 'shinL' | 'footL' | 'toeL';

const Q = () => new THREE.Quaternion();
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Figure {
  /** 放到场上的位置和朝向；左手的人整个左右镜像 */
  root = new THREE.Group();
  bones = {} as Record<BoneName, THREE.Bone>;
  /** 每根骨头在人自己坐标里的旋转（姿势先算这个，再换成相对父骨的） */
  world = {} as Record<BoneName, THREE.Quaternion>;
  rest = {} as Record<BoneName, THREE.Vector3>;
  parent = {} as Record<BoneName, BoneName | null>;
  order: BoneName[] = [];
  pelvis = V3();
  /** 握拍：手心里拍柄的位置和方向（相对手腕关节，T 字姿势时） */
  gripAt = V3();
  gripAxis = V3();
  gripFace = V3(0, 0, 1);
  /** 拍子挂在这儿：原点是握拍点，+y 指向拍头，+z 是拍面 */
  racket = new THREE.Group();
  materials: Record<string, THREE.MeshStandardMaterial> = {};
  private canvas: HTMLCanvasElement;
  private faceMap: THREE.CanvasTexture;
  private meshes: Record<string, THREE.SkinnedMesh> = {};
  private drawn = '';
  look: Look;

  constructor(asset: PlayerAsset, look: Look) {
    this.look = look;
    const list: THREE.Bone[] = [];
    for (const b of asset.head.bones) {
      const bone = new THREE.Bone();
      const name = b.name as BoneName;
      bone.name = name;
      const up = b.parent >= 0 ? asset.head.bones[b.parent] : null;
      this.rest[name] = V3(...b.at);
      this.parent[name] = up ? (up.name as BoneName) : null;
      bone.position.copy(this.rest[name]);
      if (up) {
        bone.position.sub(V3(...up.at));
        list[b.parent].add(bone);
      } else this.root.add(bone);
      list.push(bone);
      this.bones[name] = bone;
      this.world[name] = Q();
      this.order.push(name);
    }
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(list);
    this.gripAt.set(...asset.head.grip.at).sub(this.rest.handR);
    this.gripAxis.set(...asset.head.grip.axis).normalize();
    this.gripFace.addScaledVector(this.gripAxis, -this.gripFace.dot(this.gripAxis)).normalize();

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 512;
    this.faceMap = new THREE.CanvasTexture(this.canvas);
    this.faceMap.colorSpace = THREE.SRGBColorSpace;
    this.faceMap.anisotropy = 4;

    const make = (key: string, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
      (this.materials[key] = new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true, ...extra }));
    make('skin', 0.62);
    make('head', 0.6, { map: this.faceMap });
    make('shirt', 0.86);
    make('trim', 0.8);
    make('shorts', 0.88);
    make('sock', 0.92, { color: '#ffffff' });
    make('shoe', 0.55);
    make('sole', 0.7, { color: '#ffffff' });
    make('hair', 0.58);
    make('headband', 0.85);
    for (const [name, geometry] of asset.parts) {
      if (name === 'fan') continue;
      const key = name.startsWith('hair-') ? 'hair' : name;
      const mesh = new THREE.SkinnedMesh(geometry, this.materials[key]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = name;
      this.root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      this.meshes[name] = mesh;
    }
    this.root.add(this.racket);
    this.dress(look);
  }

  dress(look: Look) {
    this.look = look;
    const m = this.materials;
    m.skin.color.set(look.skin);
    m.head.color.set('#ffffff');
    m.shirt.color.set(look.shirt);
    m.trim.color.set(look.trim);
    m.shorts.color.set(look.shorts);
    m.shoe.color.set(look.shoes);
    m.hair.color.set(look.hair);
    m.headband.color.set(look.trim === '#ffffff' ? '#ffffff' : look.shirt);
    for (const name in this.meshes) if (name.startsWith('hair-')) this.meshes[name].visible = name === `hair-${look.cut}`;
    this.meshes.headband.visible = look.cut === 'band';
    this.root.scale.setScalar(look.height / 1.75);
    this.drawn = '';
    this.face('calm', 1, 0);
  }

  /** 第一人称：藏掉自己的头，影子还在 */
  headless(on: boolean) {
    for (const name in this.meshes) {
      if (name !== 'head' && name !== 'headband' && !name.startsWith('hair-')) continue;
      const mesh = this.meshes[name];
      mesh.material = on ? HIDDEN : this.materials[name.startsWith('hair-') ? 'hair' : name];
    }
  }

  face(face: Face, blink: number, gaze: number) {
    const step = Math.round(blink * 4) / 4;
    const look = Math.round(gaze * 2) / 2;
    const key = `${face}${step}${look}`;
    if (key === this.drawn) return;
    this.drawn = key;
    drawFace(this.canvas.getContext('2d')!, this.look, face, step, look);
    this.faceMap.needsUpdate = true;
  }

  /** 把 world 里的旋转换成骨骼的相对旋转 */
  apply() {
    for (const name of this.order) {
      const up = this.parent[name];
      const q = this.bones[name].quaternion;
      if (up) q.copy(this.world[up]).invert().multiply(this.world[name]);
      else q.copy(this.world[name]);
    }
    this.bones.hips.position.copy(this.pelvis);
  }

  /** 按现在的 world 旋转，算出某个关节的位置（人自己的坐标） */
  joint(name: BoneName, out = V3()): THREE.Vector3 {
    const chain: BoneName[] = [];
    for (let n: BoneName | null = name; n; n = this.parent[n]) chain.push(n);
    out.copy(this.pelvis);
    for (let i = chain.length - 2; i >= 0; i--) {
      const child = chain[i];
      const up = chain[i + 1];
      out.add(tmp.copy(this.rest[child]).sub(this.rest[up]).applyQuaternion(this.world[up]));
    }
    return out;
  }
}

const tmp = V3();
const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
