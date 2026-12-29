// 脸：画在透明小画布上，贴到头的正面。墨色圆头线条，和网站的插画一个手法。远看要读得出表情，所以眉眼都偏大

import * as THREE from 'three';
import type { Drawn } from '../features.ts';
import type { Look } from '../rivals.ts';
import { INK } from './toon.ts';

export type Mood = 'calm' | 'focus' | 'effort' | 'happy' | 'tired';

/** 画布一边对应头上多少米 */
export const SPAN = 0.26;
const SIZE = 1024;
const PLAIN: Drawn = { eyes: 'plain', brows: 'plain', mouth: 'plain', extra: 'none' };

export class Face {
  protected canvas = document.createElement('canvas');
  map: THREE.CanvasTexture;
  private key = '';
  look: Look;
  private spot: { eye: number[]; mouth: number[] };

  constructor(look: Look, spot: { eye: number[]; mouth: number[] }) {
    this.look = look;
    this.spot = spot;
    this.canvas.width = this.canvas.height = SIZE;
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 8;
    this.map.premultiplyAlpha = true;
  }

  /** gaze：左右看，−1…1；open：眼睛睁开多少 */
  draw(mood: Mood, open: number, gaze: number) {
    const o = Math.round(open * 6) / 6;
    const g = Math.round(gaze * 4) / 4;
    const kind = this.look.face ?? PLAIN;
    const key = `${mood}${o}${g}${this.look.skin}${this.look.hair}${kind.eyes}${kind.brows}${kind.mouth}${kind.extra}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d')!;
    const u = (m: number) => (m / SPAN) * SIZE;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, SIZE, SIZE);
    c.translate(SIZE / 2, SIZE / 2);
    c.lineCap = c.lineJoin = 'round';
    const ex = u(this.spot.eye[0] * 1.02);
    const my = u(this.spot.eye[1] - this.spot.mouth[1]);
    const dark = this.look.skin < '#c0';
    for (const s of [-1, 1]) {
      const r = c.createRadialGradient(s * ex * 1.35, u(0.03), 0, s * ex * 1.35, u(0.03), u(0.026));
      const flush = kind.extra === 'blush' ? 2.2 : 0.42;
      r.addColorStop(0, dark ? `rgba(214,92,70,${0.2 * flush})` : `rgba(255,120,104,${0.34 * flush})`);
      r.addColorStop(1, dark ? 'rgba(214,92,70,0)' : 'rgba(255,120,104,0)');
      c.fillStyle = r;
      c.fillRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
    }
    const tall = this.eyes(c, u, kind, mood, o, g, ex);
    // 眉毛：一笔粗，表情主要靠它
    const tilt = { calm: 0.001, focus: 0.0055, effort: 0.009, happy: -0.002, tired: -0.005 }[mood];
    const lift = { calm: 0, focus: -0.0035, effort: -0.0055, happy: 0.005, tired: 0.001 }[mood];
    c.fillStyle = shadeOf(this.look.hair);
    const thick = kind.brows === 'thick' || kind.brows === 'mono' ? 1.75 : 1;
    if (kind.brows !== 'none') for (const s of [-1, 1]) {
      const y = -u(0.0205 + lift + tall);
      const t = u(kind.brows === 'worried' ? tilt - 0.0085 : tilt);
      const inn = s * ex * (kind.brows === 'mono' ? -0.02 : 0.40);
      // 眉头方、眉峰有角、眉尾收尖
      c.beginPath();
      c.moveTo(inn, y + t - u(0.0012) - u(0.004 * (thick - 1)));
      c.lineTo(s * ex * 1.22, y - u(0.0088 * thick) + t * 0.1);
      c.quadraticCurveTo(s * ex * 1.52, y - u(0.0062) - t * 0.3, s * ex * 1.80, y + u(0.0022) - t * 0.5);
      c.quadraticCurveTo(s * ex * 1.45, y - u(0.0012) - t * 0.2, s * ex * 1.18, y - u(0.0012));
      c.lineTo(inn + s * u(0.0010), y + t + u(0.0066));
      c.closePath();
      c.fill();
    }
    // 鼻子：底下一小块影子，侧面一笔
    const skinShade = shadow(this.look.skin, 0.74);
    if (kind === PLAIN || kind.extra === 'none' || true) {
      const ny = u(this.spot.eye[1] - 1.612);
      c.fillStyle = skinShade;
      c.beginPath();
      c.moveTo(-u(0.0095), ny - u(0.0008));
      c.quadraticCurveTo(-u(0.004), ny + u(0.0034), 0, ny + u(0.0022));
      c.quadraticCurveTo(u(0.004), ny + u(0.0034), u(0.0095), ny - u(0.0008));
      c.quadraticCurveTo(u(0.0055), ny + u(0.0072), 0, ny + u(0.0066));
      c.quadraticCurveTo(-u(0.0055), ny + u(0.0072), -u(0.0095), ny - u(0.0008));
      c.fill();
    }
    // 嘴
    // 捏出来的嘴画大一点，远看也认得出
    const size = kind.mouth === 'plain' ? 1 : 1.42;
    c.save();
    c.translate(0, my + (kind.extra === 'moustache' ? u(0.004) : 0));
    c.scale(size, size);
    this.mouth(c, u, kind, mood, 0);
    c.restore();
    this.extra(c, u, kind, mood, ex, my, tall);
    this.map.needsUpdate = true;
  }

  /** 眼睛。返回眉毛要多抬高多少米 */
  private eyes(c: CanvasRenderingContext2D, u: (m: number) => number, kind: Drawn, mood: Mood, open: number, gaze: number, ex: number) {
    const line = u(0.0052);
    c.strokeStyle = INK;
    // 笑眯了 / 闭上：一道弯
    const shut = (x: number, w: number, up: number) => {
      c.lineWidth = u(0.0058);
      c.beginPath();
      c.moveTo(x - w, up * u(0.004));
      c.quadraticCurveTo(x, -up * u(0.012), x + w, up * u(0.004));
      c.stroke();
    };
    if (kind.eyes === 'dots') {
      for (const s of [-1, 1]) {
        const x = s * ex * 0.96;
        if (mood === 'happy') shut(x, u(0.012), 1);
        else if (open < 0.2) shut(x, u(0.01), -0.2);
        else {
          c.fillStyle = INK;
          c.beginPath();
          c.ellipse(x + gaze * u(0.004), 0, u(mood === 'effort' ? 0.0062 : 0.0078), u(0.0105) * (mood === 'effort' ? 0.6 : mood === 'tired' ? 0.5 : open), 0, 0, 7);
          c.fill();
        }
      }
      return 0;
    }
    if (kind.eyes !== 'plain' && kind.eyes !== 'sleepy' && kind.eyes !== 'shiny') {
      // 鼓出来的大白眼：瞳孔越小越傻，一使劲就缩成一个点
      const big = kind.eyes === 'wide' ? 0.033 : 0.0295;
      for (const s of [-1, 1]) {
        const lop = kind.eyes === 'wonky' ? (s < 0 ? 1.18 : 0.74) : 1;
        const r = u(big) * lop * (mood === 'effort' ? 1.1 : 1);
        const x = s * Math.max(ex * 0.9, u(big) * 1.03);
        const y = -u(0.004) + (kind.eyes === 'wonky' ? s * u(0.0035) : 0);
        const lid = mood === 'tired' ? 0.5 : mood === 'focus' ? 0.2 : 0;
        if (open < 0.2) {
          c.fillStyle = this.look.skin;
          c.beginPath();
          c.arc(x, y, r, 0, 7);
          c.fill();
          c.lineWidth = line * 0.8;
          c.stroke();
          c.beginPath();
          c.moveTo(x - r, y);
          c.lineTo(x + r, y);
          c.lineWidth = line;
          c.stroke();
          continue;
        }
        c.save();
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fillStyle = '#fffdf6';
        c.fill();
        c.clip();
        c.fillStyle = 'rgba(120,108,150,.22)';
        c.fillRect(x - r, y - r, r * 2, r * 0.5);
        // 两只眼不完全看一个方向
        const off = kind.eyes === 'wonky' ? -s * 0.42 : kind.eyes === 'wide' ? -s * 0.16 : -s * 0.08;
        const pupil = u(kind.eyes === 'wide' ? 0.0062 : 0.0088) * (mood === 'effort' ? 0.55 : mood === 'happy' ? 1.35 : 1);
        c.fillStyle = INK;
        c.beginPath();
        c.arc(x + (gaze * 0.52 + off) * r, y + (mood === 'tired' ? 0.3 : 0.06) * r, pupil, 0, 7);
        c.fill();
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(x + (gaze * 0.52 + off) * r - pupil * 0.34, y - pupil * 0.36 + (mood === 'tired' ? 0.3 : 0.06) * r, pupil * 0.3, 0, 7);
        c.fill();
        if (lid || mood === 'happy') {
          c.fillStyle = this.look.skin;
          if (lid) c.fillRect(x - r, y - r, r * 2, r * 2 * lid);
          c.strokeStyle = INK;
          c.lineWidth = line;
          c.beginPath();
          if (lid) {
            c.moveTo(x - r, y - r + r * 2 * lid);
            c.lineTo(x + r, y - r + r * 2 * lid);
            c.stroke();
          } else {
            // 笑：下眼皮往上顶
            c.moveTo(x - r * 1.1, y + r * 1.1);
            c.quadraticCurveTo(x, y - r * 0.05, x + r * 1.1, y + r * 1.1);
            c.fill();
            c.stroke();
          }
        }
        c.restore();
        c.strokeStyle = INK;
        c.lineWidth = line;
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.stroke();
      }
      return big - 0.012;
    }
    const lid = open * (mood === 'happy' ? 0 : mood === 'effort' ? 0.52 : mood === 'focus' ? 0.80 : mood === 'tired' ? 0.6 : 1) * (kind.eyes === 'sleepy' ? 0.62 : 1);
    const more = kind.eyes === 'shiny' ? 1.25 : 1;
    const w = u(0.0182) * (kind.eyes === 'shiny' ? 1.08 : 1);
    const h = u(0.0128) * lid * more;
    const iris = new THREE.Color(this.look.eye ?? '#4a2d1c');
    const css = (k: number) => `#${iris.clone().multiplyScalar(k).getHexString()}`;
    for (const s of [-1, 1]) {
      const x = s * (ex + u(0.0012));
      c.strokeStyle = INK;
      if (lid < 0.2) {
        const up = mood === 'happy' ? -1 : 1;
        c.fillStyle = INK;
        c.beginPath();
        c.moveTo(x - w * 0.95, up * -u(0.001));
        c.quadraticCurveTo(x, up * u(0.0125), x + w * 0.95, up * -u(0.001));
        c.quadraticCurveTo(x, up * u(0.0055), x - w * 0.95, up * -u(0.001));
        c.fill();
        continue;
      }
      // 眼白的形状：内眼角低、外眼角略高，上眼皮的最高点偏外
      const inX = x - s * w * 0.98, inY = u(0.0036), outX = x + s * w * 1.02, outY = -u(0.0012);
      const lids = () => { c.moveTo(inX, inY); c.bezierCurveTo(x - s * w * 0.62, -h * 1.05, x + s * w * 0.42, -h * 1.42, outX, outY); };
      c.save();
      c.beginPath();
      lids();
      c.bezierCurveTo(x + s * w * 0.72, h * 0.72, x - s * w * 0.38, h * 0.98 + u(0.001), inX, inY);
      c.fillStyle = '#fbf8f1';
      c.fill();
      c.clip();
      const ix = x + gaze * u(0.0052) - s * u(0.0004), iy = -h * 0.10, rx = u(0.0096) * more, ry = u(0.0114) * more;
      const g = c.createLinearGradient(0, iy - ry, 0, iy + ry);
      g.addColorStop(0, css(0.28)); g.addColorStop(0.5, css(0.8)); g.addColorStop(1, css(1.9));
      c.fillStyle = g;
      c.beginPath(); c.ellipse(ix, iy, rx, ry, 0, 0, 7); c.fill();
      c.lineWidth = u(0.0014); c.strokeStyle = css(0.22); c.stroke();
      c.fillStyle = '#120c0a';
      c.beginPath(); c.ellipse(ix, iy, rx * 0.46, ry * 0.48, 0, 0, 7); c.fill();
      // 上眼皮落在眼球上的影子
      c.strokeStyle = 'rgba(58,44,84,.38)'; c.lineWidth = u(0.0072);
      c.beginPath(); lids(); c.stroke();
      c.fillStyle = '#fff';
      c.beginPath(); c.ellipse(ix - rx * 0.36, iy - ry * 0.34, u(0.0027) * more, u(0.0033) * more, 0.3, 0, 7); c.fill();
      c.beginPath(); c.arc(ix + rx * 0.42, iy + ry * 0.46, u(0.0013) * more, 0, 7); c.fill();
      if (kind.eyes === 'shiny') { c.beginPath(); c.arc(ix + rx * 0.3, iy + ry * 0.4, u(0.0022), 0, 7); c.fill(); }
      c.restore();
      // 上睫毛：里细外粗，尾巴挑出去一点
      c.fillStyle = INK;
      c.beginPath();
      lids();
      c.lineTo(outX + s * u(0.0052), outY - u(0.0030));
      c.bezierCurveTo(x + s * w * 0.60, -h * 1.42 - u(0.0052), x - s * w * 0.52, -h * 1.05 - u(0.0040), inX - s * u(0.0010), inY - u(0.0004));
      c.closePath();
      c.fill();
      // 双眼皮和下眼线：都是细的
      c.strokeStyle = shadow(this.look.skin, 0.62); c.lineWidth = u(0.0017);
      c.beginPath(); c.moveTo(x - s * w * 0.60, -h * 0.98 - u(0.0052)); c.quadraticCurveTo(x + s * w * 0.35, -h * 1.22 - u(0.0088), outX + s * u(0.002), outY - u(0.0072)); c.stroke();
      c.strokeStyle = INK; c.lineWidth = u(0.0015);
      c.beginPath(); c.moveTo(outX - s * u(0.0008), outY + u(0.0010)); c.quadraticCurveTo(x + s * w * 0.62, h * 0.66, x + s * w * 0.12, h * 0.80); c.stroke();
    }
    return kind.eyes === 'shiny' ? 0.004 : 0;
  }

