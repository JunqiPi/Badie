// 能选的球员。名字都是编的；顶尖那几位写的是打法类型，不用任何真人的名字、长相、国籍和赞助。
// 买球员只用打球挣的点数，不卖钱。

import { unpack, withFace } from './features.ts';
import { type Outfit, racketOf, shirtOf, shoesOf } from './kit.ts';
import { RATINGS, type Ratings, TRAIN_MAX, plus, skillOf } from './ratings.ts';
import { bedOf } from './strings.ts';
import { type Look, RIVALS, type Rival, type Skill, type Taste } from './rivals.ts';

export type Tier = 'club' | 'national' | 'legend';

export interface Player {
  id: string;
  name: string;
  tier: Tier;
  hand: 1 | -1;
  /** 一句话说打法（英文原文 = 翻译的 key） */
  line: string;
  ratings: Ratings;
  look: Look;
  /** 用哪位真实球员的动作：0 控制型，1 高个子重炮，2 弹跳型重炮 */
  style: 0 | 1 | 2 | 3 | 4;
  /** 招牌反手杀：反手高点能打出正手几成力 */
  backhand?: number;
  price: number;
}

const r = (power: number, speed: number, stamina: number, touch: number, defence: number, craft: number, jump: number): Ratings => ({ power, speed, stamina, touch, defence, craft, jump });

