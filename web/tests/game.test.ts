// 小游戏的规则：球的飞行对不对得上真球，转髋、体能、战术有没有真的起作用，各级对手的难度是不是一级比一级高
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { move, newBody, timeTo } from '../src/game/body.ts';
import { Match, learn, timing } from '../src/game/match.ts';
import { flattest, fly, inside, kmh, lob, speed, vec } from '../src/game/physics.ts';
import { ease, finished, loadProgress } from '../src/game/progress.ts';
import { RIVALS } from '../src/game/rivals.ts';
import { type Intent, hit } from '../src/game/strokes.ts';

learn(RIVALS);

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('球路：杀球 200 公里上下、半秒多落地；高远球两秒多；网前球又轻又慢', () => {
  const smash = flattest(vec(0, 2.6, 5.4), vec(1, 0, -5), { cap: 60, margin: 0.1 })!;
  assert.ok(smash.flight.end > 0.45 && smash.flight.end < 0.9, `杀球 ${smash.flight.end}`);
  assert.ok(kmh(smash.speed) > 180);
  const clear = lob(vec(0, 2.6, 6), vec(0, 0, -6.4), Math.PI / 4.5)!;
  assert.ok(clear.flight.end > 1.9 && clear.flight.end < 3.2, `高远 ${clear.flight.end}`);
  assert.ok(Math.abs(clear.flight.land.z + 6.4) < 0.1);
  const net = flattest(vec(0, 1.2, 0.9), vec(0, 0, -0.6), { cap: 16, margin: 0.05, highest: 84 })!;
  assert.ok(kmh(net.speed) < 30);
  // 任何球落地时都不会快过末速度太多
  const drop = fly(vec(0, 12, 0), vec(0, 0, 0));
  assert.ok(speed(drop.samples.at(-1)!.v) < 6.9);
});

test('身体：髋转得越频繁越慢，累了跑得慢、打得飘，往回跑要先刹车', () => {
  const fresh = newBody(1);
  const corner = { r: 1.6, d: 5.6 };
  const quick = timeTo(fresh, corner, 72);
  assert.ok(quick > 0.6 && quick < 1.4, `到后场 ${quick}`);
  assert.ok(timeTo({ ...fresh, hips: 1 }, corner, 72) > quick + 0.03);
  assert.ok(timeTo({ ...fresh, legs: 0 }, corner, 72) > quick + 0.05);
  assert.ok(timeTo({ ...fresh, vr: -3, vd: -2.5 }, corner, 72) > quick + 0.15);
  // 左右来回转四次，髋就沉了
  const b = newBody(1);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 50; k++) move(b, { r: 0, d: 4 }, i % 2 ? 72 : -118, 1 / 60);
  assert.ok(b.hips > 0.35, `hips ${b.hips}`);
  assert.ok(b.legs < 1);
});

test('体能：同样的动作，没腿的人落点更散', () => {
  const spread = (legs: number) => {
    const random = seeded(5);
    let sum = 0;
    for (let i = 0; i < 150; i++) {
      const b = { ...newBody(1), legs };
      const c = { t: 1, p: vec(0.4, 2.5, 5.2), incoming: 10, grip: 'over' as const, spot: { r: 0, d: 5.4 }, stretch: 0.1, spare: 0 };
      const shot = hit(b, c, { intent: 'deep', aim: 0.5, quality: 0.75, smash: 60, spread: 0.7, random });
      sum += Math.abs(shot.flight.land.x - 0.9);
    }
    return sum / 150;
  };
  assert.ok(spread(0.1) > spread(1) * 1.15);
});

test('挥拍时机：早一点晚一点都能打，越准越好', () => {
  assert.equal(timing(0), 1);
  assert.equal(timing(0.05), 1);
  assert.ok(timing(-0.1) > timing(-0.25));
  assert.ok(timing(0.2) < 0.5);
});

