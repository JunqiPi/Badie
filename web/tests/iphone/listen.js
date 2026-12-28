// 页面一打开就装上：接在最后一级上听，最大多响、有没有坏掉的数；再替人点按钮、发球
if (window.AudioContext && !window.notes) {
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
  
}
window.hear = (name) => {
  const e = window.ear;
  const r = e ? { state: e.ctx.state, time: +e.ctx.currentTime.toFixed(2), peak: +e.peak.toFixed(4), bad: e.bad, type: navigator.audioSession?.type, mode: document.querySelector('[data-game]')?.dataset.game } : 'no context';
  if (e) e.peak = 0;
  return name + ' ' + JSON.stringify(r) + (window.notes ?? []).splice(0).map((n) => '\n      ' + n).join('');
};
window.press = (text) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && !x.disabled && (x.textContent.includes(text) || (x.ariaLabel ?? '').includes(text)));
  b?.click();
  return b ? 'yes' : 'no';
};
window.key = (code) => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code, key: code, bubbles: true })); return code; };
