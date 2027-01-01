// 舞台：把规则层、人物、场馆、相机、声音接到一起。每帧走一次。界面（React）只管给它输入、听它的事件

import * as THREE from 'three';
import type { Sound } from '../audio.ts';
import type { CupId } from '../cup.ts';
import { type GameEvent, type Match, windowOf } from '../match.ts';
import { pace } from '../pace.ts';
import { type Flight, type Vec, at as flightAt } from '../physics.ts';
import { toWorld } from '../body.ts';
import { type Outfit, OUTFIT, racketOf } from '../kit.ts';
import { cordOf } from '../strings.ts';
import type { Zone } from '../drills.ts';
import type { Rival } from '../rivals.ts';
import { lookOf, playerOf } from '../roster.ts';
import { settled, strokeFor, type Stroke } from '../strokes.ts';
import { type Arena, buildArena, reflect } from './arena.ts';
import { ahead, ease, gaze, toward, type Sight } from './gaze.ts';
import { CUT, CutIn, type CutKind } from './cutin.ts';
import { Beam, Burst, Confetti, Gauge, Marker, Ring, Shock, Spot, Swoosh, Trail } from './effects.ts';
import { makeRacket, makeShuttle } from './gear.ts';
import { Athlete, type AthleteAsset, B, loadAthlete } from './athlete.ts';
import { type CheerLibrary, type Dance, type MoveLibrary, Mover, loadCheers, loadMoves } from './mover.ts';
import { Practice } from './practice.ts';
import { Prize } from './prize.ts';
import { Stringer } from './stringer.ts';
import { Reel } from './replay.ts';
import { toy } from './crew.ts';
import { CAST } from './pop.ts';
import { Fire } from './fire.ts';
import { glow, KINDS, kindOf, power, Smash } from './smash.ts';
import { SUN, screen as paper } from './toon.ts';
import { POP, SIZE } from '../style.ts';

/** locker = 更衣室：镜头绕到网前看自己选的球员 */
export type View = 'first' | 'behind' | 'watch' | 'locker';

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const HAZE = new THREE.Color(POP ? '#2a1158' : '#231c42');
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const heavy = (s: Stroke) => s === 'smash' || s === 'jump-smash' || s === 'kill';
/** 这支拍穿上这种线是什么颜色、什么样子 */
const colorsOf = (racket: string, string?: string) => ({ ...racketOf(racket), strings: cordOf(string).color, design: racketOf(racket) });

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
  /** 切特写了：谁、哪一拍、多少秒 */
  onCut?(cut: { kind: CutKind; mine: boolean; stroke: Stroke; kmh: number; long: number; shape: CutIn['shape'] }): void;
  /** 新画风：玩家自己的人换了样子，头像重拍了一张 */
  onFace?(url: string): void;
  /** 手机切到后台、内存紧张时，系统会把画面收走：gone = 没了；之后多半会还回来 */
  onLost?(gone: boolean): void;
}

