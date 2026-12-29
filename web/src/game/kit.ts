// 装备：便宜的只做取舍，好球拍样样不弱，但差得不多；球鞋都是取舍；球衣只换样子。都用点数换：打球挣的，或者买的。
// 价钱在数据库里也有一份（迁移里的 game_items），arena.test.ts 会比对

import type { Ratings } from './ratings.ts';

export interface Racket {
  id: string;
  name: string;
  line: string;
  add: Partial<Ratings>;
  frame: string;
  /** 拍框上下两截和锥帽的颜色 */
  accent: string;
  grip: string;
  price: number;
}

/**
 * 三档：起步的一项不加；500 的有一头强、一头弱，加起来多 7；2500 的样样不弱，加起来多 22（七项一共，不是每一项）。
 * 再好的球拍也就差这么多，手感差得多的是线和磅数（strings.ts）。
 * 头重的杀得重、防守慢半拍；头轻的反过来；中杆硬的准、软的省力
 */
export const RACKETS: Racket[] = [
  { id: 'even', name: 'Even', line: 'Balanced. No strong side, no weak side.', add: {}, frame: '#d4f33f', accent: '#17140f', grip: '#ffffff', price: 0 },
  { id: 'hammer', name: 'Hammer', line: 'Head-heavy. Bigger smash, slower defence.', add: { power: 10, defence: -3 }, frame: '#e5383b', accent: '#ffe36e', grip: '#17140f', price: 500 },
  { id: 'feather', name: 'Feather', line: 'Head-light. Quick in defence, less behind the smash.', add: { defence: 10, power: -3 }, frame: '#8fcdf7', accent: '#ffffff', grip: '#ffffff', price: 500 },
  { id: 'needle', name: 'Needle', line: 'Stiff shaft. Precise, but you do all the work.', add: { touch: 10, stamina: -3 }, frame: '#7b5cff', accent: '#ff9ac4', grip: '#17140f', price: 500 },
  { id: 'whip', name: 'Whip', line: 'Soft shaft. Easy length, less control.', add: { power: 5, stamina: 6, touch: -4 }, frame: '#ff8a3d', accent: '#17324d', grip: '#ffc98f', price: 500 },
  { id: 'anvil', name: 'Anvil', line: 'Head-heavy without the slow defence. A smash you can hear outside.', add: { power: 13, jump: 5, touch: 3, defence: 1 }, frame: '#2b2733', accent: '#ff7d6b', grip: '#ff7d6b', price: 2500 },
  { id: 'dart', name: 'Dart', line: 'So light you forget it’s there. First to every shuttle.', add: { defence: 10, speed: 6, touch: 3, craft: 3 }, frame: '#ffffff', accent: '#7b5cff', grip: '#8fcdf7', price: 2500 },
  { id: 'quill', name: 'Quill', line: 'Writes the shuttle onto the line.', add: { touch: 12, craft: 7, stamina: 3 }, frame: '#1f8f88', accent: '#ffe36e', grip: '#ffffff', price: 2500 },
  { id: 'gold', name: 'Goldie', line: 'Plays like the Even. Looks like a trophy.', add: {}, frame: '#ffc93c', accent: '#ffffff', grip: '#17140f', price: 800 },
  { id: 'candy', name: 'Candy', line: 'Plays like the Even. Pink all the way down.', add: {}, frame: '#ff9ac4', accent: '#9fe8c3', grip: '#ff5f8f', price: 800 },
];

export interface Shoes {
  id: string;
  name: string;
  line: string;
  add: Partial<Ratings>;
  color: string;
  /** 鞋头、侧面那道和后跟 */
  accent: string;
  /** 鞋底最下面一层 */
  gum: string;
  price: number;
}

export const SHOES: Shoes[] = [
  { id: 'court', name: 'Classic', line: 'Does everything well enough.', add: {}, color: '#ffffff', accent: '#17324d', gum: '#e0a15e', price: 0 },
  { id: 'grip', name: 'Sticky', line: 'Quicker first step, harder on the legs.', add: { speed: 4, stamina: -6 }, color: '#d4f33f', accent: '#17140f', gum: '#ff7d6b', price: 400 },
  { id: 'cushion', name: 'Cushion', line: 'Fresh legs late in the match, a touch slower.', add: { stamina: 7, speed: -3 }, color: '#a8d8ff', accent: '#ffffff', gum: '#ffb3cf', price: 400 },
  { id: 'spring', name: 'Spring', line: 'More height on the jump, less feel for the floor.', add: { jump: 8, defence: -3 }, color: '#ff7d6b', accent: '#ffe36e', gum: '#17324d', price: 400 },
  { id: 'berry', name: 'Berry', line: 'Plays like the Classic. Purple with a mint sole.', add: {}, color: '#7b5cff', accent: '#ff9ac4', gum: '#9fe8c3', price: 600 },
];

/** 球衣上的花：fade 网点渐变，sash 斜襟，chevron 人字，halves 左右两色，stripes 竖条，bolt 折线，hoops 横条，panel 侧面拼色，tiger 虎纹，koi 锦鲤，stars 星点 */
export const PRINTS = ['plain', 'fade', 'sash', 'chevron', 'halves', 'stripes', 'bolt', 'hoops', 'panel', 'tiger', 'koi', 'stars'] as const;
export type Print = (typeof PRINTS)[number];

