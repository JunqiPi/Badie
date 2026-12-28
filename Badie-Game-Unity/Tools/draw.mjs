// 对照图：让网页版真正的画图代码在浏览器里画一遍，存成 PNG，给 C# 版逐像素比（Tools/DrawCheck）。
//
//   node draw.mjs 输出目录 --browser 无头浏览器程序                全套（280 张，不进仓库）
//   node draw.mjs 输出目录 --browser 无头浏览器程序 --small        小样（1 MB 以内，仓库里那份就是加了 --sharp 的它）
//   加 --part 1/3 只画三份里的第一份：一次画不完时分几次跑
//   加 --sharp 先画成 4 倍（小图 8 倍）大，再缩回来
//
// 为什么要 --sharp：浏览器用处理器画曲线时，把高度凑到四分之一像素，圆最多偏 0.3 个像素，
// 边上的像素自己就和真的差几十。放大画再缩小，误差跟着缩小，才能拿来量 C# 版画得准不准。
// 平常大小的那一套也要比：平均差、上什么颜色、谁盖谁，看的是它
//
// 字不画，只记下来（写什么、多大、放哪、什么颜色）：两边的字体不一样，字由画面层自己画。
// 清单在 list.json，一张图一项，写着这张图是用什么参数画的

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../../web');
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const out = path.resolve(args[0]);
const small = args.includes('--small');
const sharp = args.includes('--sharp');
const [part, parts] = (option('--part') ?? '1/1').split('/').map(Number);
fs.mkdirSync(out, { recursive: true });

const load = (file) => import(pathToFileURL(path.join(web, 'node_modules', file)));
const { build } = await load('vite/dist/node/index.js');
const { chromium } = await load('playwright/index.mjs');

// 有几样没有导出：打包时在内存里给它们补上，源文件不动
const HIDDEN = { 'arena.ts': ['floor', 'boards', 'Banners', 'Pennants'], 'athlete.ts': ['Plate'] };
const ENTRY = `
  import { Face } from '/src/game/scene/face.ts';
  import { folds, lines } from '/src/game/scene/folds.ts';
  import { makeRacket } from '/src/game/scene/gear.ts';
  import { Beam, Burst, Marker, Ring, Spot } from '/src/game/scene/effects.ts';
  import { Net, Screen, PALETTE, $floor, $boards, $Banners, $Pennants } from '/src/game/scene/arena.ts';
  import { $Plate } from '/src/game/scene/athlete.ts';
  import { RIVALS } from '/src/game/rivals.ts';
  import { ROSTER } from '/src/game/roster.ts';
  import * as features from '/src/game/features.ts';
  window.game = { Face, folds, lines, makeRacket, Beam, Burst, Marker, Ring, Spot, Net, Screen, PALETTE, $floor, $boards, $Banners, $Pennants, $Plate, RIVALS, ROSTER, features };
`;
const made = await build({
  root: web, configFile: false, logLevel: 'error', publicDir: false,
  plugins: [{
    name: 'peek',
    resolveId: (id) => (id === 'virtual:peek' ? '\0peek' : null),
    load: (id) => (id === '\0peek' ? ENTRY : null),
    transform(code, id) {
      const names = HIDDEN[path.basename(id.split('?')[0])];
      return names && id.includes('/scene/') ? `${code}\nexport { ${names.map((n) => `${n} as $${n}`).join(', ')} };` : null;
    },
  }],
  build: { write: false, minify: false, target: 'esnext', modulePreload: false, rolldownOptions: { input: 'virtual:peek', output: { format: 'iife' } } },
});
const script = [made].flat()[0].output.find((f) => f.type === 'chunk').code;

// 眼睛、嘴在头上的位置写在模型文件开头
const model = zlib.gunzipSync(fs.readFileSync(path.join(web, 'public/game/athlete.bin')));
const spot = JSON.parse(model.subarray(8, 8 + model.readUInt32LE(4)).toString()).face;

