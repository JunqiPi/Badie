// 捏人：脸上每一项都是从几个里挑一个，体型每一项是一根滑杆。存成一串数字，联机时也发这一串：
//   肤色.发色.发型.眼睛.眉毛.嘴.配饰[.刘海.后发.挑染.体型那十八项[.上衣.下装.睫毛]]
// 后面方括号里的可以没有（以前存的只有前七个），没有就照发型给刘海和后发、体型是标准的。
// 顺序不能动、只能往后加：别人已经存下来的人会变样

import type { Look } from './rivals.ts';
import { POP } from './style.ts';

export const SKINS = ['#f6d3b8', '#eec3a0', '#e6b48c', '#d8a273', '#c98f63', '#a86a43', '#7d4a2e', '#5a3423'] as const;
export const HAIRS = ['#1c1512', '#4a3021', '#8a5a34', '#d9a441', '#c4482f', '#b9b4aa', '#ff9ac4', '#7d9bff', '#5fcf8a', '#d6e6dc', '#fd5f91'] as const;
export const CUTS = ['short', 'crop', 'tail', 'bun', 'curly', 'band'] as const satisfies readonly Look['cut'][];
/** 刘海和后发随便搭。每一样是一个模型文件，用到才下载（scripts/game/hair.py 做的）；'none' = 没有这一块 */
export const FRONTS = ['none', 'crumb', 'airy', 'blunt', 'mshape', 'wings', 'curtain', 'comma', 'side', 'sweep', 'tendrils', 'curls', 'crop', 'spiky', 'pomp', 'slick', 'doll', 'scallop', 'flick', 'notch', 'tower'] as const;
export const BACKS = ['none', 'buzz', 'fade', 'block', 'flat', 'short', 'wolf', 'mohawk', 'curls', 'afro', 'dreads', 'bob', 'lob', 'long', 'wave', 'half', 'low', 'pony', 'sidepony', 'twin', 'braid', 'braids', 'bun', 'lowbun', 'buns', 'horns', 'bell', 'quiff', 'spiky', 'tower', 'knot', 'sidebun', 'wild', 'mane'] as const;
/** 从 doll、horns 起只有潮玩画风才有，以前的画风里换成最像的一款，也不给挑 */
export const SHOWN = { front: POP ? FRONTS.length : FRONTS.indexOf('doll'), back: POP ? BACKS.length : BACKS.indexOf('horns'), hair: HAIRS.length - (POP ? 0 : 2) };
const CLASSIC: Record<'front' | 'back', Record<string, string>> = POP ? { front: {}, back: {} } : {
  front: { doll: 'blunt', scallop: 'crumb', flick: 'side', notch: 'blunt', tower: 'curls' },
  back: { horns: 'twin', bell: 'bob', quiff: 'flat', spiky: 'short', tower: 'curls', knot: 'bun', sidebun: 'lowbun', wild: 'wolf', mane: 'long' },
};
/** 小图没画出来、读屏的时候念的名字（英文原文 = 翻译的 key） */
export const FRONT_NAMES: Record<(typeof FRONTS)[number], string> = {
  none: 'No bangs', crumb: 'Choppy bangs', airy: 'Wispy bangs', blunt: 'Straight bangs', mshape: 'Split bangs', wings: 'Curtain bangs', curtain: 'Center part', comma: 'Comma hair',
  side: 'Side part', sweep: 'Long side bangs', tendrils: 'Face-framing strands', curls: 'Curly bangs', crop: 'Short crop', spiky: 'Spikes', pomp: 'Quiff', slick: 'Slicked back', doll: 'Rounded bangs',
  scallop: 'Scalloped bangs', flick: 'Flipped bangs', notch: 'Notched bangs', tower: 'Curls in front',
};
export const BACK_NAMES: Record<(typeof BACKS)[number], string> = {
  none: 'Bald', buzz: 'Buzz cut', fade: 'Fade', block: 'Undercut', flat: 'Flat top', short: 'Short hair', wolf: 'Wolf cut', mohawk: 'Mohawk', curls: 'Short curls', afro: 'Afro', dreads: 'Locs',
  bob: 'Bob', lob: 'Shoulder length', long: 'Long and straight', wave: 'Long waves', half: 'Half-up bun', low: 'Low ponytail', pony: 'High ponytail', sidepony: 'Side ponytail', twin: 'Pigtails',
  braid: 'Braid', braids: 'Two braids', bun: 'Top bun', lowbun: 'Low bun', buns: 'Space buns', horns: 'Curled pigtails',
  bell: 'Rounded bob', quiff: 'Swept-up hair', spiky: 'Spiky hair', tower: 'Curly top fade', knot: 'Slicked-back knot', sidebun: 'Side bun', wild: 'Wild long hair', mane: 'Long spiky hair',
};
/** 以前的整头发型拆开以后是哪两块。没单独挑过刘海、后发的人照这个来 */
const OLD: Record<Look['cut'], [(typeof FRONTS)[number], (typeof BACKS)[number]]> = {
  short: ['crumb', 'short'], crop: ['crop', 'fade'], tail: ['none', 'pony'], bun: ['none', 'bun'], curly: ['curls', 'curls'], band: ['spiky', 'short'],
};
/** 这个人头上是哪两块；空的 = 没有 */
export function hairOf(look: { cut: Look['cut']; front?: string; back?: string }) {
  const [front, back] = OLD[look.cut];
  const name = (k: 'front' | 'back', x: string) => (x === 'none' ? '' : CLASSIC[k][x] ?? x);
  return { front: name('front', look.front ?? front), back: name('back', look.back ?? back) };
}
/** 染的颜色 */
export const DYES = ['#f5f0e6', '#ff7d6b', '#ff9ac4', '#c8beff', '#7d9bff', '#a8d8ff', '#5fcf8a', '#d4f33f', '#ffe36e', '#c4482f', '#17140f'] as const;
/** 染发：第一个是不染，然后是挑几束，最后是染发梢（前面带 tip:） */
export const STREAKS = ['', ...DYES, ...DYES.map((c) => `tip:${c}` as const)] as const;