export const ROSTER: Player[] = [
  {
    id: 'you', name: 'You', tier: 'club', hand: 1, style: 3, price: 0, line: 'Your own player', ratings: r(50, 52, 52, 50, 50, 44, 44),
    look: { skin: '#e8b48f', hair: '#2a1d16', cut: 'short', front: 'crumb', back: 'short', shirt: '#d4f33f', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.76, number: '7' },
  },
  {
    id: 'vivi', name: 'Vivi', tier: 'club', hand: 1, style: 4, price: 1500, line: 'Sharp net play, low stamina', ratings: r(74, 82, 56, 86, 68, 78, 84),
    look: { who: 'vivi', skin: '#f3cdb0', hair: '#fd5f91', cut: 'bun', front: 'blunt', back: 'twin', shirt: '#782973', trim: '#5c225c', shorts: '#fee7d3', shoes: '#fc4f90', height: 1.7, number: '0',
      shape: { weight: -0.3, waist: -0.35, hips: 0.2, legs: 0.35, neck: -0.4, face: 0.25, jaw: -0.45 } },
  },
  {
    id: 'nok', name: 'Nok', tier: 'club', hand: 1, style: 4, price: 400, line: 'Soft hands, light smash', ratings: r(56, 67, 66, 78, 63, 68, 54),
    look: { who: 'nok', skin: '#c98f63', hair: '#1c1512', cut: 'bun', front: 'airy', back: 'buns', streak: 'tip:#ff9ac4', shirt: '#ffb3cf', trim: '#17140f', shorts: '#17140f', shoes: '#ffe36e', height: 1.65, number: '3',
      shape: { weight: -0.45, muscle: -0.4, shoulders: -0.6, waist: -0.3, hips: 0.1, arms: -0.4, forearms: -0.35, neck: -0.6, head: 0.15, jaw: -0.6, chin: -0.3 } },
  },
  {
    id: 'min-jun', name: 'Min-jun', tier: 'club', hand: 1, style: 1, price: 600, line: 'Flat and fast', ratings: r(74, 71, 60, 63, 74, 58, 66),
    look: { who: 'min-jun', skin: '#edc19d', hair: '#201a17', cut: 'short', front: 'comma', back: 'block', shirt: '#a8d8ff', trim: '#17140f', shorts: '#ffffff', shoes: '#d4f33f', height: 1.78, number: '4',
      shape: { weight: 0.15, muscle: 0.35, shoulders: 0.25, thighs: 0.35, legs: -0.4, neck: 0.3, face: 0.35, jaw: 0.4, chin: -0.3 } },
  },
  {
    id: 'priya', name: 'Priya', tier: 'club', hand: -1, style: 4, price: 800, line: 'Left-handed', ratings: r(70, 74, 70, 72, 69, 70, 67),
    look: { who: 'priya', skin: '#a86a43', hair: '#17110e', cut: 'tail', front: 'side', back: 'braid', shirt: '#c8beff', trim: '#17140f', shorts: '#17140f', shoes: '#ffb3cf', height: 1.72, number: '5',
      shape: { weight: -0.2, shoulders: -0.35, waist: -0.4, hips: 0.25, arms: -0.3, forearms: -0.3, legs: 0.4, reach: 0.3, neck: -0.6, face: -0.3, jaw: -0.4 } },
  },
  {
    id: 'kai', name: 'Kai Luo', tier: 'national', hand: 1, style: 0, price: 2200, line: 'Runs down everything', ratings: r(74, 90, 88, 78, 84, 74, 74),
    look: { who: 'kai', skin: '#e6b48c', hair: '#17110e', cut: 'crop', front: 'mshape', back: 'wolf', shirt: '#ff7d6b', trim: '#ffffff', shorts: '#17140f', shoes: '#ffffff', height: 1.75, number: '21',
      shape: { weight: -0.6, muscle: 0.05, waist: -0.2, arms: -0.2, calves: 0.35, legs: 0.35, neck: -0.25, face: -0.4, chin: 0.2 } },
  },
  {
    id: 'miao', name: 'Miao Sun', tier: 'national', hand: 1, style: 4, price: 2400, line: 'Waits for you to move', ratings: r(70, 82, 82, 90, 80, 90, 66),
    look: { who: 'miao', skin: '#f0c9a8', hair: '#17110e', cut: 'tail', front: 'wings', back: 'low', shirt: '#9fe8c3', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.7, number: '12',
      shape: { weight: -0.15, shoulders: -0.4, waist: -0.5, hips: 0.3, arms: -0.3, forearms: -0.3, thighs: 0.25, legs: 0.15, neck: -0.55, face: -0.15, jaw: -0.5, chin: -0.2 } },
  },
  {
    id: 'yang', name: 'Yang Zhao', tier: 'national', hand: 1, style: 1, price: 2600, line: 'Punishes short lifts', ratings: r(90, 80, 78, 76, 74, 72, 90),
    look: { who: 'yang', skin: '#dba67c', hair: '#17110e', cut: 'short', front: 'pomp', back: 'fade', streak: '#ffc98f', shirt: '#17140f', trim: '#ffc98f', shorts: '#17140f', shoes: '#ffc98f', height: 1.86, number: '16',
      shape: { muscle: 0.4, shoulders: 0.5, waist: -0.35, thighs: 0.2, legs: 0.35, reach: 0.35, neck: 0.1, jaw: 0.35, chin: 0.25 } },
  },
  {
    id: 'kirito', name: 'Kirito', tier: 'legend', hand: -1, style: 0, price: 6000, line: 'Left-handed. Hardly ever misses.', ratings: r(85, 95, 99, 100, 99, 99, 81),
    look: { who: 'kirito', skin: '#eec3a0', hair: '#4a3021', cut: 'crop', front: 'curtain', back: 'short', shirt: '#ffffff', trim: '#ff7d6b', shorts: '#17140f', shoes: '#ff7d6b', height: 1.75, number: '2', eye: '#5a3a26',
      shape: { weight: -0.3, shoulders: 0.2, chest: -0.1, waist: -0.4, hips: -0.25, arms: -0.25, forearms: -0.1, thighs: -0.1, legs: -0.3, head: 0.3, face: -0.15, jaw: -0.35, chin: -0.2 } },
  },
  {
    id: 'cheng', name: 'Cheng', tier: 'legend', hand: 1, style: 1, price: 6200, line: 'Great defense, big smash', ratings: r(95, 92, 99, 93, 100, 91, 93),
    look: { who: 'cheng', skin: '#e2ad84', hair: '#17110e', cut: 'crop', front: 'none', back: 'flat', shirt: '#ffe36e', trim: '#ff7d6b', shorts: '#17140f', shoes: '#ffffff', height: 1.87, number: '9',
      shape: { weight: 0.25, muscle: 0.5, shoulders: 0.55, chest: 0.4, thighs: 0.3, legs: -0.3, neck: 0.5, face: 0.2, jaw: 0.65, chin: 0.2 } },
  },
  {
    id: 'wayne', name: 'Wayne', tier: 'legend', hand: 1, style: 0, price: 6500, line: 'Fastest on court', ratings: r(93, 100, 97, 97, 96, 91, 95),
    look: { who: 'wayne', skin: '#d8a273', hair: '#17110e', cut: 'short', front: 'spiky', back: 'fade', streak: 'tip:#7d9bff', shirt: '#a8d8ff', trim: '#ffe36e', shorts: '#17140f', shoes: '#ffe36e', height: 1.72, number: '8',
      shape: { weight: -0.4, muscle: 0.3, shoulders: 0.1, waist: -0.45, arms: -0.3, thighs: 0.45, calves: 0.7, legs: -0.15, head: 0.25, face: -0.1, chin: 0.15 } },
  },
  {
    id: 'anders', name: 'Anders', tier: 'legend', hand: 1, style: 1, price: 6800, line: 'Tall. Smashes from the back.', ratings: r(99, 93, 94, 94, 95, 90, 93),
    look: { who: 'anders', skin: '#f3cdb0', hair: '#c9a36a', cut: 'short', front: 'slick', back: 'lowbun', shirt: '#ff7d6b', trim: '#ffffff', shorts: '#ffffff', shoes: '#ffffff', height: 1.94, number: '10', eye: '#3f7fa8',
      shape: { weight: -0.35, shoulders: 0.65, chest: -0.25, waist: -0.4, hips: -0.3, arms: -0.3, forearms: -0.2, thighs: -0.3, calves: -0.25, legs: 0.2, reach: 0.4, neck: 0.1, face: -0.5, jaw: 0.45, chin: 0.6 } },
  },
  {
    id: 'zack', name: 'Zack', tier: 'legend', hand: 1, style: 2, backhand: 0.84, price: 6800, line: 'Hardest smash, low stamina', ratings: r(100, 95, 85, 90, 90, 85, 100),
    look: { who: 'zack', skin: '#d9a57b', hair: '#17110e', cut: 'crop', front: 'crop', back: 'mohawk', streak: '#ffe36e', shirt: '#17140f', trim: '#ffe36e', shorts: '#17140f', shoes: '#ff7d6b', height: 1.86, number: '11',
      shape: { weight: -0.1, muscle: 0.85, shoulders: 0.4, waist: -0.4, arms: 0.35, forearms: 0.3, thighs: 0.45, calves: 0.2, legs: -0.1, neck: 0.4, jaw: 0.5 } },
  },
  {
    id: 'li', name: 'Li', tier: 'legend', hand: -1, style: 2, price: 7200, line: 'Left-handed all-rounder', ratings: r(96, 98, 96, 97, 98, 98, 95),
    look: { who: 'li', skin: '#dca67d', hair: '#17110e', cut: 'crop', front: 'sweep', back: 'wolf', streak: '#ff7d6b', shirt: '#d4f33f', trim: '#ff7d6b', shorts: '#17140f', shoes: '#ffffff', height: 1.78, number: '1',
      shape: { weight: -0.15, muscle: 0.55, shoulders: 0.3, waist: -0.55, hips: -0.1, thighs: 0.3, calves: 0.4, reach: 0.15, face: -0.2, jaw: 0.25, chin: 0.1 } },
  },
];

