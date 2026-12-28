// 首页：世界地图的数据和目录对得上，对手的城市页真的存在；小游戏的手势和升级
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aimOf } from '../src/game/input.ts';
import { loadProgress, won } from '../src/game/progress.ts';
import { RIVALS } from '../src/game/rivals.ts';
import { allCities, allVenues, countries } from '../src/lib/venues.ts';
import { world } from '../src/lib/world.ts';

test('世界地图：国家数和总数来自目录，点都在图里，加起来不少于九成九的球馆', () => {
  const w = world();
  assert.equal(w.total, allVenues.length);
  assert.equal(w.countries.reduce((sum, c) => sum + c[2], 0), allVenues.length);
  let drawn = 0;
  for (let i = 0; i < w.cells.length; i += 4) {
    assert.ok(w.cells[i] >= 0 && w.cells[i] < w.columns && w.cells[i + 1] >= 0 && w.cells[i + 1] < w.rows);
    assert.ok(w.countries[w.cells[i + 3]]);
    drawn += w.cells[i + 2];
  }
  assert.ok(drawn / w.total > 0.99, `只画出了 ${drawn} / ${w.total}`);
  assert.equal(w.land.reduce((sum, run) => sum + run, 0), w.columns * w.rows, '陆地的格子数和图对不上，要重算');
  assert.ok(w.countries.every(([, , , cities]) => cities.every(([name]) => name)), '有城市没有名字');
  assert.ok(JSON.stringify(w).length < 120_000);
});

test('对手的城市：页面存在，附近真的有球馆', () => {
  const paths = new Set([...countries.map((c) => c.path), ...allCities.filter((c) => c.hasPage).map((c) => c.path)]);
  for (const r of RIVALS) assert.ok(paths.has(r.path), `${r.city} 的页面 ${r.path} 不存在`);
  for (const [city, , , count] of world().cities) assert.ok(count > 0, `${city} 附近没有球馆`);
});

test('手势：竖着划打中间，斜着划打两边，过了 34 度就是边线', () => {
  assert.equal(aimOf(0, -80), 0);
  assert.equal(aimOf(80, -80), 1);
  assert.equal(aimOf(-80, 80), -1);
  assert.ok(aimOf(20, -80) > 0.3 && aimOf(20, -80) < 0.6);
});

test('升级：赢一场开下一级，大比分赢多开一级；9 级以后是巡回赛，最高 15', () => {
  const fresh = loadProgress();
  assert.equal(fresh.open, 1);
  assert.equal(won(fresh, 1, 5, 3).open, 2);
  assert.equal(won(fresh, 1, 5, 0).open, 3);
  assert.equal(won({ ...fresh, open: 9 }, 9, 11, 0).open, 10);
  assert.equal(won({ ...fresh, open: 15 }, 15, 11, 0).open, 15);
  assert.equal(won({ ...fresh, open: 6 }, 2, 5, 3).open, 6);
  assert.deepEqual(won({ ...fresh, beaten: [1] }, 1, 5, 3).beaten, [1]);
});
