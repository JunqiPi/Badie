// 声音都是合成的，没有录音：
// - 击球就是我们第一视角片子里的那一批，一个个听过、点过头的（public/game/hits.flac，scripts/game/hits.py 拼的）。
//   每一声从挥拍的风声开始，碰球一下就收。杀、扑、高远、平抽、吊、放网、挡、发球各一组，轮着放，不连着重复；
// - 球馆的回声也是片子里那一个（hall.flac）；
// - 脚步也是片子里的那一批（steps.flac，scripts/game/steps.py 拼的），响度、击球前后让路的规则都照片子；
// - 其余（观众、落地、擦网）现场合成；
// - 界面的声音（ui.flac，cues.ts 里记着每一声在哪）和背景音乐（music/*.mp3）跟 iPhone 版是同一批；
// - 观众只在得分和长回合时有反应，不一直鼓掌（同类游戏里玩家骂得最多的就是这个）

import type { GameEvent } from './match.ts';
import type { Vec } from './physics.ts';
import type { Step } from './scene/mover.ts';
import type { Stroke } from './strokes.ts';
import { CUES, type Sfx } from './cues.ts';
import { compose } from './tunes.ts';

type Hit = Extract<GameEvent, { type: 'hit' }>;

type Clip = 'smash' | 'kill' | 'clear' | 'drive' | 'drop' | 'net' | 'block' | 'serve';
/** hits.flac 里每一声：[开始, 碰球, 结束]，秒。改了文件要重新跑 scripts/game/hits.py，把它打印的贴过来 */
const CLIPS: Record<Clip, [number, number, number][]> = {
  smash: [[0.0, 0.0613, 0.3966], [0.4166, 0.4801, 0.8276], [0.8476, 0.9071, 1.2326], [1.2526, 1.3149, 1.6553]],
  kill: [[1.6753, 1.7927, 2.1258]],
  clear: [[2.1458, 2.266, 2.6089], [2.6289, 2.749, 3.0836], [3.1036, 3.2202, 3.5531], [3.5731, 3.6898, 4.0148], [4.0348, 4.1568, 4.5049], [4.5249, 4.6488, 4.9939]],
  drive: [[5.0139, 5.132, 5.4656], [5.4856, 5.6036, 5.9375]],
  drop: [[5.9575, 6.0438, 6.3729], [6.3929, 6.4855, 6.8266], [6.8466, 6.9295, 7.246]],
  net: [[7.266, 7.3865, 7.7109], [7.7309, 7.8558, 8.192], [8.212, 8.3284, 8.6419], [8.6619, 8.7806, 9.1003]],
  block: [[9.1202, 9.1487, 9.4662], [9.4862, 9.5144, 9.851], [9.871, 9.9004, 10.2276], [10.2476, 10.2767, 10.6238]],
  serve: [[10.6438, 10.7653, 11.0968], [11.1168, 11.2373, 11.5559], [11.5759, 11.6944, 12.0179], [12.0379, 12.1554, 12.4727]],
};
const CLIP: Record<Stroke, Clip> = {
  smash: 'smash', 'jump-smash': 'smash', kill: 'kill', clear: 'clear', lift: 'clear', drive: 'drive', push: 'drive', drop: 'drop', net: 'net', block: 'block', 'serve-high': 'clear', 'serve-low': 'serve',
};
/** steps.flac 里每一声：[开始, 落地, 结束]，秒。soft 走路和小碎步，firm 起动和蹬地，grip 急停时鞋底咬住地胶。每一声存得一样响 */
const STEPS: Record<'soft' | 'firm' | 'grip', [number, number, number][]> = {
  soft: [[0.0, 0.01, 0.0954], [0.1154, 0.1254, 0.215], [0.235, 0.245, 0.3732], [0.3932, 0.4032, 0.498], [0.518, 0.528, 0.6187], [0.6387, 0.6487, 0.7772], [0.7972, 0.8072, 0.9376], [0.9576, 0.9676, 1.2377]],
  firm: [[1.2577, 1.2677, 1.3695], [1.3895, 1.3995, 1.5314], [1.5514, 1.5614, 1.7193], [1.7393, 1.7493, 1.895], [1.915, 1.925, 2.0571], [2.0771, 2.0871, 2.2851], [2.3051, 2.3151, 2.4577], [2.4777, 2.4877, 2.6262], [2.6462, 2.6562, 2.7875], [2.8075, 2.8175, 2.9313]],
  grip: [[2.9513, 2.9613, 3.0661], [3.0861, 3.0961, 3.3961], [3.4161, 3.4261, 3.6175], [3.6375, 3.6475, 3.7964], [3.8164, 3.8264, 3.9563], [3.9763, 3.9863, 4.0779], [4.0979, 4.1079, 4.2407], [4.2607, 4.2707, 4.4765]],
};
/** 击球整体多响：比最响的脚步高十几分贝 */
const LEVEL = 1.3;
/** hall.flac 存的时候放大了多少，放的时候除回来 */
const HALL = 0.01590;