/** 一个会挑球、但手有误差的假玩家 */
function play(level: number, noise: number, seed: number) {
  const random = seeded(seed);
  const g = () => Math.sqrt(-2 * Math.log(Math.max(1e-6, random()))) * Math.cos(6.283 * random());
  const m = new Match(RIVALS[level - 1], { random });
  const rallies: number[] = [];
  let when: number | null = null;
  for (let i = 0; i < 120 * 600 && m.phase !== 'over'; i++) {
    m.step(1 / 120);
    for (const e of m.take()) {
      if (e.type === 'hit') when = null;
      if (e.type === 'point') {
        rallies.push(e.shots.length);
        const last = e.shots.at(-1)!;
        // 判线和计分对得上：落在界内就是打的人得分
        if (!['into-net', 'stretched'].includes(e.reason)) assert.equal(e.to === last.side, inside(last.to, -last.side as 1 | -1), e.reason);
      }
      if (e.type === 'hit') assert.ok(Number.isFinite(e.kmh) && e.kmh < 420);
    }
    if (m.phase === 'ready' && m.server === 1) m.press(random() < 0.5 ? 'deep' : 'soft', random() * 2 - 1);
    const c = m.me.contact;
    if (m.phase === 'rally' && m.hitter === -1 && c && !m.me.swing) {
      when ??= c.t + g() * noise - 0.02;
      if (m.since >= when) {
        const intent: Intent = c.stretch > 0.4 ? 'deep' : c.p.y > 2.1 && c.p.z < 4.8 ? 'attack' : m.foe.body.d > 3.9 ? 'soft' : 'deep';
        m.press(intent, m.foe.body.r > 0 ? 0.9 : -0.9);
      }
    }
  }
  assert.equal(m.phase, 'over');
  const [a, b] = [m.score[1], m.score[-1]];
  assert.ok(Math.max(a, b) >= 5 && (Math.abs(a - b) >= 2 || Math.max(a, b) === 7), `${a}:${b}`);
  return { won: a > b, share: a / (a + b), rallies };
}

test('对手一级比一级难：第一级谁都能赢，第九级很难', () => {
  const share = (level: number) => Array.from({ length: 12 }, (_, i) => play(level, 0.07, (i + 1) * 97 + level).share).reduce((a, b) => a + b) / 12;
  const [one, five, nine] = [share(1), share(5), share(9)];
  assert.ok(one > 0.75, `L1 ${one}`);
  assert.ok(one > five && five > nine, `${one} ${five} ${nine}`);
  assert.ok(nine < 0.4, `L9 ${nine}`);
});

test('回合长度像真的单打：平均几拍到二十来拍', () => {
  const all = [2, 4].flatMap((level) => [11, 12, 13].flatMap((s) => play(level, 0.09, s).rallies));
  const mean = all.reduce((a, b) => a + b, 0) / all.length;
  assert.ok(mean > 4 && mean < 24, `${mean}`);
});

test('两边都由电脑打也能打完一场（首页背景用）', () => {
  const m = new Match(RIVALS[7], { random: seeded(3), demo: RIVALS[8] });
  for (let i = 0; i < 120 * 900 && m.phase !== 'over'; i++) {
    m.step(1 / 120);
    m.take();
  }
  assert.equal(m.phase, 'over');
});

test('连胜、连着几天、连输以后对手松一点', () => {
  const on = (d: number) => new Date(2026, 1, d, 20);
  let p = finished(loadProgress(), 3, true, on(27));
  assert.deepEqual([p.wins, p.days], [1, 1]);
  p = finished(p, 3, true, on(27));
  assert.deepEqual([p.wins, p.days], [2, 1]);
  p = finished(p, 4, false, on(28));
  assert.deepEqual([p.wins, p.losses, p.days], [0, 1, 2]);
  // 跨月也算连着；隔一天就从头数
  p = finished(p, 4, false, new Date(2026, 2, 1, 8));
  assert.deepEqual([p.losses, p.days], [2, 3]);
  assert.equal(finished(p, 4, true, new Date(2026, 2, 3)).days, 1);
  assert.equal(ease(RIVALS[3], 1), RIVALS[3]);
  const soft = ease(RIVALS[3], 2).skill;
  assert.ok(soft.touch < RIVALS[3].skill.touch && soft.spread > RIVALS[3].skill.spread);
  assert.deepEqual(ease(RIVALS[3], 4), ease(RIVALS[3], 9));
});
