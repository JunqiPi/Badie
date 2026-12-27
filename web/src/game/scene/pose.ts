// 动作：根据规则层的状态（人在哪、髋朝哪、什么时候在哪碰到球）算出每一帧的全身姿势。
//
// 不用动作捕捉，按真实的动作结构来拼：
// - 分腿垫步：对手击球那一刻小跳落地；
// - 脚：踩住不滑，离该在的地方远了才迈步（并步、交叉步、蹬跨都从这里自然出来）；
// - 上手球：侧身架拍、倒拍、挥拍、转体收拍，左手先指球再收回；网前：持拍脚弓步、左手后展平衡；
// - 击球那一刻，拍面甜点一定落在球上（用反向动力学算胳膊），所以看上去是真的打到了

import * as THREE from 'three';
import type { Fighter, Match } from '../match.ts';
import type { Vec } from '../physics.ts';
import type { Contact, Grip, Stroke } from '../strokes.ts';
import { SWEET } from './gear.ts';
import type { BoneName, Face, Figure } from './rig.ts';

const { PI } = Math;
const RAD = PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** 一个关键姿势。位置都是相对“肩膀连线中点”、按胸口朝向的坐标：x = 持拍手那侧（自己的右边），y 上，z 前 */
interface Key {
  /** 相对击球时刻的秒数 */
  t: number;
  /** 持拍手位置 */
  hand: [number, number, number];
  /** 拍头方向 */
  head: [number, number, number];
  /** 手心（正手拍面）朝哪 */
  face: [number, number, number];
  /** 另一只手 */
  off: [number, number, number];
  /** 胸比髋多转多少度（正 = 往持拍手那边转开） */
  twist: number;
  /** 前俯（正）/ 后仰（负），度 */
  bend: number;
  /** 往持拍手那侧倾（正）/ 另一侧（负），度 */
  lean: number;
  /** 蹲多低，米 */
  sink: number;
  /** 拍子整个的朝向（由 head、face 算出）。姿势之间按它转，拍头和拍面不会各转各的、中途翻面 */
  q?: THREE.Quaternion;
}

const READY: Key = { t: 0, hand: [0.21, -0.14, 0.37], head: [-0.32, 0.88, 0.4], face: [-0.72, 0.1, 0.68], off: [-0.25, -0.2, 0.34], twist: 0, bend: 17, lean: 0, sink: 0.115 };

/** 第一人称的准备姿势：拍子举高一点，拍头一直在画面右下角 */
const READY_NEAR: Key = { ...READY, hand: [0.27, 0.08, 0.5], head: [-0.2, 0.86, 0.46], face: [-0.5, -0.1, 0.86], off: [-0.27, 0, 0.46] };

type Swing = Omit<Key, 't'> & { t: number };
const key = (t: number, k: Partial<Key>): Swing => ({ ...READY, ...k, t });