const browser = await chromium.launch({
  executablePath: option('--browser') ?? undefined,
  // 用处理器画：每台电脑结果一样。显卡画的边缘每家不同，不能当标准
  args: ['--disable-gpu', '--disable-accelerated-2d-canvas', '--force-color-profile=srgb'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('网页出错', e.message.slice(0, 400)));
await page.setContent('<!doctype html><title>x</title>');
await page.evaluate((sharp) => {
  // 记下每一张新画布，还有写了哪些字
  window.sheets = [];
  const create = document.createElement.bind(document);
  const real = (key) => Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, key);
  const { getContext } = HTMLCanvasElement.prototype;
  const { setTransform } = CanvasRenderingContext2D.prototype;
  /** 画布其实大几倍，画图的代码看到的还是原来的大小 */
  const enlarge = (e) => {
    const size = { width: 0, height: 0 };
    let x = null;
    const times = () => (Math.max(size.width, size.height) > 512 ? 4 : 8);
    for (const key of ['width', 'height']) {
      Object.defineProperty(e, key, {
        get: () => size[key],
        set(n) {
          size[key] = n;
          for (const k of ['width', 'height']) real(k).set.call(e, size[k] * times());
          if (x) x.setTransform(1, 0, 0, 1, 0, 0);
        },
      });
    }
    e.getContext = () => {
      if (x) return x;
      x = getContext.call(e, '2d', { willReadFrequently: true });
      x.setTransform = (a, b, c, d, u, v) => setTransform.call(x, a * times(), b * times(), c * times(), d * times(), u * times(), v * times());
      x.setTransform(1, 0, 0, 1, 0, 0);
      return x;
    };
    e.times = times;
  };
  document.createElement = (name, ...rest) => {
    const e = create(name, ...rest);
    if (name === 'canvas') {
      if (sharp) enlarge(e);
      window.sheets.push(e);
    }
    return e;
  };
  /** 缩回来：每一格取平均，按预乘的算，再换成不预乘的 */
  window.shrink = (e) => {
    const t = e.times(), w = e.width, h = e.height;
    const out = new Uint8Array(w * h * 4);
    const sum = new Float64Array(w * 4);
    for (let y = 0; y < h; y++) {
      const { data } = e.getContext('2d').getImageData(0, y * t, w * t, t);
      sum.fill(0);
      for (let i = 0, k = 0; k < t; k++) for (let x = 0; x < w * t; x++, i += 4) {
        const a = data[i + 3];
        if (!a) continue;
        const o = Math.floor(x / t) * 4;
        sum[o] += data[i] * a;
        sum[o + 1] += data[i + 1] * a;
        sum[o + 2] += data[i + 2] * a;
        sum[o + 3] += a;
      }
      for (let o = 0; o < w * 4; o += 4) {
        const a = sum[o + 3];
        if (!a) continue;
        for (let k = 0; k < 3; k++) out[y * w * 4 + o + k] = Math.round(sum[o + k] / a);
        out[y * w * 4 + o + 3] = Math.round(a / t / t);
      }
    }
    let text = '';
    for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
    return btoa(text);
  };
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, max) {
    const m = this.getTransform();
    const [, weight, px] = /^(\d+) ([\d.]+)px/.exec(this.font);
    (this.canvas.texts ??= []).push({ text, x, y, max: max ?? null, weight: +weight, px: +px, align: this.textAlign, baseline: this.textBaseline, spacing: parseFloat(this.letterSpacing) || 0, fill: this.fillStyle, matrix: [m.a, m.b, m.c, m.d, m.e, m.f].map((n) => n / (this.canvas.times?.() ?? 1)) });
  };
}, sharp);
await page.addScriptTag({ content: script });

