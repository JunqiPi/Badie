// 特写：打出关键一拍时，屏幕边上切进来一小块斜的色带，里面是这个人的脸。我的在右边，对手的在左边。
// 只占看台那一块：场地、球、两个人始终看得见，背景不压暗，比赛接着打。
// 画法：把人单独拍一张（透明底）存着，再用一个着色器画色带、速度线、网点和剪贴边。只有两种主色：我是柠檬绿，对面是珊瑚红
//   smash  完美杀球：碰到球之前就切进来，脸上在使劲
//   save   极限救球
//   finish 这一分被杀死了：赢的人在笑

import * as THREE from 'three';
import type { Athlete } from './athlete.ts';
import { B } from './athlete.ts';
import { screen, SUN } from './toon.ts';
import { POP } from '../style.ts';

export type CutKind = 'smash' | 'save' | 'finish';
/** 一共多少秒 */
export const CUT = { smash: 0.85, save: 0.75, finish: 1.4 } as const satisfies Record<CutKind, number>;
/** 色带往里斜多少（弧度）；界面上的字也按这个斜 */
const TILT = 0.14;
/** 摆在哪：中心离屏幕中线多高、半个带子多宽（都按屏幕高算）、从屏幕边往里伸多少（按屏幕宽算）。改了要一起改 global.css 的 .game-cut */
export const PLACE = { wide: { up: 0.19, half: 0.098, long: 0.28 }, tall: { up: 0.272, half: 0.054, long: 0.62 }, flat: { up: 0.085, half: 0.1, long: 0.26 } };

const vertexShader = /* glsl */ `
varying vec2 at;
void main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const fragmentShader = /* glsl */ `
uniform sampler2D shot;
uniform vec2 screen;
uniform float t, open, away, side, seed, big, girth, pop, up, reach, face;
uniform vec3 tint, deep;
varying vec2 at;

float hash(float n) { return fract(sin(n * 91.345 + seed) * 47453.5453); }
/** 一排往右削的尖角：0 在根上，1 在尖上 */
float shard(float x, float n) { float i = floor(x), f = x - i; return pow(1.0 - f, 1.6) * (0.35 + 0.65 * hash(i + n)); }
/** 人像：以色带中间偏右为中心 */
vec2 place(vec2 p) {
  vec2 c = vec2((screen.x / screen.y * 0.5 - face + 0.012 - 0.016 * t) * side, 0.0);
  return (p - c) / (big * 2.0) + 0.5;
}
vec4 look(vec2 p) {
  vec2 uv = place(p);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(shot, uv);
}
float solid(vec2 p) { return look(p).a; }

