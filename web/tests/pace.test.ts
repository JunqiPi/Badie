// 快慢：杀过来的球不能比平常慢，轮到人打的那一下要回到平常的速度，联机两边要一样
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Match } from '../src/game/match.ts';
import { pace, TEMPO } from '../src/game/pace.ts';

const at = (o: { stroke?: string; since: number; contact?: number; end?: number; hitter?: 1 | -1; online?: boolean; phase?: string; demo?: boolean }) =>
  pace({
    phase: o.phase ?? 'rally', hitter: o.hitter ?? -1, since: o.since, online: o.online ?? false, demo: o.demo ? {} : null,
    flight: { end: o.end ?? 2 }, shots: [{ stroke: o.stroke ?? 'clear' }], who: () => ({ contact: o.contact === undefined ? null : { t: o.contact } }),
  } as unknown as Match);

test('杀过来的球一出拍就比平常快，到手边收回平常的速度', () => {
  for (const contact of [0.22, 0.3, 0.4, 0.5, 0.6]) {
    for (let since = 0; since < contact; since += 0.01) assert.ok(at({ stroke: 'smash', since, contact, end: contact + 0.1 }) >= TEMPO - 1e-9);
    assert.ok(at({ stroke: 'smash', since: 0.02, contact, end: contact + 0.1 }) > TEMPO + 0.03);
    assert.ok(Math.abs(at({ stroke: 'smash', since: contact, contact, end: contact + 0.1 }) - TEMPO) < 1e-9);
  }
  // 飞得久的剪得多：顶尖的那种本来就快，留够反应的时间
  assert.ok(at({ stroke: 'smash', since: 0, contact: 0.52 }) > at({ stroke: 'smash', since: 0, contact: 0.25 }) + 0.2);
});

test('我挑高了等他杀：球飘着的那段快进，他出手前慢下来看得清', () => {
  const foe = (since: number) => at({ stroke: 'lift', hitter: 1, since, contact: 1.6 });
  assert.ok(foe(0.9) > 1.7);
  assert.ok(foe(1.5) < 1.3 && foe(0.1) < 1.3);
  // 加起来：以前要等 1.36 秒，现在不到 1.12 秒
  let real = 0;
  for (let t = 0; t < 1.6; t += 0.005) real += 0.005 / foe(t);
  assert.ok(real < 1.12 && real > 0.95, `${real}`);
});

test('轮到自己打高球：最后零点四秒是平常的速度', () => {
  for (const left of [0.4, 0.2, 0.05, 0]) assert.ok(Math.abs(at({ stroke: 'clear', since: 1.6 - left, contact: 1.6 }) - TEMPO) < 1e-9);
});

test('联机：两台机器各看各的，算出来一样；分与分之间照原速', () => {
  for (const stroke of ['smash', 'clear', 'net']) for (let since = 0; since < 1.8; since += 0.1) {
    assert.equal(at({ stroke, since, hitter: 1, online: true, contact: 0.4 }), at({ stroke, since, hitter: -1, online: true, contact: 1.2 }));
  }
  assert.equal(at({ since: 0, phase: 'dead' }), 1);
  assert.equal(at({ since: 0.5, demo: true }), TEMPO);
});
