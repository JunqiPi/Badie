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

/** 三种打法都会了以后，每隔几分教一样更细的 */
export const tips = [
  'Hold and drag to pick the exact spot. Let go to hit.',
  'Move the spot at the last moment and they go the wrong way.',
  'While your shot is in the air, drag to choose where you wait.',
];

/** 教学：怎么划、会怎样 */
export const lessons: Record<Intent, [string, string]> = {
  deep: ['Swipe up', 'Sends it to the back of the court'],
  attack: ['Swipe down', 'Hits it down hard'],
  soft: ['Tap', 'Drops it short over the net'],
};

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
  stretched: ['You had them at full stretch, and they missed.', 'You were at full stretch. A high lift buys time.'],
};
