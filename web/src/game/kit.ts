// 装备：球拍和球鞋只做取舍，加一项就要减一项，贵的不比便宜的强；球衣只换颜色。都用打球挣的点数换

import type { Ratings } from './ratings.ts';

export interface Racket {
  id: string;
  name: string;
  line: string;
  add: Partial<Ratings>;
  frame: string;
  grip: string;
  price: number;
}

/** 头重的杀得重、防守慢半拍；头轻的反过来；中杆硬的准、软的省力 */
export const RACKETS: Racket[] = [
  { id: 'even', name: 'Even', line: 'Balanced. No strong side, no weak side.', add: {}, frame: '#d4f33f', grip: '#ffffff', price: 0 },
  { id: 'hammer', name: 'Hammer', line: 'Head-heavy. Bigger smash, slower defence.', add: { power: 6, defence: -5 }, frame: '#ff7d6b', grip: '#17140f', price: 500 },
  { id: 'feather', name: 'Feather', line: 'Head-light. Quick in defence, less behind the smash.', add: { defence: 6, power: -5 }, frame: '#a8d8ff', grip: '#ffffff', price: 500 },
  { id: 'needle', name: 'Needle', line: 'Stiff shaft. Precise, but you do all the work.', add: { touch: 5, stamina: -5 }, frame: '#c8beff', grip: '#17140f', price: 500 },
  { id: 'whip', name: 'Whip', line: 'Soft shaft. Easy length, less control.', add: { power: 4, touch: -4 }, frame: '#ffc98f', grip: '#ffffff', price: 500 },
];

export interface Shoes {
  id: string;
  name: string;
  line: string;
  add: Partial<Ratings>;
  color: string;
  price: number;
}

export const SHOES: Shoes[] = [
  { id: 'court', name: 'Classic', line: 'Does everything well enough.', add: {}, color: '#ffffff', price: 0 },
  { id: 'grip', name: 'Sticky', line: 'Quicker first step, harder on the legs.', add: { speed: 4, stamina: -6 }, color: '#d4f33f', price: 400 },
  { id: 'cushion', name: 'Cushion', line: 'Fresh legs late in the match, a touch slower.', add: { stamina: 7, speed: -3 }, color: '#a8d8ff', price: 400 },
  { id: 'spring', name: 'Spring', line: 'More height on the jump, less feel for the floor.', add: { jump: 8, defence: -3 }, color: '#ff7d6b', price: 400 },
];

export interface Shirt {
  id: string;
  name: string;
  shirt: string;
  trim: string;
  shorts: string;
  price: number;
}

/** 'own' = 球员自己的那一身 */
export const SHIRTS: Shirt[] = [
  { id: 'own', name: 'Own colours', shirt: '', trim: '', shorts: '', price: 0 },
  { id: 'lime', name: 'Lime', shirt: '#d4f33f', trim: '#17140f', shorts: '#17140f', price: 150 },
  { id: 'coral', name: 'Coral', shirt: '#ff7d6b', trim: '#ffffff', shorts: '#ffffff', price: 150 },
  { id: 'sky', name: 'Sky', shirt: '#a8d8ff', trim: '#17140f', shorts: '#ffffff', price: 150 },
  { id: 'lavender', name: 'Lavender', shirt: '#c8beff', trim: '#17140f', shorts: '#17140f', price: 150 },
  { id: 'butter', name: 'Butter', shirt: '#ffe36e', trim: '#17140f', shorts: '#17140f', price: 150 },
  { id: 'mint', name: 'Mint', shirt: '#9fe8c3', trim: '#17140f', shorts: '#ffffff', price: 150 },
  { id: 'white', name: 'White', shirt: '#ffffff', trim: '#d22f35', shorts: '#d22f35', price: 150 },
  { id: 'ink', name: 'Ink', shirt: '#17140f', trim: '#d4f33f', shorts: '#17140f', price: 150 },
];

export interface Outfit {
  player: string;
  racket: string;
  shoes: string;
  shirt: string;
}

export const OUTFIT: Outfit = { player: 'you', racket: 'even', shoes: 'court', shirt: 'own' };
const find = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id) ?? list[0];
export const racketOf = (id: string) => find(RACKETS, id);
export const shoesOf = (id: string) => find(SHOES, id);
export const shirtOf = (id: string) => find(SHIRTS, id);

/**
 * 打完一场挣多少点：打赢的分、对手多强、赢没赢，局越长越多。
 * 用比对手强很多的球员去打，点数少；以弱打强，点数多。换强的球员不会变成刷点机器
 */
export function earned(mine: number, victory: boolean, level: number, target: number, edge = 0) {
  const fair = Math.max(0.35, Math.min(1.6, 1 - edge * 0.03));
  return Math.round((mine * 3 + (victory ? (20 + level * 12) * (target / 11) ** 0.8 : 0)) * fair);
}
