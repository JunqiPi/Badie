// 首页世界地图的数据：把两万多家球馆并到格子里（一格一个点），附上每个国家有几家。地图上的陆地就是这些球馆自己画出来的。
import { allVenues, countries, distanceKm } from './venues.ts';
import { RIVALS } from '../game/rivals.ts';

/** 米勒投影，去掉南极和北冰洋 */
const TOP = 71;
const BOTTOM = -48;
const miller = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180));
export const COLUMNS = 288;
export const ROWS = Math.round((COLUMNS * (miller(TOP) - miller(BOTTOM))) / (2 * Math.PI));

export const project = (lat: number, lon: number): [number, number] => [
  ((lon + 180) / 360) * COLUMNS,
  ((miller(TOP) - miller(lat)) / (miller(TOP) - miller(BOTTOM))) * ROWS,
];

export interface World {
  total: number;
  columns: number;
  rows: number;
  /** [代码, 地址, 几家] */
  countries: [string, string, number][];
  /** 每个点四个数：列、行、几家、哪个国家 */
  cells: number[];
  /** 游戏对手所在的城市：[名字, 列, 行, 方圆 40 公里几家, 地址] */
  cities: [string, number, number, number, string][];
}

export function world(): World {
  const cells = new Map<string, { x: number; y: number; n: number; by: Map<number, number> }>();
  const index = new Map(countries.map((c, i) => [c.code, i]));
  for (const country of countries) {
    for (const city of country.cities) {
      for (const v of city.venues) {
        const [x, y] = project(v.lat, v.lon).map(Math.floor);
        if (y < 0 || y >= ROWS) continue;
        const key = `${x},${y}`;
        const cell = cells.get(key) ?? { x, y, n: 0, by: new Map<number, number>() };
        cell.n++;
        const i = index.get(country.code)!;
        cell.by.set(i, (cell.by.get(i) ?? 0) + 1);
        cells.set(key, cell);
      }
    }
  }
  return {
    total: allVenues.length,
    columns: COLUMNS,
    rows: ROWS,
    countries: countries.map((c) => [c.code, c.path, c.venueCount]),
    cells: [...cells.values()].flatMap((c) => [c.x, c.y, c.n, [...c.by].sort((a, b) => b[1] - a[1])[0][0]]),
    cities: RIVALS.map((r) => {
      const [x, y] = project(r.at[0], r.at[1]);
      const here = { lat: r.at[0], lon: r.at[1] };
      return [r.city, Math.round(x * 10) / 10, Math.round(y * 10) / 10, allVenues.filter((v) => distanceKm(here, v) < 40).length, r.path];
    }),
  };
}