/** 背景音乐放哪一首 */
export type Track = 'title' | 'lobby' | 'maker' | 'versus' | 'match' | 'point' | 'result' | 'draw';
/** 每一首循环一圈多长，秒。kin 一样的是同一首的几种编法，换的时候接着往下放 */
const TUNES = {
  lobby: { kin: 'lobby', long: 60.952375 },
  match: { kin: 'match', long: 30.476188 },
  point: { kin: 'match', long: 30.476188 },
  result: { kin: 'result', long: 30.476188 },
  draw: { kin: 'draw', long: 15.238083 },
} as const;
/** 每一处放哪首、多响。比赛里压得低：击球声、脚步声要在前面 */
const TRACKS: Record<Track, [file: keyof typeof TUNES, loud: number]> = {
  title: ['lobby', 0.62], lobby: ['lobby', 0.5], maker: ['lobby', 0.42], versus: ['match', 0.5], match: ['match', 0.3], point: ['point', 0.36], result: ['result', 0.42], draw: ['draw', 0.45],
};
/** 从文件的第几秒开始循环。文件前后各多留了 0.25 秒，mp3 解出来晚一点也接得上 */
const LOOP = 0.15;
/** 解开的曲子最多留几首：一分钟的要二十多兆内存 */
const MOST = 3;

