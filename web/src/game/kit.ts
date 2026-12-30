// 装备：便宜的只做取舍，好球拍样样不弱，但差得不多；球鞋都是取舍；球衣只换样子。都用点数换：打球挣的，或者买的。
// 价钱在数据库里也有一份（迁移里的 game_items），arena.test.ts 会比对

import type { Ratings } from './ratings.ts';

/** 外形（scene/frames.ts）：方框、破风、竹节、猫耳、尖牙、护甲、尾翼、翎毛、花、冰晶、灯泡、翅膀、闪电、龙角、星星 */
export type RacketForm = 'box' | 'blade' | 'node' | 'ears' | 'fang' | 'armor' | 'fin' | 'plume' | 'flower' | 'shard' | 'studs' | 'wing' | 'zig' | 'horn' | 'star';
/** 花纹（scene/racketpaint.ts） */
export type RacketPrint = 'spear' | 'halves' | 'slash' | 'candy' | 'brick' | 'scales' | 'crack' | 'flame' | 'petals' | 'brush' | 'facets' | 'nebula' | 'tabby' | 'bamboo' | 'tiles' | 'stripes';
/** 漆面：哑光、金属、珠光 */
export type RacketSkin = 'matte' | 'metal' | 'pearl';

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
  /** 0 普通，1 稀有，2 史诗，3 传说 */
  grade: number;
  /** 杀球带的特效，空的就是普通的。只好看，不影响球。特效只有手机版画 */
  burst: '' | 'flame' | 'bolt' | 'petal' | 'frost' | 'ink' | 'star';
  // ———— 下面这些只管长什么样，和 Kit.cs 一样；开了新画风（style.ts 的 POP）才画
  /** 空的是最平常的圆框 */
  form?: RacketForm;
  /** 空的是上下两截换色 */
  print?: RacketPrint;
  /** 空的是亮漆 */
  skin?: RacketSkin;
  /** 第三个颜色，空的是白 */
  third?: string;
  /** 会发亮的那个颜色，空的就用第三个颜色 */
  glow?: string;
}

/**
 * 四档：普通的有一头强、一头弱，加起来多 7（只换样子的一项不加）；稀有多 14，史诗多 22，传说多 25（七项一共，不是每一项），一项最多 13。
 * 再好的球拍也就差这么多，手感差得多的是线和磅数（strings.ts）。
 * 新手完美杀球要在 230–260 公里：普通和稀有的力量最多加 2，十点力量就差 39 公里。
 * 头重的杀得重、防守慢半拍；头轻的反过来；中杆硬的准、软的省力
 */