export const playerOf = (id: string) => ROSTER.find((p) => p.id === id) ?? ROSTER[0];

/** 练出来的：每一项加了多少 */
export type Trained = Partial<Ratings>;
/** 自己的人练成什么样了。别的球员练不了 */
export function trainedRatings(player: string, trained: Trained = {}): Ratings {
  const base = playerOf(player).ratings;
  return player === 'you' ? Object.fromEntries(RATINGS.map(k => [k, Math.min(TRAIN_MAX, base[k] + Math.max(0, trained[k] ?? 0))])) as unknown as Ratings : base;
}

/** 先算自身和训练，再叠加球拍球鞋。 */
export function ratingsOf(o: Outfit, trained: Trained = {}): Ratings {
  return plus(plus(trainedRatings(o.player, trained), racketOf(o.racket).add), shoesOf(o.shoes).add);
}

/** 能力值加上这位球员的招牌球，和手里球拍穿的线 */
export const skillFor = (o: Strung, r: Ratings): Skill => ({ ...skillOf(r), backhand: playerOf(o.player).backhand, bed: bedOf(o) });
type Strung = Pick<Outfit, 'player'> & Partial<Pick<Outfit, 'string' | 'tension'>>;

/** 玩家操作的人：选球归玩家，跑动和力气归球员；等球掉到舒服的高度再打，留出看球的时间 */
export const humanSkill = (r: Ratings, o: Strung = { player: 'you' }): Skill => ({ ...skillFor(o, r), eager: 0.45, sense: 0, hold: 0 });

