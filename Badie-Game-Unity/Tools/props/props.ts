// 场馆、球拍、羽毛球：网页版里都是代码现搭的。这里照样搭一遍，合成几个大网格，换成 Unity 的坐标，存成文件。
// Unity 是左手系：z 取反，三角形的绕向跟着反

import * as THREE from 'three';
import { loadAthlete } from 'game/scene/athlete.ts';
import { buildArena } from 'game/scene/arena.ts';
import { makeRacket, makeShuttle } from 'game/scene/gear.ts';
import { Prize } from 'game/scene/prize.ts';
import { Stringer } from 'game/scene/stringer.ts';
import { POP } from 'game/style.ts';

type Any = any;
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement });
const chunks: Uint8Array[] = [];
let length = 0;
const store = (a: ArrayBufferView) => {
  const at = length;
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice();
  const pad = (4 - (b.length % 4)) % 4;
  chunks.push(b, new Uint8Array(pad));
  length += b.length + pad;
  return at;
};
const byte = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255)));

/** 一个点 32 字节：位置 3 float，法线 4 int8，颜色 4 uint8（sRGB），两组贴图坐标 / 杂项 2 float */
class Bag {
  data: number[][] = [];
  index: number[] = [];
  constructor(public name: string) {}
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, look: (i: number) => { color: THREE.Color; a?: number; u?: number; v?: number }, keep: (n: THREE.Vector3) => boolean = () => true) {
    const { position: p, normal: n } = g.attributes;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const from = this.data.length;
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    const c = { r: 0, g: 0, b: 0 };
    const normals: THREE.Vector3[] = [];
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      w.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      normals.push(w.clone());
      const l = look(i);
      l.color.getRGB(c, THREE.SRGBColorSpace);
      this.data.push([v.x, v.y, -v.z, w.x, w.y, -w.z, c.r, c.g, c.b, l.a ?? 0, l.u ?? 0, l.v ?? 0]);
    }
    const t = g.index ? [...g.index.array] : Array.from({ length: p.count }, (_, i) => i);
    const flip = m.determinant() < 0;
    for (let i = 0; i < t.length; i += 3) {
      if (!keep(normals[t[i]])) continue;
      const [a, b, d] = flip ? [t[i], t[i + 2], t[i + 1]] : [t[i], t[i + 1], t[i + 2]];
      this.index.push(from + a, from + d, from + b);
    }
  }
  /** 一样的点合并，没人用的点去掉 */
  done() {
    const seen = new Map<string, number>();
    const rows: number[][] = [];
    const index = this.index.map((i) => {
      const d = this.data[i];
      const key = d.map((x) => x.toFixed(5)).join();
      let k = seen.get(key);
      if (k === undefined) seen.set(key, (k = rows.push(d) - 1));
      return k;
    });
    const out = new DataView(new ArrayBuffer(rows.length * 28));
    rows.forEach((d, i) => {
      const o = i * 28;
      for (let k = 0; k < 3; k++) out.setFloat32(o + k * 4, d[k], true);
      for (let k = 0; k < 3; k++) out.setInt8(o + 12 + k, Math.round(d[3 + k] * 127));
      for (let k = 0; k < 4; k++) out.setUint8(o + 16 + k, byte(d[6 + k]));
      out.setFloat32(o + 20, d[10], true);
      out.setFloat32(o + 24, d[11], true);
    });
    const at = store(out);
    const wide = rows.length > 65535;
    return { name: this.name, verts: rows.length, at, indices: index.length, wide, from: store(wide ? Uint32Array.from(index) : Uint16Array.from(index)) };
  }
}

const accent = '#17140e'; // 一个没人用的颜色：找得出哪些地方跟着对手变色
const crowd = await loadAthlete('/game/crowd.bin');
await Promise.all([new FontFace('Nunito Variable', 'url(/font/Nunito-Black.ttf)', { weight: '900' }).load().then((f) => document.fonts.add(f))]);
const fan = crowd.parts.get('fan')!;
const arena = buildArena(renderer, fan, accent, 1) as Any;
arena.group.updateMatrixWorld(true);

