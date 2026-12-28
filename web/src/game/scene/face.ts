// 脸：画在透明小画布上，贴到头的正面。墨色圆头线条，和网站的插画一个手法。远看要读得出表情，所以眉眼都偏大

import * as THREE from 'three';
import type { Look } from '../rivals.ts';
import { INK } from './toon.ts';

export type Mood = 'calm' | 'focus' | 'effort' | 'happy' | 'tired';

/** 画布一边对应头上多少米 */
export const SPAN = 0.26;
const SIZE = 512;

export class Face {
  private canvas = document.createElement('canvas');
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
    this.map.anisotropy = 4;
    this.map.premultiplyAlpha = true;
  }

  /** gaze：左右看，−1…1；open：眼睛睁开多少 */
  draw(mood: Mood, open: number, gaze: number) {
    const o = Math.round(open * 6) / 6;
    const g = Math.round(gaze * 4) / 4;
    const key = `${mood}${o}${g}${this.look.skin}${this.look.hair}`;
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
      r.addColorStop(0, dark ? 'rgba(214,92,70,.20)' : 'rgba(255,120,104,.34)');
      r.addColorStop(1, dark ? 'rgba(214,92,70,0)' : 'rgba(255,120,104,0)');
      c.fillStyle = r;
      c.fillRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
    }
    const lid = o * (mood === 'happy' ? 0 : mood === 'effort' ? 0.55 : mood === 'focus' ? 0.86 : mood === 'tired' ? 0.6 : 1);
    const w = u(0.0165);
    const h = u(0.0135) * lid;
    for (const s of [-1, 1]) {
      const x = s * ex;
      c.strokeStyle = INK;
      if (lid < 0.2) {
        c.lineWidth = u(0.0055);
        c.beginPath();
        const up = mood === 'happy' ? -1 : 1;
        c.moveTo(x - w * 0.85, up * -u(0.001));
        c.quadraticCurveTo(x, up * u(0.0105), x + w * 0.85, up * -u(0.001));
        c.stroke();
        continue;
      }
      c.save();
      c.beginPath();
      c.moveTo(x - s * w * 0.95, u(0.003));
      c.bezierCurveTo(x - s * w * 0.6, -h * 1.15, x + s * w * 0.5, -h * 1.35, x + s * w * 1.05, -h * 0.25);
      c.bezierCurveTo(x + s * w * 0.7, h * 0.95, x - s * w * 0.4, h * 1.05, x - s * w * 0.95, u(0.003));
      c.fillStyle = '#fffdf6';
      c.fill();
      c.clip();
      c.fillStyle = INK;
      c.beginPath();
      c.ellipse(x + g * u(0.0052), -h * 0.06, u(0.0092), u(0.0118), 0, 0, 7);
      c.fill();
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(x + g * u(0.0052) - u(0.0032), -u(0.0046), u(0.0028), 0, 7);
      c.fill();
      c.restore();
      c.lineWidth = u(0.0052);
      c.beginPath();
      c.moveTo(x - s * w * 0.95, u(0.003));
      c.bezierCurveTo(x - s * w * 0.6, -h * 1.15, x + s * w * 0.5, -h * 1.35, x + s * w * 1.16, -h * 0.35);
      c.stroke();
    }
    // 眉毛：一笔粗，表情主要靠它
    const tilt = { calm: 0.001, focus: 0.0055, effort: 0.009, happy: -0.002, tired: -0.005 }[mood];
    const lift = { calm: 0, focus: -0.0035, effort: -0.0055, happy: 0.005, tired: 0.001 }[mood];
    c.fillStyle = shadeOf(this.look.hair);
    for (const s of [-1, 1]) {
      const y = -u(0.0235 + lift);
      c.beginPath();
      c.moveTo(s * ex * 0.42, y + u(tilt) + u(0.0036));
      c.quadraticCurveTo(s * ex * 0.95, y - u(0.0085), s * ex * 1.62, y - u(tilt * 0.4) + u(0.003));
      c.quadraticCurveTo(s * ex * 0.95, y - u(0.0005), s * ex * 0.44, y + u(tilt) + u(0.0105));
      c.closePath();
      c.fill();
    }
    // 嘴
    c.strokeStyle = INK;
    c.fillStyle = '#7a2630';
    c.lineWidth = u(0.0046);
    c.beginPath();
    if (mood === 'happy') {
      c.moveTo(-u(0.021), my - u(0.006));
      c.quadraticCurveTo(0, my - u(0.001), u(0.021), my - u(0.006));
      c.quadraticCurveTo(u(0.014), my + u(0.017), 0, my + u(0.0175));
      c.quadraticCurveTo(-u(0.014), my + u(0.017), -u(0.021), my - u(0.006));
      c.fill();
      c.save();
      c.clip();
      c.fillStyle = '#fff';
      c.fillRect(-u(0.03), my - u(0.008), u(0.06), u(0.0085));
      c.restore();
      c.stroke();
    } else if (mood === 'effort') {
      c.moveTo(-u(0.0145), my - u(0.003));
      c.quadraticCurveTo(0, my - u(0.009), u(0.0145), my - u(0.003));
      c.quadraticCurveTo(u(0.0155), my + u(0.0105), 0, my + u(0.011));
      c.quadraticCurveTo(-u(0.0155), my + u(0.0105), -u(0.0145), my - u(0.003));
      c.fill();
      c.save();
      c.clip();
      c.fillStyle = '#fff';
      c.fillRect(-u(0.03), my - u(0.012), u(0.06), u(0.0092));
      c.restore();
      c.stroke();
    } else if (mood === 'tired') {
      c.ellipse(0, my + u(0.001), u(0.0088), u(0.0062), 0, 0, 7);
      c.fill();
      c.stroke();
    } else {
      c.moveTo(-u(0.0135), my + (mood === 'focus' ? u(0.0012) : -u(0.001)));
      c.quadraticCurveTo(u(0.002), my + u(mood === 'focus' ? 0.0002 : 0.005), u(0.0145), my - u(mood === 'focus' ? 0.0004 : 0.003));
      c.stroke();
    }
    this.map.needsUpdate = true;
  }
}

/** 眉毛比头发深一档 */
function shadeOf(hair: string) {
  const c = new THREE.Color(hair);
  const l = { h: 0, s: 0, l: 0 };
  c.getHSL(l);
  return `#${c.setHSL(l.h, l.s * 0.8, Math.min(l.l * 0.62, 0.3)).getHexString()}`;
}
