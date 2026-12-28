// 舞台：把规则层、人物、场馆、相机、声音接到一起。每帧走一次。界面（React）只管给它输入、听它的事件

import * as THREE from 'three';
import type { Sound } from '../audio.ts';
import { type GameEvent, type Match } from '../match.ts';
import type { Spot as Place } from '../body.ts';
import { toWorld } from '../body.ts';
import { type Outfit, OUTFIT, racketOf } from '../kit.ts';
import type { Rival } from '../rivals.ts';
import { lookOf, playerOf } from '../roster.ts';
import { type Arena, buildArena } from './arena.ts';
import { Burst, Marker, Ring, Spot, Swoosh, Trail } from './effects.ts';
import { makeRacket, makeShuttle } from './gear.ts';
import { Athlete, type AthleteAsset, loadAthlete } from './athlete.ts';
import { type MoveLibrary, Mover, loadMoves } from './mover.ts';
import { Reel } from './replay.ts';
import { screen as paper } from './toon.ts';

/** locker = 更衣室：镜头绕到网前看自己选的球员 */
export type View = 'first' | 'behind' | 'watch' | 'locker';

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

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
  private rackets: ReturnType<typeof makeRacket>[] = [];
  /** 对面的落点、自己等球的位置 */
  private target = new Marker(1.25, true);
  private stand = new Marker(0.8, false);
  private shuttle = makeShuttle();
  private trail = new Trail();
  private spot = new Spot();
  private swoosh = [new Swoosh(), new Swoosh()];
  private reel = new Reel();
  private replayed = false;
  /** 连着打正了几拍：球的拖尾变色，击球声一声比一声高 */
  streak = 0;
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

  /** folder：模型、动作、观众三个文件所在的目录 */
  async load(folder: string, accent: string) {
    const [body, moves, crowd] = await Promise.all([loadAthlete(`${folder}athlete.bin`), loadMoves(`${folder}moves.bin`), loadAthlete(`${folder}crowd.bin`)]);
    this.build(crowd.parts.get('fan')!, body, moves, accent);
    // 着色器先编译好，第一拍不会卡
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  private build(fan: THREE.BufferGeometry, body: AthleteAsset, moves: MoveLibrary, accent: string) {
    const { scene } = this;
    this.arena = buildArena(this.renderer, fan, accent, 0.35 + 0.6 * this.o.quality);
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
      const figure = new Athlete(body, lookOf(OUTFIT));
      const racket = makeRacket(side === 1 ? '#d4f33f' : '#ffffff', side === 1 ? '#ffffff' : '#17140f');
      figure.racket.add(racket.group);
      scene.add(figure.root);
      this.rackets[side === 1 ? 0 : 1] = racket;
      return new Mover(figure, moves);
    };
    this.me = player(1);
    this.foe = player(-1);
    this.shuttle.scale.setScalar(1.35);
    scene.add(this.shuttle, this.trail.mesh, ...this.swoosh.map((s) => s.mesh), this.spot.mesh, this.target.mesh, this.stand.mesh, this.burst.group, this.ring.sprite);
  }

  /** 换一场 */
  play(match: Match, rival: Rival, view: View, you: string, outfit: Outfit = OUTFIT) {
    this.match = match;
    this.foe.figure.dress(rival.look);
    this.foe.style = rival.style ?? null;
    this.rackets[1].frame.uniforms.color.value.set(rival.look.shirt === '#17140f' ? rival.look.trim : rival.look.shirt);
    if (match.demo) {
      this.me.figure.dress(match.demo.look);
      this.me.style = match.demo.style ?? null;
    } else this.wear(outfit);
    this.target.set(null);
    this.stand.set(null);
    this.me.reset();
    this.foe.reset();
    this.arena.stands.fill(match.demo ? 0.8 : 0.22 + rival.level * 0.085);
    this.you = you;
    this.streak = 0;
    this.replayed = false;
    this.reel.clear();
    this.trail.clear();
    for (const s of this.swoosh) s.clear();
    this.setView(view);
  }

  /** 换上选的球员、球衣、球鞋和球拍 */
  wear(outfit: Outfit) {
    this.me.figure.dress(lookOf(outfit));
    this.me.style = playerOf(outfit.player).style;
    const { frame, grip } = racketOf(outfit.racket);
    this.rackets[0].frame.uniforms.color.value.set(frame);
    this.rackets[0].grip.uniforms.color.value.set(grip);
  }

  /** 对面场上的落点圈。颜色和三种打法一致 */
  aimAt(at: { intent: 'deep' | 'attack' | 'soft'; target: Place } | null) {
    this.target.set(at && toWorld(-1, at.target, 0), at ? { deep: '#ffffff', attack: '#ff7d6b', soft: '#d4f33f' }[at.intent] : undefined);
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
    const alone = view === 'locker';
    this.foe.figure.root.visible = !alone;
    this.shuttle.visible = !alone;
    this.arena.net.group.visible = !alone;
    this.trail.clear();
    // 球场的灯在头顶，站着给人看的时候脸是黑的：灯挪到人的斜前方
    const { sun } = this;
    if (alone) {
      this.detail = 'player';
      const b = this.me.at;
      sun.position.set(b.x - 2.6, 5.4, b.z - 6);
      sun.target.position.set(b.x, 0.9, b.z);
    } else {
      sun.position.set(2.2, 12, 2.5);
      sun.target.position.set(0, 0, 0);
    }
    if (this.match) this.snap();
  }

  /** 更衣室里在挑什么，镜头就凑近看什么 */
  detail: 'player' | 'racket' | 'shoes' | 'shirt' = 'player';

  /** 首页上标题卡挡住了左下角：把球场往空的地方挪。x、y 是画面宽高的几分之几，往右、往上为正 */
  shift = { x: 0, y: 0 };

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(paper.value);
    this.camera.aspect = width / height;
    // 横屏时大屏正好在比分条后面，两份比分叠在一起：打的时候不显示
    if (this.arena) this.arena.screen.mesh.visible = this.camera.aspect < 0.9 || this.view === 'watch';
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
    if (this.reel.playing) {
      this.rerun(real);
      return;
    }
    // 决定胜负的那一球要落地时放慢，让人看清楚
    if (match.phase === 'rally' && match.flight && match.matchPoint && !match.demo && !match.online && !match.who(-match.hitter as 1 | -1).contact && match.flight.end - match.since < 0.7) dt *= 0.38;
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < n; i++) match.step(dt / n);
    }
    for (const e of match.take()) this.handle(e);
    // 一场打完，最后一球从低机位慢放一遍
    if (match.phase === 'dead' && match.wait < 1.5 && match.done && !match.demo && !this.replayed && !this.o.calm) {
      this.replayed = true;
      if (this.reel.start(match.clock - (3 - match.wait))) {
        this.trail.clear();
        for (const w of this.swoosh) w.clear();
      }
    }
    this.clock += dt;
    this.me.update(dt, match, match.me);
    this.foe.update(dt, match, match.foe);
    if (dt > 0 && match.phase !== 'ready') this.reel.record(match.clock, [this.me.figure, this.foe.figure], match.shuttle.p);
    this.sweep(this.clock, dt);
    for (const a of [this.me, this.foe]) {
      for (const s of a.steps) this.o.sound?.step(s, this.view === 'first' && s.side === 1);
      a.steps.length = 0;
    }
    this.o.sound?.breath(this.view === 'watch' ? 0 : 1 - match.me.body.legs);
    this.fly(dt);
    this.arena.net.update(dt);
    this.arena.stands.update(dt);
    this.burst.update(real);
    const { wish } = match.me;
    this.stand.set(wish && !match.demo && match.phase === 'rally' && match.hitter === 1 ? toWorld(1, wish, 0) : null);
    this.target.update(real);
    this.stand.update(real);
    this.follow(real);
    this.ring.update(match.shuttle.p, this.view === 'watch' || this.view === 'locker' ? null : match.due, this.camera);
    const r = match.rival;
    const left = match.demo ? match.demo.name : this.you;
    this.arena.screen.show(this.o.name?.(r.city) ?? r.city, left, r.name, match.demo ? match.score[1] : null, match.score[-1], r.look.shirt === '#17140f' || r.look.shirt === '#ffffff' ? '#d4f33f' : r.look.shirt, match.server);
    this.o.onFrame?.(this);
  }

  /** 拍头扫过的弧光。第一人称里自己的那道太近，不画 */
  private sweep(now: number, dt: number) {
    [this.me, this.foe].forEach((m, i) => {
      const s = this.swoosh[i];
      s.mesh.visible = !(i === 0 && this.view === 'first');
      s.update(m.figure.world(V(), 0.6), m.figure.world(V(), 0.36), now, dt);
    });
  }

  get replaying() {
    return this.reel.playing;
  }

  /** 不看回放了 */
  skip() {
    this.reel.stop();
  }

  /** 赛点慢镜 */
  private rerun(real: number) {
    const { reel } = this;
    const people: [Athlete, Athlete] = [this.me.figure, this.foe.figure];
    this.me.figure.headless(false);
    const struck = reel.play(real, people);
    this.clock += real * 0.3;
    this.sweep(this.clock, real * 0.3);
    this.shuttle.position.copy(reel.ball);
    this.shuttle.quaternion.setFromUnitVectors(V(0, 1, 0), reel.heading);
    this.shuttle.scale.setScalar(1.25);
    this.spot.update(reel.ball);
    this.trail.life = 0.3;
    if (struck) {
      this.burst.pop(reel.ball, 'clean', 0.7);
      if (this.lastHit) this.o.sound?.hit({ ...this.lastHit, quality: 1 }, this.camera.position);
    }
    reel.camera(this.camera, this.camera.aspect < 0.9);
    this.trail.update(reel.ball, this.clock, this.camera.position, true, 0.022);
    this.arena.stands.update(real * 0.4);
    this.burst.update(real * 0.45);
    this.ring.sprite.visible = false;
    if (!reel.playing) {
      // 看完回放直接出结果
      if (this.match) this.match.wait = Math.min(this.match.wait, 0.35);
      this.me.figure.headless(this.view === 'first');
      this.trail.clear();
      for (const s of this.swoosh) s.clear();
      this.snap();
    }
    this.o.onFrame?.(this);
  }
  private lastHit: Extract<GameEvent, { type: 'hit' }> | null = null;

  private handle(e: GameEvent) {
    const match = this.match!;
    const calm = this.o.calm;
    const sound = this.o.sound;
    if (e.type === 'hit') {
      const who = e.side === 1 ? this.me : this.foe;
      who.struck(e.p, e.grip, e.shot.stroke, match.clock);
      this.reel.struck(match.clock, e.p, e.side);
      this.lastHit = e;
      if (e.side === 1 && match.shots.length > 1) this.streak = e.clean === 'clean' ? this.streak + 1 : 0;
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
      const hot = e.side === 1 && !match.demo ? Math.min(3, Math.floor(this.streak / 3)) : 0;
      this.trail.color.set(['', '#d4f33f', '#ffc24d', '#ff7d6b'][hot] || (hard ? '#ffe36e' : '#ffffff'));
      this.swoosh[e.side === 1 ? 0 : 1].color.set(['#ffffff', '#d4f33f', '#ffc24d', '#ff7d6b'][hot]);
      this.trail.life = hard ? 0.2 : 0.27;
      sound?.hit(e, this.camera.position, e.side === 1 && !match.demo ? this.streak : 0);
      if (match.shots.length > 14) this.arena.stands.cheer(0.16);
    } else if (e.type === 'swing') sound?.whoosh(e.miss, (match.me.contact?.p.y ?? 1) > 2.1);
    else if (e.type === 'netted' || e.type === 'tape') {
      const v = match.flight?.samples[0]?.v;
      this.arena.net.strike(e.p.x, e.p.y, (v ? -Math.sign(e.p.z || -match.hitter) : 1) * 1.6 * match.hitter * -1);
      sound?.net(e.type === 'tape', e.p);
    } else if (e.type === 'bounce') {
      this.burst.pop({ x: e.p.x, y: 0.05, z: e.p.z }, 'floor', 0.5);
      sound?.bounce(e.p, e.speed);
    } else if (e.type === 'point') {
      if (e.to !== 1) this.streak = 0;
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
    if (this.view === 'locker') {
      // 人占画面的一边，另一边留给选单
      const b = this.me.at;
      const h = this.me.figure.look.height;
      const t = Math.sin(this.clock * 0.25) * 0.22;
      // 多近、多高
      const [near, high] = { player: [1, 0.72], shirt: [0.62, 0.8], racket: [0.72, 0.6], shoes: [0.52, 0.34] }[this.detail];
      const far = (tall ? (this.detail === 'player' ? 6 : 5) : 3.7) * near;
      return { eye: V(b.x + Math.sin(t) * far - 0.5 * near, h * high, b.z - Math.cos(t) * far), fov: tall ? 46 : 36 };
    }
    if (this.view === 'watch') {
      const t = this.clock * 0.05;
      const wide = tall ? 1.35 : 1;
      // 近处的人退到底线，镜头跟着退、抬高，脚不出画
      const deep = Math.max(0, this.me.at.z - 3.2);
      return { eye: V(Math.sin(t) * 3.4 * wide + 1.2, 2.9 + Math.sin(t * 1.7) * 0.4 + deep * 0.42, (tall ? 9.6 : 8.9) - Math.cos(t) * 0.5 + deep * 0.75), fov: tall ? 54 : 42 };
    }
    if (this.view === 'behind') {
      // 跟着自己走，退到底线也要看得见脚
      const b = this.me.at;
      const deep = Math.max(0, b.z - 3.6);
      // 球飞得高：画面放宽，不是抬头，抬头就看不见自己的脚了
      const up = clamp((m.shuttle.p.y - 3) / 5) * 5;
      return { eye: V(b.x * (tall ? 0.84 : 0.62) - (tall ? 0.3 : 0.6), (tall ? 4.5 : 4.35) + deep * 0.24, Math.min(13, b.z + (tall ? 4.7 : 5.3) + deep * 0.3)), fov: (tall ? 64 : 46) + deep * 1.6 + up * (tall ? 1.1 : 1.5) };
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
    if (this.view === 'locker') {
      const b = this.me.at;
      const y = { player: 0.52, shirt: 0.72, racket: 0.5, shoes: 0.09 }[this.detail];
      const want = V(b.x, this.me.figure.look.height * y, b.z);
      if (this.detail === 'racket') {
        const { racket } = this.me.figure;
        want.lerp(racket.getWorldPosition(V()).add(V(0, 0.4, 0).applyQuaternion(racket.getWorldQuaternion(new THREE.Quaternion()))), 0.75);
      }
      this.look.lerp(want, snap ? 1 : 1 - Math.exp(-k * 5));
      this.camera.lookAt(this.look);
      return;
    }
    if (this.view === 'watch') {
      const want = V(ball.x * 0.18, 1.1 + Math.max(0, ball.y - 2.5) * 0.1 - Math.max(0, this.me.at.z - 3.2) * 0.12, ball.z * 0.14 - 0.6);
      this.look.lerp(want, snap ? 1 : 1 - Math.exp(-k * 2.2));
      this.camera.lookAt(this.look);
      return;
    }
    if (this.view === 'behind') {
      const want = V(this.me.at.x * (this.camera.aspect < 0.9 ? 0.62 : 0.3) + ball.x * 0.1, (this.camera.aspect < 0.9 ? 0.6 : 0.1) + clamp((ball.y - 3) / 5) * (this.camera.aspect < 0.9 ? 0.9 : 0.55), -2.4);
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
    // 人往后退的时候跟得紧一点，不然脚会出画
    this.eye.z += (g.eye.z - this.eye.z) * (this.view === 'behind' && g.eye.z > this.eye.z ? 1 - Math.exp(-dt * 9) : s);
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