  private mouth(c: CanvasRenderingContext2D, u: (m: number) => number, kind: Drawn, mood: Mood, y: number) {
    c.strokeStyle = INK;
    c.fillStyle = '#7a2630';
    c.lineWidth = u(kind.mouth === 'plain' ? 0.0046 : 0.0038);
    const wide = kind.mouth === 'grin' ? 1.35 : kind.mouth === 'pout' ? 0.6 : 1;
    const teeth = (top: number, high: number) => {
      c.save();
      c.clip();
      c.fillStyle = '#fff';
      c.fillRect(-u(0.04), top, u(0.08), high);
      c.restore();
    };
    /** 门牙：两颗大的，盖在下嘴唇上 */
    const buck = (top: number) => {
      c.fillStyle = '#fffdf6';
      c.lineWidth = u(0.0034);
      for (const s of [-1, 1]) {
        c.beginPath();
        c.roundRect(s < 0 ? -u(0.0088) : 0, top, u(0.0088), u(0.0125), u(0.002));
        c.fill();
        c.stroke();
      }
    };
    c.beginPath();
    if (mood === 'happy') {
      c.moveTo(-u(0.021) * wide, y - u(0.006));
      c.quadraticCurveTo(0, y - u(0.001), u(0.021) * wide, y - u(0.006));
      c.quadraticCurveTo(u(0.014) * wide, y + u(0.017), 0, y + u(0.0175));
      c.quadraticCurveTo(-u(0.014) * wide, y + u(0.017), -u(0.021) * wide, y - u(0.006));
      c.fill();
      if (kind.mouth !== 'teeth') teeth(y - u(0.008), u(0.0085));
      if (kind.mouth === 'tongue') {
        c.fillStyle = '#ff8f9c';
        c.beginPath();
        c.ellipse(u(0.004), y + u(0.014), u(0.0085), u(0.011), 0, 0, 7);
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(-u(0.021), y - u(0.006));
        c.quadraticCurveTo(0, y - u(0.001), u(0.021), y - u(0.006));
      }
      c.stroke();
      if (kind.mouth === 'teeth') buck(y - u(0.005));
      return;
    }
    if (mood === 'effort') {
      c.moveTo(-u(0.0145) * wide, y - u(0.003));
      c.quadraticCurveTo(0, y - u(0.009), u(0.0145) * wide, y - u(0.003));
      c.quadraticCurveTo(u(0.0155) * wide, y + u(0.0105), 0, y + u(0.011));
      c.quadraticCurveTo(-u(0.0155) * wide, y + u(0.0105), -u(0.0145) * wide, y - u(0.003));
      c.fill();
      teeth(y - u(0.012), u(0.0092));
      c.stroke();
      if (kind.mouth === 'teeth') buck(y - u(0.006));
      return;
    }
    if (mood === 'tired') {
      c.ellipse(0, y + u(0.001), u(0.0088), u(0.0062) * (kind.mouth === 'pout' ? 1.3 : 1), 0, 0, 7);
      c.fill();
      c.stroke();
      if (kind.mouth === 'tongue') {
        c.fillStyle = '#ff8f9c';
        c.beginPath();
        c.ellipse(u(0.003), y + u(0.0095), u(0.006), u(0.009), 0, 0, 7);
        c.fill();
        c.stroke();
      }
      return;
    }
    const firm = mood === 'focus';
    switch (kind.mouth) {
      case 'grin':
        c.moveTo(-u(0.023), y - u(0.004));
        c.quadraticCurveTo(0, y + u(0.004), u(0.023), y - u(0.004));
        c.quadraticCurveTo(u(0.012), y + u(firm ? 0.008 : 0.0125), 0, y + u(firm ? 0.0085 : 0.013));
        c.quadraticCurveTo(-u(0.012), y + u(firm ? 0.008 : 0.0125), -u(0.023), y - u(0.004));
        c.fillStyle = '#fffdf6';
        c.fill();
        c.stroke();
        c.lineWidth = u(0.002);
        c.beginPath();
        for (const x of [-0.011, 0, 0.011]) {
          c.moveTo(u(x), y - u(0.001));
          c.lineTo(u(x), y + u(0.0095));
        }
        c.stroke();
        break;
      case 'teeth':
        c.moveTo(-u(0.014), y - u(0.001));
        c.quadraticCurveTo(0, y + u(0.003), u(0.014), y - u(0.002));
        c.stroke();
        buck(y);
        break;
      case 'tongue':
        c.moveTo(-u(0.0145), y - u(0.002));
        c.quadraticCurveTo(0, y + u(0.007), u(0.0155), y - u(0.004));
        c.stroke();
        c.fillStyle = '#ff8f9c';
        c.beginPath();
        c.ellipse(u(0.0075), y + u(0.0065), u(0.0055), u(0.0085), -0.15, 0, 7);
        c.fill();
        c.stroke();
        break;
      case 'pout':
        c.ellipse(0, y - u(0.001), u(0.0065), u(0.0036), 0, 0, 7);
        c.fillStyle = '#e8837f';
        c.fill();
        c.stroke();
        c.beginPath();
        c.ellipse(0, y + u(0.0055), u(0.0055), u(0.0032), 0, 0, 7);
        c.fill();
        c.stroke();
        break;
      case 'cat':
        c.moveTo(-u(0.0135), y - u(0.001));
        c.quadraticCurveTo(-u(0.0068), y + u(0.0085), 0, y - u(0.002));
        c.quadraticCurveTo(u(0.0068), y + u(0.0085), u(0.0135), y - u(0.001));
        c.stroke();
        break;
      case 'wobble':
        c.moveTo(-u(0.018), y + u(0.002));
        c.bezierCurveTo(-u(0.013), y - u(0.007), -u(0.008), y - u(0.007), -u(0.004), y);
        c.bezierCurveTo(0, y + u(0.007), u(0.005), y + u(0.007), u(0.009), y);
        c.quadraticCurveTo(u(0.013), y - u(0.006), u(0.018), y - u(0.001));
        c.stroke();
        break;
      default:
        // 一笔有粗细的线：中间重、两头轻，一边嘴角微微上去；下面一点唇影
        c.fillStyle = INK;
        c.moveTo(-u(0.0165), y - u(firm ? -0.0008 : 0.0012));
        c.quadraticCurveTo(-u(0.004), y + u(firm ? -0.0008 : 0.0026), 0, y + u(firm ? 0.0002 : 0.0022));
        c.quadraticCurveTo(u(0.006), y + u(firm ? -0.0006 : 0.0022), u(0.0178), y - u(firm ? 0.0002 : 0.0036));
        c.quadraticCurveTo(u(0.006), y + u(firm ? 0.0036 : 0.0056), 0, y + u(firm ? 0.0040 : 0.0054));
        c.quadraticCurveTo(-u(0.006), y + u(firm ? 0.0034 : 0.0056), -u(0.0165), y - u(firm ? -0.0008 : 0.0012));
        c.fill();
        c.beginPath();
        c.lineWidth = u(0.0026);
        c.strokeStyle = shadow(this.look.skin, 0.80);
        c.moveTo(-u(0.0062), y + u(0.0108));
        c.quadraticCurveTo(0, y + u(0.0126), u(0.0062), y + u(0.0108));
        c.stroke();
    }
  }

