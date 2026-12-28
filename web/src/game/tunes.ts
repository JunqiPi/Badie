// 庆祝用的四首小曲子：都是自己写的，浏览器里现场合成，不用下载。
// 鼓点里有我们自己的声音：杀球当军鼓，网前轻碰当踩镲，鞋底急停的“吱”在小节末尾冒一下。
// 每首四小节一句：前三小节反复同一个小动机，第四小节来一下大的，和舞的编排一样。

type Step = string;
/** 一小节十六格，用空格隔开：音名 = 响，- = 拉住，. = 停 */
interface Tune {
  /** 主旋律用什么声音 */
  voice: 'mallet' | 'sneak' | 'growl' | 'whistle';
  lead: Step[];
  bass: Step[];
  /** 反拍上的和弦：[第几格, 和弦] */
  chords: string[];
  stabs: number[];
  /** x = 重，o = 轻 */
  kick: Step[];
  snare: Step[];
  hat: Step[];
  squeak: Step[];
  /** 铜管齐奏、镲：[小节, 格, 和弦] */
  brass?: [number, number, string][];
  crash?: [number, number][];
  /** 音符长短：拍子后半格拖后多少（摇摆） */
  swing: number;
}

const four = (a: string, b = a) => [a, a, a, b];
export const TUNES: Record<string, Tune> = {
  monkey: {
    voice: 'mallet', swing: 0.12,
    lead: ['A4 . . A4 . . C5 . A4 . E5 . D5 . C5 .', 'A4 . . A4 . . C5 . A4 . G4 . . . E4 .', 'A4 . . A4 . . C5 . F5 . E5 . D5 . C5 .', 'B4 . B4 . E5 . B4 . G#5 - - . E5 E5 . .'],
    bass: ['A1 . . . E2 . A2 . A1 . . . E2 . G1 .', 'A1 . . . E2 . A2 . A1 . . . E2 . E1 .', 'F1 . . . C2 . F2 . F1 . . . C2 . F2 .', 'E1 . . . B1 . E2 . E1 . E2 . B1 . G#1 .'],
    chords: ['A3 C4 E4', 'A3 C4 E4', 'A3 C4 F4', 'G#3 B3 E4'], stabs: [2, 6, 10, 14],
    kick: four('x . . . x . . . x . . . x . . .', 'x . . . x . . . x . x . x . . .'), snare: four('. . . . x . . . . . . . x . . .', '. . . . x . . . . . . . x . x x'),
    hat: four('. . x o . . x o . . x o . . x o'), squeak: ['. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . x .', '. . . . . . . . . . . . . . . .', '. . . . . . . . x . . . . . . .'], crash: [[3, 0]],
  },
  trophy: {
    voice: 'sneak', swing: 0.16,
    lead: ['G4 . E4 . . E4 F4 . F#4 . G4 . . . . .', 'G4 . E4 . . E4 F4 . F#4 . A4 . G4 . . .', 'G4 . E4 . . E4 F4 . F#4 . G4 . A4 . B4 .', 'G4 . G4 G4 C5 . E5 . G5 - - - - - . .'],
    bass: ['C2 . . . G1 . . . C2 . . . G1 . . .', 'C2 . . . G1 . . . C2 . . . E2 . . .', 'C2 . . . G1 . . . C2 . . . D2 . G1 .', 'C2 . . . C2 . . . C2 - - . G1 . C2 .'],
    chords: ['C4 E4 G4', 'C4 E4 A4', 'B3 F4 G4', 'C4 E4 G4'], stabs: [4, 12],
    kick: four('x . . . . . . . x . . . . . . .', 'x . . . x . . . x . . . x . . .'), snare: four('. . . . x . . . . . . . x . . .', 'o . o o x . o . x . . . x . x .'),
    hat: four('x . o . x . o . x . o . x . o .'), squeak: ['. . . . . . . . . . . . . . x .', '. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . x .', '. . . . . . . . . . . . . . . .'],
    brass: [[3, 4, 'E4 G4 C5'], [3, 6, 'G4 C5 E5'], [3, 8, 'C5 E5 G5']], crash: [[3, 8]],
  },
  dino: {
    voice: 'growl', swing: 0,
    lead: ['E3 . . E3 . . F3 . E3 . . B3 . . A3 .', 'E3 . . E3 . . F3 . E3 . . D3 . . . .', 'E3 . . E3 . . F3 . E3 . . B3 . . C4 .', 'B3 - . A3 - . G3 - . F3 - . E3 - - .'],
    bass: ['E1 . . E1 . . F1 . E1 . . . E1 . . .', 'E1 . . E1 . . F1 . E1 . . D1 . . . .', 'E1 . . E1 . . F1 . E1 . . . E1 . . .', 'B1 - . A1 - . G1 - . F1 - . E1 - - .'],
    chords: ['E4 G4 B4', 'E4 G4 B4', 'F4 A4 C5', 'E4 G#4 B4'], stabs: [4, 12],
    kick: four('x . . . x . . . x . . . x . . .', 'x . . x . . x . . x . . x . x x'), snare: four('. . . . x . . . . . . . x . . .', '. . . . . . . . . . . . x . x x'),
    hat: four('. . x . . . x . . . x . . . x o', '. . . . . . . . . . . . . . . .'), squeak: ['. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . x .', '. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . . .'], crash: [[3, 0]],
  },
  strut: {
    voice: 'whistle', swing: 0.1,
    lead: ['A4 - - . C5 . D5 - - - . . . . . .', 'F5 - . D5 - . C5 - A4 - . . . . . .', 'A4 - - . C5 . D5 - - - . . . . . .', 'F5 - . G5 - . A5 - - - . . D5 . . .'],
    bass: ['D1 . . D2 . . . . . . C2 . D2 . . .', 'D1 . . D2 . . F1 . . . F2 . G1 . A1 .', 'D1 . . D2 . . . . . . C2 . D2 . . .', 'G1 . . G2 . . A1 . . . A2 . C2 . A1 .'],
    chords: ['F4 A4 C5', 'F4 A4 C5', 'F4 A4 C5', 'E4 G4 C5'], stabs: [6, 14],
    kick: ['x . . . . . . . . . x . . . . .', 'x . . . . . x . . . . . . . . .', 'x . . . . . . . . . x . . . . .', 'x . . . . . x . . . x . . . . .'], snare: four('. . . . . . . . x . . . . . . .', '. . . . . . . . x . . . . . o o'),
    hat: four('x . o . x . o . x . o . x . o o'), squeak: ['. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . x . . .', '. . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . . .'],
  },
};

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>;
const hz = (n: string) => 440 * 2 ** ((NOTE[n[0]] + (n[1] === '#' ? 1 : 0) + 12 * (Number(n.at(-1)) - 4) - 9) / 12);