/** 浏览器认作“用户点了一下”的几种动作 */
const GESTURES = ['touchend', 'pointerup', 'click', 'keydown'] as const;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private hall!: ConvolverNode;
  private back!: GainNode;
  private noise!: AudioBuffer;
  private murmur: GainNode | null = null;
  private air: GainNode | null = null;
  private airTone: BiquadFilterNode | null = null;
  private muted: boolean;

  /** 切到后台、滚出屏幕：先不出声 */
  private asleep = false;

  constructor(muted: boolean) {
    this.muted = muted;
    for (const e of GESTURES) document.addEventListener(e, this.wake, { capture: true, passive: true });
  }

  /** 浏览器要求先有一次点按才能出声 */
  unlock() {
    this.asleep = false;
    this.loud(!this.muted);
    if (!this.ctx) this.build();
    void this.ctx?.resume();
  }

  /** 上次碰屏幕时声音的时钟走到哪、那是什么时候、连着几次没救回来 */
  private last = { clock: -1, at: 0, stuck: 0 };
  /**
   * iPhone 只认手指点按那一刻的打开：没载完就点了开打、排位等人配上、接完电话回来，都会被拦下来不出声。
   * 还有一种：状态说“在播”，时钟却停了（WebKit 263627）。所以每碰一下屏幕看一眼：没在走就关一下再开，还不走就换一个新的
   */
  private wake = () => {
    const { ctx, last } = this;
    if (!ctx || this.asleep) return;
    const now = performance.now();
    // 一次点按会连着来几个事件，只看第一个；每个都再打开一次，因为 iPhone 只认其中一种
    if (now - last.at < 400) return void (ctx.state !== 'running' && ctx.resume());
    const moving = ctx.state === 'running' && ctx.currentTime !== last.clock;
    this.last = { clock: ctx.currentTime, at: now, stuck: moving ? 0 : last.stuck + 1 };
    if (moving) return;
    if (this.last.stuck % 3 === 0 && this.last.stuck < 12) {
      void ctx.close().catch(() => {});
      this.deck = null;
      // 旧的关了，还没解完的曲子可能永远等不到：重新来
      this.kept.clear();
      this.song = null;
      this.ready = null;
      this.build();
      this.last.clock = -1;
    } else if (ctx.state === 'running') void ctx.suspend();
    void this.ctx?.resume();
  };

  mute(on: boolean) {
    this.muted = on;
    this.loud(!on);
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.9, this.ctx.currentTime, 0.03);
    void this.follow(on ? 0.1 : 1.2);
  }

  /** iPhone 开着静音时，网页游戏的声音默认跟着关，屏幕上又看不出来，像是坏了。喇叭开着就照样出声，关了就还给手机管 */
  private loud(on: boolean) {
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = on ? 'playback' : 'auto';
  }

  suspend() {
    this.asleep = true;
    void this.ctx?.suspend();
  }

  resume() {
    this.asleep = false;
    if (this.ctx) void this.ctx.resume();
  }

  close() {
    for (const e of GESTURES) document.removeEventListener(e, this.wake, { capture: true });
    this.loud(false);
    void this.ctx?.close();
    this.ctx = null;
  }

  private build() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));
    const limiter = ctx.createDynamicsCompressor();
    // 只在快破音的时候拦一下：压得太早，击球的那一下就扁了
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(limiter).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);
    // 背景音乐单独一路，大声音来了好让一让。新的时钟从零走起，记着的时间都不算了
    this.back = ctx.createGain();
    this.back.connect(this.master);
    this.low = 0;
    this.rang = {};

    // 两秒白噪声，大家共用
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    this.hall = ctx.createConvolver();
    this.hall.normalize = false;
    const wet = ctx.createGain();
    wet.gain.value = HALL;
    this.hall.connect(wet).connect(this.master);
    void this.fetch();

    // 场馆底噪：很轻的人声嗡嗡
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    const bed = this.loop();
    const tone = this.filter('bandpass', 420, 0.5);
    bed.connect(tone).connect(this.murmur).connect(this.master);
    this.murmur.gain.setTargetAtTime(0.016, ctx.currentTime, 1.5);

    // 自己的呼吸：腿越没劲越听得到
    this.air = ctx.createGain();
    this.air.gain.value = 0;
    this.airTone = this.filter('bandpass', 1100, 1.1);
    this.loop().connect(this.airTone).connect(this.air).connect(this.dry);

    void this.follow();
  }

  private loop() {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(0, Math.random() * 2);
    return s;
  }

  private filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  /** 从哪边来、离多远 → 声像和音量 */
  private at(p: Vec, own: boolean, wet: number) {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.75, Math.min(0.75, p.x / 5));
    const send = ctx.createGain();
    send.gain.value = wet * (own ? 0.95 : 1.4);
    out.connect(pan);
    pan.connect(this.dry);
    pan.connect(send).connect(this.hall);
    return out;
  }

  private burst(out: AudioNode, when: number, type: BiquadFilterType, from: number, to: number, q: number, peak: number, attack: number, decay: number, length = decay * 6) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.filter(type, from, q);
    if (to !== from) f.frequency.exponentialRampToValueAtTime(to, when + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + attack);
    g.gain.setTargetAtTime(0, when + attack, decay);
    s.connect(f).connect(g).connect(out);
    s.start(when, Math.random() * 1.6, length + 0.05);
  }

  private tone(out: AudioNode, when: number, from: number, to: number, peak: number, decay: number, shape: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = shape;
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + decay * 2.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + 0.0015);
    g.gain.setTargetAtTime(0, when + 0.002, decay);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + decay * 7 + 0.02);
  }

  /** 击球声下载好、解开了没有 */
  private hits: AudioBuffer | null = null;
  private async load(path: string) {
    const file = await fetch(`/game/${path}`);
    if (!file.ok || !this.ctx) throw new Error(path);
    return this.ctx.decodeAudioData(await file.arrayBuffer());
  }
  private async fetch() {
    // 界面的声音单独下载：它没到，不耽误击球声
    void this.load('ui.flac').then((ui) => {
      this.ui = ui;
    }, () => {});
    try {
      const [hits, hall, steps] = await Promise.all([this.load('hits.flac'), this.load('hall.flac'), this.load('steps.flac')]);
      this.hits = hits;
      this.steps = steps;
      this.hall.buffer = hall;
    } catch {
      // 没下载到就用现场合成的那一声
    }
  }
  private played: Partial<Record<Clip, number>> = {};
  /** 已经起了风声、还没碰到球的那一声 */
  private ready: { kind: Clip; i: number; own: boolean } | null = null;
  private pick(kind: Clip) {
    const n = CLIPS[kind].length;
    let i = Math.floor(Math.random() * n);
    if (i === this.played[kind]) i = (i + 1) % n;
    return (this.played[kind] = i);
  }

  /** 要挥了：`wait` 秒以后碰到球。先放这一声前面的风声，正好在碰球时接上 */
  windup(stroke: Stroke, wait: number, p: Vec, own: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.hits) return;
    const kind = CLIP[stroke];
    const i = this.pick(kind);
    this.ready = { kind, i, own };
    const [from, hit] = CLIPS[kind][i];
    // 开始和长度都凑到整个采样点，不然风声的尾巴会和碰球那一下叠一格，多出一声“嗒”
    const whole = (s: number) => Math.round(s * ctx.sampleRate) / ctx.sampleRate;
    const long = whole(Math.min(hit - from, wait));
    if (long < 0.015) return;
    const t = whole(ctx.currentTime + wait - long);
    const out = this.at(p, own, 1);
    const g = out.gain;
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(LEVEL * (own ? 1 : 0.9), t + 0.012);
    const s = ctx.createBufferSource();
    s.buffer = this.hits;
    s.connect(out);
    s.start(t, hit - long, long);
  }

  /** 两边的线多紧、多细：越紧击球声越脆一点，越松越闷一点。差得不大，还是片子里那几组声音 */
  private rate = { 1: 1, [-1]: 1 } as Record<1 | -1, number>;
  tune(mine: number, theirs: number) {
    const near = (pitch: number) => 1 + Math.max(-0.07, Math.min(0.07, (pitch - 1) * 0.5));
    this.rate = { 1: near(mine), [-1]: near(theirs) } as Record<1 | -1, number>;
  }

  hit(e: Hit) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const own = e.side === 1;
    const kind = CLIP[e.shot.stroke];
    const heavy = kind === 'smash' || kind === 'kill';
    const power = Math.min(1, Math.max(0, (e.kmh - 40) / 420));
    const perfect = heavy && e.quality > 0.9;
    const out = this.at(e.p, own, perfect ? 1.8 : heavy ? 1.35 : 1);
    // 几组声音之间谁响谁轻，片子里已经定好了；这里只有杀球按球速再推一点
    out.gain.value = LEVEL * (heavy ? 0.9 + 0.2 * power : 1) * (own ? 1 : 0.9);
    if (!this.hits) {
      this.burst(out, t, 'bandpass', 1500, 1350, 0.9, 5.2, 0.0006, 0.0042 + 0.003 * power);
      this.burst(out, t, 'bandpass', 640, 480, 0.8, 3.4 * power, 0.0008, 0.011);
      return;
    }
    const i = this.ready?.own === own && this.ready.kind === kind ? this.ready.i : this.pick(kind);
    this.ready = null;
    const [, hit, end] = CLIPS[kind][i];
    const s = ctx.createBufferSource();
    s.buffer = this.hits;
    s.playbackRate.value = this.rate[e.side];
    if (e.quality < 0.5) {
      // 没打在甜区：高的那一层少了，声音发闷
      const dull = this.filter('lowpass', 2400 + 4000 * e.quality, 0.5);
      s.connect(dull).connect(out);
    } else s.connect(out);
    s.start(t, hit, end - hit);
  }

  /** 挥空了：只有风声 */
  whoosh() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const out = this.at({ x: 0.6, y: 1.8, z: 4 }, true, 0.1);
    out.gain.value = 0.2;
    this.burst(out, ctx.currentTime, 'bandpass', 900, 420, 1.4, 0.9, 0.05, 0.05, 0.24);
  }

  net(tape: boolean, p: Vec) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const out = this.at(p, false, 0.4);
    out.gain.value = tape ? 0.42 : 0.36;
    if (tape) this.tone(out, t, 340, 260, 0.7, 0.03, 'triangle');
    this.burst(out, t, 'bandpass', tape ? 1500 : 900, 500, 1.2, 0.8, 0.003, 0.045);
  }

  bounce(p: Vec, speed: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const out = this.at(p, false, 0.5);
    out.gain.value = 0.12 + Math.min(0.5, speed * 0.02);
    this.tone(out, t, 210, 96, 0.9, 0.03);
    this.burst(out, t, 'bandpass', 1900, 1100, 1.2, 0.5, 0.0012, 0.012);
    this.burst(out, t + 0.11, 'bandpass', 1500, 900, 1.2, 0.16, 0.0015, 0.012);
  }

  private steps: AudioBuffer | null = null;
  private recent: number[] = [];
  /** 落脚。mine 是我这边的人；near 是旁边正好有一下击球：脚步要让开，不然听着像打了两下 */
  step(s: Step, mine: boolean, near: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.steps) return;
    const kind = s.brake > 0.35 ? 'grip' : s.weight > 0.52 ? 'firm' : 'soft';
    const base = kind === 'soft' ? 0 : kind === 'firm' ? 100 : 200;
    let i = Math.floor(Math.random() * STEPS[kind].length);
    // 最近放过的几声不再放
    for (let k = 0; k < STEPS[kind].length && this.recent.includes(base + i); k++) i = (i + 1) % STEPS[kind].length;
    this.recent.push(base + i);
    if (this.recent.length > 9) this.recent.shift();
    const [from, , end] = STEPS[kind][i];
    // 片子里定好的响度（分贝）：轻重差十来分贝，对面的轻一点，最响也比击球低很多
    const loud = Math.min(-32.5, -38 + 11 * (s.weight - 0.45) - (mine ? 0 : 3)) - (near ? 9 : 0);
    const out = this.at(s.at, mine, 0.38);
    out.gain.value = LEVEL * 10 ** ((loud + 20) / 20);
    const src = ctx.createBufferSource();
    src.buffer = this.steps;
    // 走路是软的；对面隔着网，高的那层听不太清
    const top = s.weight < 0.36 ? 3000 : mine ? 0 : 6500;
    if (top) src.connect(this.filter('lowpass', top)).connect(out);
    else src.connect(out);
    src.start(ctx.currentTime, from, end - from);
  }

  private phase = 0;
  private breathing = 0;
  breath(tired: number) {
    const ctx = this.ctx;
    if (!ctx || !this.air || !this.airTone) return;
    this.phase += 0.055 + tired * 0.05;
    const wave = Math.max(0, Math.sin(this.phase));
    const amount = this.muted ? 0 : Math.max(0, tired - 0.35) * 0.05 * wave;
    // 每一帧都改，iPhone 上排队的音量变化越攒越多，声音线程越来越慢：变了才改
    if (Math.abs(amount - this.breathing) < 0.0015 && (amount > 0 || this.breathing === 0)) return;
    this.breathing = amount;
    this.air.gain.setTargetAtTime(amount, ctx.currentTime, 0.04);
    this.airTone.frequency.setTargetAtTime(Math.sin(this.phase * 0.5) > 0 ? 900 : 1500, ctx.currentTime, 0.08);
  }

  /** 得分后观众的反应：先“哦”一声，再鼓掌，两三秒就停 */
  crowd(amount: number, mine: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted || amount < 0.05) return;
    const t = ctx.currentTime + 0.12;
    const out = ctx.createGain();
    out.gain.value = Math.min(1, amount) * (mine ? 1 : 0.6);
    out.connect(this.dry);
    out.connect(this.hall);
    // 人声：三段共振峰的噪声
    for (const [f, q, g] of [[480, 2.4, 0.2], [860, 3, 0.15], [2300, 2, 0.05]]) {
      const s = this.loop();
      const band = this.filter('bandpass', f * 0.88, q);
      band.frequency.linearRampToValueAtTime(f * 1.12, t + 0.35);
      const gain = ctx.createGain();
      // 声音要过 0.12 秒才起来，这之前得先关着，不然开头会“呲”一下
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(g, t + 0.22);
      gain.gain.setTargetAtTime(0, t + 0.5, 0.42);
      s.connect(band).connect(gain).connect(out);
      s.stop(t + 3);
    }
    // 掌声：很多下散开的拍手
    const claps = Math.floor(40 + 170 * amount);
    const size = Math.floor(ctx.sampleRate * 2.4);
    const b = ctx.createBuffer(2, size, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < claps; i++) {
        const at = Math.floor((0.15 + 2 * Math.random() ** 1.5) * ctx.sampleRate);
        const loud = (0.3 + Math.random() * 0.7) * (1 - at / size);
        const pitch = 0.25 + Math.random() * 0.3;
        let y = 0;
        for (let k = 0; k < 700 && at + k < size; k++) {
          y += ((Math.random() * 2 - 1) - y) * pitch;
          d[at + k] += y * loud * Math.exp(-k / 110);
        }
      }
    }
    const s = ctx.createBufferSource();
    s.buffer = b;
    const high = this.filter('highpass', 700);
    const g = ctx.createGain();
    g.gain.value = 0.34;
    s.connect(high).connect(g).connect(out);
    s.start(t);
  }

  // ———— 界面、转场、大时刻

  private ui: AudioBuffer | null = null;
  /** 每一声上次放的是哪一条、什么时候放的 */
  private took: Partial<Record<Sfx, number>> = {};
  private rang: Partial<Record<Sfx, number>> = {};
  play(what: Sfx, loud = 1, pitch = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.ui || ctx.state !== 'running') return;
    const { loud: level, cuts } = CUES[what];
    // 同一声 0.045 秒里只响一次
    const t = ctx.currentTime;
    if (t - (this.rang[what] ?? -1) < 0.045) return;
    this.rang[what] = t;
    // 不连着放同一条
    const i = cuts.length === 1 ? 0 : ((this.took[what] ?? 0) + 1 + Math.floor(Math.random() * (cuts.length - 1))) % cuts.length;
    this.took[what] = i;
    const [from, long] = cuts[i];
    const s = ctx.createBufferSource();
    s.buffer = this.ui;
    // 小声音每次高低差一点；带调子的大声音不许变，不然和曲子打架
    s.playbackRate.value = pitch * (level > 0.1 ? 1 : 1 + (Math.random() - 0.5) * 0.07);
    const out = ctx.createGain();
    out.gain.value = level * loud;
    s.connect(out).connect(this.dry);
    s.start(t, from, long);
    if (level * loud > 0.2) this.under(Math.min(2.4, long * 0.7));
  }

  // ———— 背景音乐

  /** 这一页该放哪首；still = 只把音乐关了 */
  private track: Track | null = null;
  private still = false;
  /** 正在放的那首。from = 这一圈从 LOOP 放起的时候是几点 */
  private deck: { track: Track; kin: string; out: GainNode; source: AudioBufferSourceNode; from: number } | null = null;
  /** 解开过的曲子，刚用过的排在最后 */
  private kept = new Map<string, Promise<AudioBuffer | null>>();
  /** 背景音乐让到几点 */
  private low = 0;

  /** 换一首，null = 停。正放着庆祝的曲子就先记下，等它完了再响 */
  music(track: Track | null, fade = 1.2) {
    this.track = track;
    void this.follow(Math.max(0.05, fade));
  }

  /** 只关背景音乐，别的声音照响 */
  quiet(on: boolean) {
    this.still = on;
    void this.follow(on ? 0.35 : 1.2);
  }

  /** 眼下真的该响的那首 */
  private get due() {
    return this.muted || this.still || this.song ? null : this.track;
  }

  /** 让正在放的变成该放的 */
  private async follow(fade = 1.2) {
    const { ctx, due } = this;
    if (!ctx || (this.deck?.track ?? null) === due) return;
    const away = (t: number) => {
      this.deck?.out.gain.setTargetAtTime(0, t, fade / 3);
      this.deck?.source.stop(t + fade * 1.6);
      this.deck = null;
    };
    if (!due) return away(ctx.currentTime);
    const [file, loud] = TRACKS[due];
    const { kin, long } = TUNES[file];
    // 同一首的另一种编法，等新的到了再换，中间不断；别的现在就收
    if (this.deck?.kin !== kin) away(ctx.currentTime);
    const buffer = await this.tape(file);
    // 没下载到，或者等的时候又换了、关了
    if (!buffer || this.ctx !== ctx || this.due !== due || this.deck?.track === due) return;
    // 留一点提前量，才能准到采样点
    const t = ctx.currentTime + 0.04;
    const from = this.deck?.kin === kin ? this.deck.from : t;
    away(t);
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(loud, t, fade / 3);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP;
    source.loopEnd = LOOP + long;
    source.connect(out).connect(this.back);
    source.start(t, LOOP + ((t - from) % long));
    this.deck = { track: due, kin, out, source, from };
  }

  /** 用到才下载。没下载到给 null，下次要的时候再试 */
  private async tape(file: string) {
    const made = this.kept.get(file) ?? this.load(`music/${file}.mp3`).catch(() => null);
    this.kept.delete(file);
    this.kept.set(file, made);
    if (this.kept.size > MOST) {
      const [oldest] = this.kept.keys();
      this.kept.delete(oldest);
    }
    const buffer = await made;
    if (!buffer) this.kept.delete(file);
    return buffer;
  }

  /** 大声音来了，背景音乐让 long 秒再回来 */
  private under(long: number) {
    const g = this.back.gain, now = this.ctx!.currentTime;
    this.low = Math.max(this.low, now + long);
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.3, now, 0.03);
    g.setTargetAtTime(1, this.low, 0.35);
  }

  // ———— 庆祝的音乐

  private songs = new Map<string, Promise<AudioBuffer>>();
  private song: { id: string; out: GainNode; source: AudioBufferSourceNode | null; from: number; beat: number } | null = null;

  /** 提前合成好。每拍 beat 秒 */
  score(id: string, beat: number) {
    const slices = (list: [number, number, number][], early: number) => list.map(([, hit, end]) => [Math.max(0, hit - early), end] as [number, number]);
    const made = this.songs.get(id) ?? compose(id, beat, {
      hits: this.hits, steps: this.steps, hall: this.hall?.buffer ?? null,
      smash: slices(CLIPS.smash, 0.002), tap: slices(CLIPS.net, 0.002), squeak: slices(STEPS.grip, 0.004),
    });
    // 击球声还没下载好就先合成了的，不留着
    if (this.hits) this.songs.set(id, made);
    return made;
  }

  /** 放起来，一直循环。再放同一首不会从头来 */
  async dance(id: string, beat: number, loud = 1) {
    const { ctx } = this;
    if (!ctx || this.song?.id === id) return;
    this.hush(0.12);
    const out = ctx.createGain();
    out.gain.value = loud;
    out.connect(this.master);
    const song: NonNullable<typeof this.song> = { id, out, source: null, from: 0, beat };
    this.song = song;
    // 庆祝的曲子来了，背景音乐就停
    void this.follow(0.15);
    const buffer = await this.score(id, beat).catch(() => null);
    if (!buffer || this.song !== song || !this.ctx) return;
    song.source = ctx.createBufferSource();
    song.source.buffer = buffer;
    song.source.loop = true;
    song.source.connect(out);
    song.from = ctx.currentTime + 0.04;
    song.source.start(song.from);
  }

  /** 音乐放到第几拍（耳朵听到的那一刻）；没在放 = null。舞跟着它走 */
  get beat() {
    const { ctx, song } = this;
    if (!ctx || !song?.source || ctx.state !== 'running') return null;
    return (ctx.currentTime - song.from - (ctx.outputLatency || ctx.baseLatency || 0)) / song.beat;
  }

  /** 特写定格的那一下全场收声，再放开：后面那一拍才显得响 */
  dip(long: number) {
    const { ctx } = this;
    if (!ctx || this.muted || long <= 0) return;
    const g = this.master.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.12, now, 0.018);
    g.setTargetAtTime(0.9, now + long, 0.012);
  }

  hush(fade = 0.35) {
    const { ctx, song } = this;
    this.song = null;
    if (!ctx || !song) return;
    song.out.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    song.source?.stop(ctx.currentTime + fade * 1.5);
    void this.follow(0.8);
  }

  /** 点数到了、换到东西了：三声往上走的轻响。还没点过页面（刚从付款页回来）时出不了声，就不响 */
  coins() {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const out = ctx.createGain();
    out.gain.value = 0.14;
    out.connect(this.dry);
    [1047, 1319, 1568].forEach((f, i) => this.tone(out, ctx.currentTime + i * 0.075, f, f, 0.55, i === 2 ? 0.22 : 0.07, 'triangle'));
  }

  /** 升了一级：四声往上，最后一声留得长 */
  rise() {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const out = ctx.createGain();
    out.gain.value = 0.16;
    out.connect(this.dry);
    [659, 784, 988, 1319].forEach((f, i) => {
      this.tone(out, ctx.currentTime + 0.35 + i * 0.11, f, f, 0.6, i === 3 ? 0.7 : 0.12, 'triangle');
      if (i === 3) this.tone(out, ctx.currentTime + 0.35 + i * 0.11, f * 1.5, f * 1.5, 0.28, 0.6, 'triangle');
    });
  }

  /** 训练里打进去了：连着进，一声比一声高 */
  chime(n: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const out = ctx.createGain();
    out.gain.value = 0.13;
    out.connect(this.dry);
    const f = 659 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21][Math.min(9, Math.max(0, n - 1))] / 12);
    this.tone(out, ctx.currentTime, f, f, 0.6, 0.16, 'triangle');
    this.tone(out, ctx.currentTime + 0.07, f * 1.5, f * 1.5, 0.4, 0.2, 'triangle');
  }

  /** 弹一下拍线：先一声拨，再是绷紧的线自己响。long 越短音越高，pitch 看磅数和粗细 */
  pluck(pitch: number, long: number, strength = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    // 噪声灌进一条很短的回环，绕一圈磨掉一点高音：真的弦就是这么衰减的
    const f = (980 * pitch) / Math.max(0.42, long) ** 0.55;
    const { sampleRate } = ctx;
    const size = Math.max(8, Math.round(sampleRate / f));
    const n = Math.round(sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, n, sampleRate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / size);
    for (let i = size; i < n; i++) d[i] = 0.5 * (d[i - size] + d[i - size + 1]) * 0.988;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.5 * strength;
    s.connect(g).connect(this.dry);
    s.start();
  }

  /** 拉一根线：电机一小段往上走的声音，夹子“嗒”一下 */
  zip(pitch: number, long: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const out = ctx.createGain();
    out.gain.value = 0.2;
    out.connect(this.dry);
    this.burst(out, ctx.currentTime, 'bandpass', 3200, 2600, 3, 0.9, 0.001, 0.006);
    this.pluck(pitch, long, 0.62);
  }

  /** 界面的小声音：写分、按钮 */
  tick(high = false) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const out = ctx.createGain();
    out.gain.value = 0.16;
    out.connect(this.dry);
    this.tone(out, ctx.currentTime, high ? 1320 : 880, high ? 1320 : 880, 0.6, 0.03, 'triangle');
  }
}
