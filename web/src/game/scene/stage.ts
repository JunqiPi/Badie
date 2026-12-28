// 舞台：把规则层、人物、场馆、相机、声音接到一起。每帧走一次。界面（React）只管给它输入、听它的事件

import * as THREE from 'three';
import type { Sound } from '../audio.ts';
import { type GameEvent, type Match } from '../match.ts';
import type { Rival } from '../rivals.ts';
import { type Arena, buildArena } from './arena.ts';
import { Burst, Ring, Spot, Trail } from './effects.ts';
import { makeRacket, makeShuttle } from './gear.ts';
import { Athlete, type AthleteAsset, loadAthlete } from './athlete.ts';
import { type MoveLibrary, Mover, loadMoves } from './mover.ts';
import { type PlayerAsset, loadPlayer } from './rig.ts';
import { screen as paper } from './toon.ts';

export type View = 'first' | 'behind' | 'watch';

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** 自己的样子：Badie 的柠檬绿球衣 */
export const MY_LOOK = { skin: '#d9a273', hair: '#1d1613', cut: 'short', shirt: '#d4f33f', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.75 } as const;

export interface StageOptions {
  sound?: Sound;
  /** 城市名翻成界面语言 */
  name?(city: string): string;
  /** 减少动态：不震、不冲、镜头更稳 */
  calm: boolean;
  /** 0–1：观众多少、分辨率上限 */
  quality: number;
  onEvent(e: GameEvent): void;
  onFrame?(stage: Stage): void;
}

export class Stage {
  match: Match | null = null;
  view: View = 'watch';
  speed = 1;
  renderer: THREE.WebGLRenderer;
  camera = new THREE.PerspectiveCamera(60, 1, 0.06, 90);
  private scene = new THREE.Scene();
  private arena!: Arena;
  me!: Mover;
  foe!: Mover;
  private racket!: ReturnType<typeof makeRacket>;
  private shuttle = makeShuttle();
  private trail = new Trail();
  private spot = new Spot();
  private burst = new Burst();
  ring = new Ring();
  private sun = new THREE.DirectionalLight('#fff3dc', 2.7);
  private o: StageOptions;
  private last = 0;
  private frame = 0;
  private running = false;
  private stop = 0;
  private shake = 0;
  private kick = 0;
  private look = V(0, 1.3, -4);
  private eye = V(0, 1.6, 4);
  private pitch = 0;
  private yaw = 0;
  private clock = 0;
  private spin = 0;
  private ratio: number;
  private slow: number[] = [];
  private dir = V(0, -1, 0);

  constructor(canvas: HTMLCanvasElement, options: StageOptions) {
    this.o = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.16;
    this.ratio = Math.min(window.devicePixelRatio || 1, options.quality > 0.6 ? 2 : 1.6);
    r.setPixelRatio(this.ratio);
  }

