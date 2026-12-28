// 小游戏里球员、装备、点数、落点、预判、假动作、联机的规则
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { base, newBody } from '../src/game/body.ts';
import { targetOf } from '../src/game/input.ts';
import { earned, OUTFIT, RACKETS, SHIRTS, SHOES } from '../src/game/kit.ts';
import { learn, Match, type Wire } from '../src/game/match.ts';
import { vec } from '../src/game/physics.ts';
import { won } from '../src/game/progress.ts';
import { level, overall, RATINGS, skillOf } from '../src/game/ratings.ts';
import { RIVALS, type Skill } from '../src/game/rivals.ts';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, ROSTER, skillFor } from '../src/game/roster.ts';
import { type Contact, DEPTH, hit, type Intent, plan } from '../src/game/strokes.ts';

learn(OPPONENTS);

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const over = (d: number, y = 2.65, spare = 0.4, stretch = 0): Contact => ({ t: 1, p: vec(0.6, y, d), incoming: 6, grip: 'over', spot: { r: 0.4, d: d + 0.3 }, stretch, spare });
const strike = (s: Skill, c: Contact, intent: Intent, random = seeded(4), target?: { r: number; d: number }, aim = 0.9) => {
  const b = newBody(1, 1, s.agility, s.stamina);
  return hit(b, c, { intent, aim, quality: 0.95, smash: s.smash, spread: s.spread, strength: s.strength, defence: s.defence, target, random });
};

/** 同级的人站在回位点、不猜方向，这一拍杀球够不够得着 */
function unreachable(s: Skill, d: number) {
  const random = seeded(9);
  let lost = 0;
  let all = 0;
  for (let i = 0; i < 160; i++) {
    const shot = strike(s, over(d, 2.6 + s.jump * 0.8), 'attack', random, undefined, [0.9, 0, -0.9, 0.5][i % 4]);
    if ((shot.flight.clearance ?? -1) < 0.012) continue;
    all++;
    const foe = newBody(-1, 1, s.agility, s.stamina);
    Object.assign(foe, base('deep', 0));
    if (!plan(foe, shot.flight, 0, s.reaction * (1.12 - 0.34 * s.defence), s.eager, s.jump)) lost++;
  }
  return lost / all;
}

test('杀球有没有用看离网多远：中场的杀球大多接不到，底线的三级杀球接得到', () => {
  for (const at of [3, 5, 7, 9]) {
    const s = RIVALS[at - 1].skill;
    assert.ok(unreachable(s, 3.6) > 0.55, `L${at} 3.6 米 ${unreachable(s, 3.6)}`);
    assert.ok(unreachable(s, 3.6) > unreachable(s, 5.9), `L${at} ${unreachable(s, 3.6)} ${unreachable(s, 5.9)}`);
  }
  assert.ok(unreachable(RIVALS[2].skill, 5.9) < 0.2);
  // 重炮手在后场也杀得死人
  assert.ok(unreachable(skillOf(playerOf('zed').ratings), 5.4) > 0.4);
});

test('力气：人没到位、反手头顶，高远球打不到底；三级的后场杀球比顶尖慢一大截', () => {
  const you = humanSkill(ratingsOf(OUTFIT));
  const deep = (c: Contact) => -strike(you, c, 'deep').flight.land.z;
  assert.ok(deep(over(6)) > 5.6, `从容 ${deep(over(6))}`);
  assert.ok(deep(over(6, 2.3, 0, 1)) < deep(over(6)) - 1.5, `勉强 ${deep(over(6, 2.3, 0, 1))}`);
  assert.ok(deep({ ...over(6, 2.3, 0, 0.5), grip: 'back-over' }) < 4.6);
  const kmh = (s: Skill) => { const { v } = strike(s, over(5.8, 2.6 + s.jump * 0.8), 'attack'); return Math.hypot(v.x, v.y, v.z) * 3.6; };
  assert.ok(kmh(RIVALS[2].skill) < 190, `${kmh(RIVALS[2].skill)}`);
  assert.ok(kmh(skillOf(playerOf('zed').ratings)) > 380);
});