/** 体型：每一项 0–20，10 是标准。前十五项是身子，后三项是脸型。各是什么意思见 scene/shape.ts */
export const BODY = ['height', 'weight', 'muscle', 'shoulders', 'chest', 'waist', 'hips', 'arms', 'forearms', 'thighs', 'calves', 'legs', 'reach', 'neck', 'head', 'face', 'jaw', 'chin'] as const;
export type BodyPart = (typeof BODY)[number];
export const BODY_MAX = 20;
/** −1…1，没写的是 0（标准身材）。身高单独写在 Look.height 里 */
export type Shape = Partial<Record<Exclude<BodyPart, 'height'>, number>>;
/** 滑杆第几格是多高（米） */
export const tall = (step: number) => 1.55 + step * 0.0225;

export const EYES = ['plain', 'googly', 'dots', 'sleepy', 'shiny', 'wonky', 'wide'] as const;
export const BROWS = ['plain', 'thick', 'worried', 'mono', 'none'] as const;
export const MOUTHS = ['plain', 'grin', 'teeth', 'tongue', 'pout', 'cat', 'wobble'] as const;
/** 潮玩画风的上衣和下装，每一款是一个模型文件（scripts/game/popwear.py 做的） */
export const TOPS = ['tee', 'zip', 'tank', 'hood', 'jersey', 'vest', 'jacket', 'bomber', 'shell', 'slouch', 'puffer', 'armlet'] as const;
export const BOTTOMS = ['bubble', 'pants', 'wide', 'skirt', 'puff', 'puffpad', 'pufftall', 'widepad', 'slacks', 'belted', 'swing'] as const;
export const TOP_NAMES: Record<(typeof TOPS)[number], string> = { tee: 'Crop top', zip: 'Zip top', tank: 'Vest', hood: 'Hoodie', jersey: 'Jersey', vest: 'Sleeveless zip top', jacket: 'Track jacket', bomber: 'Bomber jacket', shell: 'Windbreaker', slouch: 'Sweatshirt', puffer: 'Puff-sleeve top', armlet: 'Arm-sleeve top' };
// 以前护膝、长袜是和短裤做在一起的：编号还留着，选择器和随机穿搭不再给，样子就是那条短裤。
export const SHOWN_BOTTOMS = BOTTOMS.map((_, i) => i).filter(i => !['puffpad', 'pufftall', 'widepad'].includes(BOTTOMS[i]));
export const BOTTOM_NAMES: Record<(typeof BOTTOMS)[number], string> = { bubble: 'Bubble shorts', pants: 'Balloon trousers', wide: 'Wide shorts', skirt: 'Pleated skirt', puff: 'Sport shorts', puffpad: 'Sport shorts, knee pads', pufftall: 'Sport shorts, long socks', widepad: 'Wide shorts, knee pads', slacks: 'Straight trousers', belted: 'Belted shorts', swing: 'Flared skirt' };
/** 腿上穿的，跟哪条下装都能搭（wear/legs-….bin）。长裤盖住了就不画 */
export const LEGS = ['bare', 'slouch', 'long', 'calf', 'capri', 'tights', 'single', 'pads', 'longpads', 'warmers'] as const;
export const LEG_NAMES: Record<(typeof LEGS)[number], string> = { bare: 'Ankle socks', slouch: 'Slouch socks', long: 'Long socks', calf: 'Calf sleeves', capri: 'Cropped tights', tights: 'Compression tights', single: 'One-leg tights', pads: 'Knee pads', longpads: 'Long socks, knee pads', warmers: 'Leg warmers' };
/** 这条下装用哪个模型文件 */
export const cutOf = (bottom: string) => ({ puffpad: 'puff', pufftall: 'puff', widepad: 'wide' })[bottom] ?? bottom;
/** 下装本来配的那一款 */
export const legsWith = (bottom = 'wide') => ({ bubble: 'pads', puffpad: 'pads', widepad: 'longpads', wide: 'long', pufftall: 'long', skirt: 'tights', swing: 'warmers' })[bottom] ?? 'slouch';
/** 这个人腿上穿什么；长裤里面看不见，是空的 */
export const legsOf = (look: { bottom?: string; legs?: string }) => (look.bottom === 'pants' || look.bottom === 'slacks' ? undefined : look.legs ?? legsWith(look.bottom));
/** 贴着腿的那几款：压力裤、小腿套 */
export const tight = (legs?: string) => ['calf', 'capri', 'tights', 'single'].includes(legs ?? '');
/** 衣服能染的颜色，和手机版一样 */
export const CLOTHS = ['#ffffff', '#3c2b50', '#e5383b', '#ff8a3d', '#ffd23f', '#0f9a6a', '#9fe8c3', '#8fcdf7', '#2f6bff', '#7b5cff', '#ff9ac4', '#fc4f90'] as const;