const WHITE = new THREE.Color('#fff');
const files: Record<string, string> = {};
const png = (name: string, c: HTMLCanvasElement) => (files[name] = c.toDataURL('image/png').split(',')[1]);

// ———— 场馆。远的（看台、屋顶、墙）和近的（挡板、裁判、包，要投影子）分两个
const far = new Bag('far'), near = new Bag('near'), boards = new Bag('boards'), net = new Bag('net'), tape = new Bag('tape'), haze = new Bag('haze'), banners = new Bag('banners'), pennants = new Bag('pennants');
// 霓虹场馆才有的：窗外的夜景、灯带的亮芯和光晕、裁判（带描边）和他们的脸
const panes = new Bag('panes'), tubes = new Bag('tubes'), halos = new Bag('halos'), judges = new Bag('judges'), faces = new Bag('faces');
const views: HTMLCanvasElement[] = [], masks: HTMLCanvasElement[] = [];
const { stands, screen } = arena;
const special = new Set<THREE.Object3D>([stands.fans, stands.sticks, stands.flashes, screen.mesh, ...screen.pennants.group.children, ...screen.banners.group.children, ...arena.net.group.children.slice(0, 3)]);

// 灯只打在场上：越远越暗。每种材质的系数不一样，跟着点走。0 = 不压暗
const reachOf = (m: Any) => {
  const text = m.onBeforeCompile && Object.hasOwn(m, 'onBeforeCompile') ? pooledReach(m) : 0;
  return text;
};
function pooledReach(m: Any) {
  const s = { vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} };
  m.onBeforeCompile(s, renderer);
  const hit = /vec2\(4\.3, 8\.4\), 0\.\)\) \* ([\d.]+)/.exec(s.fragmentShader);
  return hit ? 0.15 / Number(hit[1]) : 0;
}
const boardMaps: { image: HTMLCanvasElement; fill: string; type: string }[] = [];
let groundSeen = false;
const m4 = new THREE.Matrix4();
/** 霓虹场馆里和别的不一样的几种，认出来就放好 */
function odd(o: Any): boolean {
  const mat = o.material, g = o.geometry, uv = g.attributes.uv;
  // 裁判的描边：粗细记在身子上
  if (mat.isShaderMaterial) return mat.side === THREE.BackSide;
  if (g.attributes.line) {
    const vc = g.attributes.color;
    judges.add(g, o.matrixWorld, (i) => ({ color: new THREE.Color(vc.getX(i), vc.getY(i), vc.getZ(i)), a: mat.roughness, u: reachOf(mat), v: 4.4 }));
    return true;
  }
  if (!mat.isMeshBasicMaterial) return false;
  if (o.isInstancedMesh && mat.toneMapped === false) {
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      const m = m4.clone().premultiply(o.matrixWorld);
      // 灯带的两头和里侧看不见，光晕只要一片
      if (mat.map) halos.add(g, m, (k) => ({ color: mat.color, u: uv.getX(k), v: uv.getY(k) }));
      else tubes.add(g, m, () => ({ color: mat.color }));
    }
    return true;
  }
  if (!mat.map) return false;
  const [bag, all] = mat.transparent ? [faces, masks] : [panes, views];
  if (!all.includes(mat.map.image)) all.push(mat.map.image);
  const row = all.indexOf(mat.map.image);
  bag.add(g, o.matrixWorld, (i) => ({ color: WHITE, a: row / 255, u: uv.getX(i), v: uv.getY(i) }));
  return true;
}
/** 几张一样大的画从上到下拼成一张，贴图坐标跟着挪 */
function stack(name: string, bag: Bag, all: HTMLCanvasElement[]) {
  const c = document.createElement('canvas');
  c.width = all[0].width;
  c.height = all[0].height * all.length;
  all.forEach((q, i) => c.getContext('2d')!.drawImage(q, 0, i * q.height));
  for (const d of bag.data) d[11] = 1 - (Math.round(d[9] * 255) + 1 - d[11]) / all.length;
  png(name, c);
}
arena.group.traverse((o: Any) => {
  if (!o.isMesh || special.has(o)) return;
  if (o.geometry.type === 'PlaneGeometry' && o.receiveShadow && o.geometry.parameters.width === 46) { groundSeen = true; return; }
  const list = Array.isArray(o.material) ? o.material : [o.material];
  if (POP && !Array.isArray(o.material) && odd(o)) return;
  if (list[0].isShaderMaterial) {
    const uv = o.geometry.attributes.uv;
    haze.add(o.geometry, o.matrixWorld, (i) => ({ color: WHITE, u: uv.getX(i), v: uv.getY(i) }));
    return;
  }
  const put = (g: THREE.BufferGeometry, mat: Any, m: THREE.Matrix4, tint: THREE.Color = WHITE) => {
    const reach = reachOf(mat);
    const lit = !mat.isMeshBasicMaterial;
    const color = new THREE.Color();
    // 灯本身比白还亮：另记一个倍数
    const top = Math.max(1, mat.color.r, mat.color.g, mat.color.b);
    const vc = mat.vertexColors ? g.attributes.color : null;
    const bag = o.castShadow || (o.parent === arena.net.group) ? near : far;
    const cull = bag === far && lit ? (n: THREE.Vector3) => n.y > -0.9 : undefined;
    bag.add(g, m, (i) => {
      color.copy(mat.color).multiplyScalar(1 / top).multiply(tint);
      if (vc) color.multiply(new THREE.Color(vc.getX(i), vc.getY(i), vc.getZ(i)));
      return { color: color.clone(), a: mat.roughness ?? 1, u: lit ? reach : -top, v: POP ? (lit && mat.emissive.r + mat.emissive.g > 0 ? mat.emissiveIntensity : 0) : mat.side === THREE.BackSide ? 1 : 0 };
    }, cull);
  };
  if (Array.isArray(o.material)) {
    // 挡板：正面有字，另外五面是墨色
    const g = o.geometry as THREE.BufferGeometry;
    for (const group of g.groups) {
      const mat = o.material[group.materialIndex!];
      const part = new THREE.BufferGeometry();
      for (const k in g.attributes) part.setAttribute(k, g.attributes[k]);
      part.setIndex([...g.index!.array].slice(group.start, group.start + group.count));
      if (!mat.map) { put(part, mat, o.matrixWorld); continue; }
      const row = boardMaps.length;
      const uv = g.attributes.uv;
      boardMaps.push({ image: mat.map.image, fill: '', type: '' });
      boards.add(part, o.matrixWorld, (i) => ({ color: WHITE, a: row / 255, u: uv.getX(i), v: uv.getY(i) }));
    }
    return;
  }
  if (o.isInstancedMesh) {
    const tint = new THREE.Color();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      if (o.instanceColor) o.getColorAt(i, tint);
      put(o.geometry, o.material, m4.clone().premultiply(o.matrixWorld), o.instanceColor ? tint : WHITE);
    }
  } else put(o.geometry, o.material, o.matrixWorld);
});
if (!groundSeen) throw new Error('没认出地面');
if (POP) {
  stack('skyline', panes, views);
  stack('faces', faces, masks);
}