export function lookOf(o: Outfit): Look {
  const { look } = playerOf(o.player);
  // 捏的脸只给自己的那个人，别的球员长什么样是定好的
  const own = o.player === 'you' && o.face ? withFace(look, unpack(o.face)) : look;
  const shirt = shirtOf(o.shirt);
  const shoes = shoesOf(o.shoes);
  return { name: o.player === 'you' ? '' : playerOf(o.player).name, number: '1', ...own, ...(shirt.shirt ? { shirt: shirt.shirt, trim: shirt.trim, shorts: shirt.shorts, print: shirt.print, dye: shirt.dye } : {}), ...(o.shoes === 'court' ? { shoes: own.shoes } : { shoes: shoes.color, accent: shoes.accent, gum: shoes.gum }) };
}

/** 两个人撞衫了：对手换客场球衣 */
export const apart = (theirs: Look, mine: Look): Look =>
  theirs.shirt !== mine.shirt ? theirs : mine.shirt === '#ffffff' ? { ...theirs, shirt: '#ff7d6b', trim: '#ffffff', print: 'plain' } : { ...theirs, shirt: '#ffffff', trim: '#ff7d6b', print: 'plain' };

/** 九级都打过了，还有六位顶尖球员等着 */
const tour = (id: string, level: number, taste: Taste): Rival => {
  const p = playerOf(id);
  return { level, name: p.name, city: 'World Tour', at: [0, 0], country: '', path: '', hand: p.hand, line: p.line, skill: skillFor({ player: id }, p.ratings), taste, look: p.look, style: p.style };
};
export const TOUR: Rival[] = [
  tour('anders', 10, { smash: 1.9, 'jump-smash': 1.9, clear: 1.2 }),
  tour('zack', 11, { smash: 2.2, 'jump-smash': 2.2, drive: 1.4 }),
  tour('wayne', 12, { net: 1.5, drop: 1.3, cross: 1.4 }),
  tour('cheng', 13, { smash: 1.5, 'jump-smash': 1.5, body: 1.6, clear: 1.2 }),
  tour('kirito', 14, { net: 1.8, drop: 1.4, lift: 1.2, repeat: 1.4 }),
  tour('li', 15, { smash: 1.4, 'jump-smash': 1.4, net: 1.4, cross: 1.5 }),
];
export const OPPONENTS: Rival[] = [...RIVALS, ...TOUR];
// 用女选手动作的几位，打法也照女子比赛
for (const r of OPPONENTS) if (r.style === 4) r.skill.woman = true;
