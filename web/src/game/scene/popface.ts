// 潮玩人物的脸：大眼睛、一整块粗睫毛、眼里一颗四角星。画在贴图上，投到头的正面；
// 睫毛盖在头发上面（pop.ts 的头发也读这张图里最深的那部分），远看眼神也不会被刘海吃掉。

import * as THREE from 'three';
import type { Look } from '../rivals.ts';
import { Face, type Mood } from './face.ts';
import { PLUM } from './pop.ts';

const SIZE = 1024;

export class PopFace extends Face {
  private span: number;
  private middle: number;
  private low: number;
  private last = '';

  constructor(look: Look, spot: { eye: number[]; mouth: number[]; span: number }) {
    super(look, spot);
    this.span = spot.span;
    this.middle = spot.eye[0];
    this.low = spot.eye[1] - spot.mouth[1];
  }

  override draw(mood: Mood, open: number, gaze: number) {
    const o = Math.round(open * 6) / 6;
    const g = Math.round(gaze * 4) / 4;
    const key = `${mood}${o}${g}${this.look.skin}${this.look.hair}${this.look.eye}`;
    if (key === this.last) return;
    this.last = key;
    const c = this.canvas.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, SIZE, SIZE);
    // 下面全用毫米，y 往下
    const k = SIZE / this.span / 1000;
    c.setTransform(k, 0, 0, k, SIZE / 2, SIZE / 2);
    c.lineCap = c.lineJoin = 'round';
    for (const s of [-1, 1]) {
      const r = c.createRadialGradient(s * 112, 48, 0, s * 112, 48, 34);
      r.addColorStop(0, 'rgba(255,96,110,.30)');
      r.addColorStop(1, 'rgba(255,96,110,0)');
      c.fillStyle = r;
      c.fillRect(-200, -60, 400, 200);
      c.save();
      c.translate(s * this.middle * 1000, 0);
      c.scale(s * 1.07, 1.07);
      this.eye(c, mood, o, g * s);
      c.restore();
      this.brow(c, s, mood);
    }
    c.fillStyle = 'rgba(200,62,74,.9)';
    c.beginPath();
    c.ellipse(0, 24, 2.4, 3.6, 0, 0, 7);
    c.fill();
    c.save();
    c.translate(0, this.low * 1000);
    this.lips(c, mood);
    c.restore();
    this.map.needsUpdate = true;
  }

  /** 一只眼：外眼角在 +x。原点是眼睛正中 */
  private eye(c: CanvasRenderingContext2D, mood: Mood, open: number, gaze: number) {
    const lash = (d: number, bend = 1) => {
      // 上睫毛：里细外粗，尾巴往上挑。d 整块往下落多少
      c.fillStyle = PLUM;
      c.beginPath();
      c.moveTo(-56, -3 + d * 0.5);
      c.bezierCurveTo(-40, -25 * bend + d, -16, -42 * bend + d, 16, -46 * bend + d);
      c.bezierCurveTo(44, -49 * bend + d, 64, -43 * bend + d * 0.8, 104, -52 * bend + d * 0.7);
      c.bezierCurveTo(98, -34 * bend + d * 0.8, 84, -21 * bend + d * 0.8, 68, -15 * bend + d * 0.8);
      c.bezierCurveTo(48, -21 * bend + d, 12, -22 * bend + d, -14, -17 * bend + d);
      c.bezierCurveTo(-32, -13 * bend + d, -44, -8 + d * 0.6, -56, -3 + d * 0.5);
      c.fill();
    };
    if (mood === 'happy' || open < 0.2) {
      // 笑：弯上去；眨眼：弯下来
      const up = mood === 'happy' ? 1 : -0.7;
      c.strokeStyle = PLUM;
      c.lineWidth = 11;
      c.beginPath();
      c.moveTo(-44, 8);
      c.quadraticCurveTo(6, 8 - 46 * up, 54, 6);
      c.stroke();
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(50, 4);
      c.quadraticCurveTo(66, 2, 82, -10);
      c.stroke();
      return;
    }
    const lid = { calm: 0, focus: 3, effort: -13, happy: 0, tired: 11 }[mood] + (1 - open) * 34;
    const iris = new THREE.Color(this.look.eye ?? '#eb3f6c');
    const css = (m: number) => `#${iris.clone().multiplyScalar(m).getHexString()}`;
    // 眼白：上边让睫毛盖住，下边一道平平的弧
    c.save();
    c.beginPath();
    c.moveTo(-47, -8 + lid * 0.5);
    c.bezierCurveTo(-30, -32 + lid, 30, -40 + lid, 70, -20 + lid * 0.8);
    c.bezierCurveTo(70, 8, 63, 31, 44, 38);
    c.bezierCurveTo(14, 39, -22, 35, -43, 25);
    c.closePath();
    c.fillStyle = '#fff1ea';
    c.fill();
    c.clip();
    const small = mood === 'effort' ? 0.86 : 1;
    const x = -2 + gaze * 13;
    const y = 4;
    c.fillStyle = css(0.42);
    c.beginPath();
    c.ellipse(x, y, 42 * small, 45 * small, 0, 0, 7);
    c.fill();
    c.fillStyle = css(1);
    c.beginPath();
    c.ellipse(x, y + 9, 37 * small, 34 * small, 0, 0, 7);
    c.fill();
    c.fillStyle = css(0.5);
    c.beginPath();
    c.ellipse(x, y - 13, 38 * small, 24 * small, 0, 0, 7);
    c.fill();
    c.fillStyle = 'rgba(255,214,206,.55)';
    c.beginPath();
    c.ellipse(x, y + 31 * small, 20, 7, 0, 0, 7);
    c.fill();
    c.fillStyle = 'rgba(70,20,80,.32)';
    c.fillRect(-60, -60 + lid, 140, 44);
    c.restore();
    // 四角星
    c.fillStyle = '#fff3c4';
    c.beginPath();
    const r = 20;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 - Math.PI / 2;
      const b = a + Math.PI / 4;
      const px = x - 1 + Math.cos(a) * r * (i % 2 ? 0.86 : 1.12);
      const py = y - 6 + Math.max(0, lid * 0.5) + Math.sin(a) * r * 1.12;
      if (!i) c.moveTo(px, py);
      const a2 = a + Math.PI / 2;
      c.lineTo(px, py);
      c.quadraticCurveTo(x - 1 + Math.cos(b) * r * 0.16, y - 6 + Math.max(0, lid * 0.5) + Math.sin(b) * r * 0.16, x - 1 + Math.cos(a2) * r * (i % 2 ? 1.12 : 0.86), y - 6 + Math.max(0, lid * 0.5) + Math.sin(a2) * r * 1.12);
    }
    c.fill();
    // 外眼角往下带一笔，下眼线收住
    c.fillStyle = PLUM;
    c.beginPath();
    c.moveTo(62, -24 + lid * 0.8);
    c.lineTo(76, -26 + lid * 0.8);
    c.bezierCurveTo(76, 6, 66, 32, 42, 41);
    c.bezierCurveTo(58, 26, 63, 4, 62, -24 + lid * 0.8);
    c.fill();
    c.strokeStyle = 'rgba(150,42,72,.75)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-42, 27);
    c.bezierCurveTo(-22, 35, 14, 40, 44, 39);
    c.stroke();
    lash(lid);
  }

  private brow(c: CanvasRenderingContext2D, s: number, mood: Mood) {
    const tilt = { calm: 0, focus: 9, effort: 15, happy: -6, tired: -10 }[mood];
    const y = { calm: -84, focus: -76, effort: -74, happy: -92, tired: -84 }[mood];
    c.strokeStyle = `#${new THREE.Color(this.look.hair).multiplyScalar(0.34).getHexString()}`;
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(s * 40, y + tilt);
    c.quadraticCurveTo(s * 86, y - 9, s * 122, y + 4 - tilt * 0.3);
    c.stroke();
  }

  private lips(c: CanvasRenderingContext2D, mood: Mood) {
    c.strokeStyle = '#b8304e';
    c.lineWidth = 5;
    c.beginPath();
    if (mood === 'happy' || mood === 'effort') {
      const wide = mood === 'happy' ? 30 : 25;
      const top = mood === 'happy' ? -8 : -12;
      const deep = mood === 'happy' ? 34 : 30;
      c.moveTo(-wide, top);
      c.quadraticCurveTo(0, top + (mood === 'happy' ? 9 : -7), wide, top);
      c.bezierCurveTo(wide * 0.95, top + deep * 0.9, wide * 0.4, top + deep, 0, top + deep);
      c.bezierCurveTo(-wide * 0.4, top + deep, -wide * 0.95, top + deep * 0.9, -wide, top);
      c.fillStyle = '#7a1838';
      c.fill();
      c.save();
      c.clip();
      c.fillStyle = '#ff6f86';
      c.beginPath();
      c.ellipse(0, top + deep + 2, wide * 0.62, 13, 0, 0, 7);
      c.fill();
      c.fillStyle = '#fff6ee';
      c.beginPath();
      // 一颗小虎牙
      c.moveTo(-wide * 0.62, top - 4);
      c.lineTo(-wide * 0.42, top + 13);
      c.lineTo(-wide * 0.18, top - 4);
      c.fill();
      c.restore();
      c.strokeStyle = PLUM;
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(-wide, top);
      c.quadraticCurveTo(0, top + (mood === 'happy' ? 9 : -7), wide, top);
      c.bezierCurveTo(wide * 0.95, top + deep * 0.9, wide * 0.4, top + deep, 0, top + deep);
      c.bezierCurveTo(-wide * 0.4, top + deep, -wide * 0.95, top + deep * 0.9, -wide, top);
      c.stroke();
      return;
    }
    if (mood === 'tired') {
      c.fillStyle = '#7a1838';
      c.ellipse(0, 2, 10, 8, 0, 0, 7);
      c.fill();
      c.stroke();
      return;
    }
    const w = mood === 'focus' ? 13 : 15;
    c.moveTo(-w, 7);
    c.quadraticCurveTo(-3, -9, 0, -8);
    c.quadraticCurveTo(3, -9, w, 7);
    c.stroke();
  }
}
