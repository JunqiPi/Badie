// 每一分结束后的一句话：为什么赢、为什么输，顺便教一点真羽毛球。英文原文就是译文的 key

import type { CupId } from './cup.ts';
import type { DrillId, Fault } from './drills.ts';
import type { Reason } from './match.ts';
import type { Ratings } from './ratings.ts';
import type { Intent, Stroke } from './strokes.ts';

export const strokeName: Record<Stroke, string> = {
  'serve-low': 'Short serve', 'serve-high': 'High serve', clear: 'High clear', smash: 'Smash', 'jump-smash': 'Jump smash', drop: 'Drop',
  drive: 'Drive', push: 'Push', kill: 'Net kill', lift: 'Lift', net: 'Net shot', block: 'Soft block',
};

export const ratingName: Record<keyof Ratings, string> = {
  power: 'Smash', speed: 'Speed', stamina: 'Stamina', touch: 'Control', defence: 'Reaction', craft: 'Deception', jump: 'Jump',
};

/** 训练：叫什么、怎么算进 */
export const drillName: Record<DrillId, string> = {
  smash: 'Smash', net: 'Net shot', drop: 'Drop and clear', block: 'Smash return', corners: 'Six corners', rally: 'Long rally', hold: 'Hold and switch', leap: 'Jump smash',
};
export const drillLine: Record<DrillId, string> = {
  smash: 'Smash into the lit lane.',
  net: 'Drop it into the box, tight to the net.',
  drop: 'Drop it short or clear it deep. The box shows which.',
  block: 'Meet the smash and drop it into the box.',
  corners: 'Get to every corner and send it back in.',
  rally: 'Keep one shuttle going for twenty shots.',
  hold: 'Hold the shuttle first, then hit it into the box.',
  leap: 'Jump first, then smash into the lit lane.',
};
/** 没进：差在哪 */
export const faultLine: Record<Fault, string> = {
  miss: 'Missed it', net: 'Into the net', out: 'Out', side: 'Other side', line: 'Closer to the line', short: 'Shorter', deep: 'Deeper', jump: 'Jump first', hold: 'Hold it first', smash: 'Slide down to smash',
};

/** 三种打法都会了以后，每隔几分教一样：[键盘和鼠标, 手指] */
export const tips: [string, string][] = [
  ['Hold A or D to send it to a side. W goes deep, S goes short.', 'Left thumb on the small court picks the spot. Right thumb hits.'],
  ['Press Space to hold the shuttle. They move first, then you hit.', 'Press and hold to keep the shuttle. They move first, then you hit.'],
  ['On a high ball, hold the right button to jump, then slide down for a jump smash.', 'On a high ball, tap Take off, then slide down for a jump smash.'],
  ['A jump smash costs energy and you land late. If it comes back short, you may not get there.', 'A jump smash costs energy and you land late. If it comes back short, you may not get there.'],
  ['The arc under your feet is your energy. When it runs low, shots drift out, so aim further inside.', 'The arc under your feet is your energy. When it runs low, shots drift out, so aim further inside.'],
  ['Your shot is in the air: slide up to take the net, down to drop back.', 'Your shot is in the air: slide up to take the net, down to drop back.'],
];
/** 其中讲跳杀的两条：弹跳没练够的人先不教 */
export const jumpTips = tips.slice(2, 4);

/** 手机上选了“斜着滑”的人，第一条换成这个 */
export const slideTip = 'Slide toward a side and the shuttle goes there.';

/** 教学：三种球各会怎样 */
export const lessons: Record<Intent, string> = {
  deep: 'Sends it to the back of the court',
  attack: 'Hits it down hard',
  soft: 'Drops it short over the net',
};

/** 菜单里的说明。键的位置写手势的，画成手势 */
export const controls: [('up' | 'down' | 'tap' | 'jump') | string[], string][] = [
  ['up', 'Clear or lift'],
  ['down', 'Smash, push or net kill'],
  ['tap', 'Drop, net shot or block'],
  ['jump', 'Hold to jump on a high ball, then slide down: jump smash'],
  [['W', 'A', 'S', 'D'], 'Where it lands: A left, D right, W deep, S short'],
  [['Space'], 'Hold the shuttle a moment'],
  [['E'], 'Jump, if you have no right button'],
];

/** [我赢了这一分, 我输了这一分] */
export const because: Record<Reason, [string, string]> = {
  ace: ['They never reached the serve.', 'The serve got past you.'],
  'wrong-foot': ['They were already running back to the middle.', 'You were already running back to the middle.'],
  'long-run': ['Front corner, then back corner. Too far to run.', 'Front corner, then back corner. Too far to run.'],
  tired: ['Their legs were gone. All that running paid off.', 'Your legs were gone. A high clear buys time to recover.'],
  smash: ['A clean smash. No time to get a racket on it.', 'That smash was too quick. Keep the shuttle low and they can’t smash.'],
  'jump-smash': ['You took it in the air. The angle did the rest.', 'You gave them height to jump. Drop it short instead.'],
  kill: ['Loose at the net, and you were there first.', 'Too high over the net. They were waiting for it.'],
  drop: ['They were waiting deep. You played it short.', 'You were waiting deep. They played it short.'],
  body: ['Straight at the body. No room to swing.', 'Straight at the body. No room to swing.'],
  winner: ['They couldn’t get there.', 'You couldn’t get there.'],
  'into-net': ['They hit it into the net.', 'Into the net. Swing when the ring closes.'],
  out: ['They hit it out.', 'Out. Aim a little inside the line.'],
  spent: ['Worn out. Their shot drifted out.', 'Worn out, and it drifted out. Aim further inside the line.'],
  landing: ['They jumped to smash, and landed too late to reach the net.', 'You jumped to smash, and landed too late to reach the net. Keep your feet down and you get there.'],
  whiff: ['They missed it.', 'You didn’t swing in time.'],
  'short-clear': ['Their clear came up short. That’s the one to smash.', 'Your clear came up short, and they smashed it.'],
  cut: ['They lifted it flat, and you cut it off.', 'You lifted it flat, and they cut it off. Go higher.'],
  fooled: ['They went the wrong way.', 'You went the wrong way.'],
  stretched: ['You had them at full stretch, and they missed.', 'You were at full stretch. A high lift buys time.'],
};

export const cupName: Record<CupId, string> = { city: 'City Cup', national: 'National Cup', masters: 'Masters Cup' };
/** 第几轮：0 八强，1 四强，2 决赛 */
export const roundName = ['Quarterfinal', 'Semifinal', 'Final'];