/** 每种击球的关键姿势。t = 0 是碰球那一刻，那一帧的手和拍头方向由球的位置决定，这里给的是大致方向 */
const SWINGS: Record<string, Swing[]> = {
  // 上手：架拍 → 倒拍（拍头落到背后）→ 击球 → 收到身体左侧
  over: [
    key(-0.5, { hand: [0.3, 0.02, 0.05], head: [0.1, 0.92, -0.25], face: [0.2, 0.1, 0.95], off: [-0.24, 0.32, 0.3], twist: 12, bend: 2, lean: 6, sink: 0.1 }),
    key(-0.24, { hand: [0.3, 0.14, -0.1], head: [-0.25, 0.72, -0.62], face: [0.75, 0.2, 0.5], off: [-0.18, 0.44, 0.22], twist: 20, bend: -9, lean: 10, sink: 0.13 }),
    key(-0.1, { hand: [0.27, 0.27, -0.04], head: [-0.2, -0.82, -0.5], face: [0.86, -0.1, 0.4], off: [-0.2, 0.2, 0.28], twist: 4, bend: -8, lean: -4, sink: 0.05 }),
    key(0, { hand: [0.2, 0.6, 0.2], head: [-0.08, 0.98, 0.12], face: [0, -0.1, 1], off: [-0.2, -0.08, 0.2], twist: -14, bend: 6, lean: -12, sink: 0 }),
    key(0.09, { hand: [0.02, 0.3, 0.5], head: [-0.2, -0.25, 0.94], face: [-0.2, -0.94, -0.2], off: [-0.22, -0.2, 0.12], twist: -26, bend: 18, lean: -10, sink: 0.04 }),
    key(0.22, { hand: [-0.16, -0.16, 0.34], head: [-0.72, -0.62, 0.1], face: [-0.5, -0.4, -0.75], off: [-0.27, -0.24, 0.02], twist: -30, bend: 24, lean: -4, sink: 0.12 }),
    key(0.5, READY),
  ],
  // 吊球：前面一模一样，最后一下收住力
  drop: [
    key(-0.5, { hand: [0.3, 0.02, 0.05], head: [0.1, 0.92, -0.25], face: [0.2, 0.1, 0.95], off: [-0.24, 0.32, 0.3], twist: 12, bend: 2, lean: 6, sink: 0.1 }),
    key(-0.24, { hand: [0.3, 0.14, -0.1], head: [-0.25, 0.72, -0.62], face: [0.75, 0.2, 0.5], off: [-0.18, 0.44, 0.22], twist: 20, bend: -9, lean: 10, sink: 0.12 }),
    key(-0.1, { hand: [0.27, 0.27, -0.02], head: [-0.15, -0.2, -0.95], face: [0.6, -0.2, 0.75], off: [-0.2, 0.2, 0.28], twist: 4, bend: -6, lean: -4, sink: 0.05 }),
    key(0, { hand: [0.2, 0.58, 0.24], head: [-0.06, 0.94, 0.3], face: [0.15, -0.3, 0.94], off: [-0.2, -0.05, 0.2], twist: -8, bend: 6, lean: -8, sink: 0 }),
    key(0.14, { hand: [0.12, 0.36, 0.5], head: [-0.1, 0.35, 0.92], face: [0.1, -0.92, 0.36], off: [-0.22, -0.16, 0.18], twist: -16, bend: 12, lean: -6, sink: 0.05 }),
    key(0.45, READY),
  ],
  // 反手后场：背对网，肘先走，拍头甩出来
  'back-over': [
    key(-0.5, { hand: [-0.06, -0.02, 0.32], head: [-0.7, 0.55, 0.3], face: [0.3, 0.2, 0.9], off: [-0.28, -0.18, 0.18], twist: -10, bend: 10, lean: 0, sink: 0.1 }),
    key(-0.16, { hand: [0.06, 0.12, 0.28], head: [-0.6, -0.66, 0.4], face: [0.2, -0.5, 0.8], off: [-0.28, -0.22, 0.1], twist: -16, bend: 8, lean: 4, sink: 0.08 }),
    key(0, { hand: [0.32, 0.54, 0.04], head: [0.14, 0.98, 0], face: [0.1, 0, 1], off: [-0.26, -0.22, 0.14], twist: 4, bend: -2, lean: 6, sink: 0 }),
    key(0.12, { hand: [0.46, 0.36, -0.1], head: [0.72, 0.4, -0.5], face: [0.5, 0.1, 0.8], off: [-0.26, -0.2, 0.2], twist: 14, bend: 0, lean: 4, sink: 0.04 }),
    key(0.45, READY),
  ],
  // 正手侧面：平抽、挡、挑
  fore: [
    key(-0.34, { hand: [0.42, -0.08, 0.02], head: [0.5, 0.7, -0.45], face: [0.35, 0, 0.92], off: [-0.44, -0.12, 0.26], twist: 16, bend: 12, lean: 6, sink: 0.13 }),
    key(-0.1, { hand: [0.48, -0.14, 0.02], head: [0.5, 0.1, -0.84], face: [0.8, 0, 0.55], off: [-0.52, -0.08, 0.16], twist: 18, bend: 14, lean: 8, sink: 0.17 }),
    key(0, { hand: [0.46, -0.12, 0.32], head: [0.82, 0.1, 0.4], face: [-0.2, 0.1, 0.97], off: [-0.58, -0.1, 0], twist: 0, bend: 18, lean: 10, sink: 0.18 }),
    key(0.13, { hand: [0.1, 0.02, 0.5], head: [-0.4, 0.5, 0.76], face: [-0.8, 0, -0.4], off: [-0.52, -0.16, 0.06], twist: -16, bend: 16, lean: 4, sink: 0.14 }),
    key(0.42, READY),
  ],
  // 反手侧面：接杀、平抽
  back: [
    key(-0.34, { hand: [-0.02, -0.06, 0.34], head: [-0.8, 0.52, 0.2], face: [-0.1, 0.2, -0.95], off: [-0.44, -0.18, 0.18], twist: -10, bend: 14, lean: -4, sink: 0.14 }),
    key(-0.1, { hand: [-0.12, -0.1, 0.3], head: [-0.86, 0.1, -0.45], face: [-0.5, 0.2, -0.82], off: [-0.5, -0.18, 0.06], twist: -14, bend: 16, lean: -8, sink: 0.17 }),
    key(0, { hand: [-0.2, -0.08, 0.44], head: [-0.86, 0.12, 0.42], face: [-0.2, 0.05, -0.98], off: [-0.56, -0.12, -0.08], twist: -6, bend: 18, lean: -10, sink: 0.18 }),
    key(0.13, { hand: [0.24, 0.04, 0.5], head: [0.42, 0.5, 0.74], face: [0.8, 0, -0.4], off: [-0.5, -0.16, 0.02], twist: 10, bend: 14, lean: -2, sink: 0.14 }),
    key(0.42, READY),
  ],
  // 网前正手：拍子早早伸出去，拍面朝上托
  'fore-net': [
    key(-0.4, { hand: [0.3, -0.02, 0.44], head: [0.12, 0.6, 0.78], face: [-0.5, 0.5, 0.7], off: [-0.5, -0.12, 0.1], twist: 6, bend: 20, lean: 2, sink: 0.18 }),
    key(-0.1, { hand: [0.3, -0.1, 0.5], head: [0.2, 0.16, 0.96], face: [-0.2, 0.9, 0.3], off: [-0.56, -0.02, -0.24], twist: 10, bend: 26, lean: 4, sink: 0.3 }),
    key(0, { hand: [0.28, -0.06, 0.56], head: [0.2, 0.12, 0.97], face: [-0.1, 0.94, 0.3], off: [-0.56, 0.02, -0.34], twist: 10, bend: 28, lean: 4, sink: 0.34 }),
    key(0.12, { hand: [0.22, 0.06, 0.54], head: [0.1, 0.34, 0.93], face: [-0.3, 0.8, 0.5], off: [-0.54, -0.04, -0.22], twist: 8, bend: 24, lean: 2, sink: 0.3 }),
    key(0.46, READY),
  ],
  'back-net': [
    key(-0.4, { hand: [-0.04, 0, 0.46], head: [-0.4, 0.56, 0.72], face: [0.2, -0.5, -0.84], off: [-0.5, -0.14, 0.06], twist: -8, bend: 20, lean: -2, sink: 0.18 }),
    key(-0.1, { hand: [-0.04, -0.08, 0.52], head: [-0.3, 0.12, 0.94], face: [0.1, -0.94, -0.3], off: [-0.56, -0.02, -0.26], twist: -10, bend: 26, lean: -2, sink: 0.3 }),
    key(0, { hand: [-0.02, -0.05, 0.57], head: [-0.26, 0.1, 0.96], face: [0.05, -0.95, -0.3], off: [-0.56, 0.02, -0.36], twist: -10, bend: 28, lean: -2, sink: 0.34 }),
    key(0.12, { hand: [0.02, 0.06, 0.55], head: [-0.16, 0.36, 0.92], face: [0.2, -0.8, -0.55], off: [-0.54, -0.04, -0.24], twist: -8, bend: 24, lean: -2, sink: 0.3 }),
    key(0.46, READY),
  ],
  // 发球：反手短握，左手捏着球
  serve: [
    key(-0.6, { hand: [0.1, -0.1, 0.34], head: [-0.74, -0.56, 0.3], face: [0.1, -0.2, -0.97], off: [-0.12, -0.26, 0.42], twist: 0, bend: 10, lean: 0, sink: 0.06 }),
    key(-0.14, { hand: [0.12, -0.08, 0.27], head: [-0.7, -0.66, 0.22], face: [0.1, -0.2, -0.97], off: [-0.12, -0.26, 0.42], twist: -4, bend: 10, lean: 0, sink: 0.06 }),
    key(0, { hand: [0.1, -0.1, 0.36], head: [-0.72, -0.5, 0.46], face: [0.1, -0.3, -0.95], off: [-0.16, -0.26, 0.38], twist: 0, bend: 11, lean: 0, sink: 0.06 }),
    key(0.12, { hand: [0.04, -0.02, 0.52], head: [-0.26, 0.2, 0.94], face: [0.1, -0.8, -0.55], off: [-0.26, -0.24, 0.2], twist: 4, bend: 12, lean: 0, sink: 0.08 }),
    key(0.4, READY),
  ],
  cheer: [
    key(-0.3, READY),
    key(0.16, { hand: [0.2, -0.06, 0.24], head: [0.1, 0.95, -0.2], face: [-0.8, 0, 0.5], off: [-0.18, 0.02, 0.28], twist: -8, bend: -4, lean: 0, sink: 0.05 }),
    key(0.34, { hand: [0.24, -0.24, 0.24], head: [0.1, 0.9, 0.3], face: [-0.8, 0, 0.5], off: [-0.17, -0.1, 0.22], twist: 8, bend: 10, lean: 0, sink: 0.1 }),
    key(0.62, { hand: [0.24, -0.16, 0.22], head: [0.1, 0.95, 0.1], face: [-0.8, 0, 0.5], off: [-0.17, 0, 0.24], twist: 0, bend: -2, lean: 0, sink: 0.03 }),
    key(1.3, { hand: [0.24, -0.4, 0.12], head: [0.1, -0.55, 0.8], face: [-0.9, 0, 0.2], off: [-0.24, -0.44, 0.06], twist: 0, bend: 2, lean: 0, sink: 0.02 }),
  ],
  down: [
    key(-0.2, READY),
    key(0.5, { hand: [0.25, -0.46, 0.1], head: [0.1, -0.7, 0.68], face: [-0.9, 0, 0.2], off: [-0.22, -0.46, 0.04], twist: 0, bend: 16, lean: 0, sink: 0.03 }),
    key(1.4, { hand: [0.25, -0.46, 0.08], head: [0.1, -0.7, 0.68], face: [-0.9, 0, 0.2], off: [-0.2, -0.4, 0.02], twist: 0, bend: 8, lean: 0, sink: 0.02 }),
  ],
};
SWINGS.round = SWINGS.over.map((k) => ({ ...k, lean: k.lean - (k.t < 0.05 ? 12 : 4), hand: [k.hand[0] - (Math.abs(k.t) < 0.05 ? 0.26 : 0.06), k.hand[1], k.hand[2]] }));
SWINGS.under = SWINGS.back;

