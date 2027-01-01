// 新手关：教练喂球，一样一样学，每样自己打对了才往下走。第一次球到面前停住等你，第二次照正常速度来。
// 这里只管学到哪、教练下一拍打什么、时间走多快；写什么字、画什么手势是界面的事。iPhone 版照这个文件搬

import type { Coach, Feed, GameEvent, Match } from './match.ts';
import { JUMP_FROM } from './ratings.ts';
import type { Rival, Skill } from './rivals.ts';
import type { Dir } from './input.ts';
import type { Side } from './body.ts';
import type { Vec } from './physics.ts';
import type { Stroke } from './strokes.ts';

/** serve 发球、deep 高远、soft 放网、attack 杀球、side 左右、spot 落点、pick 选一种、hold 停顿、block 挡杀球、stand 封网、jump 跳杀 */
export type Step = 'serve' | 'deep' | 'soft' | 'attack' | 'side' | 'spot' | 'pick' | 'hold' | 'block' | 'stand' | 'jump' | 'end';
/** 每样要打对几次 */
const NEED: Record<Step, number> = { serve: 1, deep: 2, soft: 2, attack: 2, side: 2, spot: 2, pick: 0, hold: 1, block: 1, stand: 1, jump: 1, end: 0 };
/** 一样东西这么多次没做对就先过去，不把人卡在这儿 */
const PATIENCE = 5;

/** 现在该做的动作 */
export type Move = 'serve' | 'up' | 'down' | 'tap' | 'left' | 'right' | 'spot' | 'hold' | 'jump' | 'stand';

/** 怎么选落点（手机）：slide 斜着滑，pad 按小球场，both 两种都行（还没选过） */
export type Steer = 'slide' | 'pad' | 'both';

export class Course implements Coach {
  readonly steps: Step[];
  at = 0;
  got = 0;
  private match: Match;
  /** 球到面前停住等你：头一次，或者刚才没打对 */
  private gentle = true;
  private wrong = 0;
  private fed = 0;
  private stood = false;
  /** 教练刚打过来的是什么球 */
  private theirs: Stroke | null = null;
  private swing = { side: 0, spot: false };

  constructor(match: Match, touch: boolean) {
    this.match = match;
    this.steps = ['serve', 'deep', 'soft', 'attack', 'side', 'spot', ...(touch ? (['pick'] as const) : []), 'hold', 'block', 'stand', 'jump', 'end'];
  }

  get step(): Step {
    return this.steps[this.at];
  }
  get need() {
    return NEED[this.step];
  }

  // ———— 教练

  get serves(): Side {
    return this.step === 'serve' ? 1 : -1;
  }

  feed(at: Vec | null): Feed | null {
    const s = this.fed % 2 ? 1 : -1;
    const high = (r: number, d: number): Feed => ({ intent: 'deep', aim: 0, target: { r: r * s, d }, deep: -1 });
    switch (this.step) {
      // 最后一记跳杀不接了，让它落地
      case 'end':
        return at ? null : high(0.3, 4.4);
      case 'soft':
        return { intent: 'soft', aim: 0.4 * s };
      case 'attack':
        return high(0.5, 3.7);
      case 'block':
        // 给他高的他才杀得下来；低的就再放一个，让人挑高
        return at && at.y > 1.9 ? { intent: 'attack', aim: 0 } : { intent: 'soft', aim: 0.2 * s };
      case 'stand':
        return at ? { intent: 'soft', aim: 0 } : high(0.3, 4.4);
      case 'jump':
      case 'hold':
        return high(0.2, 4.2);
      default:
        return high(0.7, 4.9);
    }
  }

  // ———— 学的人

  /** 出手之前：往哪边打的（自己选的才算，−1…1），是不是选了落点 */
  swung(side: number, spot: boolean) {
    this.swing = { side, spot };
  }

  /** 球飞过去的时候挪站位 */
  moved(dir: Dir) {
    if (dir.y > 0.3) this.stood = true;
  }

  /** 该往哪边打：先左后右 */
  get want() {
    return this.got === 0 ? -1 : 1;
  }

  /** 现在该做什么 */
  get move(): Move | null {
    const smashed = this.theirs === 'smash' || this.theirs === 'jump-smash';
    const mine = this.match.phase === 'rally' && this.match.hitter === -1;
    switch (this.step) {
      case 'serve':
        return 'serve';
      case 'deep':
        return 'up';
      case 'soft':
        return 'tap';
      case 'attack':
        return 'down';
      case 'side':
        return this.want < 0 ? 'left' : 'right';
      case 'spot':
        return 'spot';
      // 这一拍停不了、跳不了（球太低、人还没站好）：照平常打回去，等下一拍
      case 'hold':
        return this.match.me.held || !this.can ? 'up' : 'hold';
      case 'jump':
        return this.match.me.leap ? 'down' : this.can ? 'jump' : 'up';
      case 'block':
        return mine && smashed ? 'tap' : 'up';
      // 自己的球飞过去的时候才挪得了站位；球在这边就先打回去
      case 'stand':
        return this.stood ? 'tap' : this.match.hitter === 1 && this.match.phase === 'rally' ? 'stand' : 'up';
      default:
        return null;
    }
  }