// 挡板上的字：四条拼一张。红 = 字和边，绿 = 拼缝。颜色在着色器里给，对面那条才能跟着对手换
{
  const fills = POP ? Array(4).fill('#35125f') : ['#17140f', '#17140f', '#c8beff', '#a8d8ff'], types = POP ? Array(4).fill('#c58cff') : [accent, '#d4f33f', '#17140f', '#17140f'];
  const H = 200;
  const all = document.createElement('canvas');
  all.width = 4096;
  all.height = H * boardMaps.length;
  const x = all.getContext('2d')!;
  boardMaps.forEach(({ image }, i) => x.drawImage(image, 0, 1, image.width, image.height - 2, 0, i * H, 4096, H));
  const d = x.getImageData(0, 0, all.width, all.height);
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  for (let i = 0; i < boardMaps.length; i++) {
    // accent 和底色几乎一样，认不出字：换个颜色重画一遍再量
    let src = d;
    let type = types[i];
    const again = i === 0 && !POP;
    if (again) {
      arena.screen.recolor('#d4f33f');
      type = '#d4f33f';
      const sheet = document.createElement('canvas');
      sheet.width = 4096; sheet.height = H;
      const y = sheet.getContext('2d')!;
      y.drawImage(boardMaps[0].image, 0, 1, boardMaps[0].image.width, boardMaps[0].image.height - 2, 0, 0, 4096, H);
      src = y.getImageData(0, 0, 4096, H);
    }
    const [f, t] = [rgb(fills[i]), rgb(type)];
    const long = t.reduce((s, v, k) => s + (v - f[k]) ** 2, 0);
    for (let p = 0; p < 4096 * H; p++) {
      const a = p * 4 + i * H * 4096 * 4;
      const s = again ? p * 4 : a;
      const k = f.reduce((q, v, j) => q + (src.data[s + j] - v) * (t[j] - v), 0) / long;
      d.data[a] = byte(Math.max(0, Math.min(1, k)));
      d.data[a + 1] = d.data[a + 2] = 0;
      d.data[a + 3] = 255;
    }
  }
  x.putImageData(d, 0, 0);
  png('boards', all);
}