const tableFor = (grip: Grip, stroke: Stroke | null) => (stroke === 'serve-low' || stroke === 'serve-high' ? 'serve' : stroke === 'drop' && grip === 'over' ? 'drop' : grip);

interface Foot {
  at: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  fromYaw: number;
  toYaw: number;
  t: number;
  length: number;
  high: number;
  /** 踩地那一下（给鞋声） */
  landed: boolean;
  /** 脚跟抬了多少，0–1 */
  heel: number;
  /** 脚趾的俯仰，弧度 */
  toe: number;
  /** 腿已经够不着这只脚多少米：该马上迈步了 */
  over: number;
}

const foot = (): Foot => ({ at: V(), from: V(), to: V(), yaw: 0, fromYaw: 0, toYaw: 0, t: 1, length: 0.2, high: 0.06, landed: false, heel: 0, toe: 0, over: 0 });

export interface Step {
  /** 这一步踩得多重，0–1 */
  weight: number;
  at: Vec;
  side: 1 | -1;
  /** 急停：会有鞋底摩擦声 */
  brake: number;
}

/** 一个人的动画：把规则层的 Fighter 画成会动的人 */
export class Animator {
  figure: Figure;
  /** 右脚（持拍侧）、左脚。都是场地坐标 */
  feet: [Foot, Foot] = [foot(), foot()];
  /** 眼睛的位置（场地坐标），第一人称的相机放这 */
  eye = V();
  steps: Step[] = [];
  /** 第一人称看着的那个人 */
  near = false;
  private placed = false;
  private sink = READY.sink;
  private hop = 0;
  private hopV = 0;
  private lift = V();
  private swing: { name: string; at: number; contact: Vec | null; made: boolean } | null = null;
  private now: Key = { ...READY, q: turned(READY).clone() };
  private lastYaw = 0;
  private lookAt = V(0, 1.5, 0);
  private breath = Math.random() * 6;
  private blink = 2;
  private mood: Face = 'focus';
  private velocity = V();
  private oldPhase = '';
  /** 手要比关键姿势多伸多少、拍头要多偏多少，才正好打到球 */
  private offset = V();
  private bent = new THREE.Quaternion();
  private aimed = false;
  private follow = 13;
  private turnTo = 0;
  private twist = { R: 0, L: 0 };
  private elbow = { R: V(), L: V() };
  private target = V();
  private nod = 0;
  private near01 = 0;
  /** 左手捏着球（0–1），和捏的位置 */
  private holding = 0;
  private pinch = V();

  constructor(figure: Figure) {
    this.figure = figure;
  }

  /** 规则层说“打到了”：从这一刻起放收拍动作 */
  struck(p: Vec, grip: Grip, stroke: Stroke, clock: number) {
    this.swing = { name: tableFor(grip, stroke), at: clock, contact: { ...p }, made: true };
  }

  /** 得分 / 丢分后的反应 */
  react(won: boolean, clock: number) {
    this.swing = { name: won ? 'cheer' : 'down', at: clock + 0.35, contact: null, made: true };
    this.mood = won ? 'happy' : 'tired';
  }

