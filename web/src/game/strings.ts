// 球线和磅数。线决定偏哪一头，磅数决定“打准了赚多少、打偏了亏多少”：
//   高磅：正中甜区更重、更准；打偏了又轻又飘，手上力气不够的人根本打不透
//   低磅：谁都打得动，打偏了也差不太多；打正了没有额外的加成
// 24 磅的 House 就是没有任何加减，和没有球线这回事时一模一样。电脑对手都按它算。
// 真实数据（docs/strings.md）里磅数对球速的影响比这小：这里按球员的体感放大，打偏的那一半有论文支持

export interface Cord {
  id: string;
  name: string;
  line: string;
  price: number;
  /** 线有多粗，毫米。只用来看和听：细线更亮 */
  gauge: number;
  color: string;
  /** 杀球、别的球的速度乘多少 */
  smash: number;
  pace: number;
  /** 落点散开的大小乘多少：越小越准 */
  spread: number;
  /** 打偏了亏得多不多：1 = 普通，越小越容错 */
  miss: number;
}

export const STRINGS: Cord[] = [
  { id: 'house', name: 'House', line: 'Does everything well enough.', price: 0, gauge: 0.7, color: '#fbfaf4', smash: 1, pace: 1, spread: 1, miss: 1 },
  { id: 'snap', name: 'Snap', line: 'Thin and lively. Everything comes off faster, mishits cost more.', price: 200, gauge: 0.63, color: '#ffe36e', smash: 1.02, pace: 1.06, spread: 1.08, miss: 1.25 },
  { id: 'boom', name: 'Boom', line: 'Hard and loud. Made for the smash, clumsy at the net.', price: 200, gauge: 0.66, color: '#ff7d6b', smash: 1.05, pace: 0.98, spread: 1.12, miss: 1.1 },
  { id: 'sandy', name: 'Sandy', line: 'Rough to the touch. Lands where you aim, a little slower.', price: 200, gauge: 0.68, color: '#9fe8c3', smash: 0.97, pace: 0.97, spread: 0.84, miss: 1 },
  { id: 'rope', name: 'Rope', line: 'Thick and patient. Mishits still go over, nothing flies.', price: 200, gauge: 0.72, color: '#a8d8ff', smash: 0.96, pace: 0.97, spread: 0.98, miss: 0.55 },
];
export const cordOf = (id: string | undefined) => STRINGS.find((x) => x.id === id) ?? STRINGS[0];

/** 竖线、横线各多少根 */
export const MAINS = 22;
export const CROSSES = 21;
export const PULLS = MAINS + CROSSES;

/** 能穿几磅。球馆里的穿线师傅常穿的就是这一段：新手 20 上下，打得多的 24–27，职业的 28 往上 */
export const TENSION = { min: 18, max: 32, usual: 24 } as const;
export const pounds = (n: unknown) => {
  const lb = Math.round(Number(n));
  return Number.isFinite(lb) && lb > 0 ? Math.max(TENSION.min, Math.min(TENSION.max, lb)) : TENSION.usual;
};

/** 上场时的拍面 */
export interface Bed {
  /** 24 磅是 0，32 磅是 1，18 磅是 −0.75 */
  k: number;
  smash: number;
  pace: number;
  spread: number;
  miss: number;
  /** 算打准的时间宽几倍：高磅甜区小，要点得更准 */
  wide: number;
}

/** 24 磅的 House 返回空：什么都不用改 */
export function bedOf(o: { string?: string; tension?: number }): Bed | undefined {
  const cord = cordOf(o.string);
  const k = (pounds(o.tension ?? TENSION.usual) - TENSION.usual) / 8;
  return k === 0 && cord === STRINGS[0] ? undefined : { k, smash: cord.smash, pace: cord.pace, spread: cord.spread, miss: cord.miss, wide: clamp((1 - (k > 0 ? 0.2 : 0.3) * k) * (1 + 0.35 * (1 - cord.miss)), 0.6, 1.4) };
}

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
/** 从这里往上算打准了 */
const SWEET = 0.8;

/**
 * 这一拍的力气乘多少。centre：打得多正，0–1；strength：手臂的力气（Skill.strength，0.65–1.08）
 */
export function gain(bed: Bed, centre: number, strength: number) {
  const up = clamp((centre - SWEET) / (1 - SWEET));
  const down = clamp((SWEET - centre) / SWEET) ** 0.8;
  // 硬邦邦的线要有力气才打得动：新手（力气 50）打准了也没有加成，力气 90 的人全拿
  const arm = clamp((strength - 0.72) / 0.28);
  const loss = 0.12 * (bed.miss - 1) * down;
  return bed.k > 0
    ? 1 + bed.k * (0.11 * arm * up - 0.03 * (1 - arm) - 0.4 * bed.miss * down) - loss
    : 1 + 0.1 * bed.k * (0.35 + 0.65 * arm) * (1 - 0.65 * down) - loss;
}

/** 打偏的那部分算多重：高磅的甜区小，偏一点就算偏很多；低磅、粗线反过来 */
export const stray = (bed: Bed) => clamp((1 + (bed.k > 0 ? 0.35 : 0.5) * bed.k) * bed.miss, 0.3, 2);
/** 落点散开多少：打得正的时候，高磅更听话 */
export const steady = (bed: Bed) => bed.spread * (1 - (bed.k > 0 ? 0.28 : 0.16) * bed.k);

/** 甜区画多大（1 = 24 磅的 House），给界面看 */
export const sweetSpot = (bed: Bed | undefined) => (bed ? clamp(1 / stray(bed), 0.5, 1.75) : 1);
/** 弹一下线是什么音：越紧、越细，越尖。22 磅发闷，28 磅“乒” */
export const pitchOf = (o: { string?: string; tension?: number }) => Math.sqrt(pounds(o.tension ?? TENSION.usual) / TENSION.usual) * (0.7 / cordOf(o.string).gauge);

/** 站好了杀一拍有多快，公里/时。clean：打得多正。给界面比较用 */
export function smashAt(skill: { smash: number; strength: number; bed?: Bed }, clean: number) {
  const { bed } = skill;
  return Math.round(skill.smash * 3.6 * (0.86 + 0.14 * clean) * (bed ? gain(bed, clean, skill.strength) * bed.smash : 1));
}
/** 界面上“打偏”说的是多偏 */
export const MISHIT = 0.4;
