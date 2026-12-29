// 冠军的奖杯：一人多高，决赛打完从地里冒出来。三站三个颜色

import * as THREE from 'three';
import type { CupId } from '../cup.ts';
import { POP } from '../style.ts';
import { plum } from './pop.ts';
import { INK, inked, lined, toon } from './toon.ts';

const METAL: Record<CupId, [body: string, shade: string, trim: string]> = {
  city: ['#f0a06a', '#b0708a', '#ffd9b8'],
  national: ['#e9ecf6', '#8f93bd', '#ffffff'],
  masters: ['#ffd23f', '#c98a52', '#fff3b0'],
};
/** 杯身的轮廓：[半径, 高] */
const BOWL: [number, number][] = [[0, 0.62], [0.05, 0.62], [0.06, 0.74], [0.09, 0.79], [0.06, 0.84], [0.075, 0.92], [0.2, 1.02], [0.33, 1.18], [0.4, 1.4], [0.42, 1.66], [0.45, 1.72], [0.45, 1.78], [0.4, 1.78], [0.37, 1.6], [0, 1.5]];
const FOOT: [number, number][] = [[0, 0], [0.42, 0], [0.42, 0.16], [0.36, 0.2], [0.34, 0.46], [0.3, 0.5], [0.24, 0.54], [0.12, 0.62], [0, 0.62]];

/** 五角星，厚一点，贴在杯身前面 */
function star() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const [a, r] = [Math.PI / 2 + (i * Math.PI) / 5, i % 2 ? 0.062 : 0.14];
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false });
}

export class Prize {
  group = new THREE.Group();
  private tint: { mat: THREE.ShaderMaterial; at: 0 | 2 }[] = [];
  private t = 0;
  private way = 1;

  constructor() {
    this.group.visible = false;
    const lathe = (p: [number, number][]) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 36);
    const add = (g: THREE.BufferGeometry, at: 0 | 2 | null, width: number, place?: (m: THREE.Mesh) => void) => {
      if (POP) lined(g);
      const mat = toon(at === null ? '#2b2733' : '#ffd23f', { gloss: at === null ? 0.3 : 0.85 });
      if (at !== null) this.tint.push({ mat, at });
      for (const m of [new THREE.Mesh(g, mat), new THREE.Mesh(g, POP ? plum(width * 2.1) : inked(width))]) {
        place?.(m);
        m.castShadow = m.material === mat;
        this.group.add(m);
      }
    };
    add(lathe(BOWL), 0, 3);
    add(lathe(FOOT), null, 3);
    // 两只耳朵
    for (const s of [1, -1]) add(new THREE.TorusGeometry(0.24, 0.036, 10, 26, Math.PI * 1.12), 0, 2.4, (m) => {
      m.position.set(s * 0.4, 1.4, 0);
      m.rotation.z = s > 0 ? -Math.PI * 0.56 : Math.PI * 0.44;
      m.scale.set(1, 0.9, 1);
    });
    add(new THREE.TorusGeometry(0.435, 0.03, 8, 40).rotateX(Math.PI / 2), 2, 2, (m) => m.position.set(0, 1.76, 0));
    add(star(), 2, 1.8, (m) => {
      m.position.set(0, 1.42, 0.385);
      m.rotation.x = -0.14;
    });
    // 底座上的一圈柠檬绿
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.352, 0.36, 0.1, 36, 1, true), toon('#d4f33f', { shade: INK }));
    band.position.y = 0.3;
    this.group.add(band);
  }

  /** 从 z 那里冒出来，正面朝着 way 那边的镜头 */
  show(id: CupId, x: number, z: number, way: 1 | -1) {
    const [body, shade, trim] = METAL[id];
    for (const { mat, at } of this.tint) {
      mat.uniforms.color.value.set(at ? trim : body);
      mat.uniforms.shade.value.set(shade);
    }
    this.t = 0;
    this.way = way;
    this.group.position.set(x, -2, z);
    this.group.visible = true;
  }
  hide() {
    this.group.visible = false;
  }

  /** beat：音乐到第几拍，每拍跟着弹一下 */
  update(dt: number, beat: number, calm: boolean) {
    if (!this.group.visible) return;
    this.t += dt;
    // 冒过头一点再落回来
    const u = calm ? 1 : Math.min(1, Math.max(0, this.t - 0.35) / 0.7);
    const up = u >= 1 ? 1 : 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
    const hop = calm ? 0 : Math.exp(-(beat - Math.floor(beat)) * 6) * 0.035;
    this.group.position.y = -2 * (1 - up);
    this.group.scale.set(1 - hop * 0.5, 1 + hop, 1 - hop * 0.5);
    this.group.rotation.y = (this.way === 1 ? 0 : Math.PI) + (calm ? 0 : Math.sin(this.t * 0.9) * 0.42);
  }
}