  reset() {
    this.placed = false;
    this.swing = null;
  }

  update(dt: number, match: Match, f: Fighter) {
    const { body, side } = f;
    const fig = this.figure;
    const mirror = body.hand;
    const scale = fig.root.scale.y || 1;
    fig.root.scale.set(scale * mirror, scale, scale);
    // 场地坐标 → 人的坐标：人面朝网
    const x = body.r * side;
    const z = body.d * side;
    const facing = side === 1 ? PI : 0;
    fig.root.position.set(x, 0, z);
    fig.root.rotation.y = facing;
    const cf = Math.cos(facing);
    const sf = Math.sin(facing);
    /** 场地 → 人（人坐标里右手在 −x） */
    const local = (p: Vec | THREE.Vector3, out = V()) => {
      const dx = p.x - x;
      const dz = p.z - z;
      return out.set(((dx * cf - dz * sf) * mirror) / scale, p.y / scale, (dx * sf + dz * cf) / scale);
    };
    this.velocity.lerp(V(body.vr * side, 0, body.vd * side), 1 - Math.exp(-dt * 14));

    // ———— 现在该做什么动作
    const clock = match.clock;
    const receiving = match.phase === 'rally' && match.hitter !== side;
    const c = receiving ? f.contact : null;
    let table: Swing[] = SWINGS.over;
    let tau = 9;
    let aim: Vec | null = null;
    if (match.phase === 'ready' && match.server === side) {
      table = SWINGS.serve;
      tau = match.serving ? match.clock - match.serving.at : -0.6;
      this.swing = null;
      aim = match.serving ? match.shuttle.p : null;
    } else if (this.swing && clock - this.swing.at < 0.5 && !(c && c.t - match.since < 0.3)) {
      table = SWINGS[this.swing.name];
      tau = clock - this.swing.at;
      aim = this.swing.contact;
    } else if (this.swing && match.phase !== 'rally' && match.phase !== 'ready') {
      table = SWINGS[this.swing.name];
      tau = clock - this.swing.at;
      aim = this.swing.contact;
    } else if (c) {
      const stroke = f.swing?.intent === 'soft' ? 'drop' : null;
      table = SWINGS[tableFor(c.grip, stroke)];
      const due = f.swing ? f.swing.t : Math.max(c.t, match.since + 0.13);
      tau = match.since - due;
      // 球快到了拍子就先挥起来，只有最后那一下要等决定
      if (!f.swing) tau = Math.min(tau, -0.055);
      aim = c.p;
    }
    const rest = this.near ? READY_NEAR : READY;
    const pose = this.sample(table, tau, rest);
    // 离击球还早：从准备姿势慢慢过渡过去
    const early = tau < -0.5 ? clamp(1 - (-0.5 - tau) / 0.4) : 1;
    blend(this.now, tau >= 9 ? rest : early < 1 ? mixKey(rest, pose, ease(early)) : pose, 1 - Math.exp(-dt * this.quick(tau, dt)));
    const k = this.now;
    // 从架拍就开始往球那边送，碰球那一刻正好对准，打完慢慢放开
    const pull = aim ? (tau < 0 ? ease(clamp(1 + tau / 0.26)) : 1 - ease(clamp(tau / 0.26))) : 0;
    this.near01 += clamp(pull - this.near01, -8 * dt, 11 * dt);
    const near = this.near01;

    // ———— 髋和躯干
    const settle = tau > 0 && tau < 0.5 && (table === SWINGS.over || table === SWINGS.round || table === SWINGS.drop);
    // 上手球打完，后腿甩到前面（剪刀步），髋跟着转正再过一点
    const through = settle ? ease(clamp(tau / 0.16)) * (1 - ease(clamp((tau - 0.2) / 0.3))) : 0;
    const yaw = mix(body.yaw * 0.86, -16, through);
    this.lastYaw += (yaw - this.lastYaw) * (1 - Math.exp(-dt * 22));
    const speed = Math.hypot(body.vr, body.vd);
    const idle = match.phase === 'rally' && !c ? 1 : 0.5;
    this.breath += dt * (2.2 + (1 - body.legs) * 3.4);
    const huff = Math.sin(this.breath) * (0.6 + 2.6 * (1 - body.legs));

    // 分腿垫步：对手击球前后那一小跳
    const other = side === 1 ? match.foe : match.me;
    if (match.phase === 'rally' && match.hitter === side && other.contact && this.hop <= 0 && this.hopV === 0) {
      const due = (other.swing?.t ?? other.contact.t) - match.since;
      if (due < 0.13 && due > 0.02) this.hopV = 1.05;
    }
    if (this.hopV || this.hop > 0) {
      this.hop += this.hopV * dt;
      this.hopV -= 9.81 * dt;
      if (this.hop <= 0) {
        this.hop = 0;
        this.hopV = 0;
        this.steps.push({ weight: 0.35, at: { x, y: 0, z }, side, brake: 0 });
        this.sink += 0.05;
      }
    }

    const wantSink = k.sink + 0.06 * clamp(speed / 3.5) + (idle ? 0.012 * Math.sin(clock * 9.5 + side) * (speed < 0.6 ? 1 : 0) : 0);
    this.sink += (wantSink - this.sink) * (1 - Math.exp(-dt * 16));

    const vLocal = V((this.velocity.x * cf - this.velocity.z * sf) * mirror, 0, this.velocity.x * sf + this.velocity.z * cf);
    // 跑动时身体往要去的方向倾
    const tiltX = clamp(vLocal.z * 3.2, -9, 12);
    const tiltZ = clamp(vLocal.x * 3.2, -10, 10);

    const W = fig.world;
    const hipYaw = -this.lastYaw * RAD;
    const chestYaw = -(this.lastYaw + k.twist) * RAD;
    const bend = k.bend + huff * 0.5;
    const pelvisY = 0.95 - this.sink + this.hop + f.air / scale;
    euler(W.hips, (bend * 0.28 + tiltX * 0.4) * RAD, hipYaw, tiltZ * -0.4 * RAD + k.lean * 0.15 * RAD);
    euler(W.spine, (bend * 0.62 + tiltX * 0.7) * RAD, mixAngle(hipYaw, chestYaw, 0.45), (-tiltZ * 0.7 + k.lean * 0.55) * RAD);
    euler(W.chest, (bend + tiltX) * RAD, chestYaw, (-tiltZ + k.lean) * RAD);

    // ———— 脚
    this.walk(dt, match, f, { x, z, facing, hipYaw, mirror, scale, c, tau, lunge: table === SWINGS['fore-net'] || table === SWINGS['back-net'] || (k.sink > 0.16 && !!aim) });

    // 髋放在两脚之间偏身体这边；弓步时跟着往前
    fig.pelvis.set(0, pelvisY, 0);
    const fr = local(this.feet[0].at);
    const fl = local(this.feet[1].at);
    const mid = V((fr.x + fl.x) / 2, 0, (fr.z + fl.z) / 2);
    fig.pelvis.x += clamp(mid.x * 0.55, -0.3, 0.3);
    fig.pelvis.z += clamp(mid.z * 0.55, -0.32, 0.42);

    // ———— 手和拍：胸口坐标 → 人坐标
    const chestQ = W.chest;
    const neck = V();
    const spot = (a: [number, number, number], out = V()) => out.set(-a[0], a[1], a[2]);
    const racket = chestQ.clone().multiply(turned(k));
    this.shoulders(W, k);
    const centre = fig.joint('armR', V()).add(fig.joint('armL', V())).multiplyScalar(0.5);
    const grip = spot(k.hand).applyQuaternion(chestQ).add(centre);

    if (aim && near > 0.001) {
      // 先算“碰球那一刻”手该在哪、拍头朝哪，得出和关键姿势的差，再把这个差从架拍起一点点加上去。
      // 手走的是一条顺的弧线，不会到最后一刻才猛地拽过去
      const hit = table.find((key) => key.t === 0) ?? table[0];
      const plannedDir = V(1, 0, 0).applyQuaternion(turned(hit)).applyQuaternion(chestQ);
      const plannedGrip = spot(hit.hand).applyQuaternion(chestQ).add(centre);
      const ball = local(aim);
      const shoulder = fig.joint('armR', V());
      const toBall = ball.clone().sub(shoulder);
      const d = toBall.length();
      const reach = 0.565;
      const L = SWEET / scale;
      const dir = plannedDir.clone();
      const straight = toBall.clone().normalize();
      if (d < reach + L) {
        // 夹角由三角形定：肩—手—球
        const arm = Math.min(reach * 0.96, Math.abs(d - L) + reach * 0.5);
        const ang = Math.acos(clamp((arm * arm + d * d - L * L) / (2 * Math.max(0.05, arm * d)), -1, 1));
        const axis = straight.clone().cross(plannedDir.clone().negate());
        if (axis.lengthSq() > 1e-4) {
          const h = straight.clone().applyAxisAngle(axis.normalize(), Math.min(ang, 1.25)).multiplyScalar(arm).add(shoulder);
          dir.copy(ball).sub(h).normalize();
        }
      } else dir.copy(straight);
      const want = ball.clone().addScaledVector(dir, -L);
      this.offset.lerp(want.sub(plannedGrip), this.aimed ? 1 - Math.exp(-dt * 40) : 1);
      this.bent.slerp(q2.setFromUnitVectors(plannedDir, dir), this.aimed ? 1 - Math.exp(-dt * 40) : 1);
      this.aimed = true;
      this.target.copy(ball);
    } else this.aimed = false;
    if (near > 0.001) {
      racket.premultiply(q2.identity().slerp(this.bent, near));
      grip.addScaledVector(this.offset, near);
      // 碰球前后两帧：剩下的几厘米补齐，甜点就在球上
      const exact = this.aimed ? Math.exp(-((tau / 0.032) ** 2)) : 0;
      if (exact > 0.01) grip.lerp(this.target.clone().addScaledVector(V(1, 0, 0).applyQuaternion(racket), -SWEET / scale), exact);
      const over = grip.clone().sub(fig.joint('armR', V()));
      const extra = over.length() - 0.565;
      if (extra > 0) this.lift.lerp(over.normalize().multiplyScalar(extra), near);
    }
    this.lift.multiplyScalar(Math.exp(-dt * (near > 0.6 ? 0 : 11)));
    fig.pelvis.add(this.lift);
    grip.add(near > 0.1 ? V() : this.lift.clone().multiplyScalar(1 - near));

    const handQ = racket.multiply(frame(fig.gripAxis, fig.gripFace).invert());
    const wrist = grip.clone().sub(fig.gripAt.clone().applyQuaternion(handQ));
    this.arm('R', wrist, handQ, V(-0.62, -0.42, -0.66).applyQuaternion(chestQ), dt);

    // 另一只手
    const off = spot(k.off).applyQuaternion(chestQ).add(fig.joint('chest', neck)).add(V(0, 0.18, 0));
    if (match.phase === 'ready' && match.server === side) {
      this.holding = Math.min(1, this.holding + dt * 3);
    } else this.holding = Math.max(0, this.holding - dt * 5);
    if (this.holding > 0) off.lerp(match.phase === 'ready' ? this.pinch.copy(local(match.shuttle.p)).add(V(0.012, 0.03, -0.09)) : this.pinch, ease(this.holding));
    this.arm('L', off, null, V(0.55, -0.55, -0.62).applyQuaternion(chestQ), dt);

    // ———— 腿
    this.leg('R', fr, this.feet[0], facing, mirror, dt);
    this.leg('L', fl, this.feet[1], facing, mirror, dt);

    // ———— 头：看球；发球前看对手
    const ballAt = match.phase === 'dead' && tau > 0.6 ? V(0, 1.4, 0) : V(match.shuttle.p.x, match.shuttle.p.y, match.shuttle.p.z);
    this.lookAt.lerp(ballAt, 1 - Math.exp(-dt * 15));
    const head = fig.joint('head', V());
    const gaze = local(this.lookAt).sub(head);
    const ga = Math.atan2(gaze.x, gaze.z);
    const gp = Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z));
    let rel = ga - chestYaw;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    // 球到了正背后：脖子不会一下子从左甩到右，先停在原来那边
    if (Math.abs(rel) > 2.5 && Math.sign(rel) !== Math.sign(this.turnTo)) rel = -rel;
    this.turnTo += (clamp(rel, -1.15, 1.15) - this.turnTo) * (1 - Math.exp(-dt * 13));
    const turn = this.turnTo;
    this.nod += (clamp(gp, -0.8, 0.85) - this.nod) * (1 - Math.exp(-dt * 13));
    const { nod } = this;
    euler(W.head, -nod * 0.92, chestYaw + turn, 0);
    euler(W.neck, mix(bend * RAD, -nod * 0.6, 0.6), chestYaw + turn * 0.5, (-tiltZ + k.lean) * 0.4 * RAD);

    fig.apply();

    // 拍子跟着手
    fig.racket.position.copy(fig.joint('handR', V())).add(fig.gripAt.clone().applyQuaternion(W.handR));
    fig.racket.quaternion.copy(frame(fig.gripAxis.clone().applyQuaternion(W.handR), fig.gripFace.clone().applyQuaternion(W.handR))).multiply(TO_RACKET);

    this.eye.copy(head).add(V(0, 0.115, 0.075).applyQuaternion(W.head)).multiplyScalar(scale);
    this.eye.x *= mirror;
    this.eye.applyAxisAngle(Y, facing).add(V(x, 0, z));

    // 表情
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 1.6 + Math.random() * 3.4;
    if (match.phase !== this.oldPhase && match.phase === 'ready') this.mood = 'focus';
    this.oldPhase = match.phase;
    const face: Face = Math.abs(tau) < 0.12 ? 'effort' : match.phase === 'dead' || match.phase === 'over' ? this.mood : body.legs < 0.4 ? 'tired' : 'focus';
    fig.face(face, this.blink < 0 ? 0 : 1, clamp(rel - turn, -1, 1));
  }

  /** 跟关键姿势跟得多紧：挥拍时紧，别的时候松；松紧之间也是渐变的 */
  private quick(tau: number, dt: number) {
    const to = tau > -0.3 && tau < 0.2 ? 48 : 12;
    this.follow += (to - this.follow) * (1 - Math.exp(-dt * 14));
    return this.follow;
  }

  /** 关键姿势之间插值；手的路线走弧线 */
  private sample(list: Swing[], t: number, rest: Key): Key {
    const table = rest === READY ? list : list.map((k) => (k.hand === READY.hand ? { ...rest, t: k.t } : k));
    if (t <= table[0].t) return table[0];
    for (let i = 1; i < table.length; i++) {
      if (t > table[i].t) continue;
      const a = table[i - 1];
      const b = table[i];
      const u = (t - a.t) / (b.t - a.t);
      // 往击球点去：越来越快；收拍：越来越慢
      const e = b.t === 0 ? u ** 1.7 : a.t >= 0 && b.t < 0.2 ? 1 - (1 - u) ** 1.6 : ease(u);
      return mixKey(a, b, e);
    }
    return table[table.length - 1];
  }

  private shoulders(W: Figure['world'], k: Key) {
    // 手举高，锁骨跟着抬
    const up = clamp((k.hand[1] + 0.05) / 0.6) * 30 * RAD;
    const upL = clamp((k.off[1] + 0.05) / 0.5) * 24 * RAD;
    W.clavR.copy(W.chest).multiply(q1.setFromAxisAngle(V(0, 0, 1), -up));
    W.clavL.copy(W.chest).multiply(q1.setFromAxisAngle(V(0, 0, 1), upL));
  }

  /** 两段骨头的反向动力学：肩 → 肘 → 腕，肘往 pole 方向弯。handQ 空着就是手顺着前臂 */
  private arm(s: 'R' | 'L', wrist: THREE.Vector3, handQ: THREE.Quaternion | null, pole: THREE.Vector3, dt: number) {
    const fig = this.figure;
    const W = fig.world;
    const a = `arm${s}` as BoneName;
    const b = `fore${s}` as BoneName;
    const h = `hand${s}` as BoneName;
    const from = fig.joint(a, V());
    const l1 = fig.rest[a].distanceTo(fig.rest[b]);
    const l2 = fig.rest[b].distanceTo(fig.rest[h]);
    // 肘的朝向跟得慢一点：手臂经过正下方、正后方时肘不会乱翻
    const elbow = this.elbow[s];
    if (elbow.lengthSq() < 0.1) elbow.copy(pole);
    const line = wrist.clone().sub(from).normalize();
    // 手横过身体前面时，肘跟着转到前面来（像真人收拍那样），不会从背后穿过去
    const flat = Math.hypot(line.x, line.z);
    const cross = clamp(Math.atan2(s === 'R' ? line.x : -line.x, line.z), 0, 1.9) * clamp(flat * 1.6 - 0.3);
    pole.applyAxisAngle(Y, s === 'R' ? cross : -cross);
    const side = pole.clone().addScaledVector(line, -pole.dot(line));
    const firm = clamp(side.length() * 2);
    elbow.lerp(side.normalize(), (1 - Math.exp(-dt * 22)) * firm).normalize();
    const [d1, d2] = bend2(from, wrist, l1, l2, elbow);
    const axis = V(s === 'R' ? -1 : 1, 0, 0);
    W[a].copy(aimBone(axis, d1, W[`clav${s}` as BoneName]));
    W[b].copy(aimBone(axis, d2, W[a]));
    if (!handQ) {
      W[h].copy(W[b]).multiply(q1.setFromAxisAngle(V(0, 0, 1), s === 'R' ? 0.12 : -0.12));
      return;
    }
    // 前臂跟着手转一半，手腕不会拧成麻花；转过半圈时接着原来的方向转，不跳回去
    let twist = twistAbout(d2, W[b], handQ, axis);
    const old = this.twist[s];
    twist += Math.round((old - twist) / (2 * PI)) * 2 * PI;
    if (Math.abs(twist) > 4.2) twist -= Math.sign(twist) * 2 * PI;
    this.twist[s] = old + clamp(twist - old, -55 * dt, 55 * dt);
    W[b].premultiply(q1.setFromAxisAngle(d2, clamp(this.twist[s], -3.2, 3.2) * 0.55));
    W[h].copy(handQ);
  }

  private leg(s: 'R' | 'L', target: THREE.Vector3, ft: Foot, facing: number, mirror: number, dt: number) {
    const fig = this.figure;
    const W = fig.world;
    const a = `thigh${s}` as BoneName;
    const b = `shin${s}` as BoneName;
    const f = `foot${s}` as BoneName;
    const t = `toe${s}` as BoneName;
    const from = fig.joint(a, V());
    const l1 = fig.rest[a].distanceTo(fig.rest[b]);
    const l2 = fig.rest[b].distanceTo(fig.rest[f]);
    // 脚的朝向（场地 → 人）
    const yaw = (ft.yaw - facing) * mirror;
    const u = ft.t;
    const ankle = target.clone().add(V(0, fig.rest[f].y, 0));
    // 腿不够长：先踮脚，再不够就离地
    const max = (l1 + l2) * 0.995;
    const gap = from.distanceTo(ankle) - max;
    // 蹬地的脚跟是慢慢抬起来的，迈出去以后再慢慢放平
    const heel = Math.max(clamp((gap + 0.03) / 0.13), u < 1 ? 1.1 * (1 - u) * Math.sin(u * PI) : 0);
    ft.heel += clamp(heel - ft.heel, -9 * dt, 14 * dt);
    const pitch = ft.heel * 0.95;
    ankle.y += ft.heel * 0.12;
    // 还够不着：身体是往上去的就离地（像真人打高球那一下小跳），是横着远了就该迈步了（ft.over）
    const flat = Math.hypot(from.x - ankle.x, from.z - ankle.z);
    const out = Math.max(0, flat - max * 0.9);
    ft.over = u >= 1 ? out : 0;
    if (out > 0) {
      ankle.x += ((from.x - ankle.x) / flat) * out;
      ankle.z += ((from.z - ankle.z) / flat) * out;
    }
    ankle.y = Math.max(ankle.y, from.y - Math.sqrt(max * max - Math.min(flat, max * 0.9) ** 2));
    const fq = q2.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')).clone();
    const knee = V(s === 'R' ? -0.22 : 0.22, 0, 1).applyAxisAngle(Y, mixAngle(yaw, Math.atan2(2 * (W.hips.w * W.hips.y), 1 - 2 * W.hips.y * W.hips.y), 0.35));
    const [d1, d2, hinge] = bend2(from, ankle, l1, l2, knee);
    const down = fig.rest[b].clone().sub(fig.rest[a]).normalize();
    const down2 = fig.rest[f].clone().sub(fig.rest[b]).normalize();
    W[a].copy(aimHinge(down, d1, hinge));
    W[b].copy(aimHinge(down2, d2, hinge));
    W[f].copy(fq);
    W[t].copy(fq);
    // 脚趾：踩着地时放平，离地后跟着脚
    ft.toe += clamp((u >= 1 ? 0 : pitch) - ft.toe, -12 * dt, 12 * dt);
    W[t].setFromEuler(new THREE.Euler(Math.min(ft.toe, pitch), yaw, 0, 'YXZ'));
  }

  /** 迈步：脚踩住不动，直到离该在的地方太远 */
  private walk(dt: number, match: Match, f: Fighter, o: { x: number; z: number; facing: number; hipYaw: number; mirror: number; scale: number; c: Contact | null; tau: number; lunge: boolean }) {
    const v = this.velocity;
    const speed = Math.hypot(v.x, v.z);
    const wide = f.contact || match.hitter === f.side ? 0.235 : 0.2;
    const world = o.facing + o.hipYaw * o.mirror;
    const left = o.c ? (f.swing?.t ?? o.c.t) - match.since : 9;
    const home = (i: 0 | 1, ahead: number) => {
      // 右脚在持拍侧，稍微靠前（网前、中场）或靠后（侧身时自然转到后面）
      const lateral = (i === 0 ? -1 : 1) * wide * o.mirror;
      const forward = i === 0 ? 0.07 : -0.05;
      const p = V(lateral, 0, forward).applyAxisAngle(Y, world);
      p.x += o.x + v.x * ahead;
      p.z += o.z + v.z * ahead;
      return p;
    };
    const airborne = f.air > 0.04;
    for (const i of [0, 1] as const) {
      const ft = this.feet[i];
      ft.landed = false;
      if (!this.placed) {
        ft.at.copy(home(i, 0));
        ft.yaw = ft.toYaw = world;
        ft.t = 1;
        continue;
      }
      if (ft.t < 1) {
        ft.t = Math.min(1, ft.t + dt / ft.length);
        const u = ft.t;
        const e = ease(u);
        // 落点一直跟着身体修正，不会迈到旧地方
        if (u < 0.7 && !this.lunging(i, o, left) && !o.lunge) ft.to.lerp(home(i, 0.1), 1 - Math.exp(-dt * 17));
        ft.at.lerpVectors(ft.from, ft.to, e);
        ft.at.y = Math.sin(u * PI) * ft.high;
        ft.yaw = mixAngle(ft.fromYaw, ft.toYaw, e);
        if (u >= 1) {
          ft.at.y = 0;
          ft.landed = true;
          const reach = ft.from.distanceTo(ft.to);
          this.steps.push({ weight: clamp(reach / 1.1 + speed * 0.08), at: { x: ft.at.x, y: 0, z: ft.at.z }, side: f.side, brake: clamp((reach - 0.55) * 1.4) * clamp(speed / 2.5) });
        }
      }
    }
    if (!this.placed) {
      this.placed = true;
      return;
    }
    if (airborne || this.hop > 0.005) return;
    const [a, b] = this.feet;
    const start = (i: 0 | 1, to: THREE.Vector3, length: number, high: number, yaw: number) => {
      const ft = this.feet[i];
      ft.from.copy(ft.at);
      ft.from.y = 0;
      ft.to.copy(to);
      ft.fromYaw = ft.yaw;
      ft.toYaw = yaw;
      ft.t = 0;
      ft.length = length;
      ft.high = high;
    };
    // 弓步：持拍脚在击球前一刻踏出去，脚尖对着球
    if (o.lunge && o.c && left < 0.3 && left > 0.04 && a.t >= 1) {
      const p = o.c.p;
      const dir = V(p.x - o.x, 0, p.z - o.z);
      const far = dir.length();
      dir.normalize();
      const to = V(o.x, 0, o.z).addScaledVector(dir, clamp(far * 0.62, 0.2, 0.95));
      if (to.distanceTo(a.at) > 0.18) {
        start(0, to, Math.max(0.12, left - 0.03), 0.07, Math.atan2(dir.x, dir.z));
        return;
      }
    }
    // 身体冲出去了，后脚还留在原地：拖着跟上来（真人弓步也是这样）
    for (const i of [1, 0] as const) {
      const ft = this.feet[i];
      if (ft.t < 1 || ft.over < 0.03 || (i === 0 && o.lunge && o.tau > -0.3)) continue;
      const back = V(o.x - ft.at.x, 0, o.z - ft.at.z);
      const to = V(o.x, 0, o.z).addScaledVector(v, 0.2).addScaledVector(back.normalize(), -0.5);
      start(i, to, 0.2, 0.025, ft.yaw);
      return;
    }
    if (o.lunge && o.tau > -0.3 && o.tau < 0.12) return;
    const look = 0.09;
    const da = a.t >= 1 ? home(0, look).distanceTo(a.at) : 0;
    const db = b.t >= 1 ? home(1, look).distanceTo(b.at) : 0;
    const limit = speed > 0.5 ? 0.2 : 0.13;
    const busy = a.t < 0.55 || b.t < 0.55;
    if (busy || Math.max(da, db) < limit) return;
    const i = da > db ? 0 : 1;
    const len = clamp(0.26 - speed * 0.026, 0.15, 0.26);
    const to = home(i, len + 0.09);
    start(i, to, len, 0.035 + 0.05 * clamp(Math.max(da, db)), world + (i === 0 ? -0.22 : 0.22) * o.mirror);
  }

  private lunging(i: number, o: { lunge: boolean; c: Contact | null }, left: number) {
    return i === 0 && o.lunge && !!o.c && left < 0.35;
  }
}