  async load(url: string, accent: string) {
    const [asset, body, moves] = await Promise.all([loadPlayer(url), loadAthlete(url.replace('player', 'athlete')), loadMoves(url.replace('player', 'moves'))]);
    this.build(asset, body, moves, accent);
    // 着色器先编译好，第一拍不会卡
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  private build(asset: PlayerAsset, body: AthleteAsset, moves: MoveLibrary, accent: string) {
    const { scene } = this;
    this.arena = buildArena(this.renderer, asset.parts.get('fan')!, accent, 0.35 + 0.6 * this.o.quality);
    scene.add(this.arena.group);
    scene.environment = this.arena.environment;
    scene.environmentIntensity = 0.5;
    scene.background = new THREE.Color('#0d0a18');
    scene.fog = new THREE.Fog('#231c42', 16, 46);
    scene.add(new THREE.HemisphereLight('#fdf8ff', '#6fae93', 1.7));
    const { sun } = this;
    sun.position.set(2.2, 12, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(this.o.quality > 0.6 ? 2048 : 1024);
    const c = sun.shadow.camera;
    c.left = -4.6;
    c.right = 4.6;
    c.top = 8.4;
    c.bottom = -8.4;
    c.near = 3;
    c.far = 16;
    sun.shadow.normalBias = 0.018;
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 5;
    scene.add(sun, sun.target);
    const player = (side: 1 | -1) => {
      const figure = new Athlete(body, MY_LOOK);
      const racket = makeRacket(side === 1 ? '#d4f33f' : '#ffffff', side === 1 ? '#ffffff' : '#17140f');
      figure.racket.add(racket.group);
      scene.add(figure.root);
      if (side === -1) this.racket = racket;
      return new Mover(figure, moves);
    };
    this.me = player(1);
    this.foe = player(-1);
    this.shuttle.scale.setScalar(1.35);
    scene.add(this.shuttle, this.trail.mesh, this.spot.mesh, this.burst.group, this.ring.sprite);
  }

  /** 换一场 */
  play(match: Match, rival: Rival, view: View, you: string) {
    this.match = match;
    this.foe.figure.dress(rival.look);
    this.racket.frame.uniforms.color.value.set(rival.look.shirt === '#17140f' ? rival.look.trim : rival.look.shirt);
    this.me.figure.dress(match.demo ? match.demo.look : MY_LOOK);
    this.me.reset();
    this.foe.reset();
    this.arena.stands.fill(match.demo ? 0.8 : 0.22 + rival.level * 0.085);
    this.you = you;
    this.trail.clear();
    this.setView(view);
  }

  /** 镜头直接就位，不从上一个位置飘过来 */
  private snap() {
    this.pitch = 0;
    this.me.update(0, this.match!, this.match!.me);
    const g = this.goal();
    this.eye.copy(g.eye);
    this.camera.position.copy(g.eye);
    this.camera.fov = g.fov;
    this.camera.updateProjectionMatrix();
    this.aim(1, true);
  }
  private you = '';

  setView(view: View) {
    this.view = view;
    this.me.figure.headless(view === 'first');
    this.me.near = view === 'first';
    this.trail.clear();
    if (this.match) this.snap();
  }

  /** 首页上标题卡挡住了左下角：把球场往空的地方挪。x、y 是画面宽高的几分之几，往右、往上为正 */
  shift = { x: 0, y: 0 };

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(paper.value);
    this.camera.aspect = width / height;
    if (this.shift.x || this.shift.y) this.camera.setViewOffset(width, height, -this.shift.x * width, this.shift.y * height, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.adapt(dt);
      this.tick(dt);
      this.render();
    };
    this.frame = requestAnimationFrame(loop);
  }

  pause() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  dispose() {
    this.pause();
    this.arena?.dispose();
    this.renderer.dispose();
  }

  /** 掉帧就悄悄降一点分辨率，不弹设置让人选 */
  private adapt(dt: number) {
    this.slow.push(dt);
    if (this.slow.length < 90) return;
    const mean = this.slow.reduce((a, b) => a + b, 0) / this.slow.length;
    this.slow = [];
    if (mean > 1 / 45 && this.ratio > 0.8) {
      this.ratio = Math.max(0.75, this.ratio * 0.84);
      const c = this.renderer.domElement;
      this.resize(c.clientWidth, c.clientHeight);
    }
  }

  tick(real: number) {
    const { match } = this;
    if (!match) return;
    let dt = real * this.speed;
    if (this.stop > 0) {
      this.stop -= real;
      dt = 0;
    }
    // 决定胜负的那一球要落地时放慢，让人看清楚
    if (match.phase === 'rally' && match.flight && match.matchPoint && !match.demo && !match.who(-match.hitter as 1 | -1).contact && match.flight.end - match.since < 0.7) dt *= 0.38;
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < n; i++) match.step(dt / n);
    }
    for (const e of match.take()) this.handle(e);
    this.clock += dt;
    this.me.update(dt, match, match.me);
    this.foe.update(dt, match, match.foe);
    for (const a of [this.me, this.foe]) {
      for (const s of a.steps) this.o.sound?.step(s, this.view === 'first' && s.side === 1);
      a.steps.length = 0;
    }
    this.o.sound?.breath(this.view === 'watch' ? 0 : 1 - match.me.body.legs);
    this.fly(dt);
    this.arena.net.update(dt);
    this.arena.stands.update(dt);
    this.burst.update(real);
    this.follow(real);
    this.ring.update(match.shuttle.p, this.view === 'watch' ? null : match.due, this.camera);
    const r = match.rival;
    const left = match.demo ? match.demo.name : this.you;
    this.arena.screen.show(this.o.name?.(r.city) ?? r.city, left, r.name, match.demo ? match.score[1] : null, match.score[-1], r.look.shirt === '#17140f' || r.look.shirt === '#ffffff' ? '#d4f33f' : r.look.shirt, match.server);
    this.o.onFrame?.(this);
  }

  private handle(e: GameEvent) {
    const match = this.match!;
    const calm = this.o.calm;
    const sound = this.o.sound;
    if (e.type === 'hit') {
      const who = e.side === 1 ? this.me : this.foe;
      who.struck(e.p, e.grip, e.shot.stroke, match.clock);
      const hard = e.shot.stroke === 'smash' || e.shot.stroke === 'jump-smash' || e.shot.stroke === 'kill';
      if (this.view !== 'watch') {
        if (e.side === 1) this.burst.pop(e.p, e.clean === 'clean' ? 'clean' : 'good', e.clean === 'clean' ? 0.62 : 0.36);
        else if (hard) this.burst.pop(e.p, 'good', 0.8);
      }
      if (hard && e.clean === 'clean' && e.side === 1 && !calm) {
        this.stop = 0.045;
        this.shake = 0.5;
        this.kick = 1;
      } else if (hard && !calm) this.kick = 0.4;
      this.trail.color.set(hard ? '#ffe36e' : '#ffffff');
      this.trail.life = hard ? 0.2 : 0.27;
      sound?.hit(e, this.camera.position);
      if (match.shots.length > 14) this.arena.stands.cheer(0.16);
    } else if (e.type === 'swing') sound?.whoosh(e.side, e.miss);
    else if (e.type === 'netted' || e.type === 'tape') {
      const v = match.flight?.samples[0]?.v;
      this.arena.net.strike(e.p.x, e.p.y, (v ? -Math.sign(e.p.z || -match.hitter) : 1) * 1.6 * match.hitter * -1);
      sound?.net(e.type === 'tape', e.p);
    } else if (e.type === 'bounce') {
      this.burst.pop({ x: e.p.x, y: 0.05, z: e.p.z }, 'floor', 0.5);
      sound?.bounce(e.p, e.speed);
    } else if (e.type === 'point') {
      this.me.react(e.to === 1, match.clock);
      this.foe.react(e.to === -1, match.clock);
      const thrill = clamp(0.45 + e.shots.length * 0.035);
      this.arena.stands.cheer(thrill);
      sound?.crowd(thrill * (match.demo ? 0 : 0.3 + match.rival.level * 0.08), e.to === 1);
    }
    this.o.onEvent(e);
  }

  /** 球：位置照规则层；球托永远朝前，出手后翻一下再稳住 */
  private fly(dt: number) {
    const match = this.match!;
    const { p, v } = match.shuttle;
    this.shuttle.position.set(p.x, p.y, p.z);
    const s = Math.hypot(v.x, v.y, v.z);
    if (match.phase === 'ready') this.dir.set(match.server * 0.25, -0.25, -match.server).normalize();
    else if (s > 0.6) this.dir.lerp(V(v.x / s, v.y / s, v.z / s), 1 - Math.exp(-dt * 38)).normalize();
    this.shuttle.quaternion.setFromUnitVectors(V(0, 1, 0), this.dir);
    this.spin += dt * Math.min(30, s * 1.4);
    this.shuttle.rotateY(this.spin);
    // 离得远时把球画大一点，看得清从哪来
    this.shuttle.scale.setScalar(1.35 * clamp(this.camera.position.distanceTo(this.shuttle.position) / 6, 1, 2));
    this.spot.update(p);
    this.trail.update(p, this.clock, this.camera.position, match.phase === 'rally' && dt > 0, 0.03 * clamp(this.camera.position.distanceTo(this.shuttle.position) / 3.4, 0.3, 1));
  }

  // ———— 相机

  private goal() {
    const m = this.match!;
    const { aspect } = this.camera;
    const tall = aspect < 0.9;
    if (this.view === 'watch') {
      const t = this.clock * 0.05;
      const wide = tall ? 1.35 : 1;
      return { eye: V(Math.sin(t) * 3.4 * wide + 1.2, 2.9 + Math.sin(t * 1.7) * 0.4, (tall ? 9.6 : 8.9) - Math.cos(t) * 0.5), fov: tall ? 54 : 40 };
    }
    if (this.view === 'behind') {
      const b = m.me.body;
      return { eye: V(b.r * 0.6 - (tall ? 0.35 : 0.7), 3.5, Math.min(10.7, b.d + (tall ? 4.1 : 4.8))), fov: tall ? 64 : 47 };
    }
    // 真实的眼睛高度会被网带挡住对手半个头：抬高一点，看得见人也看得见球
    const eye = this.me.eye.clone();
    eye.y = 1.8 + (eye.y - 1.5) * 0.55;
    // 抬头时视角自动放宽：球在上沿，下沿还看得到对手，不至于满屏天花板
    const wide = clamp(this.pitch / 0.62) ** 1.2;
    return { eye, fov: (tall ? 72 : clamp(58 - (aspect - 1.3) * 16, 46, 60)) + wide * (tall ? 14 : 24) };
  }

  /** 该往哪看：正在来的球要在画面里，但不追着球把头甩来甩去 */
  private aim(k: number, snap = false) {
    const m = this.match!;
    const eye = this.camera.position;
    const ball = m.shuttle.p;
    if (this.view === 'watch') {
      const want = V(ball.x * 0.18, 1.1 + Math.max(0, ball.y - 2.5) * 0.1, ball.z * 0.14 - 0.6);
      this.look.lerp(want, snap ? 1 : 1 - Math.exp(-k * 2.2));
      this.camera.lookAt(this.look);
      return;
    }
    if (this.view === 'behind') {
      const want = V(m.me.body.r * 0.3 + ball.x * 0.1, (this.camera.aspect < 0.9 ? 1.25 : 0.55) + Math.max(0, ball.y - 3) * 0.26, -2.4);
      this.look.lerp(want, snap ? 1 : 1 - Math.exp(-k * 6));
      this.camera.lookAt(this.look);
      return;
    }
    // 第一人称：平时看对手和网，球高了抬头，抬到球在画面上沿以内就停
    const foe = m.foe.body;
    const front = V(-foe.r * 0.4, 1.28, -foe.d * 0.75).sub(eye);
    const baseYaw = Math.atan2(-front.x, -front.z);
    const basePitch = Math.atan2(front.y, Math.hypot(front.x, front.z));
    const to = V(ball.x, ball.y, ball.z).sub(eye);
    const flat = Math.hypot(to.x, to.z);
    const incoming = m.phase === 'rally' && m.hitter === -1;
    const half = (this.camera.fov * Math.PI) / 360;
    const halfW = Math.atan(Math.tan(half) * this.camera.aspect);
    let pitch = basePitch;
    let yaw = baseYaw;
    if (m.phase === 'rally' || m.phase === 'dead') {
      const by = Math.atan2(-to.x, -to.z);
      const bp = Math.atan2(to.y, flat);
      const top = half * 0.78;
      const low = half * 0.62;
      pitch = Math.max(basePitch, Math.min(bp - top, 0.66));
      if (bp < pitch - low) pitch = bp + low;
      // 球快到头顶时左右方位会乱转，靠近就不再追
      const trust = clamp((flat - 0.5) / 1.4);
      const rel = Math.atan2(Math.sin(by - baseYaw), Math.cos(by - baseYaw));
      const edge = halfW * (incoming ? 0.42 : 0.66);
      if (Math.abs(rel) > edge && to.z < 0.5) yaw = baseYaw + (rel - Math.sign(rel) * edge) * trust;
      yaw = clamp(yaw, -0.95, 0.95);
    }
    const rate = this.o.calm ? 5 : 9.5;
    const s = snap ? 1 : 1 - Math.exp(-k * rate);
    this.pitch += (pitch - this.pitch) * s;
    this.yaw += (yaw - this.yaw) * s;
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  private follow(dt: number) {
    const g = this.goal();
    const smooth = this.view === 'first' ? 16 : 5;
    const s = 1 - Math.exp(-dt * smooth);
    this.eye.x += (g.eye.x - this.eye.x) * s;
    this.eye.z += (g.eye.z - this.eye.z) * s;
    // 上下颠簸滤掉一大半，防晕
    this.eye.y += (g.eye.y - this.eye.y) * (1 - Math.exp(-dt * (this.view === 'first' ? 7 : 4)));
    this.camera.position.copy(this.eye);
    this.aim(dt);
    this.kick *= Math.exp(-dt * 11);
    this.shake *= Math.exp(-dt * 13);
    if (this.shake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * 0.02 * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * 0.02 * this.shake;
    }
    const fov = g.fov - this.kick * 2.6;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (dt > 0.2 ? 1 : 1 - Math.exp(-dt * 14));
      this.camera.updateProjectionMatrix();
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
