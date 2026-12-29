import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Drill, DRILLS, type DrillId, feeder, gainOf, openTo, PASS, REPS, starsOf, trainee, within } from '../src/game/drills.ts';
import { Match } from '../src/game/match.ts';
import { RIVALS } from '../src/game/rivals.ts';
import { humanSkill, ROSTER } from '../src/game/roster.ts';
import { spotOf } from '../src/game/strokes.ts';

const seeded = (n: number) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;

/** 照着提示打的人；lazy = 站着不动，一拍都不打 */
function practise(id: DrillId, level: number, seed: number, lazy = false) {
  const random = seeded(seed);
  const m = new Match(feeder(RIVALS[3]), { random, target: 99, human: trainee(humanSkill(ROSTER[0].ratings), id) });
  const d = new Drill(m, id, level, random);
  m.train(d);
  let real = 0;
  let loose = 0;
  let paused = -1;
  let points = 0;
  const lit = new Set<string>();
  while (!d.done && real < 120) {
    m.step(1 / 60);
    real += 1 / 60;
    loose = Math.max(loose, m.loose.length);
    const z = d.zone;
    lit.add(JSON.stringify(z));
    for (const e of m.take()) {
      if (e.type === 'point') points++;
      d.take(e);
    }
    if (lazy || m.phase !== 'rally' || m.hitter !== -1 || m.me.swing || m.due === null) continue;
    if (id === 'leap' && !m.me.leap && m.canJump) m.jump();
    if (id === 'hold' && paused !== m.hitAt && m.due < 0.6 && m.lingers) {
      paused = m.hitAt;
      m.pause();
    }
    if (m.due > 0.03) continue;
    const intent = id === 'smash' || id === 'leap' ? 'attack' : id === 'net' || id === 'block' || (z && z.d0 < 1) ? 'soft' : 'deep';
    const mid = z ? (z.r0 + z.r1) / 2 : 0;
    const side = Math.abs(mid) > 0.2 ? -Math.sign(mid) * 0.88 : 0;
    m.press(intent, side, false, 0, m.choices ? spotOf(m.choices[intent], side, 0) : undefined, 0.45, 0);
  }
  return { d, m, real, loose, points, lit };
}

for (const { id } of DRILLS) {
  test(`训练 ${id}：三档都打得完，照着打第一档过得去`, () => {
    for (const level of [1, 2, 3]) {
      const seeds = level === 1 ? [11, 222, 3333, 44444] : [55];
      const runs = seeds.map((s) => practise(id, level, s));
      for (const r of runs) {
        assert.ok(r.d.done, `第 ${level} 档没打完`);
        assert.ok(r.real < 75, `第 ${level} 档打了 ${r.real.toFixed(0)} 秒`);
        assert.ok(r.loose <= 14, '地上的球太多');
        assert.deepEqual(r.m.score, { 1: 0, [-1]: 0 }, '训练不算分');
      }
      if (level === 1) assert.ok(runs.reduce((a, r) => a + r.d.hits, 0) / runs.length >= PASS - 0.5, `第一档平均只进 ${runs.map((r) => r.d.hits)}`);
    }
  });
}

test('一拍都不打：十个都算没打到，照样会结束', () => {
  for (const id of ['smash', 'net', 'block', 'corners'] as const) {
    const { d } = practise(id, 1, 77, true);
    assert.ok(d.done, id);
    assert.equal(d.hits, 0);
    assert.equal(d.marks.length, REPS);
    assert.ok(d.marks.every((k) => k.fault === 'miss'), id);
  }
});

test('停顿变线：停住以后亮的地方会换', () => {
  const { d, lit } = practise('hold', 2, 99);
  assert.ok(d.done);
  assert.ok([...lit].filter((z) => z !== 'null').length >= 2);
});

test('星星、下一档、涨多少', () => {
  assert.deepEqual([4, 5, 6, 7, 8, 9, 10].map(starsOf), [0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual([[], [6, 0, 0], [7, 0, 0], [7, 6, 0], [9, 7, 0], [3, 9, 0]].map(openTo), [1, 1, 2, 2, 3, 1]);
  assert.deepEqual([gainOf(1, 10), gainOf(2, 9), gainOf(3, 8), gainOf(2, 0)], [10, 14, 16, 0]);
  assert.ok(within({ r0: -1, r1: 1, d0: 2, d1: 3 }, { r: 0, d: 2.5 }) && !within({ r0: -1, r1: 1, d0: 2, d1: 3 }, { r: 1.2, d: 2.5 }));
});
