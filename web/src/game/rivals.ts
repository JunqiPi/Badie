// 九个对手，对应 Badie 的 1–9 级。难度不只是“更快更准”，每个人有自己的打法，像真的在各地球馆碰到的人。
// 名字都是编的，不影射任何真球员

import type { Stroke } from './strokes.ts';
import type { Drawn, Shape } from './features.ts';
import type { Print } from './kit.ts';
import type { Bed } from './strings.ts';

export interface Skill {
  /** 脚下 */
  agility: number;
  /** 耐力 */
  stamina: number;
  /** 看清球到起动，秒 */
  reaction: number;
  /** 手的稳定，越小越稳 */
  spread: number;
  /** 打到甜点的把握：击球质量的平均值 */
  touch: number;
  /** 杀球出手速度上限，米/秒 */
  smash: number;
  /** 力气：后场能不能把球打到底线，0.5–1.1 */
  strength: number;
  /** 起跳能多够多高，米 */
  jump: number;
  /** 接杀，0–1 */
  defence: number;
  /** 抢点：0 等球掉下来打，1 见高就打 */
  eager: number;
  /** 选球有多清醒：0 随手打，1 每次都打最难受的 */
  sense: number;
  /** 会不会记住你爱打哪（提前往那边靠） */
  reads: number;
  /** 停顿、晃一下再出手的概率 */
  hold: number;
  /** 反手高点能打出正手几成力。多数人五六成，招牌反手杀的人八成多 */
  backhand?: number;
  /** 球拍上穿的线；空着就是 24 磅的普通线，电脑对手都是 */
  bed?: Bed;
}

/** 各种球的偏好：1 = 不偏不倚 */
export type Taste = Partial<Record<Stroke | 'cross' | 'body' | 'repeat', number>>;

export interface Look {
  /** 哪一位球员（roster.ts 的 id，九位对手是小写的名字）：潮玩样子和头像按它找。自己捏的人没有；名字是自己起的，不拿来认人 */
  who?: string;
  /** 印在背后的名字和号码 */
  name?: string;
  number?: string;
  /** 眼珠的颜色 */
  eye?: string;
  skin: string;
  hair: string;
  /** 以前的整头发型（features.ts 的 hairOf 拆成刘海和后发）；band = 戴发带 */
  cut: 'short' | 'bun' | 'curly' | 'tail' | 'crop' | 'band';
  shirt: string;
  trim: string;
  shorts: string;
  shoes: string;
  /** 球衣上的花和它的颜色；不写就是一个颜色 */
  print?: Print;
  dye?: string;
  /** 球鞋的第二个颜色和鞋底；不写就照球衣配 */
  accent?: string;
  gum?: string;
  height: number;
  /** 体型，每一项 −1…1（features.ts 的 BODY）；不写就是标准身材。只管样子，不影响打球的本事 */
  shape?: Shape;
  /** 刘海、后发（features.ts 的 FRONTS / BACKS）；不写就照 cut 来 */
  front?: string;
  back?: string;
  /** 挑染的颜色；前面带 tip: 是只染发梢 */
  streak?: string;
  /** 潮玩人物穿哪一款上衣、下装（scene/popwear.ts），长不长睫毛 */
  top?: string;
  bottom?: string;
  lash?: boolean;
  /** 捏出来的脸；没有就是原来画的那种 */
  face?: Drawn;
}

export interface Rival {
  level: number;
  name: string;
  /** 网站上的城市：国家代码 + 城市页 */
  city: string;
  /** 纬度、经度 */
  at: [number, number];
  country: string;
  path: string;
  hand: 1 | -1;
  /** 一句话说打法（英文原文 = 翻译的 key） */
  line: string;
  skill: Skill;
  taste: Taste;
  look: Look;
  /** 动作更像哪一类真实球员：0 控制型，1 进攻型；不写 = 都有 */
  style?: 0 | 1 | 2 | 3;
  /** 朋友自己选的球拍；电脑对手的跟着球衣配 */
  racket?: string;
  /** 朋友穿的线和磅数 */
  string?: string;
  tension?: number;
  /** 别的玩家的克隆体：人是他的，电脑在打 */
  clone?: boolean;
  /** 赢了以后跳什么；没写就按等级轮着来 */
  win?: string;
}

const skill = (agility: number, stamina: number, reaction: number, spread: number, touch: number, [smash, strength, jump]: [number, number, number], defence: number, eager: number, sense: number, reads: number, hold: number): Skill => ({
  agility, stamina, reaction, spread, touch, smash, strength, jump, defence, eager, sense, reads, hold,
});

