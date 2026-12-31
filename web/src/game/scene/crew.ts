// 潮玩画风里每个人的样子。名单、本事、价钱还是 rivals.ts 和 roster.ts 的，这里只管长相和穿着。
// 比赛里人只有一百多像素高，涂黑了也要分得出是谁：每人一个大特点（头发、体型、衣服轮廓），颜色和旁边的人错开。
// 按 look.who（球员的 id）找，不看名字：联机的朋友叫什么都行。自己捏的人（没有 who）照捏出来的发型、颜色和身材，衣服给一套默认的。

import type { Look } from '../rivals.ts';
import { CAST } from './pop.ts';

const PLUM = '#5c225c';
const INKY = '#43205a';

type Person = Pick<Look, 'skin' | 'hair' | 'front' | 'back' | 'eye' | 'top' | 'bottom' | 'shirt' | 'trim' | 'shorts' | 'shoes' | 'accent' | 'height' | 'shape'> & Pick<Partial<Look>, 'streak' | 'lash' | 'face' | 'print' | 'dye' | 'cut' | 'hose' | 'stripe' | 'pad'>;
const face = (eyes: NonNullable<Look['face']>['eyes'] = 'plain', brows: NonNullable<Look['face']>['brows'] = 'plain', mouth: NonNullable<Look['face']>['mouth'] = 'plain', extra: NonNullable<Look['face']>['extra'] = 'none') => ({ eyes, brows, mouth, extra });