export const RACKETS: Racket[] = [
  { id: 'even', name: 'Balance', line: 'All-round', add: {}, frame: '#d4f33f', accent: '#17140f', grip: '#ffffff', price: 0, grade: 0, burst: '', print: 'slash', third: '#ffffff' },
  { id: 'hammer', name: 'Hammer', line: 'Head-heavy. More power, slower defense.', add: { power: 2, jump: 8, defence: -3 }, frame: '#e5383b', accent: '#ffe36e', grip: '#17140f', price: 500, grade: 0, burst: '', form: 'box' },
  { id: 'feather', name: 'Feather', line: 'Head-light. Faster defense, less power.', add: { defence: 10, power: -3 }, frame: '#8fcdf7', accent: '#ffffff', grip: '#ffffff', price: 500, grade: 0, burst: '', form: 'blade', print: 'spear', third: '#3a78d8' },
  { id: 'needle', name: 'Needle', line: 'Stiff shaft. More control, less power.', add: { touch: 10, stamina: -3 }, frame: '#7b5cff', accent: '#ff9ac4', grip: '#17140f', price: 500, grade: 0, burst: '', print: 'slash', third: '#ffffff' },
  { id: 'whip', name: 'Whip', line: 'Flexible shaft. Easy depth, less control.', add: { power: 2, stamina: 8, touch: -3 }, frame: '#ff8a3d', accent: '#17324d', grip: '#ffc98f', price: 500, grade: 0, burst: '', print: 'spear', third: '#ffe36e' },
  { id: 'gold', name: 'Goldie', line: 'Same stats as Balance', add: {}, frame: '#ffc93c', accent: '#ffffff', grip: '#17140f', price: 800, grade: 0, burst: '', skin: 'metal' },
  { id: 'candy', name: 'Candy', line: 'Same stats as Balance', add: {}, frame: '#ff9ac4', accent: '#ffffff', grip: '#9fe8c3', price: 800, grade: 0, burst: '', print: 'candy' },
  { id: 'comet', name: 'Comet', line: 'Slim frame. Quicker feet.', add: { speed: 8, defence: 4, stamina: 2 }, frame: '#22348c', accent: '#ffffff', grip: '#ffffff', price: 1200, grade: 1, burst: '', form: 'blade', print: 'spear', third: '#ff5a36' },
  { id: 'bamboo', name: 'Bamboo', line: 'Easy swing. Tires you less.', add: { stamina: 9, touch: 5 }, frame: '#7cc04b', accent: '#2f6b2f', grip: '#d9b27a', price: 1200, grade: 1, burst: '', form: 'node', print: 'bamboo', third: '#f3e6a8', skin: 'matte' },
  { id: 'brick', name: 'Brick', line: 'Solid frame. Good for blocking.', add: { defence: 9, stamina: 5 }, frame: '#c8452f', accent: '#f3dfc0', grip: '#3a3447', price: 1200, grade: 1, burst: '', form: 'box', print: 'brick', third: '#96301f', skin: 'matte' },
  { id: 'retro', name: 'Retro', line: 'A little of everything', add: { power: 2, touch: 4, defence: 4, stamina: 4 }, frame: '#f3e3c3', accent: '#c8452f', grip: '#7a4a2a', price: 1400, grade: 1, burst: '', print: 'stripes', third: '#e8a33d', skin: 'matte' },
  { id: 'tabby', name: 'Tabby', line: 'Playful. Better fakes.', add: { craft: 8, speed: 4, touch: 2 }, frame: '#ff9d3c', accent: '#7a3412', grip: '#fff3dc', price: 1500, grade: 1, burst: '', form: 'ears', print: 'tabby', third: '#ffc4cf' },
  { id: 'viper', name: 'Viper', line: 'Sharp at the net', add: { touch: 9, craft: 5 }, frame: '#1d9a5c', accent: '#0c3326', grip: '#d4f33f', price: 1600, grade: 1, burst: '', form: 'fang', print: 'scales', third: '#d4f33f' },
  { id: 'neon', name: 'Neon', line: 'Fast and tricky', add: { speed: 6, craft: 5, touch: 3 }, frame: '#1d1733', accent: '#ff2e93', grip: '#22e6ff', price: 1800, grade: 1, burst: '', form: 'blade', print: 'halves', third: '#22e6ff' },
  { id: 'disco', name: 'Disco', line: 'Lively. Great for fakes.', add: { craft: 10, speed: 7, jump: 5 }, frame: '#d6d9ea', accent: '#ff4fb0', grip: '#2b2240', price: 4000, grade: 2, burst: 'star', form: 'studs', print: 'tiles', third: '#5ad1ff', skin: 'metal', glow: '#ffffff' },
  { id: 'blossom', name: 'Blossom', line: 'Light and soft. Saves stamina.', add: { stamina: 8, touch: 8, craft: 6 }, frame: '#ffd3e2', accent: '#ff5c98', grip: '#ffffff', price: 4000, grade: 2, burst: 'petal', form: 'flower', print: 'petals', third: '#fff4f8', skin: 'pearl', glow: '#ffd23c' },
  { id: 'anvil', name: 'Anvil', line: 'Head-heavy. Big power, quick defense.', add: { power: 13, jump: 5, touch: 3, defence: 1 }, frame: '#2b2733', accent: '#ff5a2a', grip: '#ff7d6b', price: 4500, grade: 2, burst: 'flame', form: 'armor', print: 'crack', third: '#6b647c', skin: 'metal', glow: '#ffc23c' },
  { id: 'dart', name: 'Dart', line: 'Super light. Quick defense.', add: { defence: 10, speed: 6, touch: 3, craft: 3 }, frame: '#ffffff', accent: '#7b5cff', grip: '#8fcdf7', price: 4500, grade: 2, burst: 'bolt', form: 'fin', print: 'slash', third: '#3ad0ff', skin: 'pearl', glow: '#e9ff5a' },
  { id: 'quill', name: 'Quill', line: 'Great control', add: { touch: 12, craft: 7, stamina: 3 }, frame: '#1f8f88', accent: '#0f2f3a', grip: '#ffffff', price: 4500, grade: 2, burst: 'ink', form: 'plume', print: 'brush', third: '#ffe36e', glow: '#fff6c9' },
  { id: 'glacier', name: 'Glacier', line: 'Rock steady. Very quick defense.', add: { defence: 12, touch: 6, stamina: 4 }, frame: '#bfeaff', accent: '#3f8fe0', grip: '#2b5fa8', price: 5000, grade: 2, burst: 'frost', form: 'shard', print: 'facets', third: '#ffffff', skin: 'pearl', glow: '#e4fdff' },
  { id: 'galaxy', name: 'Galaxy', line: 'Calm. Nothing gets past.', add: { defence: 12, touch: 7, craft: 6 }, frame: '#221a6b', accent: '#c23bff', grip: '#2a1f6b', price: 8000, grade: 3, burst: 'star', form: 'star', print: 'nebula', third: '#35c6ff', glow: '#fff0a8' },
  { id: 'storm', name: 'Storm', line: 'The fastest one. Hits hard.', add: { speed: 12, power: 8, defence: 5 }, frame: '#24186e', accent: '#8a4dff', grip: '#17140f', price: 8500, grade: 3, burst: 'bolt', form: 'zig', print: 'crack', third: '#12d8ff', glow: '#fff36b' },
  { id: 'jade', name: 'Jade Dragon', line: 'Best control', add: { touch: 13, craft: 8, stamina: 4 }, frame: '#0f7a63', accent: '#f2c94c', grip: '#123f38', price: 8500, grade: 3, burst: 'ink', form: 'horn', print: 'scales', third: '#46e6ac', skin: 'metal', glow: '#c8ffe6' },
  { id: 'phoenix', name: 'Phoenix', line: 'Huge smashes, high jumps', add: { power: 12, jump: 8, speed: 5 }, frame: '#d4202a', accent: '#ff8a1e', grip: '#7a0f1c', price: 9000, grade: 3, burst: 'flame', form: 'wing', print: 'flame', third: '#ffe36e', glow: '#ffd23c' },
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
  { id: 'court', name: 'Classic', line: 'All-round', add: {}, color: '#ffffff', accent: '#17324d', gum: '#e0a15e', price: 0 },
  { id: 'grip', name: 'Sticky', line: 'Faster first step, uses more stamina', add: { speed: 14, defence: 4, stamina: -4 }, color: '#d4f33f', accent: '#17140f', gum: '#ff7d6b', price: 400 },
  { id: 'cushion', name: 'Cushion', line: 'Saves stamina, slower first step', add: { stamina: 18, defence: 5, speed: -2 }, color: '#a8d8ff', accent: '#ffffff', gum: '#ffb3cf', price: 400 },
  { id: 'spring', name: 'Spring', line: 'Higher jump, less grip', add: { jump: 16, speed: 5, defence: -3 }, color: '#ff7d6b', accent: '#ffe36e', gum: '#17324d', price: 400 },
  { id: 'berry', name: 'Berry', line: 'All-round', add: { speed: 12, stamina: 10, jump: 8 }, color: '#7b5cff', accent: '#ff9ac4', gum: '#9fe8c3', price: 600 },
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
  { id: 'own', name: 'Own colors', shirt: '', dye: '', print: 'plain', trim: '', shorts: '', price: 0 },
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
  { id: 'monkey', name: 'Monkey', line: '', price: 0 },
  { id: 'trophy', name: 'Trophy', line: '', price: 0 },
  { id: 'dino', name: 'Dino', line: '', price: 150 },
  { id: 'strut', name: 'Strut', line: '', price: 150 },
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
