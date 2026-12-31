// 慢镜回放：一直录着最近几秒两个人的骨头和球，赛点打完从低机位再放一遍。放的就是刚才那一球，不是重演

import * as THREE from 'three';
import type { Vec } from '../physics.ts';
import { type Athlete, MOVING } from './athlete.ts';

const N = MOVING.length;
/** 每个人一帧：旋转 4 × 骨头数、位置 3 × 骨头数、拍子朝向 4 */
const SIZE = N * 7 + 4;
const KEEP = 4.5;

interface Frame {
  t: number;
  body: [Float32Array, Float32Array];
  ball: THREE.Vector3;
}

const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion();
const v0 = new THREE.Vector3();
const v1 = new THREE.Vector3();

export class Reel {
  private frames: Frame[] = [];
  /** 最后一拍：什么时候、在哪、谁打的 */
  shot: { t: number; p: THREE.Vector3; side: 1 | -1 } | null = null;
  private at = 0;
  private end = 0;
  playing = false;
  ball = new THREE.Vector3();
  heading = new THREE.Vector3(0, -1, 0);
  private hit = false;

  clear() {
    this.frames = [];
    this.shot = null;
    this.playing = false;
  }

  struck(t: number, p: Vec, side: 1 | -1) {
    this.shot = { t, p: new THREE.Vector3(p.x, p.y, p.z), side };
  }

  record(t: number, people: [Athlete, Athlete], ball: Vec) {
    // 等发球的时候不录：中间断了一截就从头录。不然一发定胜负时，人会从上一分站的地方滑到发球位
    if (this.frames.length && t - this.frames[this.frames.length - 1].t > 0.4) this.frames.length = 0;
    const old = this.frames.length && t - this.frames[0].t > KEEP ? this.frames.shift()! : null;
    const frame: Frame = old ?? { t: 0, body: [new Float32Array(SIZE), new Float32Array(SIZE)], ball: new THREE.Vector3() };
    frame.t = t;
    frame.ball.set(ball.x, ball.y, ball.z);
    people.forEach((a, k) => {
      const d = frame.body[k];
      for (let i = 0; i < N; i++) {
        a.rot[i].toArray(d, i * 4);
        a.pos[i].toArray(d, N * 4 + i * 3);
      }
      a.racket.quaternion.toArray(d, N * 7);
    });
    this.frames.push(frame);
  }

  /** 从最后一拍之前一点开始放，放到球落地。录得不够就不放 */
  start(until: number): boolean {
    const s = this.shot;
    if (!s || !this.frames.length || this.frames[0].t > s.t - 0.35) return false;
    this.at = Math.max(this.frames[0].t, s.t - 0.75);
    this.end = Math.min(this.frames[this.frames.length - 1].t, until + 0.25);
    this.playing = true;
    this.hit = false;
    return true;
  }

  stop() {
    this.playing = false;
  }

  /** 打最后一拍的人现在在哪 */
  private runner = new THREE.Vector3();

  /** 往前放。返回这一步是不是正好碰到球 */
  play(real: number, people: [Athlete, Athlete]): boolean {
    const s = this.shot!;
    const x = this.at - s.t;
    // 出手前后最慢，球飞起来以后快一点
    const speed = x < -0.28 ? 0.5 : x < 0.1 ? 0.2 : 0.42;
    this.at += real * speed;
    if (this.at >= this.end) this.playing = false;
    let i = 1;
    while (i < this.frames.length - 1 && this.frames[i].t < this.at) i++;
    const a = this.frames[i - 1];
    const b = this.frames[i];
    const u = Math.max(0, Math.min(1, (this.at - a.t) / Math.max(1e-4, b.t - a.t)));
    people.forEach((man, k) => {
      const da = a.body[k];
      const db = b.body[k];
      for (let j = 0; j < N; j++) {
        man.rot[j].copy(q0.fromArray(da, j * 4)).slerp(q1.fromArray(db, j * 4), u);
        man.pos[j].copy(v0.fromArray(da, N * 4 + j * 3)).lerp(v1.fromArray(db, N * 4 + j * 3), u);
      }
      man.racket.quaternion.copy(q0.fromArray(da, N * 7)).slerp(q1.fromArray(db, N * 7), u);
      man.apply();
      man.sway(real * speed);
    });
    const man = people[s.side === 1 ? 0 : 1];
    man.root.localToWorld(this.runner.copy(man.pos[0]));
    const from = v0.copy(this.ball);
    this.ball.lerpVectors(a.ball, b.ball, u);
    if (this.ball.distanceToSquared(from) > 1e-7) this.heading.copy(this.ball).sub(from).normalize();
    const now = !this.hit && this.at >= s.t;
    if (now) this.hit = true;
    return now;
  }

  /** 低机位，在打球人的侧前方，慢慢绕；出手以后镜头跟着球走 */
  camera(camera: THREE.PerspectiveCamera, tall: boolean) {
    const s = this.shot!;
    const x = this.at - s.t;
    const out = s.p.x >= 0 ? -1 : 1;
    // 网前球从正侧面看，机位留在他这半场，不隔着网
    const net = Math.max(0, Math.min(1, (3.6 - Math.abs(s.p.z)) / 1.6));
    const a = 0.95 + net * 1.05 + x * 0.16;
    const far = tall ? 4.6 : 3.7;
    const body = v0.set(s.p.x, 0, s.p.z);
    camera.position.set(
      Math.max(-4.4, Math.min(4.4, body.x + out * Math.sin(a) * far)),
      0.72,
      s.side * Math.max(0.7, s.side * (body.z - s.side * Math.cos(a) * far)),
    );
    v1.set(body.x, 1.25 + Math.max(0, s.p.y - 2) * 0.5, body.z);
    // 人还没跑到的时候镜头先对着人，跟着他过来
    const late = Math.min(1, Math.max(0, -x / 0.6));
    v1.x += (this.runner.x - v1.x) * late;
    v1.z += (this.runner.z - v1.z) * late;
    camera.fov = tall ? 62 : 46;
    let tilt = -out * 0.045;
    if (x > 0.16) {
      // 换到落点旁边：看着球朝镜头飞过来、落地，后面是扑救的人
      const land = this.frames[this.frames.length - 1].ball;
      // 竖着拿的手机左右很窄：机位站到落点正后面，球和人才都在画面里。
      // 不越过底线后面和边线外的司线员，不然椅子挡在镜头前
      camera.position.set(Math.max(-3.2, Math.min(3.2, land.x + (land.x >= 0 ? 1 : -1) * (tall ? 0.45 : 1.1))), 0.55, Math.max(-8, Math.min(8, land.z + Math.sign(land.z || -s.side) * 2.3)));
      v1.set(land.x * (tall ? 0.88 : 0.6), 0.95, land.z * 0.25).lerp(this.ball, 0.35);
      camera.fov = tall ? 70 : 52;
      tilt = 0.04 * out;
    }
    camera.lookAt(v1);
    camera.rotateZ(tilt);
    camera.updateProjectionMatrix();
  }
}
