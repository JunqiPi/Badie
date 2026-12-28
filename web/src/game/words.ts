// 每一分结束后的一句话：为什么赢、为什么输，顺便教一点真羽毛球。英文原文就是译文的 key

import type { Reason } from './match.ts';
import type { Ratings } from './ratings.ts';
import type { Intent, Stroke } from './strokes.ts';

export const strokeName: Record<Stroke, string> = {
  'serve-low': 'Short serve', 'serve-high': 'High serve', clear: 'High clear', smash: 'Smash', 'jump-smash': 'Jump smash', drop: 'Drop',
  drive: 'Drive', push: 'Push', kill: 'Net kill', lift: 'Lift', net: 'Net shot', block: 'Soft block',
};

export const ratingName: Record<keyof Ratings, string> = {
  power: 'Smash', speed: 'Speed', stamina: 'Stamina', touch: 'Touch', defence: 'Defence', craft: 'Deception', jump: 'Jump',
};

/** 三种打法都会了以后，每隔几分教一样更细的：[键盘和鼠标, 手指] */
export const tips: [string, string][] = [
  ['Hold A or D as you hit to pick a side. W goes deeper, S shorter.', 'Slide your left thumb to pick a side before you hit.'],
  ['Your shot is in the air: W takes the net, S drops back to smash.', 'Your shot is in the air: slide up to take the net, down to drop back.'],
  ['Space holds the shuttle. Change direction and they run the wrong way.', 'Tap Hold to keep the shuttle, change direction, and they run the wrong way.'],
  ['Wait on the side you expect. Guess right and you get there sooner.', 'Wait on the side you expect. Guess right and you get there sooner.'],
];

/** 教学：三种球各会怎样 */
export const lessons: Record<Intent, string> = {
  deep: 'Sends it to the back of the court',
  attack: 'Hits it down hard',
  soft: 'Drops it short over the net',
};

/** 每个键干什么：[键, 说明] */
export const controls: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'Where it lands. While your shot is in the air, where you wait.'],
  [['J'], 'Smash, push or net kill'],
  [['K'], 'Drop, net shot or block'],
  [['L'], 'Clear or lift. Add W for flat and fast, S for high and slow.'],
  [['Space'], 'Hold the shuttle a moment. Change direction and they go the wrong way.'],
  [['Mouse'], 'Point at a spot, click to hit. Right-click to hold.'],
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
  whiff: ['They missed it.', 'You didn’t swing in time.'],
  'short-clear': ['Their clear came up short. That’s the one to smash.', 'Your clear came up short, and they smashed it.'],
  cut: ['They lifted it flat, and you cut it off.', 'You lifted it flat, and they cut it off. Go higher.'],
  fooled: ['They went the wrong way.', 'You went the wrong way.'],
  stretched: ['You had them at full stretch, and they missed.', 'You were at full stretch. A high lift buys time.'],
};
