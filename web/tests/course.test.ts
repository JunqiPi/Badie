import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, pupil, teacher } from '../src/game/course.ts';
import { HUMAN, Match } from '../src/game/match.ts';
import { padAim, standAt } from '../src/game/input.ts';
import { RIVALS } from '../src/game/rivals.ts';
import { spotOf, type Intent } from '../src/game/strokes.ts';

const seeded = (n: number) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;

/** 跟着卡片做的新手。clumsy：第一次总做成别的 */
function learn(touch: boolean, seed: number, clumsy = false) {
  const m = new Match(teacher(RIVALS[0]), { random: seeded(seed), target: 99, human: pupil(HUMAN) });
  const course = new Course(m, touch);
  m.coach = course;
  let real = 0;
  const seen: string[] = [];
  let slip = clumsy;
  while (course.step !== 'end' && real < 400) {
    const speed = course.speed();
    m.step((1 / 60) * speed);
    real += 1 / 60;
    for (const e of m.take()) course.take(e);
    if (seen.at(-1) !== course.step) {
      seen.push(course.step);
      slip = clumsy;
    }
    if (course.step === 'pick' && speed === 0) course.next();
    if (speed === 0 && m.hitter === 1 && course.move === 'stand') {
      const dir = { x: 0, y: 1 };
      m.place(standAt(dir));
      course.moved(dir);
    }
    const ready = m.phase === 'ready' && m.server === 1 && m.wait <= 0 && !m.serving;
    const waiting = m.phase === 'rally' && m.hitter === -1 && !m.me.swing && m.due !== null;
    if (!ready && !(waiting && (m.due! < 0.07 || speed === 0))) continue;
    const go = (intent: Intent, x = 0, y = 0, spot = false) => {
      const target = m.phase === 'rally' && m.choices ? spotOf(m.choices[intent], x, y) : undefined;
      if (m.press(intent, x, false, 0, target, 0.45, y)) course.swung(x, spot);
    };
    if (slip && !ready) {
      slip = false;
      go(course.move === 'tap' ? 'deep' : 'soft');
      continue;
    }
    if (ready) go('soft');
    else if (course.move === 'up') go('deep');
    else if (course.move === 'down') go('attack');
    else if (course.move === 'tap') go('soft');
    else if (course.move === 'left' || course.move === 'right') go('deep', course.move === 'left' ? -1 : 1);
    else if (course.move === 'spot') {
      const d = padAim(0.8, 0.2);
      go('deep', d.x, d.y, true);
    } else if (course.move === 'hold') m.pause();
    else if (course.move === 'jump') m.jump();
  }
  return { real, seen, score: m.score, course };
}

test('新手关：照着卡片做，每一样都走得完，不算分', () => {
  for (const touch of [true, false]) {
    for (let seed = 1; seed <= 12; seed++) {
      const { real, seen, score, course } = learn(touch, seed * 7919);
      assert.equal(course.step, 'end', `第 ${seed} 次停在 ${seen.at(-1)}`);
      assert.deepEqual(seen.filter((s) => s !== 'end'), course.steps.slice(0, -1));
      assert.ok(real < 130, `用了 ${real.toFixed()} 秒`);
      assert.deepEqual([score[1], score[-1]], [0, 0]);
    }
  }
});

test('新手关：头一次总做错的人也走得完', () => {
  for (let seed = 1; seed <= 8; seed++) assert.equal(learn(seed % 2 === 0, seed * 104729, true).course.step, 'end');
});
