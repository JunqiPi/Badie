// 声音都是合成的，没有录音：
// - 击球是照真实比赛量出来的数字做好的二十八声（public/game/hits.flac，scripts/game/hits.py 拼的），
//   杀球、高远、挑和防、网前各一组，轮着放，不连着重复；力道定多响，打偏了发闷；
// - 其余（脚步、刹车、挥拍、观众）现场合成。两拍之间全是鞋底和地胶的声音；
// - 观众只在得分和长回合时有反应，不一直鼓掌（同类游戏里玩家骂得最多的就是这个）

import type { Vector3 } from 'three';
import type { GameEvent } from './match.ts';
import type { Vec } from './physics.ts';
import type { Step } from './scene/mover.ts';
import type { Stroke } from './strokes.ts';

type Hit = Extract<GameEvent, { type: 'hit' }>;

type Clip = 'smash' | 'clear' | 'lift' | 'net';
/** hits.flac 里每一声从第几秒开始、多长。改了文件要重新跑 scripts/game/hits.py，把它打印的贴过来 */
const CLIPS: Record<Clip, [number, number][]> = {
  smash: [[0, 0.368], [0.3977, 0.42], [0.8477, 0.42], [1.2977, 0.42], [1.7477, 0.363], [2.1407, 0.42], [2.5905, 0.42], [3.0403, 0.42], [3.4903, 0.42]],
  clear: [[3.9403, 0.36], [4.3303, 0.36], [4.7203, 0.36], [5.1103, 0.36], [5.5003, 0.36], [5.8903, 0.36], [6.2803, 0.36]],
  lift: [[6.6703, 0.3], [7.0003, 0.3], [7.3303, 0.3], [7.6603, 0.3], [7.9903, 0.3], [8.3203, 0.3], [8.6503, 0.3]],
  net: [[8.9803, 0.24], [9.2503, 0.24], [9.5203, 0.24], [9.7903, 0.24], [10.0603, 0.24]],
};
const clipOf = (stroke: Stroke, kmh: number): Clip =>
  stroke === 'smash' || stroke === 'jump-smash' || stroke === 'kill' ? 'smash'
  : stroke === 'clear' || stroke === 'serve-high' || (stroke === 'drive' && kmh > 110) ? 'clear'
  : stroke === 'net' || stroke === 'drop' || stroke === 'serve-low' ? 'net' : 'lift';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private hall!: ConvolverNode;
  private noise!: AudioBuffer;
  private murmur: GainNode | null = null;
  private air: GainNode | null = null;
  private airTone: BiquadFilterNode | null = null;
  private muted: boolean;
  private nextSqueak = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** 浏览器要求先有一次点按才能出声 */
  unlock() {
    if (!this.ctx) this.build();
    void this.ctx?.resume();
  }

  mute(on: boolean) {
    this.muted = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.9, this.ctx.currentTime, 0.03);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    if (this.ctx) void this.ctx.resume();
  }

  close() {
    void this.ctx?.close();
    this.ctx = null;
  }

  private build() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));
    void this.fetchHits();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -7;
    limiter.knee.value = 5;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.09;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(limiter).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);

    // 两秒白噪声，大家共用
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    // 体育馆的混响：几下早期反射 + 1.5 秒的尾巴，高频先没
    const length = Math.floor(ctx.sampleRate * 1.5);
    const room = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = room.getChannelData(c);
      let low = 0;
      for (let i = 0; i < length; i++) {
        const t = i / ctx.sampleRate;
        const soft = Math.exp(-t * 9);
        const w = Math.random() * 2 - 1;
        low += (w - low) * (0.12 + 0.6 * soft);
        d[i] = t < 0.012 ? 0 : low * Math.exp(-t * 4.6) * 0.5;
      }
      for (const [ms, g] of [[17, 0.5], [23, 0.42], [31, 0.34], [43, 0.26], [58, 0.2]]) d[Math.floor((ctx.sampleRate * (ms + c * 2.3)) / 1000)] += g;
    }
    this.hall = ctx.createConvolver();
    this.hall.buffer = room;
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    this.hall.connect(wet).connect(this.master);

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
    send.gain.value = wet * (own ? 0.55 : 1);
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
  private async fetchHits() {
    try {
      const file = await fetch('/game/hits.flac');
      if (file.ok && this.ctx) this.hits = await this.ctx.decodeAudioData(await file.arrayBuffer());
    } catch {
      // 没下载到就用现场合成的那一声
    }
  }
  private lastClip: Partial<Record<Clip, number>> = {};

  hit(e: Hit, ear: Vector3) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const own = e.side === 1;
    const far = Math.hypot(e.p.x - ear.x, e.p.y - ear.y, e.p.z - ear.z);
    // 力道：放网 0，杀球 1
    const power = Math.min(1, Math.max(0, (e.kmh - 25) / 210)) ** 0.75;
    const kind = clipOf(e.shot.stroke, e.kmh);
    const out = this.at(e.p, own, 0.16 + 0.3 * power);
    out.gain.value = (0.16 + 0.84 * power) * (kind === 'net' ? 0.8 : 1) * (own ? 1 : 1.45 / (1 + far * 0.1));
    if (!this.hits) {
      this.burst(out, t, 'bandpass', 1500, 1350, 0.9, 5.2, 0.0006, 0.0042 + 0.003 * power);
      this.burst(out, t, 'bandpass', 640, 480, 0.8, 3.4 * power, 0.0008, 0.011);
      return;
    }
    const list = CLIPS[kind];
    let i = Math.floor(Math.random() * list.length);
    if (i === this.lastClip[kind]) i = (i + 1) % list.length;
    this.lastClip[kind] = i;
    const [from, long] = list[i];
    const s = ctx.createBufferSource();
    s.buffer = this.hits;
    s.playbackRate.value = 0.97 + Math.random() * 0.06;
    const g = ctx.createGain();
    g.gain.value = 1.15;
    if (e.quality < 0.62) {
      // 没打在甜区：高的那一层没了，声音发闷
      const dull = this.filter('lowpass', 1500 + 2200 * e.quality, 0.5);
      s.connect(dull).connect(g);
    } else s.connect(g);
    g.connect(out);
    s.start(t, from, long);
  }

  /** 自己挥拍的风声：越来越尖，碰到球那一刻断掉；挥空了就一直扫过去。over = 头顶抡，声音更大 */
  whoosh(miss: boolean, over: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const out = this.at({ x: 0.6, y: 1.8, z: 4 }, true, 0.1);
    out.gain.value = miss ? 0.2 : over ? 0.15 : 0.07;
    if (miss) this.burst(out, t, 'bandpass', 900, 420, 1.4, 0.9, 0.05, 0.05, 0.24);
    else {
      this.burst(out, t, 'bandpass', 480, over ? 1500 : 1000, 1.1, 0.9, 0.085, 0.012, 0.13);
      if (over) this.burst(out, t + 0.03, 'bandpass', 2200, 3000, 0.8, 0.2, 0.06, 0.01, 0.1);
    }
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

  step(s: Step, own: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const out = this.at(s.at, own, 0.12);
    out.gain.value = (own ? 0.24 : 0.18) * (0.45 + s.weight);
    // 落脚是几粒很短的“嗒、沙”，不是一声“咚”：低音一多就像踩在水缸上
    this.tone(out, t, 130, 90, 0.07, 0.012);
    this.burst(out, t, 'bandpass', 520 + 300 * Math.random(), 420, 0.8, 2.6, 0.002, 0.007);
    this.burst(out, t + 0.006 + 0.006 * Math.random(), 'bandpass', 1500 + 900 * Math.random(), 1200, 0.9, 1.0, 0.0015, 0.006);
    this.burst(out, t + 0.022 + 0.014 * Math.random(), 'bandpass', 2400, 1700, 0.9, 0.4, 0.004, 0.014);
    if (s.brake > 0.12) {
      // 刹车：胶底在地胶上磨一下
      this.scrape(out, t, s.brake);
      if (t > this.nextSqueak && Math.random() < 0.55) {
        this.nextSqueak = t + 0.9;
        const f = 2250 + Math.random() * 1000;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t);
        o.frequency.linearRampToValueAtTime(f * (0.86 + Math.random() * 0.3), t + 0.075);
        const band = this.filter('bandpass', f, 9);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.32 * s.brake, t + 0.012);
        g.gain.setTargetAtTime(0, t + 0.05, 0.016);
        o.connect(band).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.16);
      }
    }
  }

  /** 鞋底蹭地胶：一粘一滑，不是一片“沙” */
  private scrape(out: AudioNode, t: number, brake: number) {
    const ctx = this.ctx!;
    const long = 0.07 + 0.11 * brake;
    const s = this.loop();
    const band = this.filter('bandpass', 1500 + 600 * Math.random(), 1.2);
    band.frequency.exponentialRampToValueAtTime(1000, t + long);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * brake, t + 0.014);
    g.gain.setTargetAtTime(0, t + long * 0.55, long * 0.22);
    const grip = ctx.createGain();
    grip.gain.value = 0.62;
    const rub = ctx.createOscillator();
    rub.type = 'sawtooth';
    rub.frequency.setValueAtTime(95 + 60 * Math.random(), t);
    rub.frequency.linearRampToValueAtTime(48, t + long);
    const depth = ctx.createGain();
    depth.gain.value = 0.38;
    rub.connect(depth).connect(grip.gain);
    s.connect(band).connect(grip).connect(g).connect(out);
    rub.start(t);
    rub.stop(t + long * 2);
    s.stop(t + long * 2);
  }

  private phase = 0;
  breath(tired: number) {
    const ctx = this.ctx;
    if (!ctx || !this.air || !this.airTone) return;
    this.phase += 0.055 + tired * 0.05;
    const wave = Math.max(0, Math.sin(this.phase));
    const amount = Math.max(0, tired - 0.35) * 0.1 * wave;
    this.air.gain.setTargetAtTime(this.muted ? 0 : amount, ctx.currentTime, 0.04);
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