export const EXTRAS = ['none', 'glasses', 'shades', 'moustache', 'beard', 'freckles', 'plaster', 'blush'] as const;

/** 画脸要用的几样 */
export interface Drawn {
  eyes: (typeof EYES)[number];
  brows: (typeof BROWS)[number];
  mouth: (typeof MOUTHS)[number] | 'smile';
  extra: (typeof EXTRAS)[number];
}

export interface Features {
  skin: number;
  hair: number;
  cut: number;
  eyes: number;
  brows: number;
  mouth: number;
  extra: number;
  /** 刘海、后发；−1 = 没单独挑过，照发型来 */
  front: number;
  back: number;
  streak: number;
  body: number[];
  /** 上衣、下装（TOPS、BOTTOMS 的第几款）和长不长睫毛 */
  top: number;
  bottom: number;
  lash: number;
  /** 上衣、下装染的颜色：0 = 原来那个，1… 是 CLOTHS 的第几个 */
  shirt: number;
  shorts: number;
  /** 腿上穿什么：0 = 照下装配，1… 是 LEGS 的第几款；和它的颜色 */
  legs: number;
  hose: number;
}

export const FEATURES = ['skin', 'hair', 'cut', 'eyes', 'brows', 'mouth', 'extra'] as const satisfies readonly (keyof Features)[];
export type Pick = (typeof FEATURES)[number];
export const CHOICES: Record<Pick, number> = { skin: SKINS.length, hair: HAIRS.length, cut: CUTS.length, eyes: EYES.length, brows: BROWS.length, mouth: MOUTHS.length, extra: EXTRAS.length };