const list = await page.evaluate(({ spot, small }) => {
  const { features: f, ROSTER, RIVALS } = window.game;
  const cases = [];
  const plain = { eyes: 'plain', brows: 'plain', mouth: 'plain', extra: 'none' };
  const MOODS = ['calm', 'focus', 'effort', 'happy', 'tired'];
  let seed = 7;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const any = (a) => a[Math.floor(random() * a.length)];
  const face = (name, look, mood, open, gaze) => cases.push({ kind: 'face', name, look, spot: { eye: spot.eye, mouth: spot.mouth }, mood, open, gaze });
  const looks = [...RIVALS.map((r) => r.look), ...ROSTER.map((r) => r.look)].filter(Boolean).map((l) => ({ skin: l.skin, hair: l.hair, eye: l.eye ?? null, face: l.face ?? null }));
  const base = { skin: f.SKINS[2], hair: f.HAIRS[1], eye: null, face: null };
  if (small) {
    face('plain', base, 'calm', 1, 0);
    const g = (k) => ({ ...base, face: { ...plain, ...k } });
    face('shades', g({ mouth: 'grin', extra: 'shades' }), 'happy', 1, 0);
    face('beard', g({ eyes: 'wonky', mouth: 'tongue', extra: 'beard' }), 'effort', 1, 1);
    face('plaster', g({ eyes: 'shiny', brows: 'mono', mouth: 'wobble', extra: 'plaster' }), 'focus', 1, -0.5);
  } else {
    for (const mood of MOODS) for (const open of [0, 0.5, 1]) for (const gaze of [-1, 0, 1]) face(`grid-${mood}-${open}-${gaze}`, base, mood, open, gaze);
    for (const [key, all] of [['eyes', f.EYES], ['brows', f.BROWS], ['mouth', f.MOUTHS], ['extra', f.EXTRAS]])
      for (const v of all) for (const mood of MOODS) face(`${key}-${v}-${mood}`, { ...base, skin: any(f.SKINS), hair: any(f.HAIRS), face: { ...plain, [key]: v } }, mood, 1, any([-0.5, 0, 0.25]));
    for (let i = 0; i < 60; i++) {
      const s = f.withFace(any(looks), f.shuffle(random));
      const look = i % 4 === 0 ? any(looks) : { skin: s.skin, hair: s.hair, eye: s.eye ?? null, face: s.face };
      face(`random-${i}`, look, any(MOODS), random(), random() * 2 - 1);
    }
  }
  // 贴图用不全的功能：接头、线头、压扁的笔、套两层的遮罩……另画一张专门试
  cases.push({ kind: 'canvas', name: 'canvas' });
  for (const kind of ['word', 'net', 'strings', 'folds', 'lines', 'spot', 'beam']) cases.push({ kind, name: kind });
  cases.push({ kind: 'plate', name: 'plate', text: ['Player', '7'] });
  for (const i of [0, 1, 2, 3]) cases.push({ kind: 'board', name: `board-${i}`, index: i, accent: i ? '#ffb3cf' : '#9fe8c3' });
  cases.push({ kind: 'board', name: 'board-new', index: 0, accent: '#9fe8c3', then: '#ff7d6b' });
  cases.push({ kind: 'banner', name: 'banner', text: 'badie', fill: '#d4f33f' });
  RIVALS.forEach((r, i) => { if (!small || i < 2) cases.push({ kind: 'pennant', name: `pennant-${i}`, index: i, level: r.level, city: r.city }); });
  cases.push({ kind: 'screen', name: 'screen-names', show: ['Tokyo', 'You', 'Rival', null, 0, '#a8d8ff', 0] });
  cases.push({ kind: 'screen', name: 'screen-score', show: ['Tokyo', 'You', 'Rival', 11, 9, '#ff7d6b', 1] });
  cases.push({ kind: 'screen', name: 'screen-other', show: ['Paris', 'You', 'Rival', 3, 21, '#ffe36e', 2] });
  for (const pop of ['clean', 'good', 'floor', 'smash', 'shock', 'feather']) cases.push({ kind: 'burst', name: `burst-${pop}`, pop });
  for (const ring of ['easy', 'firm', 'hard', 'now', 'inner']) cases.push({ kind: 'ring', name: `ring-${ring}`, ring });
  for (const cross of [true, false]) cases.push({ kind: 'marker', name: cross ? 'marker-cross' : 'marker-plain', cross });
  // 小样要压在 1 MB 以内：差不多的只留一张
  const alike = ['beam', 'board-1', 'board-3', 'burst-good', 'burst-shock', 'ring-firm', 'ring-hard', 'ring-inner', 'marker-plain'];
  return small ? cases.filter((c) => !alike.includes(c.name)) : cases;
}, { spot, small });

