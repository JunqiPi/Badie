// 球线和磅数：起步的那一副不改任何东西；高磅打准了重、打偏了轻，低磅两头差得少；几种线各有好处
import assert from 'node:assert/strict';
import test from 'node:test';
import { newBody } from '../src/game/body.ts';
import { OUTFIT } from '../src/game/kit.ts';
import { Match, timing, windowOf } from '../src/game/match.ts';
import { skillOf } from '../src/game/ratings.ts';
import { humanSkill, playerOf } from '../src/game/roster.ts';
import { OPPONENTS } from '../src/game/roster.ts';
import { bedOf, cordOf, gain, pitchOf, pounds, STRINGS, sweetSpot, TENSION } from '../src/game/strings.ts';
import { type Contact, hit } from '../src/game/strokes.ts';
import { kmh, speed } from '../src/game/physics.ts';

const seeded = (s: number) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const all = { speed: 80, stamina: 80, touch: 80, defence: 80, craft: 80, jump: 80 };
/** 站好了从中后场杀一百拍，平均多快 */
function smash(power: number, quality: number, kit: { string?: string; tension?: number }) {
  const s = skillOf({ power, ...all });
  const c = { t: 0.5, p: { x: 0, y: 2.6, z: 4 }, incoming: 8, grip: 'over', spot: { r: 0, d: 4.3 }, stretch: 0.1, spare: 0.3 } as Contact;
  const random = seeded(7);
  let sum = 0;
  for (let i = 0; i < 100; i++) sum += kmh(speed(hit(newBody(1, 1, 1, 1), c, { intent: 'attack', aim: 0.5, quality, smash: s.smash, spread: s.spread, strength: s.strength, bed: bedOf(kit), random }).v));
  return sum / 100;
}

test('24 磅的 House 和没有球线一模一样；乱写的磅数收回到能穿的范围', () => {
  assert.equal(bedOf(OUTFIT), undefined);
  assert.equal(bedOf({}), undefined);
  assert.equal(humanSkill(playerOf('you').ratings).bed, undefined);
  assert.deepEqual([pounds('x'), pounds(99), pounds(3), pounds(26.4), pounds(null)], [TENSION.usual, TENSION.max, TENSION.min, 26, TENSION.usual]);
  assert.equal(cordOf('nope').id, 'house');
  // 每种线都有得有失
  for (const x of STRINGS.slice(1)) {
    const good = [x.smash > 1, x.pace > 1, x.spread < 0.95, x.miss < 1].filter(Boolean).length;
    const bad = [x.smash < 1, x.pace < 1, x.spread > 1, x.miss > 1].filter(Boolean).length;
    assert.ok(good && bad, x.id);
  }
});

test('30 磅：打准了明显更重，打偏了明显没力；26 磅两头都差得不多', () => {
  const at = (tension: number, q: number) => smash(90, q, { tension });
  const [clean, off] = [at(24, 1), at(24, 0.4)];
  assert.ok(at(30, 1) > clean * 1.06, `${at(30, 1)} ${clean}`);
  assert.ok(at(30, 0.4) < off * 0.88, `${at(30, 0.4)} ${off}`);
  assert.ok(at(26, 1) > clean * 1.01 && at(26, 1) < clean * 1.05, `${at(26, 1)} ${clean}`);
  assert.ok(at(26, 0.4) > off * 0.93, `${at(26, 0.4)} ${off}`);
  // 低磅：正和偏几乎一样，谁都打得动
  assert.ok(at(20, 1) - at(20, 0.4) < (clean - off) * 0.9 && at(20, 1) < clean, `${at(20, 1)} ${at(20, 0.4)} ${clean} ${off}`);
  assert.ok(at(20, 1) - at(20, 0.4) < (at(30, 1) - at(30, 0.4)) * 0.35);
  // 每一副线，打得越正总是越快
  for (const { id } of STRINGS) for (const tension of [18, 22, 26, 30, 32]) {
    const bed = bedOf({ string: id, tension }) ?? { k: 0, smash: 1, pace: 1, spread: 1, miss: 1, wide: 1 };
    for (const strength of [0.7, 0.9, 1.05]) for (let q = 0.1; q < 1; q += 0.1) {
      const v = (x: number) => (0.86 + 0.14 * x) * gain(bed, x, strength);
      assert.ok(v(q + 0.1) > v(q) - 0.012, `${id} ${tension} ${strength} ${q}`);
    }
  }
});