test('落点：拖到哪就往哪打，超出这种打法打得到的范围就打到边上', () => {
  const s = { ...humanSkill(ratingsOf(OUTFIT)), spread: 0 };
  const land = (intent: Intent, r: number, d: number) => { const l = strike(s, over(5), intent, () => 0.5, { r, d }).flight.land; return [-l.x, -l.z]; };
  for (const [intent, r, d] of [['deep', 1.8, 6.2], ['deep', -1.8, 5.2], ['soft', 1.5, 1.8], ['attack', -1.6, 4.4]] as [Intent, number, number][]) {
    const [x, z] = land(intent, r, d);
    assert.ok(Math.abs(x - r) < 0.45 && Math.abs(z - d) < 0.9, `${intent} 想打 ${r},${d} 落在 ${x.toFixed(2)},${z.toFixed(2)}`);
  }
  assert.ok(DEPTH.clear![0] < DEPTH.clear![1]);
  // 手指往上推得越多越深；往右拖就是打到右边（对方的左手边）
  assert.equal(targetOf(0, 0, 400, 800).intent, 'soft');
  assert.equal(targetOf(0, -200, 400, 800).intent, 'deep');
  assert.ok(targetOf(60, -100, 400, 800).target.r < 0 && targetOf(60, -100, 400, 800).aim > 0);
});

test('预判和假动作：猜对方向起动快，猜反了慢；最后一刻换落点，对方先跑错', () => {
  const m = new Match(RIVALS[4], { random: seeded(2), target: 11 });
  const shot = (x: number) => strike(RIVALS[6].skill, over(4.5), 'attack', seeded(3), { r: x, d: 4.4 });
  const react = (wish: number | null, x: number) => {
    m.me.wish = wish === null ? null : { r: wish, d: 3.6 };
    m.me.body.r = 0;
    (m as unknown as { guess: (...a: unknown[]) => void }).guess(m.me, { ...shot(x), flight: { ...shot(x).flight, land: vec(x, 0, 4.4) } }, false);
    return m.me.react;
  };
  const plain = react(null, 1.8);
  assert.ok(react(1, 1.8) < plain * 0.5 && react(-1, 1.8) > plain);
  // 自己选的站位有边界，出不了半场
  m.place({ r: 9, d: -3 });
  assert.deepEqual(m.me.wish, { r: 2, d: 1.5 });
  // 晃向一边、最后换到另一边
  const run = (feint: boolean) => {
    let fooled = 0;
    for (let i = 0; i < 40; i++) {
      const g = new Match(RIVALS[2], { random: seeded(50 + i) });
      const s = strike(g.me.skill, over(5), 'soft');
      (g as unknown as { guess: (...a: unknown[]) => void }).guess(g.foe, s, true, feint ? { intent: 'deep', aim: -0.9 } : undefined);
      if (g.foe.decoy) fooled++;
    }
    return fooled;
  };
  assert.equal(run(false), 0);
  assert.ok(run(true) > 20);
});

test('招牌反手杀：只有这一位反手高点也能杀，别人反手只有一半力', () => {
  const back: Contact = { ...over(5.4, 2.7), grip: 'back-over' };
  const speed = (id: string) => {
    const s = skillFor(id, playerOf(id).ratings);
    const { v } = hit({ ...newBody(1, 1, s.agility, s.stamina), backhand: s.backhand }, back, { intent: 'attack', aim: 0, quality: 0.95, smash: s.smash, spread: 0, strength: s.strength, defence: s.defence, random: () => 0.5 });
    return Math.hypot(v.x, v.y, v.z) * 3.6;
  };
  assert.ok(speed('zed') > 270, `${speed('zed')}`);
  assert.ok(speed('vic') < speed('zed') * 0.75, `${speed('vic')}`);
  assert.deepEqual(ROSTER.filter((p) => p.backhand).map((p) => p.id), ['zed']);
});

test('比分：5、11、21 都要领先两分，21 分制封顶 30', () => {
  const m = new Match(RIVALS[0], { target: 21 });
  const at = (a: number, b: number) => { m.score[1] = a; m.score[-1] = b; return m.done; };
  assert.deepEqual([at(20, 5), at(21, 19), at(21, 20), at(24, 22), at(29, 28), at(30, 29)], [false, true, false, true, false, true]);
  m.target = 11;
  assert.deepEqual([at(11, 10), at(12, 10), at(15, 14)], [false, true, true]);
  m.target = 5;
  assert.deepEqual([at(5, 4), at(6, 4), at(7, 6)], [false, true, true]);
});

test('球员和装备：越贵越强，装备有加就有减；联机拉平以后谁都不占便宜', () => {
  const clubs = ROSTER.filter((p) => p.tier === 'club').map((p) => overall(p.ratings));
  const nationals = ROSTER.filter((p) => p.tier === 'national').map((p) => overall(p.ratings));
  const legends = ROSTER.filter((p) => p.tier === 'legend').map((p) => overall(p.ratings));
  assert.ok(Math.max(...clubs) < Math.min(...nationals) && Math.max(...nationals) < Math.min(...legends));
  assert.ok(legends.length >= 5 && nationals.length >= 3 && clubs.length >= 3);
  assert.equal(new Set(ROSTER.map((p) => p.id)).size, ROSTER.length);
  for (const x of [...RACKETS, ...SHOES]) {
    const sum = Object.values(x.add).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum) <= 5, `${x.id} ${sum}`);
    if (x.price) assert.ok(Object.values(x.add).some((n) => n < 0), x.id);
  }
  for (const p of ROSTER) assert.ok(Math.abs(overall(level(p.ratings, 82)) - 82) <= 1, p.id);
  // 平抑以后长处还在
  const zed = level(playerOf('zed').ratings, 82);
  assert.ok(zed.power > zed.stamina + 10);
  for (const k of RATINGS) assert.ok(zed[k] >= 20 && zed[k] <= 99);
  // 撞衫了对手换一身
  const mine = lookOf(OUTFIT);
  assert.notEqual(apart(mine, mine).shirt, mine.shirt);
});

