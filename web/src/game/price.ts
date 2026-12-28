// 点数的价钱怎么算、给哪几档。价目由服务器给（supabase/functions/game-points/prices.ts），算法两边一样，arena.test.ts 会比对

/** 几档：[点数, 美分]，从小到大 */
export type Packs = [number, number][];
export interface Shop {
  currency: string;
  packs: Packs;
  min: number;
  max: number;
}

export function priceOf(points: number, packs: Packs) {
  let [p0, c0] = [0, 0];
  for (const [p, c] of packs) {
    if (points <= p) return Math.floor(c0 + ((c - c0) * (points - p0)) / (p - p0));
    [p0, c0] = [p, c];
  }
  return Math.floor((c0 * points) / p0);
}

/** 差 need 点时给哪几档：第一档刚好够，后面是更大的，最多三档。left = 买完换走那件以后还剩多少 */
export function offers(need: number, shop: Shop) {
  const first = Math.min(shop.max, Math.max(shop.min, need));
  return [first, ...shop.packs.map(([p]) => p).filter((p) => p > first).slice(0, 2)].map((points) => ({ points, price: priceOf(points, shop.packs), left: points - need }));
}