export const RIVALS: Rival[] = [
  {
    level: 1, name: 'Aino', city: 'Helsinki', at: [60.17, 24.94], country: 'FI', path: '/courts/fi/helsinki-uusimaa/', hand: 1,
    line: 'First month on court. Puts everything back down the middle.',
    skill: skill(0.56, 0.8, 0.36, 1.5, 0.64, [64, 0.64, 0], 0.05, 0.1, 0.0, 0, 0),
    taste: { clear: 1.6, lift: 1.6, smash: 0.15, drop: 0.4, net: 0.5, cross: 0.3, body: 2.2 },
    look: { who: 'aino', skin: '#f3cdb0', hair: '#d9b36c', cut: 'tail', front: 'airy', back: 'braids', shirt: '#9fe8c3', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.7,
      shape: { weight: 0.3, muscle: -0.4, shoulders: -0.5, chest: -0.2, hips: 0.35, arms: -0.2, forearms: -0.3, neck: -0.6, face: 0.35, jaw: -0.4, chin: -0.35 } },
  },
  {
    level: 2, name: 'Tom', city: 'London', at: [51.5, -0.1], country: 'GB', path: '/courts/gb/london-southwark/', hand: 1,
    line: 'Lifts everything high and waits for you to miss.',
    skill: skill(0.64, 0.95, 0.31, 1.22, 0.74, [67, 0.74, 0], 0.2, 0.25, 0.18, 0, 0),
    taste: { clear: 2.4, lift: 2.2, smash: 0.2, drop: 0.5, drive: 0.4, net: 0.5, cross: 0.7 },
    look: { who: 'tom', skin: '#e8b48f', hair: '#7a4b2a', cut: 'curly', front: 'curls', back: 'curls', shirt: '#ffc98f', trim: '#17140f', shorts: '#3a4a6b', shoes: '#ffffff', height: 1.82,
      shape: { weight: 0.6, muscle: -0.5, shoulders: -0.2, waist: 0.35, calves: -0.2, legs: 0.1, face: 0.25, chin: 0.2 } },
  },
  {
    level: 3, name: 'Nok', city: 'Bangkok', at: [13.75, 100.52], country: 'TH', path: '/courts/th/', hand: 1,
    line: 'Soft hands. Drops it short the moment you step back.',
    skill: skill(0.70, 0.95, 0.28, 0.9, 0.79, [71, 0.76, 0.08], 0.3, 0.45, 0.38, 0.1, 0.05),
    taste: { drop: 2.6, net: 1.6, block: 1.6, clear: 1.0, smash: 0.35, cross: 1.2 },
    look: { who: 'nok', skin: '#c98f63', hair: '#1c1512', cut: 'bun', front: 'airy', back: 'buns', streak: 'tip:#ff9ac4', shirt: '#ffb3cf', trim: '#17140f', shorts: '#17140f', shoes: '#ffe36e', height: 1.65,
      shape: { weight: -0.45, muscle: -0.4, shoulders: -0.6, waist: -0.3, hips: 0.1, arms: -0.4, forearms: -0.35, neck: -0.6, head: 0.15, jaw: -0.6, chin: -0.3 } },
  },
  {
    level: 4, name: 'Min-jun', city: 'Seoul', at: [37.55, 126.98], country: 'KR', path: '/courts/kr/seoul/', hand: 1,
    line: 'Plays doubles all week. Everything comes back flat and fast.',
    style: 1,
    skill: skill(0.78, 1.0, 0.25, 0.94, 0.83, [79, 0.83, 0.16], 0.45, 0.7, 0.45, 0.2, 0),
    taste: { drive: 2.6, push: 2.4, smash: 1.5, clear: 0.6, lift: 0.6, net: 0.7, body: 2.0 },
    look: { who: 'min-jun', skin: '#edc19d', hair: '#201a17', cut: 'short', front: 'comma', back: 'block', shirt: '#a8d8ff', trim: '#17140f', shorts: '#ffffff', shoes: '#d4f33f', height: 1.78,
      shape: { weight: 0.15, muscle: 0.35, shoulders: 0.25, thighs: 0.35, legs: -0.4, neck: 0.3, face: 0.35, jaw: 0.4, chin: -0.3 } },
  },
  {
    level: 5, name: 'Priya', city: 'Bangalore', at: [12.97, 77.59], country: 'IN', path: '/courts/in/bangalore-karnataka/', hand: -1,
    line: 'Left-handed. Your usual corner is her best one.',
    skill: skill(0.84, 1.05, 0.24, 0.86, 0.845, [84, 0.86, 0.2], 0.5, 0.65, 0.6, 0.3, 0.1),
    taste: { smash: 1.2, drop: 1.3, cross: 1.5 },
    look: { who: 'priya', skin: '#a86a43', hair: '#17110e', cut: 'tail', front: 'side', back: 'braid', shirt: '#c8beff', trim: '#17140f', shorts: '#17140f', shoes: '#ffb3cf', height: 1.72,
      shape: { weight: -0.2, shoulders: -0.35, waist: -0.4, hips: 0.25, arms: -0.3, forearms: -0.3, legs: 0.4, reach: 0.3, neck: -0.6, face: -0.3, jaw: -0.4 } },
  },
  {
    level: 6, name: 'Wei', city: 'Kuala Lumpur', at: [3.14, 101.69], country: 'MY', path: '/courts/my/kuala-lumpur/', hand: 1,
    line: 'Owns the net. Make him lift and you have a chance.',
    skill: skill(0.91, 1.05, 0.22, 0.79, 0.85, [89, 0.88, 0.22], 0.58, 0.75, 0.64, 0.4, 0.15),
    taste: { net: 2.0, drop: 1.4, block: 1.4, kill: 1.6, lift: 0.7, repeat: 1.3 },
    look: { who: 'wei', skin: '#d8a273', hair: '#17110e', cut: 'crop', front: 'crop', back: 'buzz', shirt: '#ffe36e', trim: '#17140f', shorts: '#17140f', shoes: '#ffffff', height: 1.76,
      shape: { weight: 0.3, muscle: 0.3, shoulders: 0.1, thighs: 0.3, calves: 0.3, legs: -0.5, reach: -0.2, neck: 0.35, head: 0.2, face: 0.5, jaw: 0.2 } },
  },
  {
    level: 7, name: 'Freja', city: 'Copenhagen', at: [55.68, 12.57], country: 'DK', path: '/courts/dk/', hand: 1,
    line: 'Jumps on anything short. Keep it deep.',
    style: 1,
    skill: skill(0.95, 1.1, 0.21, 0.77, 0.86, [100, 0.94, 0.34], 0.58, 0.75, 0.66, 0.45, 0.12),
    taste: { smash: 1.9, 'jump-smash': 1.9, clear: 0.9, drop: 1.0, net: 1.2 },
    look: { who: 'freja', skin: '#f0c6a6', hair: '#e2c27a', cut: 'band', front: 'tendrils', back: 'pony', shirt: '#ff7d6b', trim: '#ffffff', shorts: '#17140f', shoes: '#ffffff', height: 1.84,
      shape: { muscle: 0.15, shoulders: -0.1, waist: -0.5, hips: 0.2, arms: -0.2, forearms: -0.2, thighs: 0.25, calves: 0.2, legs: 0.5, reach: 0.2, neck: -0.45, jaw: -0.2, chin: 0.2 } },
  },
  {
    level: 8, name: 'Rafi', city: 'Jakarta', at: [-6.2, 106.83], country: 'ID', path: '/courts/id/dki-jakarta-jakarta-raya/', hand: 1,
    line: 'Holds the racket still, then sends it where you just left.',
    skill: skill(0.98, 1.12, 0.2, 0.71, 0.875, [95, 0.92, 0.28], 0.68, 0.8, 0.7, 0.55, 0.3),
    taste: { repeat: 1.8, net: 1.4, push: 1.3, drop: 1.3 },
    look: { who: 'rafi', skin: '#b57a4e', hair: '#17110e', cut: 'short', front: 'curls', back: 'fade', shirt: '#17140f', trim: '#d4f33f', shorts: '#17140f', shoes: '#d4f33f', height: 1.74,
      shape: { weight: -0.5, muscle: 0.1, waist: -0.2, arms: -0.2, calves: 0.2, legs: 0.3, reach: 0.4, neck: -0.2, face: -0.35, jaw: 0.2 } },
  },
  {
    level: 9, name: 'Haruka', city: 'Tokyo', at: [35.68, 139.7], country: 'JP', path: '/courts/jp/', hand: 1,
    line: 'Gets everything back. You have to win it twice.',
    style: 0,
    skill: skill(1.03, 1.25, 0.19, 0.65, 0.89, [97, 0.94, 0.28], 0.8, 0.85, 0.76, 0.65, 0.2),
    taste: {},
    look: { who: 'haruka', skin: '#f0cba9', hair: '#1b1614', cut: 'bun', front: 'blunt', back: 'bob', shirt: '#ffffff', trim: '#d22f35', shorts: '#d22f35', shoes: '#ffffff', height: 1.68,
      shape: { weight: -0.35, muscle: -0.1, shoulders: -0.5, waist: -0.3, hips: 0.15, arms: -0.35, forearms: -0.3, calves: 0.3, legs: -0.2, neck: -0.55, head: 0.2, face: 0.1, jaw: -0.55, chin: -0.4 } },
  },
];