/** 存成 PNG：每行记和上一行的差，压得小一点 */
function png(rgba, w, h) {
  const body = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0, at = 0; y < h; y++) {
    body[at++] = y ? 2 : 0;
    for (let x = 0; x < w * 4; x++) body[at++] = rgba[y * w * 4 + x] - (y ? rgba[(y - 1) * w * 4 + x] : 0);
  }
  const chunk = (kind, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length, 0);
    b.write(kind, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, data.length + 8)), data.length + 8);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(body, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mine = list.filter((_, i) => i % parts === part - 1);
for (const item of mine) {
  const got = await page.evaluate((c) => {
    const g = window.game;
    const from = window.sheets.length;
    const fresh = () => window.sheets.slice(from);
    let sheet;
    switch (c.kind) {
      case 'face': {
        // 没捏过脸的人没有 face 这一项
        const look = { skin: c.look.skin, hair: c.look.hair, ...(c.look.eye ? { eye: c.look.eye } : {}), ...(c.look.face ? { face: c.look.face } : {}) };
        const f = new g.Face(look, c.spot);
        f.draw(c.mood, c.open, c.gaze);
        sheet = f.map.image;
        break;
      }
      case 'canvas': {
        const e = document.createElement('canvas');
        e.width = e.height = 512;
        const c = e.getContext('2d');
        const zig = (x, y) => { c.beginPath(); c.moveTo(x, y); c.lineTo(x + 40, y + 50); c.lineTo(x + 60, y); c.lineTo(x + 110, y + 20); };
        ['miter', 'round', 'bevel'].forEach((join, i) => {
          c.lineJoin = join;
          c.lineCap = ['butt', 'round', 'square'][i];
          c.lineWidth = 13;
          c.strokeStyle = 'rgba(40,90,200,.6)';
          zig(20 + i * 160, 20);
          c.stroke();
          c.lineWidth = 5;
          c.strokeStyle = '#17140f';
          zig(20 + i * 160, 90);
          c.closePath();
          c.stroke();
        });
        // 横竖不一样大：笔也跟着压扁
        c.save();
        c.translate(120, 230);
        c.rotate(0.4);
        c.scale(2.2, 0.7);
        c.lineWidth = 9;
        c.strokeStyle = '#d22f35';
        c.beginPath();
        c.arc(0, 0, 34, 0.5, 5);
        c.stroke();
        c.fillStyle = 'rgba(212,243,63,.7)';
        c.beginPath();
        c.moveTo(-20, -10);
        c.bezierCurveTo(30, -60, -40, 60, 25, 12);
        c.fill();
        c.stroke();
        c.restore();
        // 套两层的遮罩，里面放斜着的渐变，再叠亮、垫底
        c.save();
        c.beginPath();
        c.arc(370, 250, 80, 0, 7);
        c.clip();
        c.rotate(0.2);
        c.beginPath();
        c.rect(340, 100, 130, 110);
        c.clip();
        const g = c.createLinearGradient(340, 100, 470, 210);
        g.addColorStop(0, 'rgba(255,0,0,1)');
        g.addColorStop(0.3, 'rgba(0,255,0,.2)');
        g.addColorStop(1, 'rgba(0,0,255,.9)');
        c.fillStyle = g;
        c.fillRect(300, 80, 200, 200);
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.5;
        c.fillStyle = '#808020';
        c.fillRect(380, 100, 40.5, 200);
        c.restore();
        c.globalCompositeOperation = 'destination-over';
        c.fillStyle = 'rgba(200,190,255,.5)';
        c.beginPath();
        c.roundRect(250.3, 170.6, 230, 170, [10, 40, 0, 200]);
        c.fill();
        c.globalCompositeOperation = 'source-over';
        // 自己穿过自己的形状，画到外面去的形状，擦掉一块
        c.fillStyle = 'rgba(23,20,15,.8)';
        c.beginPath();
        for (let i = 0; i < 5; i++) c.lineTo(100 + 90 * Math.sin(i * Math.PI * 0.8), 420 - 90 * Math.cos(i * Math.PI * 0.8));
        c.fill();
        const r = c.createRadialGradient(400, 440, 20, 400, 440, 90);
        r.addColorStop(0, '#ffe36e');
        r.addColorStop(1, 'rgba(255,125,107,.3)');
        c.fillStyle = r;
        c.beginPath();
        c.moveTo(-60, 380);
        c.quadraticCurveTo(300, 300, 600, 470);
        c.lineTo(500, 600);
        c.lineTo(-40, 700);
        c.closePath();
        c.fill();
        c.clearRect(300.5, 400.25, 60, 40.5);
        sheet = e;
        break;
      }
      case 'word': g.$floor(); sheet = fresh()[0]; break;
      case 'net': new g.Net(); sheet = fresh()[0]; break;
      case 'strings': g.makeRacket({ frame: '#fff', accent: '#fff', strings: '#fff', grip: '#fff' }); sheet = fresh()[0]; break;
      case 'folds': sheet = g.folds().image; break;
      case 'lines': sheet = g.lines().image; break;
      case 'spot': new g.Spot(); sheet = fresh()[0]; break;
      case 'beam': new g.Beam(); sheet = fresh()[0]; break;
      case 'plate': { const p = new g.$Plate(); p.draw(...c.text); sheet = p.map.image; break; }
      case 'board': {
        const b = g.$boards(c.accent);
        sheet = fresh()[c.index];
        if (c.then) { sheet.texts = []; b.wear(c.then); }
        break;
      }
      case 'banner': { const b = new g.$Banners(); b.show([[c.text, c.fill]]); sheet = fresh()[0]; break; }
      case 'pennant': new g.$Pennants(); sheet = fresh()[c.index]; break;
      case 'screen': { const s = new g.Screen(); s.show(...c.show); sheet = s.texture.image; break; }
      case 'burst': new g.Burst(); sheet = fresh()[['clean', 'good', 'floor', 'smash', 'shock', 'feather'].indexOf(c.pop)]; break;
      case 'ring': new g.Ring(); sheet = fresh()[['easy', 'firm', 'hard', 'now', 'inner'].indexOf(c.ring)]; break;
      case 'marker': new g.Marker(1, c.cross); sheet = fresh()[0]; break;
    }
    const url = sheet.times ? null : sheet.toDataURL('image/png');
    const result = { w: sheet.width, h: sheet.height, texts: sheet.texts ?? [], ...(url ? { png: url.slice(url.indexOf(',') + 1) } : { raw: window.shrink(sheet) }) };
    // 用完就还给浏览器，不然几百张大图堆在内存里
    for (const s of fresh()) if (!(c.kind === 'folds' || c.kind === 'lines')) s.width = s.height = 0;
    window.sheets.length = 0;
    return result;
  }, item);
  fs.writeFileSync(path.join(out, `${item.name}.png`), got.png ? Buffer.from(got.png, 'base64') : png(Buffer.from(got.raw, 'base64'), got.w, got.h));
  Object.assign(item, { w: got.w, h: got.h, texts: got.texts });
}
await browser.close();
const name = parts === 1 ? 'list.json' : `list-${part}.json`;
fs.writeFileSync(path.join(out, name), `[\n${mine.map((m) => JSON.stringify(m)).join(',\n')}\n]\n`);
console.log(`${mine.length} 张，${out}`);