/** 游戏里自己的声音：[从第几秒, 到第几秒] */
export interface Kit {
  hits: AudioBuffer | null;
  steps: AudioBuffer | null;
  hall: AudioBuffer | null;
  smash: [number, number][];
  tap: [number, number][];
  squeak: [number, number][];
}

/** 每拍 beat 秒，合成四小节。多录一秒半余音，叠回开头：循环听不出接头 */
export async function compose(id: string, beat: number, kit: Kit): Promise<AudioBuffer> {
  const tune = TUNES[id] ?? TUNES.monkey;
  const rate = 48000;
  const size = Math.round(beat * 16 * rate);
  const tail = Math.round(1.5 * rate);
  const ctx = new OfflineAudioContext(2, size + tail, rate);
  const cell = beat / 4;
  const out = ctx.createGain();
  const press = ctx.createDynamicsCompressor();
  press.threshold.value = -16;
  press.ratio.value = 3;
  press.attack.value = 0.008;
  press.release.value = 0.12;
  out.connect(press).connect(ctx.destination);
  const bus = (gain: number, wet = 0) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(out);
    if (wet && room) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(room);
    }
    return g;
  };
  let room: ConvolverNode | null = null;
  if (kit.hall) {
    room = ctx.createConvolver();
    room.buffer = kit.hall;
    room.connect(out);
  }
  const noise = ctx.createBuffer(1, rate, rate);
  const n = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < n.length; i++) n[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

  const drums = bus(1.15, 0.1);
  // 大鼓一响，贝斯和和弦让一下：听着一弹一弹的
  const duck = bus(1);
  const tones = bus(1.9, 0.16);
  const lead = bus({ mallet: 1.35, sneak: 1.9, growl: 2.4, whistle: 1.2 }[tune.voice], 0.2);

  const env = (g: GainNode, t: number, peak: number, attack: number, fall: number, hold = 0) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (hold) g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.setTargetAtTime(0, t + attack + hold, fall);
  };
  const osc = (to: AudioNode, type: OscillatorType, f: number, t: number, end: number, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(end);
    return o;
  };
  const filter = (to: AudioNode, type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  };
  const hiss = (to: AudioNode, t: number, type: BiquadFilterType, f: number, q: number, peak: number, fall: number) => {
    const g = ctx.createGain();
    env(g, t, peak, 0.001, fall);
    g.connect(to);
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.connect(filter(g, type, f, q));
    s.start(t, (t * 0.37) % 0.4, fall * 7 + 0.02);
  };
  const play = (to: AudioNode, b: AudioBuffer, [from, end]: [number, number], t: number, gain: number, speed = 1, low = 0) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(to);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = speed;
    s.connect(low ? filter(g, 'highpass', low) : g);
    s.start(t, from, end - from);
  };

  const kick = (t: number, v: number) => {
    const g = ctx.createGain();
    env(g, t, 0.5 * v, 0.002, 0.05);
    g.connect(drums);
    const o = osc(g, 'sine', 150, t, t + 0.5);
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(47, t + 0.085);
    hiss(drums, t, 'bandpass', 3200, 0.8, 0.4 * v, 0.006);
    duck.gain.setValueAtTime(0.35, t);
    duck.gain.linearRampToValueAtTime(1, t + 0.17);
  };
  const snare = (t: number, v: number, i: number) => {
    if (kit.hits) play(drums, kit.hits, kit.smash[i % kit.smash.length], t, 1.1 * v);
    hiss(drums, t, 'bandpass', 1900, 0.7, 0.7 * v, 0.045);
    hiss(drums, t + 0.011, 'bandpass', 2600, 0.7, 0.5 * v, 0.03);
  };
  const hat = (t: number, v: number, i: number) => {
    if (kit.hits) play(drums, kit.hits, kit.tap[i % kit.tap.length], t, 0.8 * v, 1.5, 1200);
    hiss(drums, t, 'highpass', 7800, 0.7, 0.34 * v, 0.016);
  };
  const bass = (t: number, f: number, d: number) => {
    const g = ctx.createGain();
    env(g, t, 0.2, 0.006, 0.05, d * 0.75);
    g.connect(duck);
    const b = filter(g, 'lowpass', 900, 3);
    b.frequency.setValueAtTime(tune.voice === 'growl' ? 2200 : 1700, t);
    b.frequency.exponentialRampToValueAtTime(420, t + 0.16);
    osc(b, 'sawtooth', f, t, t + d + 0.4);
    osc(b, 'square', f * 2, t, t + d + 0.4, 5);
    const s = ctx.createGain();
    s.gain.value = 0.55;
    s.connect(g);
    osc(s, 'sine', f < 40 ? f * 2 : f, t, t + d + 0.4);
  };
  const stab = (t: number, chord: string, v = 1, d = 0.05) => {
    for (const [i, name] of chord.split(' ').entries()) {
      const g = ctx.createGain();
      env(g, t, 0.085 * v, 0.003, d);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (i - 1) * 0.45;
      g.connect(pan).connect(tones);
      const b = filter(g, 'bandpass', 1500, 0.6);
      osc(b, 'sawtooth', hz(name), t, t + d * 8, -6);
      osc(b, 'sawtooth', hz(name), t, t + d * 8, 7);
    }
  };
  const voice = (t: number, f: number, d: number) => {
    const g = ctx.createGain();
    g.connect(lead);
    if (tune.voice === 'whistle') {
      env(g, t, 0.2, 0.03, 0.05, d * 0.85);
      const o = osc(g, 'sine', f * 2, t, t + d + 0.4);
      o.frequency.setValueAtTime(f * 1.86, t);
      o.frequency.exponentialRampToValueAtTime(f * 2, t + 0.07);
      const wave = osc(ctx.createGain(), 'sine', 5.6, t, t + d + 0.4);
      const deep = ctx.createGain();
      deep.gain.setValueAtTime(0, t);
      deep.gain.linearRampToValueAtTime(f * 0.022, t + 0.28);
      wave.connect(deep).connect(o.frequency);
      hiss(g, t, 'bandpass', f * 2, 5, 0.25, d * 0.2);
      return;
    }
    if (tune.voice === 'growl') {
      env(g, t, 0.26, 0.004, 0.06, d * 0.8);
      const b = filter(g, 'lowpass', 700, 7);
      b.frequency.setValueAtTime(500, t);
      b.frequency.linearRampToValueAtTime(2300, t + 0.045);
      b.frequency.exponentialRampToValueAtTime(520, t + 0.2 + d);
      osc(b, 'sawtooth', f, t, t + d + 0.5, -11);
      osc(b, 'sawtooth', f, t, t + d + 0.5, 11);
      osc(b, 'square', f / 2, t, t + d + 0.5);
      return;
    }
    // 木琴、踮着脚走路的那种拨弦
    const sneak = tune.voice === 'sneak';
    env(g, t, sneak ? 0.3 : 0.34, 0.002, sneak ? 0.055 : 0.1, d > cell * 1.5 ? d * 0.4 : 0);
    osc(g, 'triangle', f, t, t + d + 0.8);
    const b = filter(g, 'lowpass', 4200, 1.5);
    b.frequency.setValueAtTime(4600, t);
    b.frequency.exponentialRampToValueAtTime(900, t + 0.14);
    const q = ctx.createGain();
    q.gain.value = sneak ? 0.5 : 0.26;
    q.connect(b);
    osc(q, 'square', f, t, t + d + 0.8, 5);
    const top = ctx.createGain();
    env(top, t, 0.16, 0.001, 0.022);
    top.connect(lead);
    osc(top, 'sine', f * 4, t, t + 0.25);
  };
  const crash = (t: number) => {
    hiss(tones, t, 'highpass', 5200, 0.5, 0.2, 0.32);
    hiss(tones, t, 'bandpass', 3400, 0.6, 0.12, 0.18);
  };

  for (let k = 0; k < 4; k++) {
    const at = (s: number) => k * 16 * cell + (s + (s % 2 ? tune.swing : 0)) * cell + 0.0005;
    const each = (row: string, f: (s: number, x: string, long: number) => void) => {
      const cells = row.split(' ');
      cells.forEach((x, s) => {
        if (x === '.' || x === '-') return;
        let e = s + 1;
        while (cells[e] === '-') e++;
        f(s, x, (e - s) * cell);
      });
    };
    each(tune.kick[k], (s, x) => kick(at(s), x === 'x' ? 1 : 0.6));
    each(tune.snare[k], (s, x) => snare(at(s), x === 'x' ? 1 : 0.45, k + s));
    each(tune.hat[k], (s, x) => hat(at(s), x === 'x' ? 1 : 0.5, k * 3 + s));
    each(tune.squeak[k], (s) => kit.steps && play(tones, kit.steps, kit.squeak[(k + s) % kit.squeak.length], at(s), 0.55, 1.25, 900));
    each(tune.bass[k], (s, x, d) => bass(at(s), hz(x), Math.max(d, cell * 1.4)));
    each(tune.lead[k], (s, x, d) => voice(at(s), hz(x), d));
    for (const s of tune.stabs) stab(at(s), tune.chords[k]);
    for (const [b, s, chord] of tune.brass ?? []) if (b === k) stab(at(s), chord, 2.4, s === 8 ? 0.34 : 0.08);
    for (const [b, s] of tune.crash ?? []) if (b === k) crash(at(s));
  }
  const all = await ctx.startRendering();
  const loop = new AudioBuffer({ numberOfChannels: 2, length: size, sampleRate: rate });
  // 四首一样响：按耳朵听得见的那部分（150 赫兹以上）的平均响度调，冒尖的地方压圆
  let power = 0;
  const half = [0, 1].map((c) => {
    const d = all.getChannelData(c);
    for (let i = 0; i < tail; i++) d[i] += d[size + i];
    return d.subarray(0, size);
  });
  for (const d of half) {
    let low = 0;
    for (const x of d) {
      low += (x - low) * 0.0195;
      power += (x - low) ** 2;
    }
  }
  const gain = 0.115 / Math.sqrt(power / (size * 2));
  const round = (x: number) => (Math.abs(x) < 0.55 ? x : Math.sign(x) * (0.55 + 0.33 * Math.tanh((Math.abs(x) - 0.55) / 0.33)));
  half.forEach((d, c) => loop.copyToChannel(d.map((x) => round(x * gain)), c));
  return loop;
}