/** 默认高 1.775，和模型一样 */
const PLAIN_BODY = BODY.map(() => 10);
export const FACE: Features = { skin: 2, hair: 0, cut: 0, eyes: 1, brows: 0, mouth: 0, extra: 0, front: -1, back: -1, streak: 0, body: PLAIN_BODY, top: 1, bottom: 1, lash: 0, shirt: 0, shorts: 0, legs: 0, hose: 0 };

/** 后面那些都没动过，就还存成以前的七个数。没挑过的刘海、后发写 99 */
export function pack(f: Features) {
  const head = FEATURES.map((k) => f[k]);
  const tail = [f.front < 0 ? 99 : f.front, f.back < 0 ? 99 : f.back, f.streak, ...f.body];
  const wear = [f.top, f.bottom, f.lash];
  const legs = f.legs || f.hose;
  if (legs || f.shirt || f.shorts) return [...head, ...tail, ...wear, f.shirt, f.shorts, ...(legs ? [f.legs, f.hose] : [])].join('.');
  const plain = wear.every((x, i) => x === [FACE.top, FACE.bottom, FACE.lash][i]);
  return (plain ? f.front < 0 && f.back < 0 && !f.streak && f.body.every((x) => x === 10) ? head : [...head, ...tail] : [...head, ...tail, ...wear]).join('.');
}
/** 认不出来的、超出范围的，一律用默认的脸 */
export function unpack(code: string | undefined | null): Features {
  const n = (code ?? '').split('.').map(Number);
  const face = n.slice(0, FEATURES.length);
  if (face.length !== FEATURES.length || face.some((x, i) => !Number.isInteger(x) || x < 0 || x >= CHOICES[FEATURES[i]])) return FACE;
  const own = { ...FACE, ...Object.fromEntries(FEATURES.map((k, i) => [k, face[i]])) } as Features;
  const tail = n.slice(FEATURES.length);
  if (tail.length < 3 + BODY.length) return own;
  const [front, back, streak, ...rest] = tail;
  const body = rest.slice(0, BODY.length);
  const [top, bottom, lash, shirt, shorts, legs, hose] = rest.slice(BODY.length);
  // 新版本里才有的发型，旧版本不认得：照发型来，别的照收
  const known = (x: number, list: number) => (Number.isInteger(x) && x >= 0 && x < list ? x : -1);
  return { ...own, front: known(front, FRONTS.length), back: known(back, BACKS.length), streak: Math.max(0, known(streak, STREAKS.length)), body: body.map((x) => (Number.isInteger(x) && x >= 0 && x <= BODY_MAX ? x : 10)),
    top: known(top, TOPS.length) < 0 ? FACE.top : top, bottom: known(bottom, BOTTOMS.length) < 0 ? FACE.bottom : bottom, lash: lash === 1 ? 1 : 0,
    shirt: Math.max(0, known(shirt, CLOTHS.length + 1)), shorts: Math.max(0, known(shorts, CLOTHS.length + 1)), legs: Math.max(0, known(legs, LEGS.length + 1)), hose: Math.max(0, known(hose, CLOTHS.length + 1)) };
}