  /** 停在那儿等的是停顿、起跳：别的动作先不收 */
  waits = false;
  /** 小球场只在教它的时候出来，别的时候让出地方 */
  get pad() {
    return this.step === 'spot' || this.step === 'pick';
  }
  /** 选过用哪种方式定落点了 */
  get picked() {
    return this.at > this.steps.indexOf('pick');
  }

  /** 现在教的这一下，这一拍做不做得了。停住的那一刻定下来，一拍里不变 */
  private can = true;
  private asked = -1;
  private check() {
    const m = this.match;
    if (this.asked === this.fed) return;
    this.asked = this.fed;
    this.can = this.step === 'hold' ? m.lingers : this.step === 'jump' ? m.canJump : true;
  }

  /** 每帧问一次：时间走多快。停住等人的时候告诉比赛，什么时候按都算正好 */
  speed(): number {
    const m = this.match;
    m.patient = this.waits = false;
    if (this.step === 'pick') return m.phase !== 'rally' || m.since > 0.35 ? 0 : 1;
    if (this.step === 'end') return m.phase === 'rally' || (m.phase === 'dead' && m.wait > 0.35) ? 1 : 0;
    if (m.phase !== 'rally') return 1;
    if (m.hitter === 1) {
      if (this.step === 'stand' && !this.stood && m.since > 0.24) return m.since > 0.34 ? 0 : 0.4;
      return 1;
    }
    const { due } = m;
    if (due === null) return 1;
    // 起跳、停顿都要早一点定：离击球还有一段就停住等他按
    const early = this.step === 'jump' ? !m.me.leap && 0.64 : this.step === 'hold' && !m.me.held && 0.3;
    if (early && due < early + 0.2) {
      if (due >= early) return 0.4;
      this.check();
      this.waits = this.can;
      if (this.can) return 0;
    }
    if (!this.gentle || due >= 0.5) return 1;
    const slow = due < 0.06 ? 0 : Math.max(0.14, (due - 0.06) / 0.44);
    m.patient = slow === 0;
    return slow;
  }

  /** 场上出了什么事。'good' = 做对了一次，'again' = 打了，但不是现在教的这样 */
  take(e: GameEvent): 'good' | 'again' | null {
    if (e.type === 'swing' && e.side === 1 && e.miss) this.gentle = true;
    if (e.type === 'point' && e.to === -1) {
      this.gentle = true;
      this.stood = false;
    }
    if (e.type !== 'hit') return null;
    if (e.side === -1) {
      this.theirs = e.shot.stroke;
      this.fed++;
      return null;
    }
    const step = this.step;
    const { intent, stroke } = e.shot;
    const { side, spot } = this.swing;
    // 挡杀球那一步，先挑一个高的给他，不算做错
    const lifting = step === 'block' && this.theirs !== 'smash' && this.theirs !== 'jump-smash';
    const ok = step === 'serve' ? true
      : step === 'deep' || step === 'soft' || step === 'attack' ? intent === step
      : step === 'side' ? Math.sign(side) === this.want
      : step === 'spot' ? spot
      : step === 'hold' ? e.held
      : step === 'block' ? !lifting
      : step === 'stand' ? this.stood
      : step === 'jump' ? stroke === 'jump-smash' : false;
    const early = step === 'stand' && !this.stood;
    this.swing = { side: 0, spot: false };
    this.stood = false;
    if (step === 'pick' || step === 'end' || lifting || early) return null;
    if (!ok && !this.can && this.asked === this.fed) return null;
    this.gentle = !ok;
    if (ok) this.got++;
    else this.wrong++;
    if (this.got >= NEED[step] || this.wrong >= PATIENCE) this.next();
    return ok ? 'good' : 'again';
  }

  next() {
    if (this.step === 'end') return;
    this.at++;
    this.got = this.wrong = 0;
    this.gentle = this.can = true;
    this.asked = -1;
  }
}

/** 教练：谁都行，但是哪儿都跑得到、手稳、不使坏 */
export const teacher = (rival: Rival): Rival => ({
  ...rival,
  skill: { ...rival.skill, agility: 1.5, reaction: 0.14, stamina: 4, spread: 0.3, touch: 1, defence: 1, eager: 0.9, sense: 0, reads: 0, hold: 0, jump: 0, strength: 1.05, smash: 72 },
});

/** 学的人：打自己的球，手稳一点，不容易累；跳杀先借给他试一次 */
export const pupil = (s: Skill): Skill => ({
  ...s, stamina: Math.max(s.stamina, 4), spread: Math.min(s.spread, 0.7), agility: Math.max(s.agility, 0.9), strength: Math.max(s.strength ?? 0, 0.95), jump: Math.max(s.jump, ((JUMP_FROM - 45) / 54) * 0.55 + 0.05),
});
