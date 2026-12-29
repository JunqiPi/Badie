// 潮玩人物的脸：大眼睛、一整块粗睫毛、眼里一颗四角星。画在贴图上，投到头的正面；
// 睫毛盖在头发上面（pop.ts 的头发也读这张图里最深的那部分），远看眼神也不会被刘海吃掉。

import * as THREE from 'three';
import type { Drawn } from '../features.ts';
import type { Look } from '../rivals.ts';
import { Face, type Mood } from './face.ts';
import { PLUM } from './pop.ts';

const SIZE = 1024;
const PLAIN: Drawn = { eyes: 'plain', brows: 'plain', mouth: 'plain', extra: 'none' };

const EYE = '#eb3f6c';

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
    const kind = this.look.face ?? PLAIN;
    const long = this.look.lash ?? false;
    const key = `${mood}${o}${g}${this.look.skin}${this.look.hair}${this.look.eye}${long}${Object.values(kind).join()}`;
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
      r.addColorStop(0, `rgba(255,96,110,${kind.extra === 'blush' ? 0.72 : long ? 0.3 : 0.14})`);
      r.addColorStop(1, 'rgba(255,96,110,0)');
      c.fillStyle = r;
      c.fillRect(-200, -60, 400, 200);
      c.save();
      c.translate(s * this.middle * 1000, 0);
      c.scale(s * 1.07, 1.07);
      // 外眼角往上提一点，眼神才利落
      if (kind.eyes !== 'dots' && kind.brows !== 'worried' && kind.brows !== 'plain') c.rotate(-0.11);
      if (kind.eyes === 'dots') this.dot(c, mood, o);
      else this.eye(c, mood, kind.eyes === 'sleepy' ? o * 0.72 : o, kind.eyes === 'wonky' ? (s > 0 ? 0.8 : -0.5) : g * s, kind.eyes, long);
      c.restore();
      if (kind.brows !== 'none') this.brow(c, s, mood, kind.brows, long);
    }
    if (kind.brows === 'mono') this.stroke(c, this.hairline, 13, [-44, -84], [0, -76], [44, -84]);
    c.fillStyle = 'rgba(200,62,74,.9)';
    c.beginPath();
    c.ellipse(0, 24, 2.4, 3.6, 0, 0, 7);
    c.fill();
    c.save();
    c.translate(0, this.low * 1000);
    this.lips(c, mood, kind.mouth, long);
    c.restore();
    this.bits(c, kind.extra);
    this.map.needsUpdate = true;
  }

  /** 一只眼：外眼角在 +x。原点是眼睛正中 */
  private eye(c: CanvasRenderingContext2D, mood: Mood, open: number, gaze: number, kind: Drawn['eyes'], long: boolean) {
    const lash = (d: number, bend = 1) => {
      // 上睫毛：里细外粗，尾巴往上挑。d 整块往下落多少
      c.fillStyle = PLUM;
      c.beginPath();
      if (!long) {
        // 利落的一道粗眼皮：平着过去，外角收成一个尖
        c.moveTo(-54, -10 + d * 0.6);
        c.bezierCurveTo(-30, -31 * bend + d, 6, -44 * bend + d, 40, -45 * bend + d);
        c.lineTo(92, -45 * bend + d * 0.8);
        c.bezierCurveTo(86, -30 * bend + d * 0.8, 80, -14 + d * 0.6, 72, 0 + d * 0.4);
        c.bezierCurveTo(71, -14 * bend + d * 0.8, 66, -23 * bend + d * 0.9, 56, -25 * bend + d);
        c.bezierCurveTo(24, -29 * bend + d, -14, -23 * bend + d, -54, -10 + d * 0.6);
        c.fill();
        return;
      }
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
      if (!long) return;
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(50, 4);
      c.quadraticCurveTo(66, 2, 82, -10);
      c.stroke();
      return;
    }
    const lid = { calm: 0, focus: 3, effort: -13, happy: 0, tired: 11 }[mood] + (1 - open) * 34 - (kind === 'wide' ? 9 : 0);
    const iris = new THREE.Color(this.look.eye ?? EYE);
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
    const small = (mood === 'effort' ? 0.86 : 1) * (kind === 'wide' ? 0.74 : kind === 'googly' ? 0.62 : 1);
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
    if (kind === 'shiny') {
      c.beginPath();
      c.ellipse(x + 17, y + 15, 7, 9, 0, 0, 7);
      c.ellipse(x - 19, y + 11, 4.5, 6, 0, 0, 7);
      c.fill();
    }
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

  /** 豆豆眼 */
  private dot(c: CanvasRenderingContext2D, mood: Mood, open: number) {
    c.fillStyle = PLUM;
    if (mood === 'happy' || open < 0.2) return this.stroke(c, PLUM, 11, [-26, 6], [4, mood === 'happy' ? -26 : 20], [34, 6]);
    c.beginPath();
    c.ellipse(4, 0, 17, 25 * Math.max(0.4, open) * (mood === 'effort' ? 1.15 : 1), 0, 0, 7);
    c.fill();
    c.fillStyle = '#fff3c4';
    c.beginPath();
    c.ellipse(9, -9, 5, 6.5, 0, 0, 7);
    c.fill();
  }

  /** 眉毛、胡子的颜色：头发往深紫里压 */
  private get hairline() {
    return `#${new THREE.Color(this.look.hair).lerp(new THREE.Color(PLUM), 0.97).getHexString()}`;
  }
  private stroke(c: CanvasRenderingContext2D, color: string, width: number, a: [number, number], b: [number, number], d: [number, number]) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(...a);
    c.quadraticCurveTo(...b, ...d);
    c.stroke();
  }

  private bits(c: CanvasRenderingContext2D, kind: Drawn['extra']) {
    const ex = this.middle * 1000;
    if (kind === 'freckles') {
      c.fillStyle = 'rgba(190,84,60,.75)';
      for (const s of [-1, 1]) for (const [x, y] of [[70, 58], [88, 50], [104, 60], [84, 70]]) { c.beginPath(); c.arc(s * x, y, 3.6, 0, 7); c.fill(); }
    } else if (kind === 'plaster') {
      c.save();
      c.translate(104, 62);
      c.rotate(-0.5);
      c.fillStyle = '#fde134';
      c.strokeStyle = PLUM;
      c.lineWidth = 4;
      c.beginPath();
      c.roundRect(-32, -12, 64, 24, 10);
      c.fill();
      c.stroke();
      c.fillStyle = 'rgba(42,18,56,.3)';
      c.fillRect(-10, -10, 20, 20);
      c.restore();
    } else if (kind === 'glasses' || kind === 'shades') {
      c.strokeStyle = PLUM;
      c.lineWidth = 9;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.roundRect(s * (ex + 6) - 66, -56, 132, 108, 40);
        if (kind === 'shades') {
          const g = c.createLinearGradient(0, -56, 0, 52);
          g.addColorStop(0, '#2a1238');
          g.addColorStop(1, '#b0409c');
          c.fillStyle = g;
          c.fill();
          c.save();
          c.clip();
          c.fillStyle = 'rgba(255,241,226,.5)';
          c.beginPath();
          c.moveTo(s * ex - 40, -60); c.lineTo(s * ex - 14, -60); c.lineTo(s * ex - 54, 56); c.lineTo(s * ex - 80, 56);
          c.fill();
          c.restore();
          c.beginPath();
          c.roundRect(s * (ex + 6) - 66, -56, 132, 108, 40);
        }
        c.stroke();
      }
      this.stroke(c, PLUM, 9, [-26, -8], [0, -20], [26, -8]);
    } else if (kind === 'moustache' || kind === 'beard') {
      c.fillStyle = this.hairline;
      const y = this.low * 1000;
      if (kind === 'beard') {
        c.beginPath();
        c.moveTo(-108, y - 34);
        c.bezierCurveTo(-100, y + 40, -46, y + 72, 0, y + 72);
        c.bezierCurveTo(46, y + 72, 100, y + 40, 108, y - 34);
        c.bezierCurveTo(84, y + 6, 44, y - 26, 0, y - 24);
        c.bezierCurveTo(-44, y - 26, -84, y + 6, -108, y - 34);
        c.fill();
        c.fillStyle = `#${new THREE.Color(this.look.skin).getHexString()}`;
        c.beginPath();
        c.ellipse(0, y + 3, 30, 15, 0, 0, 7);
        c.fill();
        c.save();
        c.translate(0, y);
        this.lips(c, 'calm', 'plain', false);
        c.restore();
      } else {
        c.beginPath();
        c.moveTo(0, y - 24);
        c.bezierCurveTo(22, y - 34, 40, y - 12, 62, y - 24);
        c.bezierCurveTo(54, y - 2, 20, y - 2, 0, y - 12);
        c.bezierCurveTo(-20, y - 2, -54, y - 2, -62, y - 24);
        c.bezierCurveTo(-40, y - 12, -22, y - 34, 0, y - 24);
        c.fill();
      }
    }
  }

  private brow(c: CanvasRenderingContext2D, s: number, mood: Mood, kind: Drawn['brows'], long: boolean) {
    const tilt = { calm: 0, focus: 9, effort: 15, happy: -6, tired: -10 }[mood];
    const y = { calm: -84, focus: -76, effort: -74, happy: -92, tired: -84 }[mood];
    if (long && kind === 'plain') return this.stroke(c, this.hairline, 9, [s * 40, y + tilt], [s * 86, y - 9], [s * 122, y + 4 - tilt * 0.3]);
    // 里粗外尖的一笔，里头压得低
    const fat = kind === 'thick' ? 18 : 10.5;
    const [i, o] = kind === 'worried' ? [-16, 14] : kind === 'thick' ? [16, -10] : [6, 0];
    c.fillStyle = this.hairline;
    c.beginPath();
    c.moveTo(s * 34, y + tilt + i - fat);
    c.quadraticCurveTo(s * 84, y - 12 - fat * 0.7, s * 136, y + 10 + o - tilt * 0.3);
    c.quadraticCurveTo(s * 84, y - 6 + fat, s * 36, y + tilt + i + fat);
    c.closePath();
    c.fill();
  }

  private lips(c: CanvasRenderingContext2D, mood: Mood, kind: Drawn['mouth'], long: boolean) {
    c.strokeStyle = long ? '#b8304e' : '#7a2440';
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
    if (kind === 'teeth') {
      // 一口白牙：两头方方的，中间一道缝
      const mouth = () => { c.beginPath(); c.moveTo(-46, -16); c.quadraticCurveTo(0, -8, 46, -16); c.bezierCurveTo(46, 14, 26, 21, 0, 21); c.bezierCurveTo(-26, 21, -46, 14, -46, -16); };
      mouth();
      c.fillStyle = '#fff6ee';
      c.fill();
      this.stroke(c, 'rgba(150,90,130,.5)', 3, [-42, 3], [0, 9], [42, 3]);
      c.strokeStyle = PLUM;
      c.lineWidth = 5.5;
      mouth();
      c.stroke();
      return;
    }
    if (kind === 'grin' || kind === 'tongue') {
      // 咧嘴：一牙弯月，露牙或吐舌头
      c.beginPath();
      c.moveTo(-32, -8);
      c.quadraticCurveTo(0, 2, 32, -8);
      c.bezierCurveTo(26, 20, -26, 20, -32, -8);
      c.fillStyle = '#7a1838';
      c.fill();
      if (kind === 'tongue') {
        c.fillStyle = '#ff6f86';
        c.beginPath();
        c.ellipse(9, 14, 11, 15, 0.15, 0, 7);
        c.fill();
      }
      c.strokeStyle = PLUM;
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(-32, -8);
      c.quadraticCurveTo(0, 2, 32, -8);
      c.bezierCurveTo(26, 20, -26, 20, -32, -8);
      c.stroke();
      return;
    }
    if (kind === 'smile') { this.stroke(c, c.strokeStyle as string, 5, [-19, -4], [0, 10], [19, -4]); return; }
    if (kind === 'cat') { this.stroke(c, c.strokeStyle as string, 5, [-24, -3], [-13, 13], [0, -2]); this.stroke(c, c.strokeStyle as string, 5, [0, -2], [13, 13], [24, -3]); return; }
    if (kind === 'wobble') { c.moveTo(-24, 0); c.bezierCurveTo(-14, -10, -10, 9, 0, 0); c.bezierCurveTo(10, -9, 14, 10, 24, 0); c.stroke(); return; }
    // 不长睫毛的那种脸默认是一边嘴角挑起来的笑
    if (!long && kind === 'plain') { c.moveTo(-26, mood === 'focus' ? 0 : -6); c.bezierCurveTo(-16, 8, 10, 8, 30, mood === 'focus' ? 0 : -2); c.stroke(); return; }
    const w = mood === 'focus' ? 13 : 15;
    c.moveTo(-w, 7);
    c.quadraticCurveTo(-3, -9, 0, -8);
    c.quadraticCurveTo(3, -9, w, 7);
    c.stroke();
  }
}