// 锦旗：九面拼一张
{
  const flags = screen.pennants.group.children as Any[];
  const all = document.createElement('canvas');
  all.width = 204 * flags.length;
  all.height = 540;
  const x = all.getContext('2d')!;
  flags.forEach((f, i) => {
    x.drawImage(f.material.map.image, i * 204, 0);
    const uv = f.geometry.attributes.uv;
    pennants.add(f.geometry, f.matrixWorld, (k) => ({ color: WHITE, a: i / 255, u: (i + uv.getX(k)) / flags.length, v: uv.getY(k) }));
  });
  png('pennants', all);
}
// 横幅：靠近自己的用上半张，对面的用下半张
(screen.banners.group.children as Any[]).forEach((b, i) => {
  const uv = b.geometry.attributes.uv;
  banners.add(b.geometry, b.matrixWorld, (k) => ({ color: WHITE, u: uv.getX(k), v: uv.getY(k) / 2 + (i < 2 ? 0.5 : 0) }));
});
// 球网
(arena.net.group.children as Any[]).slice(0, 3).forEach((o, i) => {
  const uv = o.geometry.attributes.uv;
  (i ? tape : net).add(o.geometry, o.matrixWorld, (k) => ({ color: WHITE, u: uv.getX(k), v: uv.getY(k) }));
});
// 地上的“badie”
{
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, 1024, 320);
  x.fillStyle = '#fff';
  x.font = '900 300px "Nunito Variable"';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('badie', 512, 148);
  png('word', c);
}

