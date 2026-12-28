// 声音都是合成的，没有录音：
// - 击球就是我们第一视角片子里的那一批，一个个听过、点过头的（public/game/hits.flac，scripts/game/hits.py 拼的）。
//   每一声从挥拍的风声开始，碰球一下就收。杀、扑、高远、平抽、吊、放网、挡、发球各一组，轮着放，不连着重复；
// - 球馆的回声也是片子里那一个（hall.flac）；
// - 其余（脚步、刹车、观众）现场合成。两拍之间全是鞋底和地胶的声音；
// - 观众只在得分和长回合时有反应，不一直鼓掌（同类游戏里玩家骂得最多的就是这个）

import type { GameEvent } from './match.ts';
import type { Vec } from './physics.ts';
import type { Step } from './scene/mover.ts';
import type { Stroke } from './strokes.ts';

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
/** 击球整体多响：比最响的脚步高十几分贝 */
const LEVEL = 1.3;
/** hall.flac 存的时候放大了多少，放的时候除回来 */
const HALL = 0.01590;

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
  private async fetch() {
    const load = async (name: string) => {
      const file = await fetch(`/game/${name}.flac`);
      if (!file.ok || !this.ctx) throw new Error(name);
      return this.ctx.decodeAudioData(await file.arrayBuffer());
    };
    try {
      const [hits, hall] = await Promise.all([load('hits'), load('hall')]);
      this.hits = hits;
      this.hall.buffer = hall;
    } catch {
      // 没下载到就用现场合成的那一声
    }
  }
  private last: Partial<Record<Clip, number>> = {};
  /** 已经起了风声、还没碰到球的那一声 */
  private ready: { kind: Clip; i: number; own: boolean } | null = null;
  private pick(kind: Clip) {
    const n = CLIPS[kind].length;
    let i = Math.floor(Math.random() * n);
    if (i === this.last[kind]) i = (i + 1) % n;
    return (this.last[kind] = i);
  }

  /** 要挥了：`wait` 秒以后碰到球。先放这一声前面的风声，正好在碰球时接上 */
  windup(stroke: Stroke, wait: number, p: Vec, own: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.hits) return;
    const kind = CLIP[stroke];
    const i = this.pick(kind);
    this.ready = { kind, i, own };
    const [from, hit] = CLIPS[kind][i];
    const long = Math.min(hit - from, wait);
    if (long < 0.015) return;
    const t = ctx.currentTime + wait - long;
    const out = this.at(p, own, 1);
    const g = out.gain;
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(LEVEL * (own ? 1 : 0.9), t + 0.012);
    const s = ctx.createBufferSource();
    s.buffer = this.hits;
    s.connect(out);
    s.start(t, hit - long, long);
  }

  hit(e: Hit) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const own = e.side === 1;
    const kind = CLIP[e.shot.stroke];
    const heavy = kind === 'smash' || kind === 'kill';
    const power = Math.min(1, Math.max(0, (e.kmh - 40) / 300));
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

  step(s: Step, own: boolean) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const out = this.at(s.at, own, 0.12);
    out.gain.value = (own ? 0.36 : 0.27) * (0.45 + s.weight);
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
    const amount = Math.max(0, tired - 0.35) * 0.05 * wave;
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