void main() {
  float wide = screen.x / screen.y;
  float px = 1.0 / screen.y;
  // 屏幕高 = 1；y 往上，色带中心在 0
  vec2 p = vec2(at.x * 0.5 * wide, at.y * 0.5 - up);
  float a = ${TILT.toFixed(3)} * side;
  // 绕着屏幕边上那一头斜
  vec2 r = p - vec2((wide * 0.5 - reach * 0.5) * side, 0.0);
  vec2 q = vec2(r.x * cos(a) + r.y * sin(a), r.y * cos(a) - r.x * sin(a));
  float along = q.x * side;
  float half_ = girth * open;
  // 上下两条边是削尖的羽片，往前冲
  float run = t * 1.6;
  float top = half_ + girth * 0.24 * open * shard(along * 6.1 - run, 3.0) - girth * 0.06;
  float low = half_ + girth * 0.24 * open * shard(along * 5.2 - run * 1.3 + 0.4, 17.0) - girth * 0.06;
  float edge = q.y > 0.0 ? top - q.y : low + q.y;
  // 从屏幕边上切进来，再退回去；里面那一头是斜切的
  float cut = along + q.y * 0.55 * side + reach * 0.5 - (1.0 - open + away) * (reach + 0.08);
  float band = min(edge, cut);

  vec4 out_ = vec4(0.0);
  float aa = px * 1.2;
  float rim = girth * 0.085;
  // 三层：墨、白、色
  float ink = smoothstep(-aa, aa, band + rim * 2.2);
  float white = smoothstep(-aa, aa, band + rim);
  float fill = smoothstep(-aa, aa, band);
  out_ = mix(out_, vec4(0.09, 0.078, 0.06, 1.0), ink);
  out_.rgb = mix(out_.rgb, vec3(1.0, 0.985, 0.95), white);
  vec3 c = tint;
  // 网点：离脸越远越密
  vec2 cell = mat2(0.7071, -0.7071, 0.7071, 0.7071) * q * 74.0;
  float away_ = clamp((side * (place(p).x - 0.5) * -1.0 - 0.3) * 0.6 + abs(q.y) / max(half_, 0.001) * 0.2, 0.0, 0.62);
  c = mix(c, deep, smoothstep(0.06, -0.06, length(fract(cell) - 0.5) - away_));
  // 速度线：一根一根，长短快慢都不一样
  float row = floor(q.y * 118.0);
  float x = along * (1.4 + 2.0 * hash(row)) - t * (5.0 + 7.0 * hash(row + 9.0));
  float line = step(0.62, hash(row + 31.0)) * step(fract(x + hash(row + 5.0)), 0.34 + 0.3 * hash(row + 77.0));
  float thin = smoothstep(0.5, 0.36, abs(fract(q.y * 118.0) - 0.5));
  c = mix(c, vec3(1.0, 0.985, 0.95), line * thin * 0.9);
  out_.rgb = mix(out_.rgb, c, fill);

  // 人像：外面一圈白、一圈墨，像剪下来贴上去的。眼睛特写关在色带里；得分那张整个头冲出上沿
  float room = min(cut, q.y > 0.0 ? top + pop - q.y : low + q.y);
  float keep = smoothstep(-aa, aa, room);
  if (keep > 0.0) {
    float r1 = rim * 0.62, r2 = rim * 1.05, near = 0.0, far = 0.0;
    for (int i = 0; i < 12; i++) {
      float k = float(i) * 0.5236;
      vec2 d = vec2(cos(k), sin(k));
      near = max(near, solid(p + d * r1));
      far = max(far, solid(p + d * r2));
    }
    vec4 s = look(p);
    vec3 lit = s.a > 0.001 ? s.rgb / s.a : vec3(0.0);
    #ifdef TONE_MAPPING
      lit = toneMapping(lit);
    #endif
    lit = sRGBTransferOETF(vec4(lit, 1.0)).rgb;
    // 贴纸往后错一点的影子
    float drop = solid(p + vec2(rim * 1.3 * side, rim * 1.1));
    out_.rgb = mix(out_.rgb, vec3(0.09, 0.078, 0.06), max(drop, far) * keep * max(fill, step(0.0, room)));
    out_.a = mix(out_.a, 1.0, max(drop, far) * keep);
    out_.rgb = mix(out_.rgb, vec3(1.0, 0.985, 0.95), near * keep);
    out_.rgb = mix(out_.rgb, lit, s.a * keep);
  }
  gl_FragColor = out_;
}`;

/** 头像：主色底、网点、人。画在画面左下角一小块，马上抄走，下一笔就被盖掉 */
const stamp = /* glsl */ `
uniform sampler2D shot;
uniform vec3 tint;
varying vec2 at;
void main() {
  vec2 uv = at * 0.5 + 0.5;
  vec2 cell = uv * 13.0;
  cell.x += step(1.0, mod(cell.y, 2.0)) * 0.5;
  float far = uv.x * 0.55 + (1.0 - uv.y) * 0.55;
  vec3 c = mix(tint, mix(tint, vec3(1.0), 0.34), smoothstep(0.05, -0.05, length(fract(cell) - 0.5) - 0.46 + far * 0.5));
  // 人往下挪一点，头顶不顶边
  vec4 s = texture2D(shot, (uv - vec2(0.5, 0.46)) * 0.92 + 0.5);
  vec3 lit = s.a > 0.001 ? s.rgb / s.a : vec3(0.0);
  #ifdef TONE_MAPPING
    lit = toneMapping(lit);
  #endif
  gl_FragColor = vec4(mix(c, sRGBTransferOETF(vec4(lit, 1.0)).rgb, s.a), 1.0);
}`;

/** 切进来、退出去各几秒 */
const ENTER = 0.1;
const LEAVE = 0.14;
const ease = (k: number) => 1 - (1 - k) ** 3;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export class CutIn {
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  private camera = new THREE.PerspectiveCamera(17, 1, 0.1, 20);
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      shot: { value: this.target.texture }, screen, t: { value: 0 }, open: { value: 0 }, away: { value: 0 }, up: { value: 0 }, reach: { value: 0 }, face: { value: 0 }, side: { value: 1 }, seed: { value: 0 }, big: { value: 0.3 }, girth: { value: 0.2 }, pop: { value: 0 },
      tint: { value: new THREE.Vector3() }, deep: { value: new THREE.Vector3() },
    },
  });
  kind: CutKind | null = null;
  /** 竖屏、电脑、手机横着拿：比分牌占的地方不一样，摆法也不一样 */
  get shape(): keyof typeof PLACE {
    const { x, y } = screen.value;
    return x < y * 0.9 ? 'tall' : this.low ? 'flat' : 'wide';
  }
  low = false;
  private age = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** 先编译好、先画一次，第一次用的时候不会卡 */
  async warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, who: Athlete) {
    renderer.setRenderTarget(this.target);
    const ready = renderer.compileAsync(scene, this.camera);
    renderer.setRenderTarget(null);
    await Promise.all([ready, renderer.compileAsync(this.scene, this.flat)]);
    this.shoot(renderer, scene, who, 1, 'finish');
  }

  /** 拍这个人的脸：镜头跟着头走，身体什么姿势都拍得到正脸偏侧 */
  private shoot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, who: Athlete, turn: number, kind: CutKind) {
    const size = Math.round(Math.min(1024, Math.max(320, screen.value.y * 0.6)));
    if (this.target.width !== size) this.target.setSize(size, size);
    // 照相的时候手放下、站直：挥拍的胳膊不会挡在脸前面。拍完再摆回去
    const pose = who.rot.map((q) => q.clone());
    const place = who.pos.map((v) => v.clone());
    who.rot.forEach((q) => q.identity());
    for (const s of ['Left', 'Right'] as const) for (const b of ['Arm', 'ForeArm', 'Hand'] as const) who.rot[B[`${s}${b}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), s === 'Left' ? -0.5 : 0.5);
    who.rot[B.Head].setFromEuler(new THREE.Euler(kind === 'finish' ? -0.06 : 0.12, 0, 0.1 * turn * Math.sign(who.root.scale.x)));
    who.pos[0].copy(who.rest[0]);
    who.chain();
    who.apply();
    who.hair.hang();
    who.root.updateMatrixWorld(true);
    // 左手球员整个人是镜像的（缩放是负的），所以方向都走矩阵，不拆四元数
    const k = Math.abs(who.root.scale.x);
    const { matrixWorld } = who.root;
    const by = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(who.rot[B.Head]);
    // 得分那张连肩膀一起拍，别的只拍眉眼到嘴
    const bust = kind === 'finish';
    const flip = Math.sign(who.root.scale.x) * turn;
    const middle = by(0, who.neck + (POP ? (bust ? 0.03 : 0.028) : bust ? 0.045 : 0.05), 0.02).add(who.pos[B.Head]).applyMatrix4(matrixWorld);
    const way = by(flip * 0.42, 0.02, 1).normalize().transformDirection(matrixWorld);
    this.camera.position.copy(middle).addScaledVector(way, (POP ? 2.2 : 1.25) * k);
    // 头歪的时候镜头只跟一半：留一点歪，才像在使劲
    this.camera.up.copy(by(0, 1, 0).transformDirection(matrixWorld)).lerp(new THREE.Vector3(0, 1, 0), 0.5).normalize();
    this.camera.near = (POP ? 1.4 : bust ? 0.7 : 0.95) * k;
    // 潮玩人物的头大一倍，镜头退远些
    this.camera.fov = POP ? (bust ? 23 : 12.5) : bust ? 25 : 17;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(middle);
    // 只留这个人和灯
    const hidden: THREE.Object3D[] = [];
    for (const o of scene.children) if (o !== who.root && o.visible && !(o as THREE.Light).isLight) {
      o.visible = false;
      hidden.push(o);
    }
    // 单独打光：从脸的斜上方来，不管人在场上朝哪、头低多少；场上的影子不要
    const { background } = scene;
    const day = SUN.clone();
    SUN.copy(by(flip * 0.75, 0.62, 0.8)).transformDirection(matrixWorld);
    const lamps = scene.children.filter((o): o is THREE.DirectionalLight => (o as THREE.DirectionalLight).isDirectionalLight);
    const cast = lamps.map((l) => l.shadow.intensity);
    for (const l of lamps) l.shadow.intensity = 0;
    const was = { shadow: renderer.shadowMap.autoUpdate, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shown: who.root.visible, wide: screen.value.clone() };
    scene.background = null;
    who.root.visible = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    screen.value.set(size, size);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(null);
    SUN.copy(day);
    lamps.forEach((l, i) => (l.shadow.intensity = cast[i]));
    screen.value.copy(was.wide);
    renderer.setClearColor(was.colour, was.alpha);
    renderer.shadowMap.autoUpdate = was.shadow;
    who.root.visible = was.shown;
    scene.background = background;
    for (const o of hidden) o.visible = true;
    who.rot.forEach((q, i) => q.copy(pose[i]));
    who.pos.forEach((v, i) => v.copy(place[i]));
    who.apply();
    who.hair.place();
  }

  /** 给这个人拍一张方头像，返回图片地址。要在画正式画面之前调 */
  snap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, who: Athlete, tint: string): string {
    const size = 128;
    who.face.draw('calm', 1, 0);
    this.shoot(renderer, scene, who, 1, 'finish');
    const { r, g, b } = new THREE.Color(tint).convertLinearToSRGB();
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader: stamp, depthTest: false, depthWrite: false, uniforms: { shot: { value: this.target.texture }, tint: { value: new THREE.Vector3(r, g, b) } } });
    const quad = this.scene.children[0] as THREE.Mesh;
    quad.material = material;
    const k = renderer.getPixelRatio();
    const was = renderer.getViewport(new THREE.Vector4());
    renderer.setViewport(0, 0, size / k, size / k);
    renderer.render(this.scene, this.flat);
    renderer.setViewport(was);
    quad.material = this.material;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d')!.drawImage(renderer.domElement, 0, renderer.domElement.height - size, size, size, 0, 0, size, size);
    material.dispose();
    return c.toDataURL('image/webp', 0.9);
  }

  /** mine：我在右边、朝左看；对手反过来 */
  play(kind: CutKind, who: Athlete, mine: boolean, renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const { uniforms: u } = this.material;
    const at = PLACE[this.shape];
    const wide = screen.value.x / screen.value.y;
    // 刚杀完就得分：色带已经在了，只换一张脸，不再切一次
    const kept = this.kind && u.side.value === (mine ? 1 : -1) && this.age < CUT[this.kind] - LEAVE;
    this.kind = kind;
    this.age = kept ? ENTER : 0;
    u.side.value = mine ? 1 : -1;
    u.seed.value = Math.random() * 9;
    u.up.value = at.up;
    u.girth.value = at.half;
    u.reach.value = at.long * wide;
    u.face.value = Math.min(at.long * wide * 0.36, at.half * 1.55);
    u.big.value = at.half * { smash: 2.45, save: 2.45, finish: 2.5 }[kind];
    // 笑的那张整个头冲出上沿；使劲那张只要眉眼，关在色带里
    u.pop.value = kind === 'finish' ? 1 : 0;
    u.tint.value.fromArray(mine ? [0.831, 0.953, 0.247] : POP ? [1, 0.31, 0.62] : [1, 0.49, 0.42]);
    u.deep.value.fromArray(mine ? [0.62, 0.76, 0.1] : POP ? [0.66, 0.1, 0.58] : [0.87, 0.29, 0.25]);
    this.shoot(renderer, scene, who, mine ? -1 : 1, kind);
  }

  stop() {
    this.kind = null;
  }

  update(real: number) {
    if (!this.kind) return;
    this.age += real;
    const long = CUT[this.kind];
    if (this.age >= long) {
      this.kind = null;
      return;
    }
    const { uniforms: u } = this.material;
    u.t.value = this.age;
    u.open.value = ease(clamp(this.age / ENTER));
    u.away.value = clamp((this.age - (long - LEAVE)) / LEAVE) ** 2;
  }

  render(renderer: THREE.WebGLRenderer) {
    if (!this.kind) return;
    const { autoClear } = renderer;
    const { width: w, height: h } = renderer.domElement;
    const { reach, up, girth, side } = this.material.uniforms;
    // 只画那一小块
    const k = renderer.getPixelRatio(), wide = ((reach.value + 0.06) * h) / k, high = (girth.value * 5.4 * h) / k;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(side.value > 0 ? w / k - wide : 0, (h / k) * (0.5 + up.value) - high * 0.45, wide, high);
    renderer.render(this.scene, this.flat);
    renderer.setScissorTest(false);
    renderer.autoClear = autoClear;
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
  }
}
