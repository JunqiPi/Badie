import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUPS, cupOf, ended, enter, field, foe, place, played, purseOf, shelfOf, shelve, sound, unlocked } from '../src/game/cup.ts';

const seeds = Array.from({ length: 400 }, (_, i) => i * 7919 + 3);

test('抽签：八个位置，自己一个，最强的在另外半区，二号在自己这半区', () => {
  for (const cup of CUPS) for (const seed of seeds) {
    const { draw } = enter(cup, 11, seed);
    assert.equal(new Set(draw).size, 8);
    assert.ok(draw.every((l) => l === 0 || (l >= cup.from && l <= cup.to)));
    const half = (l: number) => draw.indexOf(l) >> 2;
    assert.notEqual(half(cup.to), half(0));
    assert.equal(half(cup.to - 1), half(0));
    assert.notEqual(draw.indexOf(cup.to - 1) >> 1, draw.indexOf(0) >> 1);
    assert.ok(foe(enter(cup, 11, seed))!.level <= cup.from + 4);
  }
});

test('自己可能坐在八个位置里的任何一个', () => {
  assert.equal(new Set(seeds.map((s) => enter(CUPS[0], 11, s).draw.indexOf(0))).size, 8);
});

test('一路赢下来是冠军，对手一场比一场强的占多数', () => {
  let harder = 0;
  for (const seed of seeds) {
    let run = enter(CUPS[1], 11, seed);
    const met: number[] = [];
    while (!ended(run)) {
      met.push(foe(run)!.level);
      run = played(run, 11, 6);
    }
    assert.equal(run.results.length, 3);
    assert.equal(place(run), 1);
    assert.equal(foe(run), null);
    assert.equal(new Set(met).size, 3);
    if (met[0] < met[1] && met[1] <= met[2] + 1) harder++;
  }
  assert.ok(harder > seeds.length * 0.6, `${harder}`);
});

test('输在哪一轮就是哪个名次，输了就不能再打', () => {
  for (const [wins, at] of [[0, 8], [1, 4], [2, 2]] as const) {
    let run = enter(CUPS[0], 5, 42);
    for (let i = 0; i < wins; i++) run = played(run, 5, 2);
    assert.equal(place(run), null);
    run = played(run, 3, 5);
    assert.equal(place(run), at);
    assert.equal(played(run, 5, 0), run);
  }
});

test('别的场：同一个 seed 结果一样，强的赢得多，比分都合规', () => {
  let [strong, all] = [0, 0];
  for (const seed of seeds) {
    const a = played(enter(CUPS[0], 21, seed), 21, 10);
    assert.deepEqual(a, played(enter(CUPS[0], 21, seed), 21, 10));
    a.results[0].forEach(([x, y], i) => {
      const [p, q] = [a.draw[i * 2], a.draw[i * 2 + 1]];
      if (!p || !q) return;
      assert.equal(Math.max(x, y), 21);
      assert.ok(Math.min(x, y) >= 0 && Math.min(x, y) <= 19);
      all++;
      if (p > q === x > y) strong++;
    });
    assert.equal(field(a).length, 4);
  }
  assert.ok(strong / all > 0.65 && strong / all < 0.95, `${strong / all}`);
});

test('奖金：名次越高越多，八强没有；打 21 分比 11 分多', () => {
  for (const cup of CUPS) {
    assert.ok(purseOf(cup, 1, 11) > purseOf(cup, 2, 11) && purseOf(cup, 2, 11) > purseOf(cup, 4, 11));
    assert.equal(purseOf(cup, 8, 11), 0);
    assert.ok(purseOf(cup, 1, 21) > purseOf(cup, 1, 11) && purseOf(cup, 1, 5) < purseOf(cup, 1, 11));
  }
});

test('存下来的对阵图读得回来，坏的不要', () => {
  const run = played(enter(cupOf('masters'), 11, 9), 11, 4);
  assert.deepEqual(sound(JSON.parse(JSON.stringify(run))), run);
  for (const bad of [null, {}, 'x', { ...run, cup: 'moon' }, { ...run, draw: [1, 2] }, { ...run, draw: run.draw.map(() => 0) }, { ...run, results: [[[1, 1]]] }, { ...run, target: 7 }]) assert.equal(sound(bad), null);
});

test('名次和奖金跟服务器一样', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270110000000_game_cups.sql', import.meta.url), 'utf8');
  const purse = JSON.parse(/purse constant jsonb := '(.+?)'/.exec(sql)![1]);
  const before = JSON.parse(/before constant jsonb := '(.+?)'/.exec(sql)![1]);
  assert.deepEqual(Object.keys(purse), CUPS.map((c) => c.id));
  CUPS.forEach((c, i) => {
    assert.deepEqual([purse[c.id][1], purse[c.id][2], purse[c.id][4]], c.purse);
    assert.equal(before[c.id], CUPS[i - 1]?.id);
  });
});

test('一站一站开：进过决赛开下一站；记几次冠军、最好第几', () => {
  let run = enter(CUPS[0], 11, 5);
  for (let i = 0; i < 2; i++) run = played(run, 11, 3);
  assert.deepEqual(shelve({}, run), {});
  const second = shelve({}, played(run, 9, 11));
  assert.deepEqual(second, { city: { wins: 0, best: 2 } });
  const first = shelve(second, played(run, 11, 9));
  assert.deepEqual(first, { city: { wins: 1, best: 1 } });
  assert.ok(unlocked('city', {}) && !unlocked('national', {}) && unlocked('national', second) && !unlocked('masters', first));
  assert.deepEqual(shelfOf({ city: { wins: 0, best: 4 } }, undefined, { city: { wins: 2, best: 1 }, national: { wins: 0, best: 8 } }), { city: { wins: 2, best: 1 }, national: { wins: 0, best: 8 } });
});