// ———— 观众：一个人的网格 + 每个人坐哪、穿什么
const people = new Bag('fan');
const who = POP ? stands.fans.geometry : fan;
const kind = who.attributes.kind ?? who.attributes.color;
people.add(who, new THREE.Matrix4(), (i) => ({ color: WHITE, u: Math.round(kind.getX(i) * 3), v: POP ? kind.getY(i) : 0 }));
const stick = new Bag('stick');
stick.add(stands.sticks.geometry, new THREE.Matrix4(), () => ({ color: WHITE }));
const n = stands.all as number;
const seats = new Float32Array(n * 5); // x y z 朝向 大小
const tints = new Uint8Array(n * 12); // 衣服+哪边的球迷，皮肤+快慢，头发+拿不拿棒子
const inst = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), big = new THREE.Vector3(), e = new THREE.Euler();
const { aSkin, aHair, aPhase } = stands.fans.geometry.attributes;
const holds = new Set(stands.holders as number[]);
const c3 = new THREE.Color();
const srgb = (c: THREE.Color) => { const o = { r: 0, g: 0, b: 0 }; c.getRGB(o, THREE.SRGBColorSpace); return [byte(o.r), byte(o.g), byte(o.b)]; };
for (let i = 0; i < n; i++) {
  stands.fans.getMatrixAt(i, inst);
  inst.decompose(at, turn, big);
  e.setFromQuaternion(turn, 'YXZ');
  seats.set([at.x, at.y, -at.z, -e.y, big.x], i * 5);
  stands.fans.getColorAt(i, c3);
  tints.set([...srgb(c3), stands.side[i], ...srgb(c3.setRGB(aSkin.getX(i), aSkin.getY(i), aSkin.getZ(i))), byte(aPhase.getX(i)), ...srgb(c3.setRGB(aHair.getX(i), aHair.getY(i), aHair.getZ(i))), holds.has(i) ? 1 : 0], i * 12);
}

// ———— 球拍：颜色写成第几号，换拍子只改颜色表。描边多粗跟着点走
const racket = new Bag('racket');
const strings = new Bag('strings');
{
  const slots = { frame: '#010101', accent: '#020202', strings: '#030303', grip: '#040404' };
  const { group } = makeRacket(slots);
  group.updateMatrixWorld(true);
  const slot: Record<string, number> = { '010101': 0, '020202': 1, '040404': 4, '2b2733': 2, e9e4f0: 3 };
  const inks = new Map<THREE.BufferGeometry, number>();
  group.traverse((o: Any) => { if (o.isMesh && o.material.side === THREE.BackSide) inks.set(o.geometry, o.material.uniforms.width.value); });
  const whole = [...inks.keys()].find((g) => !g.index || g.index.count === Math.max(...[...inks.keys()].map((q) => q.index?.count ?? 0)))!;
  group.traverse((o: Any) => {
    if (!o.isMesh || o.material.side === THREE.BackSide) return;
    if (o.material.isMeshStandardMaterial) {
      const uv = o.geometry.attributes.uv;
      strings.add(o.geometry, o.matrixWorld, (i) => ({ color: WHITE, u: uv.getX(i), v: uv.getY(i) }));
      return;
    }
    const id = slot[o.material.uniforms.color.value.getHexString()];
    if (id === undefined) throw new Error('拍子上有认不出的颜色 ' + o.material.uniforms.color.value.getHexString());
    // 拍框是切成两色的，描边画在整圈上：点数一样的就是它
    const px = inks.get(o.geometry) ?? (o.geometry.attributes.position === whole.attributes.position ? inks.get(whole)! : 0);
    racket.add(o.geometry, o.matrixWorld, () => ({ color: WHITE, u: id, v: px }));
  });
}
const shuttle = new Bag('shuttle');
{
  const group = makeShuttle();
  group.updateMatrixWorld(true);
  group.traverse((o: Any) => {
    if (!o.isMesh) return;
    const vc = o.material.vertexColors ? o.geometry.attributes.color : null;
    shuttle.add(o.geometry, o.matrixWorld, (i) => ({ color: vc ? new THREE.Color(vc.getX(i), vc.getY(i), vc.getZ(i)) : o.material.color.clone(), a: o.material.emissiveIntensity && o.material.emissive.r ? o.material.emissiveIntensity : 0, u: vc ? 1 : 0 }));
  });
}