export const CREW: Record<string, Person> = {
  // 看板娘
  vivi: CAST.girl,
  // ———— 巡回的九位对手
  // 软软圆圆的新手，头顶一根翘着的芽
  aino: { skin: '#fec5a1', hair: '#fee1a9', front: 'scallop', back: 'bell', eye: '#3fae86', lash: true, top: 'hood', bottom: 'puff', shirt: '#8fe0a8', trim: '#6e2668', shorts: '#6e2668', stripe: '#6e2668', shoes: '#8fe0a8', accent: '#8fe0a8', height: 1.64, face: face('wide', 'worried', 'smile', 'blush'),
    shape: { weight: 0.5, legs: -0.5, face: 0.6, chin: -0.5, neck: -0.4 } },
  // 瘦高、犯困，一大团卷发
  tom: { skin: '#febc8f', hair: '#8c4c3d', front: 'curls', back: 'afro', eye: '#8c4c3d', top: 'zip', bottom: 'wide', shirt: '#fe9d50', trim: '#6f2669', shorts: '#6f2669', stripe: '#6f2669', shoes: '#fe9d50', accent: '#fe9d50', height: 1.9, face: face('sleepy', 'thick', 'plain', 'freckles'),
    shape: { weight: -0.45, legs: 0.8, reach: 0.6, neck: 0.4, face: -0.3, shoulders: -0.5 } },
  // 小个子，两个蘸了粉色的丸子
  nok: { skin: '#e8955c', hair: '#352940', streak: 'tip:#fe3896', front: 'notch', back: 'buns', eye: '#e02a86', lash: true, top: 'tee', bottom: 'skirt', shirt: '#fe3896', trim: '#6e1f63', shorts: '#fee539', hose: '#3c2b50', shoes: '#fe3896', accent: '#fee539', height: 1.56, face: face('plain', 'plain', 'cat'),
    shape: { weight: -0.35, legs: -0.2, head: 0.5, jaw: -0.4 } },
  // 矮壮，裤子两边两道荧光绿
  'min-jun': { skin: '#febe92', hair: '#3b2f49', front: 'comma', back: 'block', eye: '#3f78e8', top: 'vest', bottom: 'pants', shirt: '#6ea6ff', trim: '#d5f54d', shorts: '#6ea6ff', stripe: '#d5f54d', shoes: '#6ea6ff', accent: '#6ea6ff', height: 1.72, face: face('plain', 'thick'),
    shape: { weight: 0.3, muscle: 0.7, legs: -0.7, thighs: 0.6, jaw: 0.5, face: 0.3, shoulders: 0.3 } },
  // 长腿，一根很重的大辫子
  priya: { skin: '#c4663f', hair: '#38233d', front: 'side', back: 'braid', eye: '#8a4fe0', lash: true, top: 'tee', bottom: 'wide', shirt: '#cf9bff', trim: '#cf9bff', shorts: '#3c2b50', stripe: '#cf9bff', hose: '#cf9bff', shoes: '#cf9bff', accent: '#cf9bff', height: 1.76, face: face('plain', 'thick', 'smile'),
    shape: { weight: -0.35, legs: 0.9, reach: 0.5, neck: 0.3, face: -0.3 } },
  // 方的：最宽的小个子，一口白牙
  wei: { skin: '#f19a67', hair: '#4a2830', front: 'none', back: 'buzz', eye: '#8a4a1e', top: 'hood', bottom: 'puff', shirt: '#fede39', trim: '#fede39', shorts: '#7a3a34', stripe: '#7a3a34', shoes: '#fede39', accent: '#fede39', height: 1.66, face: face('plain', 'thick', 'teeth'),
    shape: { weight: 1, muscle: 0.9, shoulders: 0.9, legs: -0.9, neck: 0.4, jaw: 1, face: 0.6, arms: 0.5 } },
  // 高挑，高马尾甩一道大弧
  freja: { skin: '#fec7a2', hair: '#fde07e', front: 'flick', back: 'pony', eye: '#3f86e0', lash: true, top: 'vest', bottom: 'skirt', shirt: '#fe5f62', trim: '#fe5f62', shorts: '#fff0de', hose: '#fe5f62', shoes: '#fe5f62', accent: '#fe5f62', height: 1.88, face: face('plain', 'plain', 'smile'),
    shape: { muscle: 0.3, legs: 0.9, shoulders: 0.2, waist: -0.4, jaw: -0.2 } },
  // 又瘦又韧，头顶一大串卷往前倾
  rafi: { skin: '#c86f45', hair: '#37223b', front: 'tower', back: 'tower', eye: '#a8c81e', top: 'vest', bottom: 'widepad', shirt: '#3c2b50', trim: '#e6fb34', shorts: '#3c2b50', stripe: '#3c2b50', hose: '#e6fb34', pad: '#2f1d3a', shoes: '#e6fb34', accent: '#3c2b50', height: 1.74, face: face('plain', 'thick'),
    shape: { weight: -0.9, legs: 0.4, reach: 0.6, face: -0.5 } },
  // 钟形短发，一道白
  haruka: { skin: '#fdceab', hair: '#35283c', streak: '#fff3df', front: 'blunt', back: 'bob', eye: '#e23a3a', lash: true, top: 'tee', bottom: 'skirt', shirt: '#fff3e4', trim: '#f34944', shorts: '#f34944', hose: '#3c2b50', shoes: '#f34944', accent: '#f34944', height: 1.62, face: face('sleepy', 'plain', 'smile'),
    shape: { weight: -0.2, legs: 0, head: 0.3 } },
  // ———— 国手
  // 一头乱鬃，人却站得很紧
  kai: { skin: '#ec9159', hair: '#35263a', front: 'mshape', back: 'wild', eye: '#e8842a', top: 'hood', bottom: 'puffpad', shirt: '#fe5836', trim: '#fe5836', shorts: '#3c2b50', stripe: '#3c2b50', pad: '#fe7a3c', shoes: '#fd944a', accent: '#fd944a', height: 1.74, face: face('plain', 'thick', 'pout'), shape: { muscle: 0.3, legs: 0 } },
  // 两片平平的翅膀，低马尾绕到身前
  miao: { skin: '#ffc69c', hair: '#33253a', front: 'wings', back: 'low', eye: '#1fa57a', lash: true, top: 'vest', bottom: 'wide', shirt: '#72dc9c', trim: '#1f6478', shorts: '#1f6478', stripe: '#1f6478', hose: '#72dc9c', shoes: '#72dc9c', accent: '#72dc9c', height: 1.7, face: face('sleepy', 'plain', 'smile'), shape: { weight: -0.3, legs: 0.4, waist: -0.4 } },
  // 又高又壮，大飞机头上一道橙
  yang: { skin: '#f6a974', hair: '#35263c', streak: '#fe9b4d', front: 'pomp', back: 'quiff', eye: '#5a4ad8', top: 'vest', bottom: 'pants', shirt: '#3c2b50', trim: '#fe9b4d', shorts: '#3c2b50', stripe: '#fe9b4d', shoes: '#fe9b4d', accent: '#fe9b4d', height: 1.92, face: face('plain', 'thick'), shape: { muscle: 0.9, shoulders: 0.8, legs: 0.5, jaw: 0.4 } },
  // ———— 大师
  // 一身白，只有领子是珊瑚色
  kirito: { skin: '#fdc9a5', hair: '#8a4834', front: 'curtain', back: 'short', eye: '#8a4834', top: 'zip', bottom: 'pufftall', shirt: '#fff3ea', trim: '#fb6c68', shorts: '#fff3ea', stripe: '#fff3ea', hose: '#fff3ea', shoes: '#fff3ea', accent: '#fff3ea', height: 1.73, face: face('sleepy', 'thick'), shape: { weight: -0.2 } },
  // 一堵墙
  cheng: { skin: '#d98350', hair: '#35263c', front: 'none', back: 'flat', eye: '#c98a1e', top: 'vest', bottom: 'pants', shirt: '#ffd02e', trim: '#fd6560', shorts: '#ffd02e', stripe: '#fd6560', shoes: '#fd6560', accent: '#fd6560', height: 1.94, face: face('plain', 'thick', 'pout'), shape: { weight: 0.6, muscle: 1, shoulders: 1, chest: 0.7, neck: 0.8, arms: 1, forearms: 0.8, jaw: 1, thighs: 0.5 } },
  // 五根蘸了天蓝的大刺
  wayne: { skin: '#fcae7b', hair: '#392b63', streak: 'tip:#7cc1fb', front: 'spiky', back: 'spiky', eye: '#2f8fe0', top: 'hood', bottom: 'puffpad', shirt: '#7cc6ff', trim: '#ffda32', shorts: '#43305f', stripe: '#43305f', pad: '#ffda32', shoes: '#7cc6ff', accent: '#7cc6ff', height: 1.64, face: face('plain', 'thick', 'teeth'), shape: { weight: -0.4, calves: 0.6, legs: -0.4, face: 0.2 } },
  // 最高、最长，头顶一个小髻
  anders: { skin: '#fdc7a2', hair: '#fbdc86', front: 'crop', back: 'knot', eye: '#4a86e0', top: 'zip', bottom: 'wide', shirt: '#fc6f62', trim: '#fff3ea', shorts: '#fff3ea', stripe: '#fc6f62', hose: '#fff3ea', shoes: '#fc6f62', accent: '#fc6f62', height: 1.985, face: face('plain', 'thick'), shape: { legs: 1, reach: 0.9, weight: -0.3, neck: 0.5, chin: 0.6, shoulders: 0.2 } },
  // 鸡冠头中间一道黄闪电
  zack: { skin: '#e0834e', hair: '#372036', streak: '#fdd924', front: 'none', back: 'mohawk', eye: '#f0a21e', top: 'vest', bottom: 'pufftall', shirt: '#3c2b50', trim: '#fdd924', shorts: '#3c2b50', stripe: '#fdd924', hose: '#3c2b50', shoes: '#fe575d', accent: '#fdd924', height: 1.8, face: face('plain', 'thick', 'teeth'), shape: { muscle: 1, arms: 0.7, shoulders: 0.6, thighs: 0.5, legs: -0.1 } },
  // 冠军：一头往后甩的长发，一缕红
  li: { skin: '#fec592', hair: '#3a2442', streak: '#fe4351', front: 'sweep', back: 'mane', eye: '#e8324a', top: 'zip', bottom: 'pants', shirt: '#cdf52a', trim: '#fe4351', shorts: '#3c2b50', stripe: '#fe4351', shoes: '#cdf52a', accent: '#fe4351', height: 1.82, face: face('plain', 'thick'), shape: { muscle: 0.4, legs: 0.6, shoulders: 0.4 } },
  // 教练：银发低髻、紫外套、一个哨子
  coach: { skin: '#fecfa5', hair: '#e8dbe6', front: 'side', back: 'sidebun', eye: '#6a2f68', lash: true, top: 'jacket', bottom: 'slacks', shirt: '#9c55d3', trim: '#7a3cb4', shorts: '#582056', stripe: '#582056', shoes: '#9c55d3', accent: '#9c55d3', height: 1.68, face: face('sleepy', 'thick', 'pout'), shape: { weight: -0.1, legs: -0.1, shoulders: -0.3 } },
};

