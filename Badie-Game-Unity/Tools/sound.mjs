// 声音：把网页版的三个 flac 解成 Unity 能直接读的 wav（扩展名 .bytes），再用网页版真正的代码渲染一套对照的声音。
//
//   node sound.mjs --browser 无头浏览器程序                 解素材，写进 Assets/Game/Resources/sound
//   node sound.mjs 输出目录 --browser 无头浏览器程序        照 SoundCheck/scenes.json 渲染，一场一个 wav（32 位浮点），给 SoundCheck 比
//   加 --asis：网页版那两个小毛病也照样渲染出来（见下面），听的时候用
//
// 网页的源文件不动：只把 AudioContext 换成离线的，到点停下来、调网页的方法、再接着算。随机数换成带种子的

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const web = path.resolve(here, '../../web');
const args = process.argv.slice(2);
const at = args.indexOf('--browser');
const executablePath = at < 0 ? process.env.CHROMIUM || undefined : args.splice(at, 2)[1];
const asis = args.includes('--asis') && !!args.splice(args.indexOf('--asis'), 1);
const out = args[0] && path.resolve(args[0]);

const load = (p) => import(pathToFileURL(path.join(web, 'node_modules', p)).href);
const { chromium } = await load('playwright/index.mjs');

/** 单声道、双声道都行；浮点的给对照用，16 位的进游戏 */
function wav(channels, rate, float) {
  const n = channels[0].length, c = channels.length, size = float ? 4 : 2;
  const b = Buffer.alloc(44 + n * c * size);
  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(float ? 3 : 1, 20);
  b.writeUInt16LE(c, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * c * size, 28);
  b.writeUInt16LE(c * size, 32);
  b.writeUInt16LE(size * 8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * c * size, 40);
  for (let i = 0, o = 44; i < n; i++) for (const d of channels) {
    if (float) b.writeFloatLE(d[i], o);
    else b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(d[i] * 32768))), o);
    o += size;
  }
  return b;
}

let script = '';
if (out) {
  const { build } = await load('vite/dist/node/index.js');
  const ENTRY = `import { Sound } from '/src/game/audio.ts'; window.Sound = Sound;`;
  const made = await build({
    root: web, configFile: false, logLevel: 'error', publicDir: false,
    plugins: [{ name: 'peek', resolveId: (id) => (id === 'virtual:peek' ? '\0peek' : null), load: (id) => (id === '\0peek' ? ENTRY : null) }],
    build: { write: false, minify: false, target: 'esnext', modulePreload: false, rolldownOptions: { input: 'virtual:peek', output: { format: 'iife' } } },
  });
  script = [made].flat()[0].output.find((f) => f.type === 'chunk').code;
}

