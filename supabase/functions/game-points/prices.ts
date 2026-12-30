// 点数卖多少钱：要改价只改这里（网页从函数问，不用重新部署网站）。钱是美分，已含税。

export const CURRENCY = 'usd';
/** 几档：[点数, 美分]，从小到大。18,000 点够换最好的球员加最好的球拍。App 的几档（game-apple/products.ts）要一样 */
export const PACKS: [number, number][] = [[3000, 199], [8000, 499], [18000, 999]];
/** 一次最少、最多买多少点：太少了手续费比货还贵，太多了没有东西可换 */
export const MIN = 1500;
export const MAX = 36000;

/** 任意点数的价钱：几档之间按直线算，所以差多少买多少，也不会比整包贵出一截。网页的 src/game/price.ts 是同一个算法 */
export function priceOf(points: number, packs = PACKS) {
  let [p0, c0] = [0, 0];
  for (const [p, c] of packs) {
    if (points <= p) return Math.floor(c0 + ((c - c0) * (points - p0)) / (p - p0));
    [p0, c0] = [p, c];
  }
  return Math.floor((c0 * points) / p0);
}