/** 染过的衣服。深色上衣配亮领口，别的颜色领口照旧；粉的、红的裤子，裤边换成奶白；最贵的三种颜色带成套的滚边和袜口 */
function dyed(f: Features): Partial<Look> {
  const out: Partial<Look> = {};
  if (f.shirt) out.shirt = CLOTHS[f.shirt - 1];
  if (f.shirt === 2) out.trim = '#ffd23f';
  if (f.shorts) out.shorts = CLOTHS[f.shorts - 1];
  if ([3, 4, 11, 12].includes(f.shorts)) out.stripe = '#fff1e2';
  if (f.shirt >= 10) [out.trim, out.accent] = [['#a1f7ed', '#ffe36e'], ['#532650', '#fff1e2'], ['#341942', '#ffd367']][f.shirt - 10];
  if (f.shorts >= 10) [out.hose, out.pad, out.stripe] = [['#342454', '#a1f7ed', '#a1f7ed'], ['#fff1e2', '#532650', '#532650'], ['#341942', '#ffbf59', '#ffd367']][f.shorts - 10];
  if (f.hose) out.hose = CLOTHS[f.hose - 1];
  return out;
}

/** 换上这张脸 */
export const withFace = (look: Look, f: Features): Look => ({
  ...look, skin: SKINS[f.skin], hair: HAIRS[f.hair], cut: CUTS[f.cut], height: tall(f.body[0]),
  front: f.front < 0 ? undefined : FRONTS[f.front], back: f.back < 0 ? undefined : BACKS[f.back], streak: STREAKS[f.streak] || undefined,
  shape: Object.fromEntries(BODY.slice(1).map((k, i) => [k, f.body[i + 1] / 10 - 1])),
  top: TOPS[f.top], bottom: BOTTOMS[f.bottom], legs: f.legs ? LEGS[f.legs - 1] : undefined, lash: f.lash === 1, ...dyed(f),
  face: { eyes: EYES[f.eyes], brows: BROWS[f.brows], mouth: MOUTHS[f.mouth], extra: EXTRAS[f.extra] },
});

/** 一键体型：和标准身材差几格。脸型那三项不管，留着自己调的 */
export const BUILDS: [name: string, Partial<Record<BodyPart, number>>][] = [
  ['Slim', { height: 5, weight: -7, shoulders: 1, arms: -2, legs: 4, reach: 3, neck: -2 }],
  ['Standard', {}],
  ['Sturdy', { weight: 1, muscle: 5, shoulders: 2, thighs: 3, calves: 3, legs: -3, neck: 2 }],
  ['Strong', { height: 4, muscle: 10, shoulders: 5, chest: 4, waist: -3, arms: 3, neck: 4 }],
  ['Round', { height: -1, weight: 9, muscle: -3, waist: 3, legs: -1 }],
  ['Small', { height: -7, weight: -3, muscle: -1, shoulders: -3, waist: -1, head: 2 }],
];
/** 细调：分四组，每组镜头看哪儿 */
export const BODY_GROUPS: [name: string, view: 'player' | 'shirt' | 'legs' | 'face', sliders: [BodyPart, string][]][] = [
  ['Overall', 'player', [['height', 'Height'], ['weight', 'Weight'], ['muscle', 'Muscle']]],
  ['Upper body', 'shirt', [['shoulders', 'Shoulders'], ['chest', 'Chest'], ['waist', 'Waist'], ['arms', 'Upper arms'], ['forearms', 'Forearms'], ['reach', 'Arm length'], ['neck', 'Neck']]],
  ['Lower body', 'legs', [['hips', 'Hips'], ['thighs', 'Thighs'], ['calves', 'Calves'], ['legs', 'Leg length']]],
  ['Head', 'face', [['head', 'Head size'], ['face', 'Face width'], ['jaw', 'Jaw'], ['chin', 'Chin']]],
];