const server = http.createServer((q, s) => {
  const f = path.join(web, 'public/game', path.basename(q.url));
  if (!f.endsWith('.flac')) return s.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title>');
  fs.readFile(f, (e, d) => (e ? s.writeHead(404).end() : s.end(d)));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e.message); process.exitCode = 1; });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => {
    window.pack = (d) => {
      const b = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      let text = '';
      for (let i = 0; i < b.length; i += 0x8000) text += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return btoa(text);
    };
    window.channels = (b) => Array.from({ length: b.numberOfChannels }, (_, c) => window.pack(b.getChannelData(c)));
  });
  const unpack = (list) => list.map((t) => { const b = Buffer.from(t, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });

  if (!out) {
    const into = path.resolve(here, '../Assets/Game/Resources/sound');
    fs.mkdirSync(into, { recursive: true });
    for (const name of ['hits', 'steps', 'hall']) {
      const got = await page.evaluate(async (name) => {
        const b = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(`/game/${name}.flac`)).arrayBuffer());
        return window.channels(b);
      }, name);
      const file = wav(unpack(got), 48000, false);
      fs.writeFileSync(path.join(into, `${name}.bytes`), file);
      console.log(name, got.length, '声道', file.length, '字节');
    }
  } else {
    fs.mkdirSync(out, { recursive: true });
    await page.addScriptTag({ content: script });
    const scenes = JSON.parse(fs.readFileSync(path.join(here, 'SoundCheck/scenes.json'), 'utf8'));
    await page.evaluate((asis) => {
      const BLOCK = 128 / 48000;
      const set = AudioParam.prototype.setValueAtTime, { start } = AudioBufferSourceNode.prototype;
      const seeded = (s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      const call = {
        windup: (s, e) => s.windup(e.stroke, e.wait * BLOCK, e.p, !!e.mine),
        hit: (s, e) => s.hit({ type: 'hit', side: e.mine ? 1 : -1, p: e.p, kmh: e.kmh ?? 150, quality: e.quality ?? 1, shot: { stroke: e.stroke } }),
        whoosh: (s) => s.whoosh(),
        net: (s, e) => s.net(!!e.tape, e.p),
        bounce: (s, e) => s.bounce(e.p, e.speed),
        step: (s, e) => s.step({ weight: e.weight, brake: e.brake ?? 0, at: e.p, side: 1 }, !!e.mine, !!e.near),
        crowd: (s, e) => s.crowd(e.amount, !!e.mine),
        dip: (s, e) => s.dip(e.long),
        dance: (s, e) => s.dance(e.id, e.beat, e.loud ?? 1),
        hush: (s) => s.hush(),
        coins: (s) => s.coins(),
        tick: (s, e) => s.tick(!!e.high),
        breath: (s, e) => s.breath(e.tired),
        strings: (s, e) => s.tune(e.me ?? 1, e.foe ?? 1),
        pluck: (s, e) => s.pluck(e.pitch, e.long, e.strength ?? 1),
        zip: (s, e) => s.zip(e.pitch, e.long),
        mute: (s, e) => s.mute(!!e.on),
      };
      window.render = async (scene) => {
        const size = scene.blocks * 128;
        window.AudioContext = class extends OfflineAudioContext {
          constructor() { super(2, size, 48000); }
          get state() { return 'running'; }
          async resume() { if (this.go) await super.resume(); }
        };
        // 网页版有两个小毛病，iPhone 版没搬，对照时在这里补上（--asis 不补，听网页原来的样子）：
        // 一、观众声头 0.12 秒的噪声没压住，响一下“呲”。补法：还没到第一个点就先用它的值
        AudioParam.prototype.setValueAtTime = asis ? set : function (v, t) { this.value = v; return set.call(this, v, t); };
        // 二、挥拍的风声不是从整格开始的，有时最后一格叠在碰球的头一格上，多出一声“嗒”，有时又错开一格。补法：开始、结束都凑到整格，收尾正好接上碰球。曲子在另一个离线环境里合成，不动它
        const whole = (t) => Math.round(t * 48000) / 48000;
        AudioBufferSourceNode.prototype.start = asis ? start : function (t, from, long) {
          if (t === undefined || !(this.context instanceof window.AudioContext) || Math.abs(t - whole(t)) < 1e-9) return start.apply(this, arguments);
          return start.call(this, whole(t + long) - whole(long), whole(from + long) - whole(long), whole(long));
        };
        Math.random = seeded(scene.seed);
        const sound = new window.Sound(false);
        sound.unlock();
        while (!sound.steps || !sound.hall.buffer) await new Promise((r) => setTimeout(r, 5));
        const { ctx } = sound;
        if (!scene.bed) sound.murmur.disconnect();
        const groups = new Map();
        for (const e of scene.events) groups.set(e.at, [...(groups.get(e.at) ?? []), e]);
        const fire = async (list) => {
          for (const e of list) {
            Math.random = seeded(e.seed ?? e.at + 1);
            await call[e.do](sound, e);
          }
        };
        ctx.go = true;
        // 停的时刻会往后凑到整块，所以报早半块
        for (const [when, list] of groups) if (when) ctx.suspend((when - 0.5) * BLOCK).then(async () => { await fire(list); ctx.resume(); });
        if (groups.has(0)) await fire(groups.get(0));
        return window.channels(await ctx.startRendering());
      };
    }, asis);
    for (const scene of scenes) {
      fs.writeFileSync(path.join(out, `${scene.name}.wav`), wav(unpack(await page.evaluate((s) => window.render(s), scene)), 48000, true));
      console.log(scene.name);
    }
  }
} finally {
  await browser.close();
  server.close();
}