  private extra(c: CanvasRenderingContext2D, u: (m: number) => number, kind: Drawn, mood: Mood, ex: number, my: number, tall: number) {
    c.strokeStyle = INK;
    const bulge = tall > 0.005;
    if (kind.extra === 'glasses' || kind.extra === 'shades') {
      const r = u(bulge ? 0.034 : 0.0265);
      const x = Math.max(ex, r * 1.12);
      c.lineWidth = u(0.0056);
      for (const s of [-1, 1]) {
        c.beginPath();
        if (kind.extra === 'shades') c.roundRect(s * x - r, -r * 0.72, r * 2, r * 1.5, [r * 0.3, r * 0.3, r * 0.75, r * 0.75]);
        else c.arc(s * x, 0, r, 0, 7);
        if (kind.extra === 'shades') {
          c.fillStyle = INK;
          c.fill();
          c.save();
          c.clip();
          c.strokeStyle = 'rgba(255,255,255,.55)';
          c.lineWidth = u(0.006);
          c.beginPath();
          c.moveTo(s * x - r * 0.5, r * 0.5);
          c.lineTo(s * x + r * 0.1, -r * 0.7);
          c.stroke();
          c.restore();
          c.strokeStyle = INK;
          c.lineWidth = u(0.0056);
        }
        c.stroke();
        c.beginPath();
        c.moveTo(s * (x + r), -r * 0.2);
        c.lineTo(s * u(0.09), -r * 0.35);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(-(x - r), -r * 0.1);
      c.quadraticCurveTo(0, -r * 0.38, x - r, -r * 0.1);
      c.stroke();
    } else if (kind.extra === 'moustache') {
      const y = my - u(0.0135);
      c.fillStyle = shadeOf(this.look.hair);
      c.beginPath();
      c.moveTo(0, y - u(0.002));
      for (const s of [1, -1]) {
        if (s < 0) c.moveTo(0, y - u(0.002));
        c.bezierCurveTo(s * u(0.008), y - u(0.009), s * u(0.022), y - u(0.004), s * u(0.03), y - u(0.007));
        c.bezierCurveTo(s * u(0.026), y + u(0.008), s * u(0.008), y + u(0.009), 0, y + u(0.004));
      }
      c.fill();
    } else if (kind.extra === 'beard') {
      c.save();
      c.fillStyle = shadeOf(this.look.hair);
      c.globalCompositeOperation = 'destination-over';
      c.beginPath();
      c.moveTo(-u(0.1), my - u(0.05));
      c.bezierCurveTo(-u(0.062), my - u(0.004), -u(0.034), my - u(0.021), 0, my - u(0.019));
      c.bezierCurveTo(u(0.034), my - u(0.021), u(0.062), my - u(0.004), u(0.1), my - u(0.05));
      c.lineTo(u(0.1), my + u(0.07));
      c.lineTo(-u(0.1), my + u(0.07));
      c.fill();
      c.restore();
    } else if (kind.extra === 'freckles') {
      c.fillStyle = shadeOf(this.look.skin, 0.62);
      for (const s of [-1, 1]) for (const [x, y] of [[0.022, 0.026], [0.031, 0.031], [0.04, 0.025], [0.027, 0.037], [0.037, 0.038]]) {
        c.beginPath();
        c.arc(s * u(x), u(y + tall * 0.5), u(0.0019), 0, 7);
        c.fill();
      }
    } else if (kind.extra === 'plaster') {
      c.save();
      c.translate(0, u(0.031));
      c.rotate(-0.22);
      c.fillStyle = '#f7d9b0';
      c.lineWidth = u(0.0032);
      c.beginPath();
      c.roundRect(-u(0.019), -u(0.0058), u(0.038), u(0.0116), u(0.0055));
      c.fill();
      c.stroke();
      c.fillStyle = '#e9bd86';
      c.fillRect(-u(0.0065), -u(0.0042), u(0.013), u(0.0084));
      c.restore();
    }
  }
}

/** 比原来的颜色深一档：眉毛、胡子、雀斑 */
function shadeOf(hair: string, most = 0.3) {
  const c = new THREE.Color(hair);
  const l = { h: 0, s: 0, l: 0 };
  c.getHSL(l);
  return `#${c.setHSL(l.h, l.s * 0.8, Math.min(l.l * 0.62, most)).getHexString()}`;
}

/** 皮肤的影子色：往暖里压 */
function shadow(skin: string, k: number) {
  const c = new THREE.Color(skin);
  return `#${c.multiply(new THREE.Color(k, k * 0.68, k * 0.60)).getHexString()}`;
}