const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
/** 拍子模型：+y 是拍头、+z 是拍面；frame() 的 x 是拍头、z 是拍面 */
const TO_RACKET = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -PI / 2);

function euler(q: THREE.Quaternion, x: number, y: number, z: number) {
  q.setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
}

const mixAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

const M = new THREE.Matrix4();
/** 以 x 轴 = dir、z 轴 ≈ face 的坐标系 */
function frame(dir: THREE.Vector3, face: THREE.Vector3) {
  const x = dir.clone().normalize();
  const z = face.clone().addScaledVector(x, -face.dot(x));
  if (z.lengthSq() < 1e-8) z.set(0, 0, 1).addScaledVector(x, -x.z);
  z.normalize();
  const y = z.clone().cross(x);
  return new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(x, y, z));
}

/** 两段肢体：返回上段、下段的方向，和关节的转轴（像门的合页，两段共用，不会翻面） */
function bend2(from: THREE.Vector3, to: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  const line = to.clone().sub(from);
  const d = clamp(line.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.0005);
  line.normalize();
  const side = pole.clone().addScaledVector(line, -pole.dot(line));
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1).addScaledVector(line, -line.z);
  side.normalize();
  const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const elbow = line.clone().multiplyScalar(l1 * cos).addScaledVector(side, l1 * Math.sqrt(1 - cos * cos));
  const end = line.clone().multiplyScalar(d);
  return [elbow.clone().normalize(), end.sub(elbow).normalize(), line.cross(side).normalize()];
}

