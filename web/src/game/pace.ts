// 打起来比真实时间快多少。球的轨迹照物理来；快慢只在这里剪，像转播片子那样：
//   球在天上飘、两个人都站好了在等的那一段，剪快；
//   轮到人看准时机的那一下，回到平常的速度；
//   杀过来的球一出拍就快，到手边才收住。以前杀球反而降回原速，看着像突然变慢了

import type { Match } from './match.ts';

/** 平常打的时候 */
export const TEMPO = 1.18;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** a 以下是 0，b 以上是 1，中间平滑 */
const rise = (x: number, a: number, b: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export function pace(m: Match): number {
  if (m.phase === 'dead' || m.phase === 'over') return 1;
  const f = m.flight;
  if (m.phase !== 'rally' || !f || m.demo) return TEMPO;
  // 联机时两台机器要算出同一个数：不看各自才知道的击球点，也不分谁在接
  const at = (m.online ? null : m.who(m.hitter === 1 ? -1 : 1).contact?.t) ?? Math.max(0.2, f.end - 0.3);
  const mine = m.online || m.hitter === -1;
  const left = at - m.since;
  const stroke = m.shots.at(-1)?.stroke;
  // 飞得越久的杀球（离得远、力气小）剪得越多；顶尖的那种本来就只有四分之一秒，只快一点点
  if (stroke === 'smash' || stroke === 'jump-smash' || stroke === 'kill') return mix(TEMPO, mix(1.24, 1.62, rise(at, 0.2, 0.52)), rise(left, 0.03, 0.2));
  const float = rise(at, 0.95, 1.35) * rise(m.since, 0.3, 0.55);
  return mine
    ? mix(TEMPO, mix(1.28, 1.45, float), rise(left, 0.42, 0.68))
    : mix(1.28, 1.75, float * rise(left, 0.26, 0.46));
}