export interface Shirt {
  id: string;
  name: string;
  shirt: string;
  /** 花的颜色 */
  dye: string;
  print: Print;
  trim: string;
  shorts: string;
  price: number;
}

/** 'own' = 球员自己的那一身。配色照大家公认好看的那几类来：斜襟、人字、左右两色、天蓝竖条、网点渐变 */
export const SHIRTS: Shirt[] = [
  { id: 'own', name: 'Own colours', shirt: '', dye: '', print: 'plain', trim: '', shorts: '', price: 0 },
  { id: 'sash', name: 'Red sash', shirt: '#ffffff', dye: '#e5383b', print: 'sash', trim: '#e5383b', shorts: '#ffffff', price: 150 },
  { id: 'sky', name: 'Sky stripes', shirt: '#ffffff', dye: '#8fcdf7', print: 'stripes', trim: '#17324d', shorts: '#17324d', price: 150 },
  { id: 'orange', name: 'Orange crush', shirt: '#ff8a3d', dye: '#ffc68c', print: 'chevron', trim: '#ffffff', shorts: '#ffffff', price: 150 },
  { id: 'halves', name: 'Half and half', shirt: '#ff7d6b', dye: '#17324d', print: 'halves', trim: '#ffffff', shorts: '#17324d', price: 150 },
  { id: 'mint', name: 'Mint fade', shirt: '#9fe8c3', dye: '#1f8f88', print: 'fade', trim: '#ffffff', shorts: '#14504f', price: 150 },
  { id: 'sunset', name: 'Sunset', shirt: '#ffd08a', dye: '#ff5f8f', print: 'fade', trim: '#5a2a6b', shorts: '#5a2a6b', price: 150 },
  { id: 'lavender', name: 'Lavender', shirt: '#c8beff', dye: '#6b4dff', print: 'panel', trim: '#ffffff', shorts: '#2d2366', price: 150 },
  { id: 'jade', name: 'Jade bolt', shirt: '#0f9a6a', dye: '#d4f33f', print: 'bolt', trim: '#d4f33f', shorts: '#ffffff', price: 150 },
  { id: 'bee', name: 'Bumblebee', shirt: '#ffd23f', dye: '#2b2733', print: 'hoops', trim: '#17140f', shorts: '#17140f', price: 150 },
  { id: 'ink', name: 'Black and lime', shirt: '#17140f', dye: '#d4f33f', print: 'chevron', trim: '#d4f33f', shorts: '#17140f', price: 150 },
  { id: 'tiger', name: 'Tiger', shirt: '#ff9a3d', dye: '#2b2733', print: 'tiger', trim: '#ffffff', shorts: '#17140f', price: 300 },
  { id: 'koi', name: 'Koi', shirt: '#ffffff', dye: '#ff5a3c', print: 'koi', trim: '#17140f', shorts: '#ffffff', price: 300 },
  { id: 'stars', name: 'Night sky', shirt: '#2d2366', dye: '#ffe36e', print: 'stars', trim: '#ff9ac4', shorts: '#2d2366', price: 300 },
];

/** 赢了以后跳什么。动作在 cheers.bin 里，音乐在 tunes.ts 里，三处的 id 一样 */
export interface Cheer {
  id: string;
  name: string;
  line: string;
  price: number;
}
export const CHEERS: Cheer[] = [
  { id: 'monkey', name: 'Monkey', line: 'Scoop left, scoop right, shake it all out.', price: 0 },
  { id: 'trophy', name: 'Trophy', line: 'Knees in, racket up, hold that cup.', price: 0 },
  { id: 'dino', name: 'Dino', line: 'Tiny arms. Big roar.', price: 150 },
  { id: 'strut', name: 'Strut', line: 'Right up to the camera and back again.', price: 150 },
];

export interface Outfit {
  player: string;
  racket: string;
  /** 球拍上穿的线和磅数 */
  string: string;
  tension: number;
  shoes: string;
  shirt: string;
  win: string;
  /** 自己捏的脸（features.ts 的 pack）；空的就是还没捏过 */
  face: string;
}

export const OUTFIT: Outfit = { player: 'you', racket: 'even', string: 'house', tension: 24, shoes: 'court', shirt: 'own', win: 'monkey', face: '' };
const find = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id) ?? list[0];
export const racketOf = (id: string) => find(RACKETS, id);
export const shoesOf = (id: string) => find(SHOES, id);
export const shirtOf = (id: string) => find(SHIRTS, id);
export const cheerOf = (id: string) => find(CHEERS, id);

/**
 * 打完一场挣多少点：打赢的分、对手多强、赢没赢，局越长越多。
 * 用比对手强很多的球员去打，点数少；以弱打强，点数多。换强的球员不会变成刷点机器
 */
export function earned(mine: number, victory: boolean, level: number, target: number, edge = 0) {
  const fair = Math.max(0.35, Math.min(1.6, 1 - edge * 0.03));
  return Math.round((mine * 3 + (victory ? (20 + level * 12) * (target / 11) ** 0.8 : 0)) * fair);
}