test('没练出力气的人穿高磅打准了也赚，但是赚得少；穿低磅不吃亏', () => {
  const more = (power: number) => smash(power, 1, { tension: 30 }) / smash(power, 1, { tension: 24 });
  assert.ok(more(50) > 1.02 && more(50) < 1.04 && more(95) > 1.07, `${more(50)} ${more(95)}`);
  assert.ok(smash(50, 1, { tension: 20 }) > smash(50, 1, { tension: 24 }) * 0.96);
  assert.ok(smash(95, 1, { tension: 20 }) < smash(95, 1, { tension: 24 }) * 0.96);
});

test('高磅甜区小：要点得更准才算打准，够得着的时间不变；重杀那一瞬间不再缩', () => {
  const [tight, loose] = [bedOf({ tension: 32 }), bedOf({ tension: 18 })];
  assert.ok(windowOf(0, 0, tight).clean < windowOf(0).clean * 0.85 && windowOf(0, 0, loose).clean > windowOf(0).clean * 1.15);
  assert.equal(windowOf(0, 0, tight).early, windowOf(0).early);
  assert.equal(windowOf(0, 0, tight).late, windowOf(0).late);
  assert.ok(windowOf(1, 1, tight).clean > windowOf(1, 1).clean * 0.94);
  assert.ok(timing(0.06, 0, 0, tight) < 1 && timing(0.06) === 1);
  assert.ok(sweetSpot(tight) < 0.8 && sweetSpot(loose) > 1.25);
  // 越紧、越细，弹起来越尖
  assert.ok(pitchOf({ tension: 30 }) > pitchOf({ tension: 22 }) && pitchOf({ string: 'snap', tension: 24 }) > pitchOf({ tension: 24 }));
});

/** 一个人照固定的打法打几场，jitter 越大点得越不准；返回赢了几成的分 */
function share(power: number, jitter: number, foe: number, kit: { string?: string; tension?: number }, games: number) {
  const human = { ...humanSkill({ power, speed: power, stamina: power, touch: power, defence: power, craft: power, jump: power }, { player: 'you', ...kit }) };
  let [mine, n] = [0, 0];
  for (let g = 0; g < games; g++) {
    const random = seeded(g * 77 + 5);
    const m = new Match(OPPONENTS[foe], { random: seeded(g * 131 + 7), target: 11, human });
    let [seen, off] = [-1, 0];
    for (let i = 0; i < 60 * 900 && m.phase !== 'over'; i++) {
      m.step(1 / 60);
      const c = m.me.contact;
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 0.5);
      if (m.phase === 'rally' && m.hitter === -1 && seen !== m.hitAt) [seen, off] = [m.hitAt, (random() + random() + random() - 1.5) * 1.2 * jitter];
      if (c && !m.me.swing && m.phase === 'rally' && m.hitter === -1 && m.since >= c.t - 0.02 + off) {
        const x = random();
        const d = Math.abs(c.p.z);
        m.press(c.p.y >= 2.05 ? (d < 5.6 && x < 0.6 ? 'attack' : x < 0.8 ? 'deep' : 'soft') : d < 2.6 ? (x < 0.5 ? 'soft' : 'deep') : x < 0.75 ? 'deep' : 'attack', (random() < 0.5 ? -1 : 1) * (0.5 + 0.4 * random()));
      }
      for (const e of m.take()) if (e.type === 'point') [mine, n] = [mine + (e.to === 1 ? 1 : 0), n + 1];
    }
  }
  return mine / n;
}

test('没有稳赢的一副：点不准的人穿高磅吃亏，穿低磅的粗线占便宜；点得准的人反过来，差得不离谱', () => {
  const sloppy = { tight: share(70, 0.14, 4, { tension: 30 }, 90), easy: share(70, 0.14, 4, { string: 'rope', tension: 21 }, 90) };
  assert.ok(sloppy.easy > sloppy.tight + 0.02, JSON.stringify(sloppy));
  const sharp = { tight: share(92, 0.03, 13, { tension: 30 }, 24), easy: share(92, 0.03, 13, { string: 'rope', tension: 21 }, 14) };
  assert.ok(Math.abs(sharp.tight - sharp.easy) < 0.14, JSON.stringify(sharp));
  assert.ok(sharp.tight - sharp.easy > sloppy.tight - sloppy.easy, JSON.stringify([sharp, sloppy]));
});