test('点数：赢强的多、赢弱的少，用强太多的球员刷不动；升级最多到十五级', () => {
  assert.ok(earned(11, true, 5, 11) > earned(11, true, 2, 11));
  assert.ok(earned(11, true, 5, 11) > earned(5, true, 5, 5) && earned(11, true, 5, 11) > earned(9, false, 5, 11));
  assert.ok(earned(11, true, 1, 11, 50) < earned(11, true, 1, 11) * 0.5);
  const p = { open: 15, beaten: [] } as unknown as Parameters<typeof won>[0];
  assert.equal(won(p, 15, 11, 0).open, 15);
  assert.equal(won({ ...p, open: 3 }, 3, 11, 2).open, 5);
  assert.equal(won({ ...p, open: 9 }, 9, 11, 2).open, 10);
});

test('价目表：数据库里的价钱和网页上的一样', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270102000000_game_saves.sql', import.meta.url), 'utf8');
  const there = Object.fromEntries([...sql.matchAll(/\('((?:player|racket|shoes|shirt):[a-z-]+)', (\d+)\)/g)].map((m) => [m[1], Number(m[2])]));
  const here = Object.fromEntries(([['player', ROSTER], ['racket', RACKETS], ['shoes', SHOES], ['shirt', SHIRTS]] as const).flatMap(([k, list]) => list.filter((x) => x.price).map((x) => [`${k}:${x.id}`, x.price])));
  assert.deepEqual(there, here);
});

test('联机：两台机器各算各的，网络有延迟，比分和每一分的结果还是一样', () => {
  const random = seeded(77);
  const [A, B] = [playerOf('you'), playerOf('zed')].map((p) => ({ ...p, even: level(p.ratings, 82) }));
  const side = (me: typeof A, foe: typeof A, first: boolean) =>
    new Match({ ...RIVALS[5], hand: foe.hand, skill: skillOf(foe.even) }, { target: 5, random, human: humanSkill(me.even), hand: me.hand, online: { first } });
  const games = [side(A, B, true), side(B, A, false)];
  const said: string[][] = [[], []];
  const mail: { at: number; to: number; wire: Wire }[] = [];
  const last = [0, 0];
  const when: (number | null)[] = [null, null];
  let t = 0;
  for (; t < 600 && games.some((g) => g.phase !== 'over'); t += 1 / 60) {
    games.forEach((g, i) => {
      g.step(1 / 60);
      for (const e of g.take()) {
        if (e.type === 'hit') when[i] = null;
        if (e.type === 'point') said[i].push(`${e.to === (i ? -1 : 1)} ${e.reason} ${e.shots.length}`);
      }
      if (g.phase === 'ready' && g.server === 1 && g.wait <= 0) g.press(random() < 0.5 ? 'deep' : 'soft', random() * 2 - 1);
      const c = g.me.contact;
      if (g.phase === 'rally' && g.hitter === -1 && c && !g.me.swing) {
        when[i] ??= c.t + (random() - 0.5) * 0.2;
        if (g.since >= when[i]!) g.press(c.incoming > 25 ? 'soft' : c.p.y > 2.1 && c.p.z < 5 ? 'attack' : g.foe.body.d > 3.4 ? 'soft' : 'deep', g.foe.body.r > 0 ? 0.9 : -0.9);
      }
      for (const wire of g.wires.splice(0)) {
        last[i] = Math.max(last[i] + 1e-4, t + 0.05 + random() * 0.05);
        mail.push({ at: last[i], to: 1 - i, wire: JSON.parse(JSON.stringify(wire)) as Wire });
      }
    });
    for (let i = 0; i < mail.length; ) {
      if (mail[i].at > t) i++;
      else {
        const [m] = mail.splice(i, 1);
        games[m.to].receive(m.wire);
      }
    }
  }
  assert.ok(games.every((g) => g.phase === 'over'), '两边都打完了');
  assert.deepEqual(said[0], said[1]);
  assert.deepEqual([games[0].score[1], games[0].score[-1]], [games[1].score[-1], games[1].score[1]]);
});
