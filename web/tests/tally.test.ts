// 小游戏的统计：同一个浏览器什么时候算新来的、第二天又来的、一周内又来的；管理员页上的比例怎么算
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { began, blank, ended, saw, summary, type DayRow, type Memory } from '../src/game/tally.ts';

const events = (hits: [string, string][]) => hits.map(([e, d]) => `${e} ${d}`).join(', ');

test('第一天：看到一次、开打一次，第一局只算一次', () => {
  let m: Memory = blank;
  let hits;
  [m, hits] = saw(m, '2027-01-30');
  assert.equal(events(hits), 'seen 2027-01-30');
  assert.deepEqual(saw(m, '2027-01-30')[1], []);
  [m, hits] = began(m, '2027-01-30', false);
  assert.equal(events(hits), 'start 2027-01-30, player 2027-01-30, new 2027-01-30');
  [m, hits] = ended(m, '2027-01-30');
  assert.equal(events(hits), 'done 2027-01-30, first_done 2027-01-30');
  [m, hits] = began(m, '2027-01-30', false);
  assert.equal(events(hits), 'start 2027-01-30');
  [m, hits] = ended(m, '2027-01-30');
  assert.equal(events(hits), 'done 2027-01-30');
});

test('又来了：记在第一次来的那天，跨月也对，一周内只算一次', () => {
  let m = began(blank, '2027-01-30', false)[0];
  let hits;
  [m, hits] = began(m, '2027-01-31', false);
  assert.equal(events(hits), 'start 2027-01-31, player 2027-01-31, back1 2027-01-30, back7 2027-01-30');
  [m, hits] = began(m, '2027-02-02', false);
  assert.equal(events(hits), 'start 2027-02-02, player 2027-02-02');
  // 隔了三天才来：算一周内，不算第二天
  assert.equal(events(began(began(blank, '2027-01-30', false)[0], '2027-02-02', false)[1]), 'start 2027-02-02, player 2027-02-02, back7 2027-01-30');
  // 第八天、把钟往回拨：都不算又来了
  for (const d of ['2027-02-07', '2027-01-29']) assert.equal(events(began(began(blank, '2027-01-30', false)[0], d, false)[1]), `start ${d}, player ${d}`);
  // 第一局隔天才打完：还是算在第一天
  assert.equal(events(ended(m, '2027-02-02')[1]), 'done 2027-02-02, first_done 2027-01-30');
  assert.equal(events(ended(m, '2027-02-20')[1]), 'done 2027-02-20');
});

test('有统计之前就打过的人：不算新来的，也不算又来了', () => {
  let [m, hits] = began(blank, '2027-01-30', true);
  assert.equal(events(hits), 'start 2027-01-30, player 2027-01-30');
  [m, hits] = began(m, '2027-01-31', true);
  assert.equal(events(hits), 'start 2027-01-31, player 2027-01-31');
  assert.equal(events(ended(m, '2027-01-31')[1]), 'done 2027-01-31');
});

test('比例只用过完的日子：昨天才来的人不拿来算第二天', () => {
  const row = (day: string, n: DayRow['n'], phone = true): DayRow => ({ day, phone, n });
  const s = summary([
    row('2027-01-20', { seen: 100, player: 20, new: 20, first_done: 15, half: 200 }),
    row('2027-01-19', { new: 10, first_done: 5, back1: 0 }),
    row('2027-01-18', { new: 10, first_done: 5, back1: 3 }),
    row('2027-01-18', { new: 10, first_done: 10, back1: 2 }, false),
    row('2027-01-10', { new: 40, back1: 40, back7: 8 }),
  ], '2027-01-20');
  assert.equal(s.fresh, 50);
  assert.deepEqual(s.started, { n: 20, of: 100 });
  assert.deepEqual(s.finished, { n: 35, of: 50 });
  assert.deepEqual(s.nextDay, { n: 5, of: 20 });
  assert.deepEqual(s.week, { n: 8, of: 40 });
  assert.deepEqual(s.minutes, { n: 100, of: 20 });
});

test('网页会送的每一种，数据库都收', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270107000000_game_counts.sql', import.meta.url), 'utf8');
  const code = readFileSync(new URL('../src/game/tally.ts', import.meta.url), 'utf8');
  const mine = [...code.match(/export type Tick = ([^;]+);/)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
  const theirs = [...sql.matchAll(/event text not null check \(event in \(([^)]+)\)/g)][0][1].match(/\w+/g)!.sort();
  assert.deepEqual(mine, theirs);
});
