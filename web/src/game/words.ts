// 游戏里的字。英文原文就是译文的 key。得分以后只写一个词，提示能在菜单里关（Progress.hints）

import type { CupId } from './cup.ts';
import type { DrillId, Fault } from './drills.ts';
import type { Reason } from './match.ts';
import type { Ratings } from './ratings.ts';
import type { Intent, Stroke } from './strokes.ts';

export const strokeName: Record<Stroke, string> = {
  'serve-low': 'Low serve', 'serve-high': 'High serve', clear: 'High clear', smash: 'Smash', 'jump-smash': 'Jump smash', drop: 'Drop',
  drive: 'Drive', push: 'Push', kill: 'Net kill', lift: 'Lift', net: 'Net shot', block: 'Block shot',
};

export const ratingName: Record<keyof Ratings, string> = {
  power: 'Smash', speed: 'Speed', stamina: 'Stamina', touch: 'Control', defence: 'Reflexes', craft: 'Deception', jump: 'Vertical',
};

/** 训练：叫什么、怎么算进 */
export const drillName: Record<DrillId, string> = {
  smash: 'Smash', net: 'Net shot', drop: 'Drop and clear', block: 'Smash defense', corners: 'Footwork', rally: 'Rally', hold: 'Hold', leap: 'Jump smash',
};
export const drillLine: Record<DrillId, string> = {
  smash: 'Smash into the lane',
  net: 'Net shot into the box',
  drop: 'Drop short, clear deep',
  block: 'Block the smash into the box',
  corners: 'Reach all six corners',
  rally: '20 shots without a miss',
  hold: 'Hold, then hit the box',
  leap: 'Jump, then smash',
};
/** 没进：差在哪 */
export const faultLine: Record<Fault, string> = {
  miss: 'Miss', net: 'Into the net', out: 'Out', side: 'Other side', line: 'Closer to the line', short: 'Shorter', deep: 'Deeper', jump: 'Jump first', hold: 'Hold it first', smash: 'Swipe down to smash',
};

/** 三种打法都会了以后，每隔几分教一样：[键盘和鼠标, 手指] */
export const tips: [string, string][] = [
  ['A and D aim left and right. W deep, S short.', 'Left thumb aims, right thumb hits'],
  ['Press Space to hold your shot', 'Press and hold to delay your shot'],
  ['Right-click to jump, then drag down to smash', 'Tap Jump, then swipe down to smash'],
  ['Jump smashes cost more stamina', 'Jump smashes cost more stamina'],
  ['The arc under your feet is your stamina', 'The arc under your feet is your stamina'],
  ['After you hit, swipe up for the net or down to drop back', 'After you hit, swipe up for the net or down to drop back'],
];
/** 其中讲跳杀的两条：弹跳没练够的人先不教 */
export const jumpTips = tips.slice(2, 4);

/** 手机上选了“斜着滑”的人，第一条换成这个 */
export const slideTip = 'Swipe left or right to aim';

/** 教学：三种球各会怎样 */
export const lessons: Record<Intent, string> = {
  deep: 'Deep to the back',
  attack: 'Steep and fast',
  soft: 'Just over the net',
};

/** 菜单里的说明。键的位置写手势的，画成手势 */
export const controls: [('up' | 'down' | 'tap' | 'jump') | string[], string][] = [
  ['up', 'Clear or lift'],
  ['down', 'Smash, push or net kill'],
  ['tap', 'Drop, net shot or block'],
  ['jump', 'Hold to jump, then swipe down: jump smash'],
  [['W', 'A', 'S', 'D'], 'Aim: left, right, deep, short'],
  [['Space'], 'Hold your shot'],
  [['E'], 'Jump (same as right button)'],
];

/** 这一分怎么结束的：一个词。谁得分看颜色和前面那格，这里不解释、不教 */
export const because: Record<Reason, string> = {
  ace: 'Ace', smash: 'Smash', 'jump-smash': 'Jump smash', kill: 'Net kill', cut: 'Intercepted', drop: 'Net play', body: 'Body shot',
  fooled: 'Deception', 'wrong-foot': 'Wrong-footed', 'long-run': 'Open court', winner: 'Winner', 'short-clear': 'Short clear',
  'into-net': 'Into the net', out: 'Out', whiff: 'Miss', stretched: 'Forced error', tired: 'Low stamina', spent: 'Low stamina', landing: 'Block shot',
};

export const cupName: Record<CupId, string> = { city: 'City Cup', national: 'National Cup', masters: 'Masters Cup' };
/** 第几轮：0 八强，1 四强，2 决赛 */
export const roundName = ['Quarterfinal', 'Semifinal', 'Final'];
