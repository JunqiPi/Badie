// 在 iPhone 模拟器的 Safari 里打开线上的小游戏，量声音到底出来没有（safaridriver，不用装东西）。
// 只能在 macOS 上跑：.github/workflows/iphone-sound.yml。SITE 换网址
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const site = process.env.SITE ?? 'https://badie.rsvp';
const mac = process.env.TARGET === 'mac';
const port = 4477;
const driver = spawn('safaridriver', ['-p', String(port), '--diagnose'], { stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const { value } = await r.json();
  if (!r.ok) throw new Error(`${path}: ${value?.error} ${value?.message?.slice(0, 400)}`);
  return value;
};
let id;
const at = (path, body, method = 'POST') => call(method, `/session/${id}${path}`, body);
const run = (script, ...args) => at('/execute/sync', { script, args });
const click = async (text, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const found = await at('/elements', { using: 'xpath', value: `//button[contains(normalize-space(.), "${text}") or contains(@aria-label, "${text}")]` });
    for (const e of found) {
      const key = Object.values(e)[0];
      if (await at(`/element/${key}/displayed`, undefined, 'GET').catch(() => false) && await at(`/element/${key}/enabled`, undefined, 'GET').catch(() => false)) {
        await at(`/element/${key}/click`, {});
        return console.log('点了', text);
      }
    }
    await sleep(1000);
  }
  throw new Error(`没找到按钮 ${text}`);
};
const swipe = (x, from, to) => at('/actions', { actions: [{ type: 'pointer', id: 'f', parameters: { pointerType: mac ? 'mouse' : 'touch' }, actions: [
  { type: 'pointerMove', duration: 0, x, y: from }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 90, x: x + 4, y: to }, { type: 'pointerUp', button: 0 }] }] });
const shot = async (name) => writeFileSync(`${name}.png`, Buffer.from(await at('/screenshot', undefined, 'GET'), 'base64'));

/** 接在最后一级上听：最大多响、有没有坏掉的数 */
const listen = `
  const C = window.AudioContext, connect = AudioNode.prototype.connect, resume = C.prototype.resume, decode = BaseAudioContext.prototype.decodeAudioData;
  window.notes = [];
  const note = (x) => notes.push(Math.round(performance.now()) + ' ' + x);
  window.AudioContext = class extends C {
    constructor(o) {
      super(o);
      const an = super.createAnalyser(); an.fftSize = 2048;
      window.ear = { ctx: this, an, peak: 0, bad: 0 };
      note('new ' + this.state + ' ' + this.sampleRate);
      this.addEventListener('statechange', () => note('state ' + this.state));
      const d = new Float32Array(2048);
      setInterval(() => { an.getFloatTimeDomainData(d); for (const v of d) { if (!Number.isFinite(v)) ear.bad++; else if (Math.abs(v) > ear.peak) ear.peak = Math.abs(v); } }, 25);
    }
  };
  AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode && window.ear && to.context === ear.ctx) connect.call(this, ear.an); return connect.call(this, to, ...a); };
  C.prototype.resume = function () { note('resume ' + this.state); const p = resume.call(this); p.then(() => note('resumed ' + this.state), (e) => note('resume failed ' + e)); return p; };
  BaseAudioContext.prototype.decodeAudioData = function (b, ...a) { const n = b.byteLength; const p = decode.call(this, b, ...a); p.then((x) => note('decoded ' + n + ' → ' + x.duration.toFixed(2) + 's ' + x.numberOfChannels + 'ch'), (e) => note('decode failed ' + n + ' ' + e)); return p; };
  addEventListener('error', (e) => note('error ' + e.message)); addEventListener('unhandledrejection', (e) => note('reject ' + e.reason));
  return navigator.userAgent;`;
const hear = async (name) => {
  const r = await run(`const e = window.ear; const r = e && { state: e.ctx.state, time: +e.ctx.currentTime.toFixed(2), peak: +e.peak.toFixed(4), bad: e.bad, type: navigator.audioSession?.type, mode: document.querySelector('[data-game]')?.dataset.game }; if (e) e.peak = 0; const n = window.notes.splice(0); return { r: r ?? 'no context', n }`);
  console.log(`— ${name}`, JSON.stringify(r.r));
  for (const n of r.n) console.log('    ', n);
  return r.r;
};

const phone = { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true };
const wants = [{ ...phone, 'safari:deviceUDID': process.env.UDID }, phone, { ...phone, 'safari:deviceType': 'iPhone' }, { browserName: 'Safari', platformName: 'iOS' }];
try {
  for (let i = 0; ; i++) {
    try {
      const s = await call('POST', '/session', { capabilities: { alwaysMatch: mac ? { browserName: 'Safari' } : wants[i % wants.length] } });
      id = s.sessionId;
      break;
    } catch (e) {
      console.log('开不了：', JSON.stringify(wants[i % wants.length]), e.message);
      if (i > 7) throw e;
      await sleep(8000);
    }
  }
  await at('/url', { url: `${site}/arena/` });
  await sleep(2000);
  console.log(await run(listen));
  await click('Play the game');
  await hear('点了开打');
  await sleep(4000);
  await click('Play Aino');
  await hear('点了和 Aino 打');
  let loudest = 0;
  for (let i = 0; i < 9; i++) {
    await sleep(3500);
    await swipe(190, 560, 430).catch((e) => console.log(e.message));
    loudest = Math.max(loudest, (await hear(`打了 ${i + 1}`)).peak ?? 0);
  }
  await shot('iphone');
  console.log(loudest > 0.02 ? `有声音：最响 ${loudest}` : `没声音：最响 ${loudest}`);
  process.exitCode = loudest > 0.02 ? 0 : 1;
} catch (e) {
  console.log(e.message);
  if (id) await shot('iphone').catch(() => {});
  process.exitCode = 1;
} finally {
  if (id) await call('DELETE', `/session/${id}`).catch(() => {});
  driver.kill();
}