const SHAPE_FROM = BODY.indexOf('face');
export const withBuild = (f: Features, build: (typeof BUILDS)[number][1]): Features => ({ ...f, body: BODY.map((k, i) => (i < SHAPE_FROM ? 10 + (build[k] ?? 0) : f.body[i])) });
/** 随便来一副身材：先抽一个一键体型，再每项动一两格 */
export function shuffleBody(f: Features, random: () => number = Math.random): Features {
  const { body } = withBuild(f, BUILDS[Math.floor(random() * BUILDS.length)][1]);
  return { ...f, body: body.map((x, i) => Math.max(0, Math.min(BODY_MAX, Math.round((i < SHAPE_FROM ? x : 10) + (random() + random() - 1) * (i < SHAPE_FROM ? 4 : 9))))) };
}

/** 头上是第几款刘海、第几款后发：没单独挑过就照老发型 */
export function hairs(f: Features): [front: number, back: number] {
  const { front, back } = hairOf({ cut: CUTS[f.cut] });
  return [f.front < 0 ? FRONTS.indexOf((front || 'none') as (typeof FRONTS)[number]) : f.front, f.back < 0 ? BACKS.indexOf((back || 'none') as (typeof BACKS)[number]) : f.back];
}
/** 换刘海或者后发。两块一起写死，老发型只剩发带还管用 */
export function withHair(f: Features, k: 'front' | 'back', i: number): Features {
  const [front, back] = hairs(f);
  return { ...f, front, back, [k]: i };
}
export const banded = (f: Features) => CUTS[f.cut] === 'band';
export const withBand = (f: Features, on: boolean): Features => ({ ...withHair(f, 'front', hairs(f)[0]), cut: CUTS.indexOf(on ? 'band' : 'short') });

/** 随便来一头头发。光头不给，发带少给 */
function anyHair(f: Features, random: () => number = Math.random): Features {
  const of = (n: number) => Math.floor(random() * n);
  return { ...f, hair: random() < 0.6 ? of(6) : of(SHOWN.hair), cut: random() < 0.12 ? CUTS.indexOf('band') : 0, front: of(SHOWN.front), back: 1 + of(SHOWN.back - 1), streak: random() < 0.65 ? 0 : 1 + of(STREAKS.length - 1) };
}
/** 潮玩画风里有几款后面的头发只配这几种刘海好看：随机的时候照着挑，自己想怎么搭都行 */
const PAIR: Partial<Record<(typeof BACKS)[number], (typeof FRONTS)[number][]>> = { mohawk: ['none', 'crop', 'spiky', 'pomp', 'slick'], flat: ['none', 'slick'], buzz: ['none', 'crop', 'slick'],
  quiff: ['none', 'pomp', 'slick'], tower: ['none', 'tower', 'curls'], knot: ['none', 'slick'], spiky: ['none', 'crop', 'spiky', 'crumb'], mane: ['none', 'sweep', 'slick'], wild: ['mshape', 'crumb', 'spiky', 'notch'] };
export function shuffleHair(f: Features, random: () => number = Math.random): Features {
  const next = anyHair(f, random);
  const fit = POP ? PAIR[BACKS[next.back]] : undefined;
  return fit && !fit.includes(FRONTS[next.front]) ? { ...next, front: FRONTS.indexOf(fit[Math.floor(random() * fit.length)]) } : next;
}
/** 随便来一身 */
export const shuffleWear = (f: Features, random: () => number = Math.random): Features => ({ ...f, top: Math.floor(random() * TOPS.length), bottom: SHOWN_BOTTOMS[Math.floor(random() * SHOWN_BOTTOMS.length)], legs: Math.floor(random() * (LEGS.length + 1)) });
/** 随便来一张。怪一点才好玩：普通的眼睛嘴巴少给一些 */
export function shuffle(random: () => number = Math.random): Features {
  const of = (n: number) => Math.floor(random() * n);
  const odd = (n: number) => (random() < 0.25 ? 0 : 1 + of(n - 1));
  return { ...(POP ? shuffleWear(shuffleHair(FACE, random), random) : shuffleHair(FACE, random)), lash: POP ? of(2) : 0, skin: of(SKINS.length), eyes: odd(EYES.length), brows: of(BROWS.length), mouth: odd(MOUTHS.length), extra: random() < 0.45 ? 0 : of(EXTRAS.length) };
}
