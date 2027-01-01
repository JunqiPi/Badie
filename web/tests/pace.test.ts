// 快慢：比赛全程照真实时间走。人不会被放快到超过真人，击球前后也不会忽然变慢
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Match } from '../src/game/match.ts';
import { pace, TEMPO } from '../src/game/pace.ts';

const at = (o: { stroke?: string; since: number; contact?: number; end?: number; hitter?: 1 | -1; online?: boolean; phase?: string; demo?: boolean }) =>
  pace({
    phase: o.phase ?? 'rally', hitter: o.hitter ?? -1, since: o.since, online: o.online ?? false, demo: o.demo ? {} : null,
    flight: { end: o.end ?? 2 }, shots: [{ stroke: o.stroke ?? 'clear' }], who: () => ({ contact: o.contact === undefined ? null : { t: o.contact } }),
  } as unknown as Match);

test('比赛时钟就是真实时间', () => {
  assert.equal(TEMPO, 1);
});

test('一拍从头到尾一个速度：球在天上不快进，出手前不放慢', () => {
  for (const stroke of ['smash', 'jump-smash', 'kill', 'clear', 'lift', 'net', 'drop']) {
    for (const hitter of [1, -1] as const) {
      for (const contact of [0.25, 0.5, 1.2, 1.6, 2.2]) {
        for (let since = 0; since <= contact + 0.2; since += 0.01) assert.equal(at({ stroke, hitter, since, contact, end: contact + 0.1 }), 1);
      }
    }
  }
});

test('联机、示范、分与分之间也一样', () => {
  for (const stroke of ['smash', 'clear', 'net']) for (let since = 0; since < 1.8; since += 0.1) {
    assert.equal(at({ stroke, since, hitter: 1, online: true, contact: 0.4 }), 1);
  }
  assert.equal(at({ since: 0, phase: 'dead' }), 1);
  assert.equal(at({ since: 0, phase: 'ready' }), 1);
  assert.equal(at({ since: 0.5, demo: true }), 1);
});
