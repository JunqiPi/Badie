// 潮玩画风里每个人的样子。名单、本事、价钱还是 rivals.ts 和 roster.ts 的，这里只管长相和穿着。
// 比赛里人只有一百多像素高，涂黑了也要分得出是谁：每人一个大特点（头发、体型、衣服轮廓），颜色和旁边的人错开。
// 自己捏的人（没有名字，或者名字不在下面）照捏出来的发型、颜色和身材，衣服给一套默认的。

import type { Look } from '../rivals.ts';
import { CAST } from './pop.ts';

const PLUM = '#5c225c';
const INKY = '#43205a';
const CREAM = '#fee7d6';

type Person = Pick<Look, 'skin' | 'hair' | 'front' | 'back' | 'eye' | 'top' | 'bottom' | 'shirt' | 'trim' | 'shorts' | 'shoes' | 'accent' | 'height' | 'shape'> & Pick<Partial<Look>, 'streak' | 'lash' | 'face' | 'print' | 'dye' | 'cut'>;
const face = (eyes: NonNullable<Look['face']>['eyes'] = 'plain', brows: NonNullable<Look['face']>['brows'] = 'plain', mouth: NonNullable<Look['face']>['mouth'] = 'plain', extra: NonNullable<Look['face']>['extra'] = 'none') => ({ eyes, brows, mouth, extra });