/** 第一人称的眼睛比头退后多少米：竖屏窄，多退一点 */
const back = (aspect: number) => (aspect < 0.9 ? 1.8 : 1.4);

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

  /** 对面场上：按着方向键要打的那一块 */
  target = new Marker(1.5, true);
  private stand = new Marker(0.8, false);
  /** 训练用的东西，第一次练才做出来 */
  private kit: Practice | null = null;
  private prize: Prize | null = null;
  /** 穿线机：第一次打开才做 */
  bench: Stringer | null = null;
  /** 训练里亮着的那一块 */
  set zone(z: Zone | null) {
    if (this.kit) this.kit.zone = z;
  }
  /** 打进去了：地上炸一圈，那一块闪一下 */
  scored(p: Vec | null) {
    this.kit?.hit();
    if (p) this.shock.pop(p);
  }
  /** 两个人脚下的体力 */
  private gauge = [new Gauge(), new Gauge()];

  private cut = new CutIn();
  /** 看过的那一次挥拍；这一分切过特写没有；上一次是什么时候；切过的那一拍什么时候碰球 */
  private swung: object | null = null;
  private cutUsed = false;
  private cutAt = -99;
  private cutHit = -1;
  private shock = new Shock();
  private shuttle = makeShuttle();
  private trail = new Trail();
  private spot = new Spot();
  private beam = new Beam();
  /** 输家头上那一束：小、冷 */
  private lonely = new Beam('#b9c8ff', 0.62);
  private paper!: Confetti;
  private swoosh = [new Swoosh(), new Swoosh()];
  private reel = new Reel();
  private replayed = false;
  /** 完美杀球还在飞：拖尾加粗，落地炸一圈 */
  private blast = false;
  private burst = new Burst();
  /** 新画风的杀球特效；老画风没有 */
  private smash: Smash | null = POP ? new Smash() : null;
  /** 带火的球拍单独一套 */
  private fire: Fire | null = POP ? new Fire() : null;
  /** 两个人的球拍各带哪一套特效（KINDS 里第几个）：自己、对手 */
  private kinds: [number, number] = [0, 0];
  /** 杀出去还没落地的球用哪一套，-1 是没有；多快，0–1 */
  private struck = -1;
  private force = 0;
  /** 球后面的带子是哪一套，-1 是普通球的淡线。球落地以后带子还要收完，所以和 struck 分开记 */
  private band = -1;
  private slim = false;
  ring = new Ring();
  private sun = new THREE.DirectionalLight('#fff3dc', 2.7);
  private o: StageOptions;
  private last = 0;
  private frame = 0;
  private running = false;
  private stop = 0;
  /** 定完帧，再慢放一小会儿 */
  private linger = 0;
  /** 震动的能量，0–1：画面抖多少按它的平方算，小击轻轻一动，完美杀球才明显 */
  private trauma = 0;
  private kick = 0;
  private look = V(0, 1.3, -4);
  private eye = V(0, 1.6, 4);
  private pitch = 0;
  private yaw = 0;
  private clock = 0;
  /** 球拍上的光走的钟：只管往前，定帧、慢放、回放都不影响它 */
  private glint = 0;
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
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.found);
  }
  private lost = () => this.o.onLost?.(true);
  private found = () => {
    // 模型和贴图 three.js 会自己重传，只有这张在显卡里拍的要重拍
    if (this.arena) this.scene.environment = this.arena.environment = reflect(this.renderer);
    this.o.onLost?.(false);
  };

  /** folder：模型、动作、观众三个文件所在的目录 */
  async load(folder: string, accent: string) {
    this.folder = folder;
    const [body, moves, crowd] = await Promise.all([POP ? loadAthlete(`${folder}pop/athlete.bin`) : loadAthlete(`${folder}athlete.bin`, `${folder}shape.bin`), loadMoves(`${folder}moves.bin`), loadAthlete(`${folder}crowd.bin`)]);
    this.build(crowd.parts.get('fan')!, body, moves, accent);
    // 头发另外下载，等它戴上再编译
    await Promise.all([this.me.figure.hair.ready, this.foe.figure.hair.ready]);
    // 着色器先编译好，第一拍不会卡
    await this.renderer.compileAsync(this.scene, this.camera);
    await this.cut.warm(this.renderer, this.scene, this.me.figure);
  }

  private build(fan: THREE.BufferGeometry, body: AthleteAsset, moves: MoveLibrary, accent: string) {
    const { scene } = this;
    this.arena = buildArena(this.renderer, fan, accent, 0.35 + 0.6 * this.o.quality);
    scene.add(this.arena.group);
    scene.environment = this.arena.environment;
    scene.environmentIntensity = 0.5;
    scene.background = new THREE.Color(POP ? '#150833' : '#0d0a18');
    scene.fog = new THREE.Fog('#231c42', 16, 46);
    scene.add(POP ? new THREE.HemisphereLight('#e4dcff', '#5a6cff', 1.75) : new THREE.HemisphereLight('#fdf8ff', '#6fae93', 1.7));
    const { sun } = this;
    if (POP) sun.color.set('#ffeef8');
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
      const figure = new Athlete(body, POP ? CAST[side === 1 ? 'girl' : 'boy'] : lookOf(OUTFIT));
      const racket = makeRacket(colorsOf(OUTFIT.racket));
      figure.racket.add(racket.group);
      scene.add(figure.root);
      this.rackets[side === 1 ? 0 : 1] = racket;
      return new Mover(figure, moves);
    };
    this.me = player(1);
    this.foe = player(-1);
    this.shuttle.scale.setScalar(1.35);
    this.paper = new Confetti(this.o.quality > 0.6 ? 220 : 130);
    scene.add(this.shuttle, this.trail.mesh, ...this.swoosh.map((s) => s.mesh), this.spot.mesh, this.target.mesh, this.stand.mesh, this.lonely.group, this.paper.mesh, ...this.gauge.map((g) => g.mesh), this.shock.mesh, this.burst.group, this.ring.group, this.beam.group);
    if (this.smash) {
      scene.add(this.smash.group);
      if (this.fire) scene.add(this.fire.group);
      // 挥拍的弧光垫在特效下面：和手机版一样先画，不然会横着盖住炸开的形状
      for (const s of this.swoosh) s.mesh.renderOrder = 0.05;
      // 网排在杀球特效后面画，特效才在网的后面。Group 的次序会带着整组走，不能动
      this.arena.net.group.traverse((o) => {
        if (!(o instanceof THREE.Group)) o.renderOrder += 0.3;
      });
    }
  }

  /** 换一场 */
  play(match: Match, rival: Rival, view: View, you: string, outfit: Outfit = OUTFIT) {
    this.match = match;
    const theirs = { name: rival.name, number: `${rival.level}`, ...rival.look };
    this.foe.figure.dress(POP ? toy(theirs) : theirs);
    this.foe.style = rival.style ?? null;
    // 朋友用的是自己选的拍子；电脑对手的拍子跟着球衣配色
    const { shirt, trim, dye } = rival.look;
    this.kinds[1] = rival.racket ? kindOf(racketOf(rival.racket).burst) : 0;
    this.rackets[1].paint(rival.racket ? colorsOf(rival.racket, rival.string) : { frame: shirt === '#17140f' ? trim : shirt, accent: dye ?? (shirt === '#17140f' ? '#ffffff' : trim), strings: '#fbfaf4', grip: shirt === '#17140f' ? '#ffffff' : '#17140f' });
    if (match.demo) {
      this.me.figure.dress(POP ? toy({ name: match.demo.name, number: `${match.demo.level}`, ...match.demo.look }) : match.demo.look);
      this.me.style = match.demo.style ?? null;
      this.kinds[0] = 0;
    } else this.wear(outfit);
    this.target.set(null);
    this.stand.set(null);
    this.cut.stop();
    this.cutUsed = false;
    this.cutHit = -1;
    this.stop = this.linger = this.trauma = 0;
    if (this.party || this.trial) this.o.sound?.hush();
    this.entry = this.party = this.trial = null;
    this.aside = 0;
    this.cover = { x: 0, y: 0 };
    this.paper.clear();
    this.prize?.hide();
    this.arena.stands.groove(null);
    if (this.house < 1) this.house = 0.99;
    this.beam.group.visible = this.lonely.group.visible = false;
    this.beam.power(1);
    this.me.figure.root.visible = true;
    this.blast = false;
    this.struck = this.band = -1;
    this.smash?.calm();
    this.fire?.calm();
    this.me.reset();
    this.foe.reset();
    // 训练馆里没有观众
    const drill = !!match.coach?.stand;
    this.arena.stands.fill(drill ? 0 : match.demo ? 0.8 : 0.22 + rival.level * 0.085);
    if (drill && !this.kit) this.scene.add((this.kit = new Practice()).group);
    if (this.kit) {
      this.kit.zone = null;
      this.kit.group.visible = drill;
    }
    this.you = you;
    this.replayed = false;
    this.reel.clear();
    this.trail.clear();
    for (const s of this.swoosh) s.clear();
    this.setView(view);
  }

  // ———— 出场：场馆暗下来，追光照着对手走进来，再换到你，然后灯全亮、镜头升起来开打

  /** t：这个人走了几秒，long：一共走几秒 */
  private entry: { from: number; t: number; long: number; shot: 0 | 1 | 2 | -1; on: (shot: 0 | 1 | null) => void } | null = null;
  /** 场馆的灯开了多少：0 = 只有追光 */
  private house = 1;

  enter(on: (shot: 0 | 1 | null) => void) {
    this.entry = { from: performance.now(), t: 0, long: 0, shot: -1, on };
  }

  /** 不看出场了，直接开打 */
  begin() {
    const { entry } = this;
    if (!entry) return;
    this.entry = null;
    this.beam.group.visible = false;
    this.me.figure.root.visible = true;
    this.me.reset();
    this.foe.reset();
    this.setView(this.view);
    // 从高处落到转播机位
    if (this.view === 'behind') this.eye.add(V(0, 2.4, -2.6));
    entry.on(null);
  }

  /** 返回 true：这一帧是出场，比赛还没开始走 */
  private parade(real: number) {
    const e = this.entry!;
    const m = this.match!;
    const next = e.t >= e.long;
    const shot = next ? e.shot + 1 : e.shot;
    // 联机时对方已经发球了，不能再等；没有显卡画得很慢的，也不拖着
    if (shot > 1 || performance.now() - e.from > 6000 || m.phase !== 'ready' || m.serving) {
      this.begin();
      return false;
    }
    const [who, f, other] = shot ? [this.me, m.me, this.foe] : [this.foe, m.foe, this.me];
    if (next) {
      e.shot = shot as 0 | 1;
      e.t = 0;
      e.long = who.parade(f, shot + this.walkOn);
      if (shot) this.walkOn++;
      who.figure.headless(false);
      who.figure.root.visible = true;
      other.figure.root.visible = this.arena.net.group.visible = this.shuttle.visible = false;
      this.beam.group.visible = true;
      this.ring.group.visible = false;
      this.target.set(null);
      this.stand.set(null);
      this.house = 0;
      this.o.sound?.crowd(shot ? 0.85 : 0.3, !!shot);
      e.on(e.shot);
    }
    this.clock += real;
    e.t += real;
    who.update(real, m, f);
    // 换了地方，头发和布从头来，不能留着更衣室里的样子
    who.figure.sway(real);
    const u = clamp(e.t / e.long);
    const p = who.at;
    // 脸朝哪边
    const way = shot ? -1 : 1;
    this.shine(V(p.x + 1.6, 4.6, p.z + way * 4.2), V(p.x, 0.9, p.z));
    this.beam.aim(p, way);
    const tall = this.camera.aspect < 0.9;
    const h = who.figure.look.height * SIZE;
    // 低机位，跟着人往后退，慢慢推近
    const far = (tall ? 3.9 : 3.6) - 0.7 * u;
    const side = (shot ? 1 : -1) * (0.75 - 0.5 * u);
    this.eye.set(p.x + side, 0.62 + 0.4 * u, p.z + way * far);
    this.camera.position.copy(this.eye);
    this.camera.fov = tall ? 50 : 38;
    this.camera.updateProjectionMatrix();
    this.look.set(p.x + (tall ? 0 : way * -0.34), h * (tall ? 0.5 : 0.52), p.z);
    this.camera.lookAt(this.look);
    this.arena.stands.update(real);
    this.gauge.forEach((g) => (g.mesh.visible = false));
    this.swoosh.forEach((s) => (s.mesh.visible = false));
    // 出场这几秒正好把特效的形状画完
    this.smash?.update(real);
    this.spot.mesh.visible = false;
    this.lights();
    return true;
  }
  private walkOn = 0;

  // ———— 一场打完：赢的人在镜头前跳，输的人在网那边垂头丧气地来回走，一直演到你点下一场

  private cheers: CheerLibrary | null = null;
  private folder = '';
  private party: { win: 1 | -1; dance: Dance; sulk: Dance; beat: number; t: number; bar: number; shot: string; side: number } | null = null;
  /** 试跳站在哪 */
  private floor: { x: number; z: number } | null = null;
  /** 更衣室里试跳 */
  private trial: { dance: Dance; beat: number } | null = null;

  /** 庆祝动作的文件：打起来以后再悄悄下载 */
  async rehearse() {
    this.cheers ??= await loadCheers(`${this.folder}cheers.bin`);
    return this.cheers.dances;
  }

  /** 跳到第几拍：音乐在放就跟着音乐，没有就自己数 */
  private keep(p: { dance: Dance; beat: number }, real: number) {
    p.beat += (real * p.dance.beats) / p.dance.long;
    const heard = this.o.sound?.beat;
    if (heard == null) return;
    const off = heard - (p.beat % 16) - 16 * Math.round((heard - (p.beat % 16)) / 16);
    // 差得多就一步跳过去，差一点点慢慢追，看不出来
    p.beat = Math.max(0, p.beat + (Math.abs(off) > 0.5 ? off : off * Math.min(1, real * 6)));
  }

  /** 更衣室里跳给你看；null = 站好 */
  async audition(id: string | null) {
    const dances = id ? await this.rehearse().catch(() => []) : [];
    const dance = dances.find((d) => d.id === id);
    if (dance && this.trial?.dance === dance) return;
    if (this.trial) this.me.reset();
    this.trial = dance && this.view === 'locker' ? { dance, beat: 0 } : null;
    if (this.trial) void this.o.sound?.dance(dance!.id, dance!.long / dance!.beats, 0.8);
    else this.o.sound?.hush();
  }

  /** win：谁赢了；id：赢的人选的动作；cup：拿了哪一站的冠军，奖杯从旁边冒出来。返回跳完一遍要几秒；文件还没到就不演，返回 0 */
  celebrate(win: 1 | -1, id: string, cup?: CupId | null) {
    const { cheers, match } = this;
    if (!cheers || !match) return 0;
    if (cup) {
      if (!this.prize) this.scene.add((this.prize = new Prize()).group);
      this.prize.show(cup, -win * (POP ? 1.08 : 0.72), win * (POP ? 2.3 : 1.95), win);
    }
    const dance = cheers.dances.find((d) => d.id === id) ?? cheers.dances.find((d) => !d.lose)!;
    this.me.reset();
    this.foe.reset();
    this.reel.clear();
    this.entry = null;
    this.party = { win, dance, sulk: cheers.dances.find((d) => d.lose)!, beat: 0, t: 0, bar: -1, shot: '', side: 1 };
    for (const a of [this.me, this.foe]) {
      a.figure.headless(false);
      a.figure.root.visible = true;
    }
    this.shuttle.visible = this.spot.mesh.visible = this.ring.group.visible = false;
    this.arena.net.group.visible = true;
    this.smash?.calm();
    this.fire?.calm();
    this.trail.clear();
    this.swoosh.forEach((s) => (s.clear(), (s.mesh.visible = false)));
    this.gauge.forEach((g) => (g.mesh.visible = false));
    this.target.set(null);
    this.stand.set(null);
    this.beam.group.visible = this.lonely.group.visible = true;
    void this.o.sound?.dance(dance.id, dance.long / dance.beats);
    return (dance.long / dance.beats) * 16;
  }
  get dancing() {
    return Boolean(this.party);
  }

  private revel(real: number) {
    const p = this.party!;
    const { match, cheers } = this;
    const { calm } = this.o;
    this.clock += real;
    p.t += real;
    this.keep(p, real);
    const way = p.win;
    const [who, other] = way === 1 ? [this.me, this.foe] : [this.foe, this.me];
    const [f, g] = way === 1 ? [match!.me, match!.foe] : [match!.foe, match!.me];
    who.cheer(cheers!, p.dance, p.beat, { x: 0, z: way * 3.4, yaw: way === 1 ? 0 : Math.PI }, f.body.hand, 0.03);
    other.cheer(cheers!, p.sulk, (p.t / p.sulk.long) * p.sulk.beats, { x: 0, z: -way * 1.9, yaw: 0 }, g.body.hand);
    const bar = Math.floor(p.beat / 4);
    const inside = p.beat / 4 - bar;
    // 每一拍亮一下
    const flash = Math.exp(-(p.beat - Math.floor(p.beat)) * 5);
    // 第四小节是那一下大的：彩纸、欢呼
    if (bar !== p.bar) {
      p.bar = bar;
      const drop = bar % 4 === 3;
      if (bar === 0 || drop || (this.prize?.group.visible && bar < 6)) this.paper.fire({ x: 0, z: way * 3.4 }, bar === 0 ? 70 : 44, bar === 0 ? 1 : 0.86);
      this.arena.stands.cheer(drop || bar === 0 ? 1 : 0.55);
    }
    who.figure.face.draw(p.dance.id === 'dino' && bar % 4 === 3 ? 'effort' : 'happy', 1, 0);
    // 走几步，斜眼瞄一下网那边
    const peek = Math.sin(p.t * 0.9) > 0.72;
    other.figure.face.draw('tired', 1, peek ? Math.sign(other.at.x || 1) * way : 0);
    this.beam.aim(who.at, way);
    this.beam.power(0.8 + 0.45 * flash, 0.3 + 0.12 * flash);
    this.lonely.aim(other.at, way);
    this.lonely.power(0.75, 0.3);

    // 分镜：四小节正面、两小节给输家、两小节低机位。减少动态时只有正面
    const tall = this.camera.aspect < 0.9;
    // 走台步的：先朝镜头走过来，转身往网前走的时候换到输家那边
    const walks = p.dance.beats > 16;
    const turn = bar % 12;
    // 捧杯的时候镜头不去输家那边
    const cup = this.prize?.group.visible;
    const shot = calm ? 'front' : cup ? (turn % 8 < 5 || walks ? 'front' : 'low') : walks ? (turn < 6 ? 'front' : 'loser') : turn < 4 ? 'front' : turn < 6 ? 'loser' : turn < 8 ? 'low' : 'front';
    const big = bar % 4 === 3 && !calm ? 1 - (1 - Math.min(1, inside * 5)) ** 3 : 0;
    if (shot !== p.shot) p.side = Math.sign(other.at.x || 1) * way;
    p.shot = shot;
    const [home, down] = [way * 3.4, this.aside];
    const far = tall ? 3.5 + 1.9 * down : 3.9 + 0.5 * down;
    if (shot === 'front') {
      this.eye.set(way * (0.5 + 0.12 * Math.sin(p.t * 0.35)), 1.05, home + (walks ? (who.at.z - home) * 0.6 : 0) + way * (far - 0.35 * big));
      this.look.set(who.at.x * 0.4, 0.95, home);
      this.shine(V(who.at.x + 1.6, 4.6, who.at.z + way * 4.2), V(who.at.x, 0.9, who.at.z));
    } else if (shot === 'low') {
      this.eye.set(-way * 1.5, 0.34, home + way * (far - 0.75));
      this.look.set(0, 1.02, home);
      this.shine(V(who.at.x - 1.6, 4.6, who.at.z + way * 4.2), V(who.at.x, 0.9, who.at.z));
    } else {
      // 从输家那边看过去：近处一个人低头走，网那边还在跳。站在两个人连线的旁边，两个人都在画面里，谁也不挡谁
      const line = V(other.at.x - who.at.x, 0, other.at.z - who.at.z).normalize();
      this.eye.set(other.at.x, 1.45, other.at.z).addScaledVector(line, 3.3 + 1.2 * down).addScaledVector(V(line.z, 0, -line.x), p.side * (tall ? 1.15 : 1.5));
      const [a, b] = [other, who].map(({ at }) => V(at.x, 1, at.z).sub(this.eye).normalize());
      this.look.copy(this.eye).addScaledVector(a.add(b), 2);
      this.shine(V(other.at.x + 1.4, 4.6, other.at.z - way * 4.2), V(other.at.x, 0.9, other.at.z));
    }
    this.camera.position.copy(this.eye);
    this.camera.fov = (tall ? 50 : 38) - 2.5 * big;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.look);
    who.figure.sway(real);
    if (other.figure.root.visible) other.figure.sway(real);
    this.slide(real);
    this.house = 0.4 + 0.12 * flash;
    this.lights();
    this.prize?.update(real, p.beat, !!calm);
    this.paper.update(real);
    this.burst.update(real);
    this.arena.stands.groove(p.beat);
    this.arena.stands.update(real);
    this.arena.net.update(real);
  }

  /** 成绩单出来了没有（0–1）：人往空的那边让 */
  private aside = 0;
  private cover = { x: 0, y: 0 };
  /** 成绩单占了画面多少：横屏在右边，竖屏在下面 */
  makeRoom(cover: { x: number; y: number }) {
    this.cover = cover;
  }
  private slide(real: number) {
    const want = this.cover.x || this.cover.y ? 1 : 0;
    if (Math.abs(this.aside - want) < 0.002 && this.aside === want) return;
    this.aside += (want - this.aside) * (1 - Math.exp(-real * 5));
    if (Math.abs(this.aside - want) < 0.002) this.aside = want;
    this.shift = { x: (-this.cover.x / 2) * this.aside, y: (this.cover.y / 2) * this.aside };
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (w && h) this.camera.setViewOffset(w, h, -this.shift.x * w, this.shift.y * h, w, h);
  }

  /** 灯暗的时候，人后面几米以外都沉进黑里 */
  private lights() {
    const k = this.house;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = 3.4 + (16 - 3.4) * k;
    fog.far = 9.5 + (46 - 9.5) * k;
    fog.color.set('#080512').lerp(HAZE, k);
  }

  /** 换上选的球员、球衣、球鞋和球拍 */
  wear(outfit: Outfit) {
    this.me.figure.dress(POP ? toy(lookOf(outfit), { shirt: outfit.shirt !== 'own', shoes: outfit.shoes !== 'court' }) : lookOf(outfit));
    this.me.style = playerOf(outfit.player).style;
    this.rackets[0].paint(colorsOf(outfit.racket, outfit.string));
    this.kinds[0] = kindOf(racketOf(outfit.racket).burst);
    if (!POP || outfit.player !== 'you' || !this.o.onFace) return;
    // 发型和衣服到齐了，下一帧顺手拍张头像
    const { figure } = this.me;
    const look = JSON.stringify(figure.look);
    if (look === this.faced) return;
    void Promise.all([figure.hair.ready, figure.clothed]).then(() => (this.snapping = look));
  }
  private faced = '';
  private snapping = '';

  /** 把穿线机推到人前面，球拍夹上去；传空就收走 */
  stringing(outfit: Outfit | null) {
    if (outfit && !this.bench) this.scene.add((this.bench = new Stringer()).group);
    const { bench } = this;
    if (!bench) return;
    bench.group.visible = !!outfit;
    this.rackets[0].group.visible = !outfit;
    this.me.figure.root.visible = !outfit;
    this.detail = outfit ? 'string' : 'racket';
    if (!outfit) return this.shine(V(this.me.at.x - 2.2, 3.1, this.me.at.z - 6), V(this.me.at.x, 0.9, this.me.at.z));
    bench.set(colorsOf(outfit.racket, outfit.string), outfit.tension);
    const b = this.me.at;
    // 机器的正面朝镜头，拍柄朝人
    bench.group.position.set(b.x, 0, b.z - 0.92);
    bench.group.rotation.y = Math.PI;
    // 台面是平的，灯要高一点，不然影子擦着台面全是细纹
    this.shine(V(b.x - 2, 5.2, b.z - 2.4), V(b.x, 0.9, b.z - 0.92));
  }

  /** 场上一点 → 画布上的像素。给界面贴标签用 */
  project(p: { x: number; y: number; z: number }) {
    const c = this.renderer.domElement;
    const v = V(p.x, p.y, p.z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * c.clientWidth, y: (0.5 - v.y * 0.5) * c.clientHeight };
  }

  /** 镜头直接就位，不从上一个位置飘过来 */
  private snap() {
    this.pitch = 0;
    this.me.update(0, this.match!, this.match!.me);
    this.orbit = this.round;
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
    if (this.bench?.group.visible) this.stringing(null);
    this.me.figure.headless(view === 'first');
    this.me.near = view === 'first';
    const alone = view === 'locker';
    this.foe.figure.root.visible = !alone;
    this.shuttle.visible = !alone;
    this.arena.net.group.visible = !alone;
    this.trail.clear();
    this.smash?.clearRibbon();
    // 球场的灯在头顶，站着给人看的时候脸是黑的：灯挪到人的斜前方
    const b = this.me.at;
    if (alone) {
      this.detail = 'player';
      this.shine(V(b.x - 2.2, 3.1, b.z - 6), V(b.x, 0.9, b.z));
    } else {
      this.shine(V(2.2, 12, 2.5), V());
      SUN.set(2.6, 12, 4.4).normalize();
    }
    if (this.match) this.snap();
  }

  /** 更衣室里在挑什么，镜头就凑近看什么 */
  detail: 'player' | 'racket' | 'string' | 'shoes' | 'shirt' | 'legs' | 'face' | 'hair' | 'back' | 'win' = 'player';
  /** 镜头绕着人转到哪了（弧度，0 是正面）：看后面的头发时从旁边绕过去，不从头里穿 */
  private orbit = 0;
  private get round() {
    return this.detail === 'back' ? 2.45 : this.detail === 'hair' ? 0.55 : 0;
  }

  /** 捏脸：灯再压低、挪到脸的正前方，头发和发带的影子才不落在脸上，选的肤色看着就是那个颜色 */
  portrait() {
    this.detail = 'face';
    const b = this.me.at;
    const tall = this.me.figure.look.height * SIZE;
    this.shine(V(b.x - 2.4, tall * 0.9 + 0.6, b.z - 6), V(b.x, tall * 0.9, b.z));
  }

  /** 挪灯：影子和平涂的明暗一起换方向 */
  private shine(from: THREE.Vector3, to: THREE.Vector3) {
    this.sun.position.copy(from);
    this.sun.target.position.copy(to);
    SUN.copy(from).sub(to).normalize();
  }

  /** 首页上标题卡挡住了左下角：把球场往空的地方挪。x、y 是画面宽高的几分之几，往右、往上为正 */
  shift = { x: 0, y: 0 };
  /** 手机横着拿 */
  private low = false;

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(paper.value);
    this.camera.aspect = width / height;
    this.low = width > height && height < 480;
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
      // 哪一帧算错了，也照样往下走、照样画：不能因为一个动作出错，整个画面停在那儿
      this.safely(() => this.tick(dt));
      this.render();
    };
    this.frame = requestAnimationFrame(loop);
  }

  private failed = 0;
  private safely(run: () => void) {
    try {
      run();
    } catch (error) {
      if (this.failed++ < 3) console.error(error);
    }
  }

  pause() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  dispose() {
    this.pause();
    const { domElement: c } = this.renderer;
    c.removeEventListener('webglcontextlost', this.lost);
    c.removeEventListener('webglcontextrestored', this.found);
    this.arena?.dispose();
    this.cut.dispose();
    this.smash?.dispose();
    this.fire?.dispose();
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
    // 放在最前面：出场、庆祝、回放都会提前返回，光不能停
    this.glint += real;
    for (const r of this.rackets) r.tick(this.glint);
    this.bench?.tick(this.glint);
    this.closeUp();
    this.cut.update(real);
    let dt = real * this.speed * pace(match);
    // 联机时两边的时间要一样，不定帧、不慢放
    if (this.stop > 0) {
      this.stop -= real;
      dt = 0;
    } else if (this.linger > 0) {
      this.linger -= real;
      dt *= 0.32;
    } else if (this.speed === 1 && !match.demo && !match.online && match.me.hard > 0.8 && !/smash|kill/.test(match.shots.at(-1)?.stroke ?? '') && match.due !== null && match.due < 0.3 && match.due > 0 && !match.me.swing) {
      // 够不着、扑出去的那一瞬间慢一点，看得清、来得及点。杀过来的球不慢放：接不接得到看反应和预判
      dt *= 0.62;
    }
    if (this.entry && this.parade(real)) return;
    if (this.party) {
      this.revel(real);
      return;
    }
    if (this.house < 1) {
      this.house = Math.min(1, this.house + real / 0.5);
      this.lights();
    }
    if (this.reel.playing) {
      this.rerun(real);
      return;
    }
    // 决定胜负的那一球要落地时放慢，让人看清楚
    if (match.phase === 'rally' && match.flight && match.matchPoint && !match.demo && !match.online && !match.who(-match.hitter as 1 | -1).contact && match.flight.end - match.since < 0.7 && this.linger <= 0) dt *= 0.38;
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < n; i++) match.step(dt / n);
    }
    for (const e of match.take()) {
      this.safely(() => this.handle(e));
      this.safely(() => this.o.onEvent(e));
    }
    // 刚打完，已经切到庆祝了
    if (this.party) return;
    this.windup();
    // 一场打完，最后一球从低机位慢放一遍
    if (match.phase === 'dead' && match.wait < 1.5 && match.done && !match.demo && !this.replayed && !this.o.calm) {
      this.replayed = true;
      if (this.reel.start(match.clock - (3 - match.wait))) {
        this.trail.clear();
        for (const w of this.swoosh) w.clear();
        this.struck = this.band = -1;
        this.smash?.calm();
        this.fire?.calm();
      }
    }
    this.clock += dt;
    this.bench?.update(real);
    this.me.update(dt, match, match.me);
    this.foe.update(dt, match, match.foe);
    this.foe.figure.sway(dt);
    if (this.trial && this.view === 'locker') {
      this.keep(this.trial, real);
      const { x, z } = this.me.at;
      this.floor ??= { x, z };
      this.me.cheer(this.cheers!, this.trial.dance, this.trial.beat, { ...this.floor, yaw: Math.PI }, match.me.body.hand, 0.03);
      this.me.figure.face.draw('happy', 1, 0);
    } else this.floor = null;
    // 试跳会把姿势换掉，头发等姿势定了再晃
    this.me.figure.sway(dt);
    if (dt > 0 && match.phase !== 'ready') this.reel.record(match.clock, [this.me.figure, this.foe.figure], match.shuttle.p);
    this.sweep(this.clock, dt);
    // 脚步：击球前后让一让；一分打完就静下来，下一个球发出来再响
    const c = match.hitter === 1 ? match.foe.contact : match.me.contact;
    const beside = match.since < 0.19 || (!!c && c.t - match.since < 0.16);
    const loud = match.phase === 'rally' || (match.phase === 'dead' && match.since < (match.flight?.end ?? 0) + 0.3);
    for (const a of [this.me, this.foe]) {
      if (loud) for (const s of a.steps) this.o.sound?.step(s, a === this.me, beside);
      a.steps.length = 0;
    }
    // 自己的启动步：落地时脚下一小圈
    const near = match.phase === 'rally' && match.hitter === -1 && match.since < 0.32;
    if (this.me.landed && near && this.view === 'behind') this.burst.pop({ ...this.me.landed, y: 0.03 }, 'floor', 0.62, 0.24, 0.8);
    this.me.landed = this.foe.landed = null;
    this.o.sound?.breath(this.view === 'watch' ? 0 : 1 - match.me.body.legs);
    this.fly(dt);
    this.kit?.update(dt, match, this.camera, !!match.coach?.stand);
    this.arena.net.update(dt);
    this.arena.stands.update(dt);
    this.burst.update(real);
    this.shock.update(real);
    const { wish } = match.me;
    this.stand.set(wish && !match.demo && match.phase === 'rally' && match.hitter === 1 ? toWorld(1, wish, 0) : null);
    this.target.update(real);
    this.stand.update(real);
    const bars = !match.demo && this.view === 'behind' && match.phase !== 'over';
    [this.me, this.foe].forEach((a, i) => this.gauge[i].update(a.at, (i ? match.foe : match.me).body.legs, (i ? match.foe : match.me).body.tank, bars, real, this.clock));
    this.follow(real);
    if (this.smash) this.flare(this.smash, real, dt);
    const own = this.view !== 'watch' && this.view !== 'locker' && !match.me.swing;
    // 圈画在要打到球的那个地方：球飞进圈里、圈也收到头，就是出手的时候
    // 杀过来的球，这个人看清了圈才出来：反应快的人，圈出来得早
    const seen = match.me.heavy < 0.15 || match.since > match.me.react * 0.5;
    this.ring.update(match.me.contact?.p ?? match.shuttle.p, own && seen ? match.due : null, Math.max(match.me.hard, match.me.heavy), windowOf(match.me.hard, match.me.heavy, match.me.skill.bed).clean, this.camera);
    const r = match.rival;
    const left = match.demo ? match.demo.name : this.you;
    this.arena.screen.show(this.o.name?.(r.city) ?? r.city, left, r.name, match.demo ? match.score[1] : null, match.score[-1], r.look.shirt === '#17140f' || r.look.shirt === '#ffffff' ? '#d4f33f' : r.look.shirt, match.server);
    this.o.onFrame?.(this);
  }

  /** 杀球特效的一帧。镜头和球都就位了才铺，不然慢一帧，球会从洞里跑出来 */
  private flare(smash: Smash, real: number, dt: number) {
    const match = this.match!;
    const { position, scale, visible } = this.shuttle;
    smash.look(this.camera);
    smash.ball(position, visible ? 0.044 * scale.x : 0);
    this.coil(smash);
    if (this.band >= 0) smash.ribbon(position, this.clock, match.phase === 'rally' && dt > 0, this.band, (0.2 + 0.07 * this.force) * (this.blast ? 1.3 : 1));
    smash.update(real);
    this.fire?.look(this.camera);
    this.fire?.update(real, this.clock);
  }

  /** 要杀球了：碰球前几笔墨往击球点收。对手的晚一点才出来，不替你报信 */
  private coil(smash: Smash) {
    const match = this.match!;
    if (this.o.calm || match.phase !== 'rally' || this.view === 'watch' || match.demo) return;
    for (let i = 0; i < 2; i++) {
      const f = i ? match.foe : match.me;
      const { swing, contact } = f;
      if (match.hitter === f.side || !swing || !contact || swing.t <= match.since) continue;
      if (!heavy(strokeFor(swing.intent, contact.p.y, Math.abs(contact.p.z), f.leap > 0))) continue;
      const wait = (swing.t - match.since) / (pace(match) * Math.max(0.2, this.speed)) + Math.max(0, this.stop);
      const kind = this.kinds[i ? 1 : 0];
      // 火不用收墨线：拍头快碰到球就着了
      if (kind === 1) {
        if (wait < 0.09) this.fire?.light(i, this.clock, 0.05);
      } else if (i === 0 || wait < 0.08) smash.gather(contact.p, wait, kind);
    }
  }

  /** 拍头扫过的弧光。第一人称里自己的那道太近，不画 */
  private sweep(now: number, dt: number) {
    [this.me, this.foe].forEach((m, i) => {
      const s = this.swoosh[i];
      const [tip, low] = [m.figure.world(V(), 0.6), m.figure.world(V(), 0.36)];
      const shown = !(i === 0 && this.view === 'first');
      if (shown) this.fire?.sweep(i, tip, low, now, dt);
      // 着了火就不画那道白的
      s.mesh.visible = shown && !this.fire?.lit(i, now);
      s.update(tip, low, now, dt);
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
    // 镜头先就位：特效的大小和朝向照它算
    reel.camera(this.camera, this.camera.aspect < 0.9);
    this.smash?.look(this.camera);
    this.fire?.look(this.camera);
    this.smash?.ball(reel.ball, 0.06);
    if (struck) {
      const last = this.lastHit;
      // 最后那一拍是杀球：回放里也炸
      if (this.smash && last && heavy(last.shot.stroke) && V(last.p.x, last.p.y, last.p.z).distanceTo(reel.ball) < 0.8) {
        this.struck = this.kinds[last.side === 1 ? 0 : 1];
        this.band = this.struck === 1 ? -1 : 0;
        this.force = power(last.kmh);
        if (this.struck === 1) this.fire?.strike(last.side === 1 ? 0 : 1, reel.ball, last.shot.v, this.clock, this.force, this.blast);
        else this.smash.strike(reel.ball, last.shot.v, this.struck, this.force, this.blast);
        // 来球的淡线也收掉：慢放里它要一秒才褪完，会和带子叠在一起
        this.trail.clear();
        this.smash.clearRibbon();
      } else this.burst.pop(reel.ball, 'clean', 0.7);
      if (this.lastHit) this.o.sound?.hit({ ...this.lastHit, quality: 1 });
    }
    if (this.smash && this.struck >= 0 && reel.ball.y < 0.07) {
      this.burst.pop({ x: reel.ball.x, y: 0.05, z: reel.ball.z }, 'floor', 0.5);
      this.struck = -1;
    }
    this.trail.update(reel.ball, this.clock, this.camera.position, this.band < 0, 0.022);
    if (this.smash && this.band >= 0) {
      this.smash.life = 0.3;
      this.smash.ribbon(reel.ball, this.clock, true, this.band, 0.2);
    }
    this.arena.stands.update(real * 0.4);
    this.burst.update(real * 0.45);
    this.smash?.update(real * 0.45);
    this.fire?.update(real * 0.45, this.clock);
    this.ring.on = this.ring.group.visible = false;
    if (!reel.playing) {
      // 看完回放直接出结果
      if (this.match) this.match.wait = Math.min(this.match.wait, 0.35);
      this.me.figure.headless(this.view === 'first');
      // 带子和淡线是分开存的，也要清：不然切回球场还挂着回放里的那一截
      this.smash?.clearRibbon();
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
      const hard = heavy(e.shot.stroke);
      // 完美杀球：时机正好的重杀、扑球、拦截
      const perfect = hard && e.quality > 0.9 && !match.demo;
      this.blast = perfect;
      // 训练里教练一个接一个地杀，不用回回都亮相
      if (perfect && e.side === -1 && !calm && !match.coach?.stand && this.view !== 'watch') this.show('smash', -1, e.shot.stroke, e.kmh);
      // 新画风每一拍重杀都有特效：越快越大，完美的再大一档；什么样子看手里的球拍
      this.struck = this.smash && hard && this.view !== 'watch' ? this.kinds[e.side === 1 ? 0 : 1] : -1;
      // 球拍的特效只在出手那一下（用户 12-29 定的）：球后面是普通的白带，落地是普通的灰
      this.band = this.struck < 0 || this.struck === 1 ? -1 : 0;
      this.force = power(e.kmh);
      if (this.smash && this.struck >= 0) {
        if (this.struck === 1) this.fire?.strike(e.side === 1 ? 0 : 1, e.p, e.shot.v, this.clock, this.force, perfect);
        else this.smash.strike(e.p, e.shot.v, this.struck, this.force, perfect);
        // 带特效的球拍还有自己的一声，垫在击球声下面
        const own = KINDS[this.struck];
        if (own) this.o.sound?.play(own, e.side === 1 ? 1 : 0.7);
        // 场馆的灯暗一下，特效不用画大也抢眼
        if (perfect && !calm) this.house = Math.min(this.house, 0.72);
      } else if (perfect) this.burst.smash(e.p, e.shot.v, e.side === 1 ? 1.25 : 1.5);
      else if (this.view !== 'watch') {
        if (e.side === 1 && this.smash) this.smash.tick(e.p, e.shot.v, e.clean === 'clean' ? 0.6 : 0.36);
        else if (e.side === 1) this.burst.pop(e.p, e.clean === 'clean' ? 'clean' : 'good', e.clean === 'clean' ? 0.62 : 0.36);
        else if (hard) this.burst.pop(e.p, 'good', 0.8);
      }
      if (!calm && this.view !== 'watch') {
        if (perfect) {
          if (!match.online) {
            // 出手前已经定过格的，碰到球就放开，让球一下子出去
            const shown = e.side === 1 && Math.abs(this.cutHit - match.hitAt) < 0.06;
            this.stop = shown ? 0.05 : e.side === 1 ? 0.075 : 0.045;
            this.linger = e.side === 1 && !shown ? 0.16 : 0;
          }
          this.trauma = Math.min(1, this.trauma + (e.side === 1 ? 0.85 : 0.6));
          this.kick = 1.5;
        } else if (hard) {
          this.trauma = Math.min(1, this.trauma + 0.4);
          this.kick = 0.5;
          // 普通重杀也顿两帧，手上才有分量
          if (this.struck >= 0 && e.side === 1 && !match.online && !match.coach?.stand) this.stop = 0.034;
        } else if (e.side === 1 && e.clean === 'clean') this.trauma = Math.min(1, this.trauma + 0.16);
      }
      // 尾巴的颜色就是打法：往下压是黄的、打得正是红的，放短是柠檬绿，高远是蓝的
      const tint = perfect ? '#ff7d6b' : hard || e.shot.intent === 'attack' ? '#ffd34d' : e.shot.intent === 'soft' ? '#d4f33f' : '#a8d8ff';
      this.slim = this.struck === 1;
      // 尾巴只画这一拍的：不然来球那一段也跟着变色，看着像往回飞
      this.trail.clear();
      this.trail.add(this.slim ? V(e.p.x, e.p.y, e.p.z) : this.shuttle.position, this.clock);
      if (this.smash) {
        this.smash.clearRibbon();
        // 带子从拍面上开始，这里只放第一点，还铺不出东西
        if (this.band >= 0) this.smash.ribbon(this.shuttle.position, this.clock, true, this.band, 0);
      }
      // 带火的那一拍，火在拍子上，球后面只留一道细白线
      this.trail.color.set(this.slim ? '#fff6e8' : tint);
      this.trail.strength = perfect ? 1 : hard ? 0.85 : 0.6;
      this.swoosh[e.side === 1 ? 0 : 1].color.set(this.struck >= 0 ? glow(this.struck) : perfect ? '#ff7d6b' : e.side === 1 && match.hot && !match.demo ? '#d4f33f' : '#ffffff');
      this.trail.life = perfect ? 0.42 : hard ? 0.3 : e.shot.intent === 'deep' ? 0.6 : 0.34;
      this.tight = e.shot.stroke === 'net' || e.shot.stroke === 'drop' ? e.shot.flight : null;
      sound?.hit(e);
      if (match.shots.length > 14) this.arena.stands.cheer(0.16);
    } else if (e.type === 'swing') e.miss && sound?.whoosh();
    else if (e.type === 'netted' || e.type === 'tape') {
      if (e.type === 'tape' && e.over) this.tumble = 1;
      if (e.type === 'netted') this.struck = -1;
      // 网往球飞的方向鼓
      this.arena.net.strike(e.p.x, e.p.y, -1.6 * match.hitter);
      sound?.net(e.type === 'tape', e.p);
    } else if (e.type === 'bounce') {
      this.burst.pop({ x: e.p.x, y: 0.05, z: e.p.z }, 'floor', this.blast && this.struck < 0 ? 0.95 : 0.5);
      if (this.blast && !match.multi) {
        if (this.struck < 0) this.shock.pop(e.p);
        if (!calm && this.view !== 'watch') this.trauma = Math.min(1, this.trauma + 0.35);
      }
      this.struck = -1;
      sound?.bounce(e.p, e.speed);
    } else if (e.type === 'point') {
      // 一拍杀死的：赢的那个人的脸
      const last = this.lastHit;
      if (this.blast && last && last.side === e.to && !match.demo && !this.o.calm && this.view !== 'watch') this.show('finish', e.to, last.shot.stroke, last.kmh);
      this.me.react(e.to === 1, match.clock);
      this.foe.react(e.to === -1, match.clock);
      const thrill = clamp(0.45 + e.shots.length * 0.035);
      this.arena.stands.cheer(thrill);
      sound?.crowd(thrill * (match.demo ? 0 : 0.3 + match.rival.level * 0.08), e.to === 1);
    }
  }

  /** 自己打出完美杀球、极限救球：碰到球之前顿一下，边上切特写。一分里最多一次，隔几秒才有下一次，多了就烦了 */
  private closeUp() {
    const match = this.match!;
    const { me } = match;
    const s = me.swing;
    if (match.phase === 'ready') this.cutUsed = false;
    if (!s || s === this.swung) return;
    this.swung = s;
    const c = me.contact;
    if (!c || match.demo || this.o.calm || this.view === 'watch' || this.speed !== 1 || match.phase !== 'rally') return;
    const now = performance.now() / 1000;
    if (this.cutUsed || now - this.cutAt < 5) return;
    const good = s.quality / (me.dive ? 0.62 : 1) > 0.9;
    const stroke = strokeFor(s.intent, c.p.y, Math.abs(c.p.z), me.leap > 0);
    const kind = good && !me.dive && /smash|kill/.test(stroke) && settled(c) > 0.5 ? 'smash' : good && (me.dive || me.hard > 0.75) ? 'save' : null;
    if (!kind) return;
    this.cutAt = now;
    this.cutUsed = true;
    // 联机时两边的时间要一样，不顿
    if (!match.online) {
      this.stop = kind === 'smash' ? 0.1 : 0.05;
      this.o.sound?.dip(this.stop - 0.04);
    }
    this.show(kind, 1, stroke, 0);
    // 碰到球的时候 hitAt 就是这一刻：那时不用再定一次格
    this.cutHit = match.hitAt + s.t;
  }
  private show(kind: CutKind, side: 1 | -1, stroke: Stroke, kmh: number) {
    const who = side === 1 ? this.me : this.foe;
    if (this.view === 'first' && side === 1) who.figure.headless(false);
    who.figure.face.draw(kind === 'finish' ? 'happy' : 'effort', 1, 0);
    this.cut.low = this.low;
    this.cut.play(kind, who.figure, side === 1, this.renderer, this.scene);
    if (this.view === 'first' && side === 1) who.figure.headless(true);
    this.o.onCut?.({ kind, mine: side === 1, stroke, kmh, long: CUT[kind], shape: this.cut.shape });
  }

  /** 挥拍的风声从碰球前 0.15 秒就开始，和后面的击球是同一声 */
  private wound: Record<number, number> = { 1: -1, [-1]: -1 };
  private windup() {
    const match = this.match!;
    if (match.demo || !this.o.sound) return;
    for (const f of [match.me, match.foe]) {
      const serving = match.phase === 'ready' && match.serving && match.server === f.side;
      const left = serving ? match.serving!.at - match.clock : match.phase === 'rally' && match.hitter !== f.side && f.swing ? f.swing.t - match.since : 9;
      const id = serving ? match.serving!.at : match.hitAt;
      const wait = left / (pace(match) * Math.max(0.2, this.speed)) + Math.max(0, this.stop);
      if (wait > 0.15 || wait < 0 || this.wound[f.side] === id) continue;
      this.wound[f.side] = id;
      const p = f.contact?.p ?? match.shuttle.p;
      const stroke = serving ? (match.serving!.high ? 'serve-high' : 'serve-low') : strokeFor(f.swing!.intent, p.y, Math.abs(p.z));
      this.o.sound.windup(stroke, wait, p, f.side === 1);
    }
  }

  /** 正飞过去的网前球：贴着网带过去的那一下，网带轻轻一颤，亮一下 */
  private tight: Flight | null = null;
  private skim() {
    const match = this.match!;
    const f = this.tight;
    if (!f || match.flight !== f || match.phase !== 'rally') {
      this.tight = null;
      return;
    }
    if (f.crossing === null || match.since < f.crossing) return;
    this.tight = null;
    if ((f.clearance ?? 1) > 0.17 || (f.clearance ?? 0) < 0 || match.demo) return;
    const { p } = flightAt(f, f.crossing);
    this.burst.pop({ x: p.x, y: p.y, z: 0 }, 'clean', 0.42, 0.26);
    this.arena.net.strike(p.x, p.y, 0.35 * -match.hitter);
    if (match.hitter === 1 && !this.o.calm) this.kick = 0.55;
  }

  /** 滚网以后还剩多少跟头，1 到 0 */
  private tumble = 0;
  private flip = new THREE.Quaternion();

  /** 球：位置照规则层；球托永远朝前，出手后翻一下再稳住 */
  private fly(dt: number) {
    const match = this.match!;
    const { v } = match.shuttle;
    // 发球前球捏在手里，松手以后才归规则层管
    const holder = match.phase === 'ready' ? (match.server === 1 ? this.me : this.foe) : null;
    const p = holder?.held ?? match.shuttle.p;
    this.skim();
    this.shuttle.position.set(p.x, p.y, p.z);
    // 拍面和球差一点的时候：球从拍面出发，十分之一秒里并回真正的球路
    const last = match.phase === 'rally' && match.since < 0.12 && match.shots.length > 1 ? (match.hitter === 1 ? this.me : this.foe) : null;
    if (last && last.miss !== null) this.shuttle.position.addScaledVector(V(last.stray.x, last.stray.y, last.stray.z), (1 - match.since / 0.12) ** 2);
    const s = Math.hypot(v.x, v.y, v.z);
    // 捏着羽毛，球托斜朝下对着拍面
    if (match.phase === 'ready') this.dir.set(0, -0.9, match.server * 0.4).normalize();
    else if (s > 0.6) this.dir.lerp(V(v.x / s, v.y / s, v.z / s), 1 - Math.exp(-dt * 38)).normalize();
    this.shuttle.quaternion.setFromUnitVectors(V(0, 1, 0), this.dir);
    // 滚过网的球在翻跟头，半秒多才稳住
    if (this.tumble > 0) {
      this.tumble = match.tumbling && match.phase === 'rally' ? Math.max(0, this.tumble - dt * 1.5) : 0;
      this.shuttle.quaternion.premultiply(this.flip.setFromAxisAngle(V(1, 0, 0), -match.hitter * 6 * Math.PI * this.tumble ** 1.6));
    }
    this.spin += dt * Math.min(30, s * 1.4);
    this.shuttle.rotateY(this.spin);
    // 离得远时把球画大一点，看得清从哪来
    this.shuttle.scale.setScalar(1.35 * clamp((this.camera.position.distanceTo(this.shuttle.position) * this.camera.fov) / 300, 1, holder ? 1.2 : 1.9));
    // 手指捏的是羽毛尖，球托垂在下面
    if (holder?.held) this.shuttle.position.addScaledVector(this.dir, 0.064 * this.shuttle.scale.x * holder.pinch);

    this.spot.mesh.visible = this.shuttle.visible;
    this.spot.update(p);
    this.trail.update(this.shuttle.position, this.clock, this.camera.position, this.band < 0 && match.phase === 'rally' && dt > 0, (this.slim ? 0.028 : this.blast ? 0.11 : 0.035) * clamp(this.camera.position.distanceTo(this.shuttle.position) / 3.4, 0.3, 1));
  }

  // ———— 相机

  private goal() {
    const m = this.match!;
    const { aspect } = this.camera;
    const tall = aspect < 0.9;
    if (this.view === 'locker' && this.detail === 'string') {
      // 站在机器前面往下看；开始穿了再凑近，拍面占满空着的那一块
      const b = this.me.at;
      const t = Math.sin(this.clock * 0.3) * 0.05;
      const near = (this.bench?.busy ? (tall ? 0.8 : 0.84) : 1) * (this.low ? 1.06 : 1);
      return { eye: V(b.x + t, 0.98 + (tall ? 1.2 : 0.98) * near, b.z - 0.96 - (tall ? 0.92 : 0.78) * near), fov: tall ? 40 : 36 };
    }
    if (this.view === 'locker') {
      // 人占画面的一边，另一边留给选单
      const b = this.me.at;
      const h = this.me.figure.look.height * SIZE;
      const t = Math.sin(this.clock * 0.25) * 0.22 + this.orbit;
      // 多近、多高
      const [near, high] = { string: [0.72, 0.6], player: [1, 0.72], win: [1.12, 0.62], shirt: POP ? [0.74, 0.62] : [0.62, 0.8], legs: [0.62, 0.42], racket: [0.72, 0.6], shoes: [0.52, 0.34], face: [0.36, 0.8], hair: [0.4, 0.86], back: [0.48, 0.9] }[this.detail];
      // 潮玩人物的头大，看脸看头发要退远一点
      const far = (tall ? (this.detail === 'player' || this.detail === 'win' ? 6 : 5) : 3.7) * near * (POP && ['face', 'hair', 'back'].includes(this.detail) ? 1.36 : 1);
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
      // 转播机位：低、远、长焦，场地才显得大；近处两个底角都在画面里。跟着人左右走，球飞高了往后退、抬一点
      const b = this.me.at;
      const wide = clamp((1.75 - aspect) / 0.6);
      const high = clamp((m.shuttle.p.y - 4.4) / 3);
      // 竖屏：抬高往下看，整个场竖着摆进画面
      if (tall) return { eye: V(b.x * 0.42, 7.9 + high * 0.5, 14 + high * 0.8), fov: 54 };
      // 手机横着拿：画面很矮，低机位会让看台占掉一半、自己的底线出画。退远、抬高、焦距拉长，整个场都在，对手不变小
      if (this.low) return { eye: V(b.x * 0.3, 6 + high * 0.35, 17 + high * 0.9), fov: 29 };
      return { eye: V(b.x * 0.3, 3.9 + wide * 0.8 + high * 0.35, 13.7 + wide * 3 + high * 0.9), fov: 33 + wide * 2 };
    }
    // 高球的击球点就在头顶正上方，低球在脚边：眼睛放在头上怎么转都看不全。往后退一步，球、圈、对手能同框
    const eye = this.me.eye.clone();
    eye.y = 1.8 + (eye.y - 1.5) * 0.4;
    eye.z += back(aspect);
    const [calm, wide] = tall ? [82, 92] : [clamp(68 - (aspect - 1.64) * 14, 56, 74), 82];
    // 球和击球点一个在天上一个在脚边，就看宽一点
    const c = m.phase === 'rally' && m.hitter === -1 ? m.me.contact : null;
    const apart = c ? Math.abs(toward(eye, c.p).pitch - toward(eye, m.shuttle.p).pitch) * 57.3 : 0;
    return { eye, fov: clamp(apart * 0.75, calm, wide) };
  }

  /** 该往哪看 */
  private aim(k: number, snap = false) {
    const m = this.match!;
    const eye = this.camera.position;
    const ball = m.shuttle.p;
    if (this.view === 'locker' && this.detail === 'string') {
      const b = this.me.at;
      this.look.lerp(V(b.x, 0.98, b.z - 0.92 - (this.camera.aspect < 0.9 ? 0.06 : 0.1)), snap ? 1 : 1 - Math.exp(-k * 5));
      this.camera.lookAt(this.look);
      return;
    }
    if (this.view === 'locker') {
      const b = this.me.at;
      const y = { string: 0.5, player: 0.52, win: 0.5, shirt: POP ? 0.55 : 0.72, legs: 0.3, racket: 0.5, shoes: 0.09, face: this.camera.aspect < 0.9 ? 0.84 : 0.9, hair: 0.91, back: 0.86 }[this.detail];
      const want = V(b.x, this.me.figure.look.height * y * SIZE, b.z);
      if (this.detail === 'hair' || this.detail === 'back' || (POP && this.detail === 'face')) {
        // 人站着会晃、会弯腰：对着头本身，长发多留一点下面
        const { root, pos, neck } = this.me.figure;
        root.localToWorld(want.copy(pos[B.Head]).setY(pos[B.Head].y + neck)).y += POP ? { hair: 0.1, back: 0.02 }[this.detail as string] ?? 0.07 : this.detail === 'back' ? -0.02 : 0.05;
      }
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
      const up = clamp((ball.y - 4.4) / 3) * 0.55;
      const want = this.camera.aspect < 0.9 ? V(this.me.at.x * 0.36, 0.2 + up, 0.5) : V(this.me.at.x * 0.22 + ball.x * 0.05, 0.92 + up, 0);
      this.look.lerp(want, snap ? 1 : 1 - Math.exp(-k * 5));
      this.camera.lookAt(this.look);
      return;
    }
    // 第一人称：眼睛不离球。对手一出手就知道要在哪里打到它，视线提前过去；球出去了看球，也看对手
    const at = m.foe.body;
    const foe = { x: -at.r, y: 1.1, z: -at.d };
    const c = m.phase === 'rally' && m.hitter === -1 ? m.me.contact : null;
    const sights: Sight[] = c
      ? [{ at: foe, x: 0.9, y: 0.9 }, { at: ball, x: 0.86, y: 0.86 }, { at: c.p, x: 0.62, y: 0.6 }]
      : m.phase === 'over' ? [] : [{ at: ball, x: 0.85, y: 0.85 }, { at: foe, x: 0.88, y: 0.9 }];
    const from = c ? ahead(this.eye, c.p, back(this.camera.aspect), Math.max(0, m.due ?? 0)) : eye;
    let want = gaze(from, toward(from, { x: foe.x * 0.4, y: 1.2, z: foe.z * 0.75 }), sights, this.camera.fov, this.camera.aspect);
    // 击球点已经在前面了，就一定要看得见
    if (c && eye.z - c.p.z > 0.1) want = gaze(eye, want, [{ at: c.p, x: 0.75, y: 0.75 }], this.camera.fov, this.camera.aspect);
    if (snap) [this.yaw, this.pitch, this.turn] = [want.yaw, want.pitch, [0, 0]];
    else if (k > 0) {
      const time = (c ? 0.11 : 0.17) * (this.o.calm ? 1.5 : 1);
      [this.yaw, this.turn[0]] = ease(this.yaw, want.yaw, this.turn[0], time, k);
      [this.pitch, this.turn[1]] = ease(this.pitch, want.pitch, this.turn[1], time, k);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
  /** 正在转头的快慢：左右、上下 */
  private turn: [number, number] = [0, 0];

  /** 第一人称：眼睛比脚先走一小步，早点看清击球点 */
  private lean(dt: number) {
    const m = this.match!;
    const c = m.phase === 'rally' && m.hitter === -1 ? m.me.contact : null;
    const to = c ? ahead(this.eye, c.p, back(this.camera.aspect), 1) : this.eye;
    const most = 0.6;
    const s = this.leant;
    if (dt > 0) {
      [s.x, s.vx] = ease(s.x, clamp(to.x - this.eye.x, -most, most), s.vx, c ? 0.15 : 0.3, dt);
      [s.z, s.vz] = ease(s.z, clamp(to.z - this.eye.z, -most, most), s.vz, c ? 0.15 : 0.3, dt);
    }
    this.camera.position.x += s.x;
    this.camera.position.z += s.z;
  }
  private leant = { x: 0, z: 0, vx: 0, vz: 0 };

  private clockwise = 0;
  private follow(dt: number) {
    this.orbit += (this.round - this.orbit) * (1 - Math.exp(-dt * 5));
    const g = this.goal();
    const smooth = this.view === 'first' ? 12 : 5;
    const s = 1 - Math.exp(-dt * smooth);
    this.eye.x += (g.eye.x - this.eye.x) * s;
    // 人往后退的时候跟得紧一点，不然脚会出画
    this.eye.z += (g.eye.z - this.eye.z) * (this.view === 'behind' && g.eye.z > this.eye.z ? 1 - Math.exp(-dt * 9) : s);
    // 上下颠簸滤掉一大半，防晕
    this.eye.y += (g.eye.y - this.eye.y) * (1 - Math.exp(-dt * (this.view === 'first' ? 7 : 4)));
    this.camera.position.copy(this.eye);
    if (this.view === 'first') this.lean(dt);
    this.aim(dt);
    this.kick *= Math.exp(-dt * 11);
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    if (this.trauma > 0.01) {
      // 只转角度，不挪位置：远近的东西一起动，不晕
      const a = this.trauma ** 2;
      const t = this.clockwise += dt * 60;
      this.camera.rotateX(Math.sin(t * 1.31) * 0.011 * a);
      this.camera.rotateY(Math.sin(t * 1.73 + 1) * 0.011 * a);
      this.camera.rotateZ(Math.sin(t * 1.09 + 2) * 0.018 * a);
    }
    const fov = g.fov - this.kick * 2.6;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (dt > 0.2 ? 1 : 1 - Math.exp(-dt * 14));
      this.camera.updateProjectionMatrix();
    }
  }

  render() {
    if (this.snapping && this.view === 'locker') {
      const { figure } = this.me;
      if (JSON.stringify(figure.look) === this.snapping) {
        this.faced = this.snapping;
        this.o.onFace?.(this.cut.snap(this.renderer, this.scene, figure, figure.look.accent ?? '#fc4f90'));
      }
      this.snapping = '';
    }
    // 近景用全的模型；打球的时候，网那边的人和弱机器上的自己用省面数的，看不出差别
    const close = Boolean(this.party || this.entry || this.replaying || this.view === 'locker');
    this.foe.figure.lite = !close;
    this.me.figure.lite = !close && this.o.quality <= 0.6;
    // 霓虹场馆的后墙是一圈窗：转播机位退到窗外面去了，窗框和夜景会挡住球场，离镜头近的这一截不画（画面里最近的地面在七米以外）
    const near = POP && !close && this.view === 'behind' && this.camera.position.z > 13 ? (this.low ? 6 : this.camera.aspect < 0.9 ? 3 : 4.5) : 0.06;
    if (near !== this.camera.near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    this.cut.render(this.renderer);
  }
}
