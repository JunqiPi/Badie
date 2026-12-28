// 捏脸：每一项都是从几个里挑一个。存成一串数字（肤色.发色.发型.眼睛.眉毛.嘴.配饰），联机时也发这一串。
// 顺序不能动、只能往后加：别人已经存下来的脸会变样

import type { Look } from './rivals.ts';

export const SKINS = ['#f6d3b8', '#eec3a0', '#e6b48c', '#d8a273', '#c98f63', '#a86a43', '#7d4a2e', '#5a3423'] as const;
export const HAIRS = ['#1c1512', '#4a3021', '#8a5a34', '#d9a441', '#c4482f', '#b9b4aa', '#ff9ac4', '#7d9bff', '#5fcf8a'] as const;
export const CUTS = ['short', 'crop', 'tail', 'bun', 'curly', 'band'] as const satisfies readonly Look['cut'][];
export const EYES = ['plain', 'googly', 'dots', 'sleepy', 'shiny', 'wonky', 'wide'] as const;
export const BROWS = ['plain', 'thick', 'worried', 'mono', 'none'] as const;
export const MOUTHS = ['plain', 'grin', 'teeth', 'tongue', 'pout', 'cat', 'wobble'] as const;
export const EXTRAS = ['none', 'glasses', 'shades', 'moustache', 'beard', 'freckles', 'plaster', 'blush'] as const;

/** 画脸要用的几样 */
export interface Drawn {
  eyes: (typeof EYES)[number];
  brows: (typeof BROWS)[number];
  mouth: (typeof MOUTHS)[number];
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
}

export const FEATURES = ['skin', 'hair', 'cut', 'eyes', 'brows', 'mouth', 'extra'] as const satisfies readonly (keyof Features)[];
export const CHOICES: Record<keyof Features, number> = { skin: SKINS.length, hair: HAIRS.length, cut: CUTS.length, eyes: EYES.length, brows: BROWS.length, mouth: MOUTHS.length, extra: EXTRAS.length };

export const FACE: Features = { skin: 2, hair: 0, cut: 0, eyes: 1, brows: 0, mouth: 0, extra: 0 };

export const pack = (f: Features) => FEATURES.map((k) => f[k]).join('.');
/** 认不出来的、超出范围的，一律用默认的脸 */
export function unpack(code: string | undefined | null): Features {
  const n = (code ?? '').split('.').map(Number);
  if (n.length !== FEATURES.length || n.some((x, i) => !Number.isInteger(x) || x < 0 || x >= CHOICES[FEATURES[i]])) return FACE;
  return Object.fromEntries(FEATURES.map((k, i) => [k, n[i]])) as unknown as Features;
}

/** 换上这张脸 */
export const withFace = (look: Look, f: Features): Look => ({
  ...look, skin: SKINS[f.skin], hair: HAIRS[f.hair], cut: CUTS[f.cut],
  face: { eyes: EYES[f.eyes], brows: BROWS[f.brows], mouth: MOUTHS[f.mouth], extra: EXTRAS[f.extra] },
});

/** 随便来一张。怪一点才好玩：普通的眼睛嘴巴少给一些 */
export function shuffle(random: () => number = Math.random): Features {
  const of = (n: number) => Math.floor(random() * n);
  const odd = (n: number) => (random() < 0.25 ? 0 : 1 + of(n - 1));
  return { skin: of(SKINS.length), hair: random() < 0.6 ? of(6) : of(HAIRS.length), cut: of(CUTS.length), eyes: odd(EYES.length), brows: of(BROWS.length), mouth: odd(MOUTHS.length), extra: random() < 0.45 ? 0 : of(EXTRAS.length) };
}