export const CREW: Record<string, Person> = {
  // ———— 巡回的九位对手
  aino: { skin: '#fdd0b4', hair: '#fbe3a2', front: 'airy', back: 'braids', eye: '#4b9fd8', lash: true, top: 'hood', bottom: 'bubble', shirt: '#8fe0c0', trim: '#fff1de', shorts: '#fff1de', shoes: '#8fe0c0', accent: '#4fbf9f', height: 1.66, face: face('wide', 'worried', 'wobble', 'blush'),
    shape: { weight: 0.5, legs: -0.4, face: 0.6, chin: -0.5, neck: -0.4 } },
  tom: { skin: '#f7bb95', hair: '#8f4a2c', front: 'curls', back: 'afro', eye: '#7fae3f', top: 'zip', bottom: 'wide', shirt: '#ffab5e', trim: '#3c6e8f', shorts: '#3c6e8f', shoes: CREAM, accent: '#ffd98a', height: 1.9, face: face('sleepy', 'plain', 'grin', 'freckles'),
    shape: { weight: -0.35, legs: 0.7, reach: 0.6, neck: 0.4, face: -0.3, shoulders: -0.4 } },
  nok: { skin: '#d8905f', hair: '#3a1c3f', streak: 'tip:#ff7ab8', front: 'airy', back: 'buns', eye: '#c25a1e', lash: true, top: 'tank', bottom: 'pants', shirt: '#ffe04a', trim: '#ff5fa8', shorts: '#ff5fa8', shoes: '#ffe04a', accent: '#ffe04a', height: 1.58, face: face('plain', 'plain', 'cat'),
    shape: { weight: -0.3, legs: -0.3, head: 0.4, jaw: -0.4 } },
  'min-jun': { skin: '#fcc6a0', hair: '#33204a', front: 'comma', back: 'block', eye: '#5a3fd0', top: 'zip', bottom: 'wide', shirt: '#6cc4ff', trim: '#ffffff', shorts: '#ffffff', shoes: '#c9f23c', accent: '#c9f23c', height: 1.74, face: face('plain', 'thick'),
    shape: { weight: 0.35, muscle: 0.6, legs: -0.7, thighs: 0.6, jaw: 0.5, face: 0.3 } },
  priya: { skin: '#b06a42', hair: '#2f1836', front: 'side', back: 'braid', eye: '#e08a1e', lash: true, top: 'tee', bottom: 'skirt', shirt: '#bda6ff', trim: '#ffce3a', shorts: '#ffce3a', shoes: '#bda6ff', accent: '#ff7a4a', height: 1.76, face: face(),
    shape: { weight: -0.3, legs: 0.8, reach: 0.4, neck: 0.2, face: -0.3 } },
  wei: { skin: '#eaa873', hair: '#33204a', front: 'crop', back: 'buzz', eye: '#8a4a1e', top: 'jersey', bottom: 'wide', shirt: '#ffd23a', trim: '#e23a5a', shorts: '#e23a5a', shoes: '#ffffff', accent: '#ffd23a', height: 1.68, face: face('plain', 'thick', 'teeth'),
    shape: { weight: 0.95, muscle: 0.7, shoulders: 0.6, legs: -0.8, neck: 0.4, jaw: 0.9, face: 0.5 } },
  freja: { skin: '#fecdb2', hair: '#ffd66b', cut: 'band', front: 'tendrils', back: 'pony', eye: '#2f8fd0', lash: true, top: 'tank', bottom: 'bubble', shirt: '#ff6f5e', trim: '#ffffff', shorts: '#ffffff', shoes: '#ff6f5e', accent: '#ff6f5e', height: 1.88,
    shape: { muscle: 0.4, legs: 0.7, shoulders: 0.2, waist: -0.4, jaw: -0.2 } },
  rafi: { skin: '#a8683f', hair: '#3a1c3f', front: 'curls', back: 'fade', eye: '#c9f23c', top: 'hood', bottom: 'pants', shirt: INKY, trim: '#d8f53c', shorts: INKY, shoes: '#d8f53c', accent: '#d8f53c', height: 1.74, face: face('plain', 'plain', 'plain', 'plaster'),
    shape: { weight: -0.8, legs: 0.3, reach: 0.6, face: -0.5 } },
  haruka: { skin: '#fed3b8', hair: '#33204a', streak: '#ffffff', front: 'blunt', back: 'bob', eye: '#d8324a', lash: true, top: 'zip', bottom: 'skirt', shirt: '#ffffff', trim: '#e0344a', shorts: '#e0344a', shoes: '#ffffff', accent: '#e0344a', height: 1.66, face: face('sleepy'),
    shape: { weight: -0.2, legs: 0.1, head: 0.2 } },
  // ———— 国手
  kai: { skin: '#f4b286', hair: '#4a2348', front: 'mshape', back: 'wolf', eye: '#e0562a', top: 'jersey', bottom: 'pants', shirt: '#ff5a36', trim: '#ffffff', shorts: '#2f4fc4', shoes: '#ffffff', accent: '#ffffff', height: 1.74, face: face('plain', 'thick', 'pout'), shape: { muscle: 0.2, legs: 0.1 } },
  miao: { skin: '#fed0b0', hair: '#2f2a5a', front: 'wings', back: 'low', eye: '#1fa58a', lash: true, top: 'zip', bottom: 'bubble', shirt: '#2fb59a', trim: '#fff1de', shorts: '#2b3f7a', shoes: '#fff1de', accent: '#7fe8d0', height: 1.7, face: face('sleepy'), shape: { weight: -0.2, legs: 0.3 } },
  yang: { skin: '#eaae80', hair: '#33204a', streak: '#ffab5e', front: 'pomp', back: 'fade', eye: '#ffab3a', top: 'tank', bottom: 'pants', shirt: INKY, trim: '#ffab5e', shorts: '#ffab5e', shoes: INKY, accent: INKY, height: 1.92, face: face('plain', 'thick'), shape: { muscle: 0.9, shoulders: 0.7, legs: 0.3, jaw: 0.4 } },
  // ———— 大师
  kirito: { skin: '#fdcaa6', hair: '#8a4f30', front: 'curtain', back: 'short', eye: '#5b7fe0', top: 'hood', bottom: 'wide', shirt: '#ffffff', trim: '#ff6f5e', shorts: '#33407a', shoes: '#ff6f5e', accent: '#ff6f5e', height: 1.75, face: face('sleepy'), shape: { weight: -0.15 } },
  cheng: { skin: '#f0b287', hair: '#33204a', front: 'none', back: 'flat', eye: '#b06a1e', top: 'jersey', bottom: 'wide', shirt: '#ffc02e', trim: '#ff6a4a', shorts: '#8a1f3f', shoes: '#ffc02e', accent: '#ff6a4a', height: 1.94, face: face('plain', 'thick', 'pout'), shape: { weight: 0.6, muscle: 1, shoulders: 1, chest: 0.5, neck: 0.6, jaw: 1, face: 0.4 } },
  wayne: { skin: '#eaa873', hair: '#33407a', streak: 'tip:#6cc4ff', front: 'spiky', back: 'fade', eye: '#2f8fe0', top: 'jersey', bottom: 'wide', shirt: '#8fd4ff', trim: '#ffe04a', shorts: '#ffe04a', shoes: '#33407a', accent: '#33407a', height: 1.68, face: face('wide', 'plain', 'teeth'), shape: { weight: -0.5, calves: 0.6, legs: -0.1 } },
  anders: { skin: '#fed0b4', hair: '#f3c766', front: 'slick', back: 'lowbun', eye: '#3f9fc8', top: 'zip', bottom: 'pants', shirt: '#ffffff', trim: '#ff6250', shorts: '#ff6250', shoes: '#ffffff', accent: '#ffffff', height: 1.985, face: face(), shape: { legs: 0.8, reach: 0.9, weight: -0.2, neck: 0.4, chin: 0.6 } },
  zack: { skin: '#e8a878', hair: '#33204a', streak: '#ffe04a', front: 'crop', back: 'mohawk', eye: '#ffb01e', top: 'tank', bottom: 'wide', shirt: '#ffe04a', trim: INKY, shorts: INKY, shoes: '#ff6a4a', accent: '#ffe04a', height: 1.84, face: face('plain', 'thick', 'grin'), shape: { muscle: 1, arms: 0.7, shoulders: 0.6, thighs: 0.5 } },
  li: { skin: '#eeb084', hair: '#2f1836', streak: '#ff4a4a', front: 'sweep', back: 'wolf', eye: '#d8324a', top: 'jersey', bottom: 'pants', shirt: '#c9f23c', trim: '#d8324a', shorts: '#d8324a', shoes: '#ffffff', accent: '#c9f23c', height: 1.79, face: face('plain', 'thick'), shape: { muscle: 0.4, legs: 0.2, shoulders: 0.2 } },
  coach: { skin: '#eaa873', hair: '#b9b4c4', front: 'slick', back: 'buzz', eye: '#8a4a1e', top: 'zip', bottom: 'pants', shirt: INKY, trim: '#c9f23c', shorts: INKY, shoes: '#c9f23c', accent: '#c9f23c', height: 1.76, face: face('sleepy', 'thick', 'plain', 'moustache'), shape: { weight: 0.7, legs: -0.4, waist: 0.6 } },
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
  const me = CREW[(look.name ?? '').toLowerCase().split(' ')[0]];
  const colours = (k: Look): Partial<Look> => ({ ...(worn.shirt ? { shirt: k.shirt, trim: lift(k.trim, PLUM), shorts: lift(k.shorts, INKY), print: k.print, dye: k.dye } : {}), ...(worn.shoes ? { shoes: lift(k.shoes, INKY), accent: k.accent, gum: k.gum } : {}) });
  if (me) return { ...look, print: undefined, dye: undefined, gum: undefined, cut: 'short', ...me, ...colours(look) };
  // 还没捏过的新玩家
  if (!look.face && !look.name) return { ...CAST.girl, number: look.number, ...colours(look) };
  const lash = look.lash ?? LONG.has(look.back ?? '');
  return {
    ...look, hair: lift(look.hair, '#33204a'), streak: look.streak && (look.streak.startsWith('tip:') ? `tip:${lift(look.streak.slice(4), '#33204a')}` : lift(look.streak, '#33204a')),
    shirt: lift(look.shirt, INKY), trim: lift(look.trim, PLUM), shorts: lift(look.shorts, INKY), shoes: lift(look.shoes, INKY), lash, top: look.top ?? (lash ? 'tee' : 'zip'), bottom: look.bottom ?? (lash ? 'bubble' : 'pants'),
  };
}