/** 描边是黑的，衣服和头发就不能也是黑的，不然糊成一团：太深的往紫里提 */
function lift(hex: string, to: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) < 42 ? to : hex;
}
/** 长头发的几款，捏人时没说就给长睫毛 */
const LONG = new Set(['bob', 'lob', 'long', 'wave', 'half', 'low', 'pony', 'sidepony', 'twin', 'braid', 'braids', 'bun', 'buns', 'horns']);

/** worn：玩家给这个人换过球衣、球鞋，颜色就照换上的来 */
export function toy(look: Look, worn: { shirt?: boolean; shoes?: boolean } = {}): Look {
  const me = CREW[look.who ?? ''];
  const colours = (k: Look): Partial<Look> => ({ ...(worn.shirt ? { shirt: k.shirt, trim: lift(k.trim, PLUM), shorts: lift(k.shorts, INKY), print: k.print, dye: k.dye, hose: undefined, stripe: undefined, pad: undefined } : {}), ...(worn.shoes ? { shoes: lift(k.shoes, INKY), accent: k.accent, gum: k.gum } : {}) });
  if (me) return { ...look, legs: undefined, print: undefined, dye: undefined, gum: undefined, hose: undefined, stripe: undefined, pad: undefined, cut: 'short', ...me, ...colours(look) };
  // 还没捏过的新玩家
  if (!look.face && !look.who) return { ...CAST.girl, number: look.number, ...colours(look) };
  const lash = look.lash ?? LONG.has(look.back ?? '');
  return {
    ...look, hair: lift(look.hair, '#33204a'), streak: look.streak && (look.streak.startsWith('tip:') ? `tip:${lift(look.streak.slice(4), '#33204a')}` : lift(look.streak, '#33204a')),
    shirt: lift(look.shirt, INKY), trim: lift(look.trim, PLUM), shorts: lift(look.shorts, INKY), shoes: lift(look.shoes, INKY), lash, top: look.top ?? (lash ? 'tee' : 'zip'), bottom: look.bottom ?? (lash ? 'bubble' : 'pants'),
  };
}