// ———— 穿线机、奖杯：和球拍一样，颜色写成第几号，描边多粗跟着点走。线、磅数表在 Unity 那边现搭
const tinted = (bag: Bag, root: THREE.Object3D, slotOf: (o: Any) => number, skip: THREE.Object3D[] = []) => {
  const back = root.matrixWorld.clone().invert();
  const all: Any[] = [];
  const walk = (o: Any) => {
    if (skip.includes(o)) return;
    if (o.isMesh) all.push(o);
    o.children.forEach(walk);
  };
  root.children.forEach(walk);
  const px = new Map<THREE.BufferGeometry, number>();
  for (const o of all) if (o.material.side === THREE.BackSide) px.set(o.geometry, o.material.uniforms.width.value);
  for (const o of all) {
    if (o.material.side === THREE.BackSide || !o.material.isShaderMaterial) continue;
    const id = slotOf(o);
    if (!(id >= 0)) throw new Error(bag.name + ' 上有认不出的颜色 ' + o.material.uniforms.color.value.getHexString());
    bag.add(o.geometry, back.clone().multiply(o.matrixWorld), () => ({ color: WHITE, u: id, v: px.get(o.geometry) ?? 0 }));
  }
};
const parts = [new Bag('bench'), new Bag('turntable'), new Bag('puller'), new Bag('clip')];
{
  const s = new Stringer() as Any;
  s.group.updateMatrixWorld(true);
  const slot: Record<string, number> = { '7b5cff': 0, d4f33f: 1, '2b2733': 2, e9e4f0: 3, ff8f6b: 4 };
  const of = (o: Any) => slot[o.material.uniforms.color.value.getHexString()];
  tinted(parts[0], s.group, of, [s.table, s.head, s.tail, s.clip]);
  tinted(parts[1], s.table, of, [s.racket.group.parent]);
  tinted(parts[2], s.head, of);
  tinted(parts[3], s.clip, of);
}
const cup = new Bag('prize');
{
  const p = new Prize() as Any;
  p.group.updateMatrixWorld(true);
  tinted(cup, p.group, (o) => { const t = p.tint.find((x: Any) => x.mat === o.material); return t ? (t.at ? 1 : 0) : o.material.uniforms.color.value.getHexString() === 'd4f33f' ? 4 : 2; });
}

// ———— 环境光：白球放在场馆里，六个方向各有多亮
const ambient: number[] = [];
{
  const target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.FloatType });
  const s = new THREE.Scene();
  s.environment = arena.environment;
  s.environmentIntensity = 0.5;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, metalness: 0 }));
  s.add(plate);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const px = new Float32Array(8 * 8 * 4);
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const v = new THREE.Vector3(...(d as [number, number, number]));
    plate.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    cam.position.copy(v).multiplyScalar(3);
    cam.up.set(0, Math.abs(d[1]) ? 0 : 1, Math.abs(d[1]) ? 1 : 0);
    cam.lookAt(0, 0, 0);
    renderer.setRenderTarget(target);
    renderer.render(s, cam);
    renderer.readRenderTargetPixels(target, 0, 0, 8, 8, px);
    ambient.push(px[0], px[1], px[2]);
  }
  // 顺序换成 Unity 的 ±x ±y ±z
  const z = ambient.splice(12, 6);
  ambient.push(...z.slice(3), ...z.slice(0, 3));
}

const head = {
  meshes: [far, near, boards, net, tape, haze, banners, pennants, ...(POP ? [panes, tubes, halos, judges, faces] : []), people, stick, racket, strings, shuttle, ...parts, cup].map((b) => b.done()),
  fans: n, seats: store(seats), tints: store(tints), ambient,
};
const json = new TextEncoder().encode(JSON.stringify(head));
const pad = (4 - (json.length % 4)) % 4;
const out = new Uint8Array(8 + json.length + pad + length);
const dv = new DataView(out.buffer);
dv.setUint32(0, 0x50444142, true);
dv.setUint32(4, json.length + pad, true);
out.set(json, 8);
out.fill(32, 8 + json.length, 8 + json.length + pad);
let w = 8 + json.length + pad;
for (const c of chunks) { out.set(c, w); w += c.length; }
let text = '';
for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
files['props.bytes'] = btoa(text);
(window as Any).files = files;
(window as Any).head = head;
document.title = 'ready';
