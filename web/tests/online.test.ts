// 联机：延迟怎么估、丢了的消息怎么补、断线以后从几比几接着打
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ack, Line, type Sent } from '../src/game/line.ts';
import { Match, type Wire } from '../src/game/match.ts';
import { level, skillOf } from '../src/game/ratings.ts';
import { RIVALS } from '../src/game/rivals.ts';
import { humanSkill, playerOf } from '../src/game/roster.ts';

const seeded = (s: number) => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('估延迟：开局卡一下、偶尔堵一下不算数；网络真的变慢了，几次之内跟上', () => {
  const line = new Line<Wire>(() => {}, ['hit'], () => 0);
  line.time(1.4);
  for (let i = 0; i < 4; i++) line.time(0.1);
  assert.ok(line.lag < 0.12, `开局卡一下 ${line.lag}`);
  for (let i = 0; i < 12; i++) line.time(i % 6 ? 0.1 + (i % 3) * 0.01 : 0.9);
  assert.ok(line.lag < 0.14, `偶尔堵 ${line.lag}`);
  for (let i = 0; i < 8; i++) line.time(0.4);
  assert.ok(line.lag > 0.35, `真的变慢 ${line.lag}`);
  for (let i = 0; i < 12; i++) line.time(5);
  assert.equal(line.lag, 0.6);
});

test('传话：丢了会补，先后乱了会排好，重复的只算一次', () => {
  let t = 0;
  const got: number[] = [];
  const net = seeded(4);
  const mail: { at: number; to: 'a' | 'b'; m: Sent<{ k: string; i: number }> | Ack }[] = [];
  const post = (to: 'a' | 'b') => (m: Sent<{ k: string; i: number }> | Ack) => net() > 0.3 && mail.push({ at: t + 0.05 + net() * 0.3, to, m });
  const ends = { a: new Line<{ k: string; i: number }>(post('b'), ['hit'], () => t), b: new Line<{ k: string; i: number }>(post('a'), ['hit'], () => t) };
  for (let i = 0; i < 60 * 40; i++, t += 1 / 60) {
    if (i % 30 === 0 && i < 30 * 40) ends.a.send({ k: 'hit', i: i / 30 });
    ends.a.nudge();
    for (let n = mail.length - 1; n >= 0; n--) if (mail[n].at <= t) for (const m of ends[mail[n].to].hear(mail.splice(n, 1)[0].m)) got.push(m.i);
  }
  assert.deepEqual(got, Array.from({ length: 40 }, (_, i) => i));
});

/** 两台机器对打；打到一半，one 那边刷新网页，照对方说的比分接着打 */
function broken(seed: number, at: number) {
  const random = seeded(seed);
  const [A, B] = ['you', 'li'].map((p) => ({ ...playerOf(p), even: level(playerOf(p).ratings, 82) }));
  const side = (me: typeof A, foe: typeof A, first: boolean) =>
    new Match({ ...RIVALS[5], hand: foe.hand, skill: skillOf(foe.even) }, { target: 5, random, human: humanSkill(me.even), hand: me.hand, online: { first } });
  const games = [side(A, B, true), side(B, A, false)];
  let mail: { at: number; to: number; wire: Sent<Wire> | Ack }[] = [];
  let t = 0;
  const wire = () => games.map((_, i) => new Line<Wire>((m) => void mail.push({ at: t + 0.05 + random() * 0.04, to: 1 - i, wire: JSON.parse(JSON.stringify(m)) }), ['serve', 'hit', 'point'], () => t));
  let lines = wire();
  let back: number[] | null = null;
  const when: (number | null)[] = [null, null];
  for (; t < 400 && games.some((g) => g.phase !== 'over'); t += 1 / 60) {
    if (!back && t >= at && games[1].phase === 'rally') {
      // 正在飞的那一分归没走的人，和 CourtGame 里 back() 的算法一样
      const g = games[1];
      const mine = [g.score[1] + 1, g.score[-1]];
      back = [mine[1], mine[0]];
      g.restore(mine[0], mine[1], 1);
      games[0] = side(A, B, true);
      games[0].restore(mine[1], mine[0], -1);
      mail = [];
      lines = wire();
    }
    games.forEach((g, i) => {
      g.step(1 / 60);
      for (const e of g.take()) if (e.type === 'hit') when[i] = null;
      if (g.phase === 'ready' && g.server === 1 && g.wait <= 0) g.press('deep', random() * 2 - 1);
      const c = g.me.contact;
      if (g.phase === 'rally' && g.hitter === -1 && c && !g.me.swing) {
        when[i] ??= c.t + (random() - 0.5) * 0.24;
        if (g.since >= when[i]!) g.press(c.incoming > 25 ? 'soft' : c.p.y > 2.1 && c.p.z < 5 ? 'attack' : 'deep', g.foe.body.r > 0 ? 0.9 : -0.9);
      }
      for (const w of g.wires.splice(0)) lines[i].send(w);
      lines[i].nudge();
    });
    for (let i = 0; i < mail.length; ) {
      if (mail[i].at > t) i++;
      else {
        const [m] = mail.splice(i, 1);
        for (const w of lines[m.to].hear(m.wire)) games[m.to].receive(w);
      }
    }
  }
  return { games, back };
}

test('刷新网页回来：从说好的比分接着打，两边一直到最后都一样', () => {
  for (const [seed, at] of [[3, 4], [8, 25], [21, 60]]) {
    const { games, back } = broken(seed, at);
    assert.ok(back, `断过线 ${seed}`);
    assert.ok(games.every((g) => g.phase === 'over'), `打完了 ${seed}`);
    assert.deepEqual([games[0].score[1], games[0].score[-1]], [games[1].score[-1], games[1].score[1]]);
    assert.ok(games[0].score[1] >= back[0] && games[0].score[-1] >= back[1], `分数没有倒退 ${seed}`);
  }
});

test('球下网以后再按：不会告诉对方打到了，只说这一分没了', () => {
  const m = new Match(RIVALS[5], { target: 5, random: seeded(1), human: humanSkill(playerOf('you').ratings), online: { first: false } });
  m.receive({ k: 'serve' });
  // 对方打过来的平球，比网低一点
  m.receive({ k: 'hit', p: { x: 0, y: 1.62, z: 3 }, v: { x: 0.1, y: -0.6, z: -22 }, stroke: 'net', intent: 'soft', target: { r: 0, d: 1 }, quality: 1, stretch: 0, dive: false, held: false, off: 0, at: { r: 0, d: 3 }, seed: 1 });
  let down = false;
  for (let i = 0; i < 200 && m.phase === 'rally'; i++) {
    m.step(1 / 60);
    if (m.take().some((e) => e.type === 'netted' || (e.type === 'tape' && !e.over))) down = true;
    if (down) m.press('soft', 0);
  }
  assert.ok(down, '下网了');
  assert.deepEqual(m.wires.map((w) => w.k).filter((k) => k !== 'plan'), ['point']);
});

test('断线那一分正好是最后一分：回来就是打完了，不会卡住', () => {
  const g = new Match(RIVALS[5], { target: 5, random: seeded(1), online: { first: true } });
  g.restore(5, 2, 1);
  for (let i = 0; i < 60 * 8 && g.phase !== 'over'; i++) g.step(1 / 60);
  assert.equal(g.phase, 'over');
  assert.deepEqual([g.score[1], g.score[-1]], [5, 2]);
});