/** 把骨头（静止方向 axis）转到 dir，其余的扭转尽量跟着父骨 */
function aimBone(axis: THREE.Vector3, dir: THREE.Vector3, parent: THREE.Quaternion) {
  const now = axis.clone().applyQuaternion(parent);
  return new THREE.Quaternion().setFromUnitVectors(now, dir).multiply(parent);
}

/** 腿：静止方向 axis 转到 dir，合页对上 hinge。静止时腿朝下、膝盖朝前，合页就是 −x */
function aimHinge(axis: THREE.Vector3, dir: THREE.Vector3, hinge: THREE.Vector3) {
  return frame(dir, hinge).multiply(frame(axis, HINGE).invert());
}
const HINGE = new THREE.Vector3(0, -1, 0).cross(new THREE.Vector3(0, 0, 1));

/** 从 from 到 to，绕 axis 方向差了多少扭转 */
function twistAbout(dir: THREE.Vector3, from: THREE.Quaternion, to: THREE.Quaternion, _axis: THREE.Vector3) {
  const a = V(0, 0, 1).applyQuaternion(from);
  const b = V(0, 0, 1).applyQuaternion(to);
  a.addScaledVector(dir, -a.dot(dir));
  b.addScaledVector(dir, -b.dot(dir));
  if (a.lengthSq() < 1e-4 || b.lengthSq() < 1e-4) return 0;
  a.normalize();
  b.normalize();
  return Math.atan2(a.clone().cross(b).dot(dir), a.dot(b));
}

type Tuple = [number, number, number];
const mix3 = (a: Tuple, b: Tuple, t: number): Tuple => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** 关键姿势里拍子的朝向（胸口坐标 → 人的坐标，右手在 −x） */
function turned(k: Key): THREE.Quaternion {
  return (k.q ??= frame(V(-k.head[0], k.head[1], k.head[2]), V(-k.face[0], k.face[1], k.face[2])));
}

function mixKey(a: Key, b: Key, t: number): Key {
  return {
    t: 0,
    hand: mix3(a.hand, b.hand, t),
    head: a.head,
    face: a.face,
    q: turned(a).clone().slerp(turned(b), t),
    off: mix3(a.off, b.off, t),
    twist: mix(a.twist, b.twist, t),
    bend: mix(a.bend, b.bend, t),
    lean: mix(a.lean, b.lean, t),
    sink: mix(a.sink, b.sink, t),
  };
}

function blend(now: Key, to: Key, t: number) {
  Object.assign(now, mixKey(now, to, clamp(t)));
}
