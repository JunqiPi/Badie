// 小游戏里球员、装备、点数、落点、预判、假动作、联机的规则
import { ahead, gaze, onScreen, toward } from '../src/game/scene/gaze.ts';
import { loadMoves, Mover } from '../src/game/scene/mover.ts';
import assert from 'node:assert/strict';
import { padAim } from '../src/game/input.ts';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { base, COST, METRE, move, newBody, rest, tire } from '../src/game/body.ts';
import { cloneOf, EVEN, type Habit, HabitLog } from '../src/game/clone.ts';
import { standAt } from '../src/game/input.ts';
import { CHEERS, earned, OUTFIT, RACKETS, SHIRTS, SHOES } from '../src/game/kit.ts';
import { STRINGS } from '../src/game/strings.ts';
import { type Ack, Line, type Sent } from '../src/game/line.ts';
import { killChance, learn, Match, reactTo, timing, windowOf, type Wire } from '../src/game/match.ts';
import { COURT, fly, vec } from '../src/game/physics.ts';
import { offers, priceOf } from '../src/game/price.ts';
import { won } from '../src/game/progress.ts';
import { canLeap, JUMP_FROM, level, overall, RATINGS, skillOf, TRAIN_MAX, trainCost } from '../src/game/ratings.ts';
import { type Rival, RIVALS, type Skill } from '../src/game/rivals.ts';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, ROSTER, skillFor, trainedRatings } from '../src/game/roster.ts';
import { circle, type Contact, DEPTH, hit, type Intent, plan, ready, serveSpot, spotOf, springOf } from '../src/game/strokes.ts';
import { CURRENCY, MAX, MIN, PACKS, priceOf as serverPrice } from '../../supabase/functions/game-points/prices.ts';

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
    if (!plan(foe, shot.flight, 0, reactTo(s, true), s.eager, s.jump)) lost++;
  }
  return lost / all;
}

test('杀球有没有用看离网多远：中场的杀球大多接不到，底线的三级杀球接得到', () => {
  for (const at of [3, 5, 7, 9]) {
    const s = RIVALS[at - 1].skill;
    assert.ok(unreachable(s, 3.6) > 0.55, `L${at} 3.6 米 ${unreachable(s, 3.6)}`);
    assert.ok(unreachable(s, 3.6) > unreachable(s, 5.9), `L${at} ${unreachable(s, 3.6)} ${unreachable(s, 5.9)}`);
  }
  assert.ok(unreachable(RIVALS[2].skill, 5.9) < 0.45, `${unreachable(RIVALS[2].skill, 5.9)}`);
  // 重炮手在后场也杀得死人
  assert.ok(unreachable(skillOf(playerOf('zack').ratings), 5.4) > 0.4);
});

test('力气：人没到位、反手头顶，高远球打不到底；三级的后场杀球比顶尖慢一大截', () => {
  const you = humanSkill(ratingsOf(OUTFIT));
  const deep = (c: Contact) => -strike(you, c, 'deep').flight.land.z;
  assert.ok(deep(over(6)) > 5.6, `从容 ${deep(over(6))}`);
  assert.ok(deep(over(6, 2.3, 0, 1)) < deep(over(6)) - 1.5, `勉强 ${deep(over(6, 2.3, 0, 1))}`);
  assert.ok(deep({ ...over(6, 2.3, 0, 0.5), grip: 'back-over' }) < 4.6);
  const kmh = (s: Skill) => { const { v } = strike(s, over(5.8, 2.6 + s.jump * 0.8), 'attack'); return Math.hypot(v.x, v.y, v.z) * 3.6; };
  assert.ok(kmh(RIVALS[2].skill) < 290, `${kmh(RIVALS[2].skill)}`);
  assert.ok(kmh(skillOf(playerOf('zack').ratings)) > 400);
});

test('杀球多快：新手站好了 230 到 260 公里；Zack 完美跳杀 450 以上，运气好才到 550，谁也超不过', () => {
  const speeds = (id: string, leap: boolean) => {
    const s = humanSkill(playerOf(id).ratings, { player: id });
    const random = seeded(5);
    return Array.from({ length: 3000 }, (_, i) => {
      const c = { ...over(4.6, leap ? 2.9 : 2.6), leap };
      const { v } = hit(newBody(1, 1, s.agility, s.stamina), c, { intent: 'attack', aim: 0.5, quality: i % 2 ? 1 : 0.85, smash: s.smash, spread: s.spread, strength: s.strength, defence: s.defence, spring: springOf(s.jump), random });
      return Math.hypot(v.x, v.y, v.z) * 3.6;
    }).sort((a, b) => a - b);
  };
  const you = speeds('you', false);
  const zack = speeds('zack', true);
  assert.ok(you[0] > 230 && you[2999] < 260, `${you[0]} ${you[2999]}`);
  assert.ok(zack[1500] > 450 && zack[1500] < 490 && zack[2999] > 535 && zack[2999] <= 551, `${zack[1500]} ${zack[2999]}`);
  // 冲到 530 以上的，一百个里不到四个
  assert.ok(zack.filter((v) => v > 530).length < 120, `${zack.filter((v) => v > 530).length}`);
});

test('杀球不管多大力气、在哪打、打多深，都是往下压的，不会飞成高球', () => {
  for (const smash of [60, 80, 100, 114, 125]) for (const d of [3, 4, 5, 6]) for (const y of [2.55, 2.8, 3.05]) for (const deep of [3.6, 5.4, 6.2]) for (const r of [-2, 0, 2]) {
    const { v } = hit(newBody(1, 1, 1, 1), over(d, y), { intent: 'attack', aim: 0, quality: 1, smash, spread: 0, strength: 1, defence: 0.8, target: { r, d: deep }, random: () => 0.5 });
    assert.ok(v.y < 3, `力气 ${smash}，离网 ${d}，高 ${y}，打 ${deep} 米深：往上飞了 ${v.y}`);
  }
});

test('落点：拖到哪就往哪打，超出这种打法打得到的范围就打到边上', () => {
  const s = { ...humanSkill(ratingsOf(OUTFIT)), spread: 0 };
  const land = (intent: Intent, r: number, d: number) => { const l = strike(s, over(5), intent, () => 0.5, { r, d }).flight.land; return [-l.x, -l.z]; };
  for (const [intent, r, d] of [['deep', 1.8, 6.2], ['deep', -1.8, 5.2], ['soft', 1.5, 1.8], ['attack', -1.6, 4.4]] as [Intent, number, number][]) {
    const [x, z] = land(intent, r, d);
    assert.ok(Math.abs(x - r) < 0.45 && Math.abs(z - d) < 0.9, `${intent} 想打 ${r},${d} 落在 ${x.toFixed(2)},${z.toFixed(2)}`);
  }
  assert.ok(DEPTH.clear![0] < DEPTH.clear![1]);
});

const THREAT = { from: 4.5, jump: false, quality: 1, speed: 60 };
test('预判和假动作：猜对方向起动快，猜反了慢；最后一刻换落点，对方先跑错', () => {
  const m = new Match(RIVALS[4], { random: seeded(2), target: 11 });
  const shot = (x: number) => strike(RIVALS[6].skill, over(4.5), 'attack', seeded(3), { r: x, d: 4.4 });
  const react = (wish: number | null, x: number) => {
    m.me.wish = wish === null ? null : { r: wish, d: 3.6 };
    m.me.body.r = 0;
    (m as unknown as { guess: (...a: unknown[]) => void }).guess(m.me, { ...shot(x), flight: { ...shot(x).flight, land: vec(x, 0, 4.4) } }, false, undefined, THREAT);
    return m.me.react;
  };
  const plain = react(null, 1.8);
  assert.ok(react(1, 1.8) < plain * 0.5 && react(-1, 1.8) > plain);
  // 自己选的站位有边界，出不了半场
  m.place({ r: 9, d: -3 });
  assert.deepEqual(m.me.wish, { r: 2, d: 1.5 });
  // 晃向一边、最后换到另一边
  const run = (held: boolean, feint: boolean) => {
    let fooled = 0;
    for (let i = 0; i < 40; i++) {
      const g = new Match(RIVALS[2], { random: seeded((50 + i) * 7919919) });
      const s = strike(g.me.skill, over(5), 'soft');
      (g as unknown as { guess: (...a: unknown[]) => void }).guess(g.foe, s, held, feint ? { intent: 'deep', aim: -0.9 } : undefined, { ...THREAT, speed: 12 });
      if (g.foe.decoy) fooled++;
    }
    return fooled;
  };
  // 不停顿骗不到；光停顿偶尔骗到；停的时候再换方向，多半骗到
  assert.equal(run(false, false), 0);
  const [plainHold, turned] = [run(true, false), run(true, true)];
  assert.ok(plainHold > 2 && plainHold < 20 && turned > plainHold + 8, `${plainHold} ${turned}`);
});

test('杀球只往下走：新手没力气、没到位、累了，也是落得近一点，不会变成高远球', () => {
  const random = seeded(11);
  for (const id of ['you', 'nok', 'kai', 'li']) {
    const s = humanSkill(playerOf(id).ratings, { player: id });
    for (let i = 0; i < 250; i++) {
      const b = { ...newBody(1, 1, s.agility, s.stamina), legs: 0.1 + 0.9 * random() };
      const c: Contact = { ...over(3 + 3.4 * random(), 2.06 + 0.7 * random()), stretch: random(), spare: 0.2 * random() };
      const shot = hit(b, c, { intent: 'attack', aim: random() * 2 - 1, quality: 0.3 + 0.7 * random(), smash: s.smash, spread: s.spread, strength: s.strength, defence: s.defence, random });
      const up = Math.atan2(shot.v.y, Math.hypot(shot.v.x, shot.v.z)) * 57.3;
      assert.equal(shot.stroke, 'smash');
      assert.ok(up < 10, `${id} 离网 ${c.p.z} 高 ${c.p.y}：仰角 ${up}`);
      assert.ok(shot.flight.land.z < 0 && shot.flight.land.z > -COURT.halfLength - 1.2 || (shot.flight.clearance ?? 0) < 0.03, `${id} 落在 ${shot.flight.land.z}`);
    }
  }
});

test('招牌反手杀：只有这一位反手高点也能杀，别人反手只有一半力', () => {
  const back: Contact = { ...over(5.4, 2.7), grip: 'back-over' };
  const speed = (id: string) => {
    const s = skillFor({ player: id }, playerOf(id).ratings);
    const { v } = hit({ ...newBody(1, 1, s.agility, s.stamina), backhand: s.backhand }, back, { intent: 'attack', aim: 0, quality: 0.95, smash: s.smash, spread: 0, strength: s.strength, defence: s.defence, random: () => 0.5 });
    return Math.hypot(v.x, v.y, v.z) * 3.6;
  };
  assert.ok(speed('zack') > 270, `${speed('zack')}`);
  assert.ok(speed('anders') < speed('zack') * 0.75, `${speed('anders')}`);
  assert.deepEqual(ROSTER.filter((p) => p.backhand).map((p) => p.id), ['zack']);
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

test('球员和装备：越贵越强，专项鞋有取舍，全能鞋多项加成；联机拉平以后谁都不占便宜', () => {
  const clubs = ROSTER.filter((p) => p.tier === 'club').map((p) => overall(p.ratings));
  const nationals = ROSTER.filter((p) => p.tier === 'national').map((p) => overall(p.ratings));
  const legends = ROSTER.filter((p) => p.tier === 'legend').map((p) => overall(p.ratings));
  assert.ok(Math.max(...clubs) < Math.min(...nationals) && Math.max(...nationals) < Math.min(...legends));
  assert.ok(legends.length >= 5 && nationals.length >= 3 && clubs.length >= 3);
  assert.equal(new Set(ROSTER.map((p) => p.id)).size, ROSTER.length);
  const total = (add: object) => Object.values(add).reduce((a: number, b: number) => a + b, 0);
  for (const x of SHOES) {
    if (x.id === 'court') assert.equal(total(x.add), 0);
    else if (x.id === 'berry') assert.deepEqual(x.add, { speed: 12, stamina: 10, jump: 8 });
    else {
      assert.ok(Math.max(...Object.values(x.add)) >= 14, x.id);
      assert.ok(Object.values(x.add).some((n) => n < 0), x.id);
    }
  }
  // 好球拍比便宜的强一点，七项加起来最多差 25；史诗以上才有杀球特效，越贵的档次越高
  for (const x of RACKETS) {
    assert.ok(total(x.add) >= 0 && total(x.add) <= 25 && Math.max(0, ...Object.values(x.add)) <= 13, `${x.id} ${total(x.add)}`);
    if (Object.keys(x.add).length && x.price < 1000) assert.ok(Object.values(x.add).some((n) => n < 0) && total(x.add) <= 8, x.id);
    assert.equal(x.burst !== '', x.grade > 1, x.id);
    assert.equal(x.grade, x.price < 1000 ? 0 : x.price < 2000 ? 1 : x.price <= 5000 ? 2 : 3, x.id);
    // 普通和稀有的力量加得少：新手拿着完美杀球也就 260 公里上下
    if (x.grade < 2) assert.ok((x.add.power ?? 0) <= 2, x.id);
  }
  for (const p of ROSTER) assert.ok(Math.abs(overall(level(p.ratings, 82)) - 82) <= 1, p.id);
  // 平抑以后长处还在
  const zed = level(playerOf('zack').ratings, 82);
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
  const read = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
  const first = read('20270102000000_game_saves');
  // 数据库只收认得的种类：加一种装备，这条规则也要跟着加
  const strings = read('20270111000000_game_strings');
  const kinds = new RegExp(strings.match(/check \(id ~ '([^']+)'\)/)![1]);
  // 后面的迁移改过价的，以后面的为准
  const there = Object.fromEntries([first, read('20270105000000_game_points'), strings, read('20270116000000_game_rackets'), read('20270121000000_game_mascot')].flatMap((sql) => [...sql.matchAll(/\('((?:player|racket|string|shoes|shirt|win):[a-z-]+)', (\d+)\)/g)]).map((m) => [m[1], Number(m[2])]));
  for (const id of Object.keys(there)) assert.match(id, kinds);
  const here = Object.fromEntries(([['player', ROSTER], ['racket', RACKETS], ['string', STRINGS], ['shoes', SHOES], ['shirt', SHIRTS], ['win', CHEERS]] as const).flatMap(([k, list]) => list.filter((x) => x.price).map((x) => [`${k}:${x.id}`, x.price])));
  assert.deepEqual(there, here);
});

test('买点数：网页和服务器算的价钱一样；差多少买多少，买得多单价不会更贵；最多三档，第一档刚好够', () => {
  const shop = { currency: CURRENCY, packs: PACKS, min: MIN, max: MAX };
  for (let n = MIN; n <= MAX; n++) {
    assert.equal(priceOf(n, PACKS), serverPrice(n));
    assert.ok(n === MIN || priceOf(n, PACKS) >= priceOf(n - 1, PACKS), `${n}`);
    // 零头比最大档的单价最多贵五成，和整包比不会贵一截
    assert.ok(priceOf(n, PACKS) / n < (PACKS.at(-1)![1] / PACKS.at(-1)![0]) * 1.5, `${n}`);
  }
  for (const [p, c] of PACKS) assert.equal(priceOf(p, PACKS), c);
  assert.deepEqual(offers(2300, shop).map((x) => [x.points, x.left]), [[2300, 0], [3000, 700], [8000, 5700]]);
  assert.deepEqual(offers(40, shop).map((x) => x.points), [MIN, 3000, 8000]);
  assert.deepEqual(offers(8000, shop).map((x) => x.points), [8000, 18000]);
  assert.deepEqual(offers(20000, shop).map((x) => x.points), [20000]);
  assert.deepEqual(offers(MAX + 700, shop).map((x) => [x.points, x.left]), [[MAX, -700]]);
  // 任何一件都能一次买够
  for (const x of [...ROSTER, ...RACKETS, ...STRINGS, ...SHOES, ...SHIRTS, ...CHEERS]) assert.ok(x.price <= MAX, x.id);
});

test('联机：买来的球员、练满的点数都拉平到一样强，花钱买不到赢', () => {
  const code = readFileSync(new URL('../src/app/CourtGame.tsx', import.meta.url), 'utf8');
  // 自己和对方都从 evened 出来，没有别的路把练出来的点数带进联机
  assert.match(code, /const evened = \(o: Outfit, trained\?: Trained\) => level\(ratingsOf\(o, trained\), EVEN\);/);
  const online = code.match(/online: \{ first[^\n]*|humanSkill\([^\n]*/g) ?? [];
  assert.ok(online.some((line) => /evened\(/.test(line)), online.join('\n'));
  for (const p of ROSTER) for (const r of RACKETS) for (const s of SHOES)
    assert.ok(Math.abs(overall(level(ratingsOf({ ...OUTFIT, player: p.id, racket: r.id, shoes: s.id }), 82)) - 82) <= 1, `${p.id} ${r.id} ${s.id}`);
});

for (const [one, two, seed, loss, slow] of [['you', 'zack', 77, 0, 0.05], ['kirito', 'li', 7, 0, 0.05], ['wayne', 'anders', 5, 0.2, 0.2]] as const) test(`联机：两台机器各算各的，网络有延迟${loss ? '、两成消息丢掉、先后会乱' : ''}，比分和每一分的结果还是一样（${one} 对 ${two}）`, () => {
  const random = seeded(seed);
  const cords: string[][] = [[], []];
  const [A, B] = [playerOf(one), playerOf(two)].map((p) => ({ ...p, even: level(p.ratings, 82) }));
  const side = (me: typeof A, foe: typeof A, first: boolean) =>
    new Match({ ...RIVALS[5], hand: foe.hand, skill: skillOf(foe.even) }, { target: 5, random, human: humanSkill(me.even), hand: me.hand, online: { first } });
  const games = [side(A, B, true), side(B, A, false)];
  const said: string[][] = [[], []];
  const mail: { at: number; to: number; wire: Sent<Wire> | Ack }[] = [];
  // 网络用自己的随机数，不搅乱比赛里的
  const net = seeded(seed + 1);
  const when: (number | null)[] = [null, null];
  let t = 0;
  const lines = games.map((_, i) => new Line<Wire>((m) => {
    if (net() >= loss) mail.push({ at: t + slow + net() * slow, to: 1 - i, wire: JSON.parse(JSON.stringify(m)) });
  }, ['serve', 'hit', 'point'], () => t));
  for (; t < 600 && games.some((g) => g.phase !== 'over'); t += 1 / 60) {
    games.forEach((g, i) => {
      g.step(1 / 60);
      for (const e of g.take()) {
        if (e.type === 'hit') when[i] = null;
        if (e.type === 'tape' && e.over) cords[i].push(`${e.side === (i ? -1 : 1)} ${e.cord}`);
        if (e.type === 'point') said[i].push(`${e.to === (i ? -1 : 1)} ${e.reason} ${e.shots.length}`);
      }
      if (g.phase === 'ready' && g.server === 1 && g.wait <= 0) g.press(random() < 0.5 ? 'deep' : 'soft', random() * 2 - 1);
      const c = g.me.contact;
      if (g.phase === 'rally' && g.hitter === -1 && c && !g.me.swing) {
        when[i] ??= c.t + (random() - 0.5) * 0.2;
        if (g.since >= when[i]!) g.press(c.incoming > 25 ? 'soft' : c.p.y > 2.1 && c.p.z < 5 ? 'attack' : g.foe.body.d > 3.4 ? 'soft' : 'deep', g.foe.body.r > 0 ? 0.9 : -0.9);
      }
      for (const wire of g.wires.splice(0)) lines[i].send(wire);
      lines[i].nudge();
    });
    for (let i = 0; i < mail.length; ) {
      if (mail[i].at > t) i++;
      else {
        const [m] = mail.splice(i, 1);
        for (const wire of lines[m.to].hear(m.wire)) games[m.to].receive(wire);
      }
    }
  }
  assert.ok(games.every((g) => g.phase === 'over'), '两边都打完了');
  assert.deepEqual(said[0], said[1]);
  assert.deepEqual(cords[0], cords[1]);
  if (one === 'kirito') assert.ok(cords[0].some((c) => c.endsWith('true')), cords[0].join());
  assert.deepEqual([games[0].score[1], games[0].score[-1]], [games[1].score[-1], games[1].score[1]]);
});

test('杀球的把握：中场七成，中后场三四成，底线要跳起来杀才有四成；完美时机更难接，打在身上就接得到', () => {
  const base = { from: 4, jump: false, quality: 0.8, speed: 86, wide: 1.8, defence: 0.6, away: 0.4, legs: 1, fooled: false };
  const p = (o: Partial<typeof base>) => killChance({ ...base, ...o });
  assert.ok(p({}) > 0.55 && p({ quality: 1 }) > 0.68 && p({ quality: 1 }) < 0.9, `中场 ${p({})} ${p({ quality: 1 })}`);
  assert.ok(p({ from: 4.9, jump: true }) > 0.27 && p({ from: 4.9, jump: true, quality: 1 }) < 0.6, `中后场 ${p({ from: 4.9, jump: true })}`);
  assert.ok(p({ from: 5.9, quality: 1 }) < 0.2 && p({ from: 5.9, jump: true, quality: 1 }) > 0.33, `底线 ${p({ from: 5.9, quality: 1 })} ${p({ from: 5.9, jump: true, quality: 1 })}`);
  assert.ok(p({ wide: 0.2 }) < p({}) - 0.25 && p({ fooled: true }) > p({}) + 0.1);
});

test('越难接的球，时机越窄；点准了照样算完美', () => {
  const [easy, hard] = [windowOf(0), windowOf(1)];
  for (const k of ['clean', 'good', 'early', 'late'] as const) assert.ok(hard[k] < easy[k] && hard[k] > 0.03, k);
  assert.equal(timing(0.02, 1), 1);
  assert.ok(timing(0.12, 0) > 0.7 && timing(0.095, 1) < 0.7);
});

/** 假装一个人来打：时机差几十毫秒，站位对错各半。返回来球里有多少一点机会都没有 */
function human(level: number, games: number, stand: 'none' | 'net' = 'none') {
  const got = { balls: 0, none: 0, blameless: 0, cuts: 0, dives: 0 };
  for (let g = 1; g <= games; g++) {
    const random = seeded(g * 77 + level);
    const m = new Match(OPPONENTS[level - 1], { random: seeded(g * 131 + level), target: 11 });
    let seen = -1;
    let off = 0;
    for (let i = 0; i < 60 * 600 && m.phase !== 'over'; i++) {
      m.step(1 / 60);
      const c = m.me.contact;
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press(random() < 0.5 ? 'deep' : 'soft', random() * 2 - 1);
      if (stand === 'net' && m.phase === 'rally' && m.hitter === 1 && m.me.last === 'soft' && !m.me.wish) m.place(standAt({ x: 0, y: 1 }));
      if (m.phase === 'rally' && m.hitter === -1 && seen !== m.hitAt) {
        seen = m.hitAt;
        off = (random() - 0.5) * 0.12;
        got.balls++;
        if (!c) got.none++;
        if (!c && !m.me.fooled) got.blameless++;
        if (c?.cut) got.cuts++;
        if (m.me.dive) got.dives++;
      }
      if (c && !m.me.swing && m.phase === 'rally' && m.hitter === -1 && m.since >= c.t - 0.02 + off) m.press(c.p.y > 2 ? 'attack' : random() < 0.5 ? 'soft' : 'deep', random() < 0.5 ? -1 : 1);
      m.take();
    }
  }
  return got;
}

test('跳杀落地后按实际距离追挡网，近球给圈，底线不能瞬移', () => {
  for (const depth of [2.45, 3, 3.8, 4.1, 6.55]) for (const speed of [4.6, 5.1, 5.6]) {
    const m = new Match(OPPONENTS[2], { random: seeded(20), human: humanSkill(playerOf('min-jun').ratings) });
    m.phase = 'rally';
    m.hitter = -1;
    Object.assign(m.me.body, { d: depth, r: 0 });
    Object.assign(m.me, { landing: true, stuck: depth === 2.45 ? 0.77 : 0.15, react: 0.24 });
    m.flight = fly(vec(0, 1.5, -1.7), vec(0, 2.6, speed));
    assert.ok((m.flight.clearance ?? -1) > 0);
    m.shots.length = 3;
    m['read'](m.me);
    assert.equal(m.me.contact != null, depth < 5, JSON.stringify({ depth, speed }));
    // 刚落地、球就掉在身前：一大步够得着的也只有一瞬间
    if (depth === 2.45) assert.ok(m.me.hard >= 0.5);
    if (m.me.contact) assert.ok(m.me.contact.t > m.me.stuck && m.me.contact.t < m.flight.end);
  }
});

test('每一球都给机会：不是被骗得跑反了，就一定有圈，再难也有一瞬间；够不着的会鱼跃', () => {
  for (const l of [2, 6, 9]) {
    const r = human(l, 3);
    assert.ok(r.balls > 40 && r.none <= r.balls * 0.07 && r.blameless <= r.balls * 0.05, `${l} 级 ${JSON.stringify(r)}`);
    if (l === 9) assert.ok(r.dives > 3, JSON.stringify(r));
  }
});

test('放网以后往前压，对方挑平的球截得到；不往前压就没有', () => {
  assert.ok(human(4, 3, 'net').cuts > 0);
  assert.equal(human(4, 3).cuts, 0);
});

test('停顿：球晚一点才碰，一拍只能停一次；停的时候换方向就是假动作', () => {
  for (let i = 1; i < 40; i++) {
    const m = new Match(RIVALS[1], { random: seeded(i), target: 11 });
    for (let k = 0; k < 6000; k++) {
      m.step(1 / 120);
      m.take();
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 0);
      if (!m.lingers || m.me.contact!.t - m.since > 0.15) continue;
      const t = m.me.contact!.t;
      assert.ok(m.pause(-0.9));
      assert.ok(m.me.contact!.t > t + 0.03 && !m.canPause && !m.pause());
      while (m.since < m.me.contact!.t - 0.02) m.step(1 / 120);
      assert.ok(m.press('deep', 0.9));
      assert.ok(m.me.swing!.held && m.me.swing!.shown!.aim < 0);
      return;
    }
  }
  assert.fail('一次都没停成');
});

test('方向定落点、定站位：按右就打到对方的左手边，往远按落得深，往近按落得浅', () => {
  assert.ok(spotOf('smash', 1, 0).r < -2 && spotOf('smash', -1, 0).r > 2);
  assert.ok(spotOf('smash', 0, 1).d > spotOf('smash', 0, -1).d + 1);
  assert.ok(spotOf('clear', 0, 0).d > 6 && spotOf('lift', 0, 1).d > 6 && spotOf('clear', 0, -1).d < 5.5);
  // 发球只能落在斜对角的发球区里，左右远近都能选
  for (const box of [1, -1]) for (const high of [true, false]) for (const side of [-1, 0, 1]) for (const far of [-1, 0, 1]) {
    const at = serveSpot(box, high, side, far);
    assert.ok(at.r * box > 0.2 && Math.abs(at.r) < 2.5 && at.d > 2.1 && at.d < 6.6);
  }
  assert.ok(serveSpot(1, true, 1).r < serveSpot(1, true, -1).r && serveSpot(-1, true, 1).r < serveSpot(-1, true, -1).r);
  assert.ok(standAt({ x: 0, y: 1 }).d < 2.75 && standAt({ x: 0, y: -1 }).d > 4.4 && standAt({ x: 1, y: 0 }).r > 1);
});

/** 同一个人、同一个球、打正了，往后场死角打很多次：平均偏多少米、出界几成 */
function corner(id: string, legs: number) {
  const s = humanSkill(playerOf(id).ratings, { player: id });
  const want = spotOf('clear', 1, 1);
  const random = seeded(7);
  let off = 0;
  let out = 0;
  for (let i = 0; i < 600; i++) {
    const b = newBody(1, 1, s.agility, s.stamina);
    b.legs = legs;
    b.d = 5.2;
    const c: Contact = { t: 0, p: vec(0, 2.4, 5.2), grip: 'over', spot: { r: 0, d: 5.2 }, incoming: 6, stretch: 0, spare: 0.3 };
    const { land } = hit(b, c, { intent: 'deep', aim: 1, quality: 1, smash: s.smash, spread: s.spread, strength: s.strength, defence: s.defence, random, target: want, flat: 0.45 }).flight;
    off += Math.hypot(Math.abs(land.x) - Math.abs(want.r), Math.abs(land.z) - want.d) / 600;
    if (Math.abs(land.x) > COURT.halfSingles || Math.abs(land.z) > COURT.halfLength) out += 1 / 600;
  }
  return { off, out };
}

test('体力和控球：有劲时控球好的人指哪打哪；越累越散、越容易出界', () => {
  const [best, plain] = [corner('kirito', 1), corner('min-jun', 1)];
  assert.ok(best.off < 0.13 && best.out < 0.01, JSON.stringify(best));
  assert.ok(plain.off > best.off * 1.4 && plain.out < 0.08, JSON.stringify(plain));
  for (const id of ['kirito', 'min-jun']) {
    const [half, spent] = [corner(id, 0.5), corner(id, 0.15)];
    assert.ok(half.off > corner(id, 1).off * 1.5 && spent.off > half.off * 1.4 && spent.out > 0.25, `${id} ${JSON.stringify([half, spent])}`);
  }
});

test('体力：杀球最费，挑球、放网几乎不费；跑多远掉多少，对角跑一趟看得见；两分之间只回一部分，总体力一路往下走', () => {
  assert.ok(COST['jump-smash'] > COST.smash * 1.4 && COST.smash > COST.dive && COST.dive > COST.clear && COST.clear > COST.drop && COST.drop > COST.net);
  // 一趟大对角（5.5 米）比杀一拍费，比跳杀省
  assert.ok(METRE * 5.5 > COST.smash && METRE * 5.5 < COST['jump-smash']);
  // 按场地上真跑的米数扣：跑得远的多扣，跑同样远、跑得快的多扣
  const run = (to: number, agility: number) => {
    const b = newBody(1, 1, agility, 1.3);
    const from = b.d;
    for (let i = 0; i < 240; i++) move(b, { r: 0, d: from + to }, 0, 1 / 120);
    return { spent: 1 - b.legs, run: b.run };
  };
  const [near, far, fast] = [run(0.8, 0.8), run(2.4, 0.8), run(2.4, 1.1)];
  assert.ok(Math.abs(far.run - 2.4) < 0.25 && far.spent > near.spent * 2.2 && fast.spent > far.spent, JSON.stringify([near, far, fast]));
  // 右后场拉到左前场：一般人一趟掉一成上下
  const b = newBody(1, 1, 1, 1.1);
  Object.assign(b, { r: 2, d: 5.9 });
  for (let i = 0; i < 360; i++) move(b, { r: -2, d: 1.3 }, 0, 1 / 120);
  assert.ok(1 - b.legs > 0.08 && 1 - b.legs < 0.18, `一趟对角掉 ${1 - b.legs}`);
  const [star, plain] = ['kirito', 'you'].map((id) => {
    const s = humanSkill(playerOf(id).ratings, { player: id });
    const b = newBody(1, 1, s.agility, s.stamina);
    for (let i = 0; i < 8; i++) tire(b, COST['jump-smash']);
    const spent = 1 - b.legs;
    rest(b);
    return { spent, back: b.legs - (1 - spent), tank: b.tank, legs: b.legs };
  });
  assert.ok(star.spent < plain.spent * 0.75 && star.tank > plain.tank, JSON.stringify([star, plain]));
  for (const x of [star, plain]) assert.ok(x.back > x.spent * 0.4 && x.back < x.spent * 0.75 && x.legs < x.tank && x.tank < 1, JSON.stringify(x));
  // 中场歇一分钟，总体力才缓上来一点；教练喂球前歇够了，差不多是满的
  const half = { ...newBody(1), legs: 0.2, tank: 0.6 };
  rest(half, 2.5);
  assert.ok(half.tank > 0.63 && half.tank < 0.75 && half.legs > 0.5 && half.legs <= half.tank);
  rest(half, 9);
  assert.ok(half.legs > 0.95);
});

test('体力：打满一局 11 分，每分开始时的体力越来越低，累了落点圈至少大一倍，而且球真的落在圈里', () => {
  const [first, late]: number[][] = [[], []];
  for (let g = 1; g < 5; g++) {
    const m = new Match(OPPONENTS[6], { random: seeded(g * 131), target: 11, human: humanSkill(playerOf('min-jun').ratings) });
    const random = seeded(g);
    let [n, on, seen, off] = [0, false, -1, 0];
    for (let i = 0; i < 60 * 900 && m.phase !== 'over'; i++) {
      m.step(1 / 60);
      const c = m.me.contact;
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 1);
      if (on !== (m.phase === 'rally') && (on = !on) && ++n) (n < 4 ? first : n > 12 ? late : []).push(m.me.body.legs, m.foe.body.legs);
      if (m.phase === 'rally' && m.hitter === -1 && seen !== m.hitAt) [seen, off] = [m.hitAt, (random() - 0.5) * 0.1];
      if (c && !m.me.swing && m.phase === 'rally' && m.hitter === -1 && m.since >= c.t - 0.02 + off) m.press(random() < 0.5 ? 'deep' : 'soft', random() < 0.5 ? -1 : 1);
      m.take();
    }
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mean(first) > 0.75 && mean(late) < mean(first) - 0.15, `${mean(first)} ${mean(late)}`);
  const s = humanSkill(playerOf('min-jun').ratings);
  const [fresh, tired] = [1, 0.25].map((legs) => ({ ...newBody(1, 1, s.agility, s.stamina), legs, d: 5.2 }));
  assert.ok(circle(tired, s.spread) > circle(fresh, s.spread) * 2.5);
  const random = seeded(3);
  const want = { r: 0, d: 5 };
  const c: Contact = { t: 0, p: vec(0, 2.6, 5.2), grip: 'over', spot: { r: 0, d: 5.2 }, incoming: 6, stretch: 0, spare: 0.3 };
  const miss = Array.from({ length: 200 }, () => hit({ ...tired }, c, { intent: 'deep', aim: 0, quality: 1, smash: s.smash, spread: s.spread, strength: 1, defence: 1, random, target: want, flat: 0.3 }).flight.land).map((p) => Math.hypot(p.x, Math.abs(p.z) - 5.2));
  assert.ok(Math.max(...miss) < circle(tired, s.spread) + 0.3 && mean(miss) > circle(tired, s.spread) * 0.5, `${Math.max(...miss)} ${mean(miss)} ${circle(tired, s.spread)}`);
});

test('反应：反应快的人接同一记杀球，时机宽得多；对手强，圈就窄', () => {
  const base = { from: 4, jump: false, quality: 0.8, speed: 80, wide: 1.8, away: 0.4, legs: 1, fooled: false };
  const slow = killChance({ ...base, defence: humanSkill(playerOf('you').ratings).defence });
  const fast = killChance({ ...base, defence: humanSkill(playerOf('kirito').ratings).defence });
  assert.ok(slow > fast + 0.14, `${slow} ${fast}`);
  assert.ok(killChance({ ...base, defence: 0.5, speed: 110 }) > killChance({ ...base, defence: 0.5, speed: 55 }) + 0.15);
  for (const k of ['clean', 'good', 'early', 'late'] as const) assert.ok(windowOf(0.6, 1)[k] < windowOf(0.6, 0.4)[k] && windowOf(0.6, 0.4)[k] < windowOf(0.6, 0)[k], k);
  // 划早了，拍子要收回来才能再挥：连着乱划接不到
  assert.ok(windowOf(1, 1).early < 0.05 && windowOf(1, 1).late < 0.05);
});

test('跳不跳自己定：不按起跳就是站着杀；新手不能跳杀，跳杀按滞空和落地缓冲恢复', () => {
  const smashes = (id: string, jump: boolean) => {
    const p = playerOf(id);
    const got = { stand: 0, jump: 0, stuck: 0, n: 0 };
    for (let g = 1; g <= 4; g++) {
      const m = new Match(OPPONENTS[5], { random: seeded(g * 19), target: 11, human: humanSkill(p.ratings, { player: id }) });
      for (let i = 0; i < 60 * 400 && m.phase !== 'over'; i++) {
        m.step(1 / 60);
        m.me.body.legs = 1;
        if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 0);
        if (!canLeap(m.me.skill)) assert.ok(!m.canJump && !m.jump(), '弹跳不到 65 不会跳杀');
        if (jump && m.since > 0.3 && m.canJump) assert.ok(m.jump() && !m.canJump && !m.canPause);
        const c = m.me.contact;
        if (c && !m.me.swing && m.phase === 'rally' && m.hitter === -1 && m.since > c.t - 0.02) m.press(c.p.y > 2.05 ? 'attack' : 'deep', 0.9);
        for (const e of m.take()) {
          if (e.type !== 'hit' || e.side !== 1 || !/smash/.test(e.shot.stroke)) continue;
          got[e.shot.stroke === 'smash' ? 'stand' : 'jump']++;
          // 让跳的时候，只看跳起来的那几拍落地多慢
          if (jump && e.shot.stroke === 'smash') continue;
          got.stuck += m.me.stuck;
          got.n++;
        }
      }
    }
    return { ...got, stuck: got.stuck / Math.max(1, got.n) };
  };
  // 新手怎么按都不会跳
  assert.equal(smashes('you', true).jump, 0);
  const plain = smashes('min-jun', false);
  assert.ok(plain.stand > 4 && plain.jump === 0, JSON.stringify(plain));
  const up = smashes('min-jun', true);
  assert.ok(up.jump > 3 && up.stuck > 0.15 && up.stuck < 0.55, JSON.stringify([plain, up]));
  const elite = smashes('li', true);
  assert.ok(elite.jump > 3 && elite.stuck > 0.15 && elite.stuck < 0.55, JSON.stringify(elite));
  const threat = { from: 5, quality: 0.8, speed: 70, wide: 1.8, defence: 0.6, away: 0.4, legs: 1, fooled: false };
  const gain = (id: string) => killChance({ ...threat, jump: true, spring: springOf(humanSkill(playerOf(id).ratings).jump) }) - killChance({ ...threat, jump: false });
  assert.ok(gain('you') < 0.01 && gain('min-jun') < 0.02 && gain('li') > 0.09, `${gain('min-jun')} ${gain('li')}`);
});

// ———— 第一视角

test('第一视角：球、击球点、对手都看得见，头不会扎到地上', () => {
  const foe = { x: 0.6, y: 1.1, z: -3.4 };
  for (const [aspect, fov, back] of [[1.78, 68, 1.4], [0.46, 82, 1.8]] as const) {
    // 头顶、脚边、反手远处、网前
    for (const [x, y, z] of [[0.2, 2.6, 5.2], [0.9, 0.4, 3.6], [-1.5, 0.5, 3.9], [0.6, 1.5, 0.7]] as const) {
      const hit = { x, y, z };
      // 跑到位以后
      const eye = { x: x * 0.6, y: 1.75, z: z + 0.25 + back };
      const ball = { x: x * 0.8, y: y + 0.5, z: z - 1.4 };
      const look = gaze(eye, toward(eye, { x: 0.2, y: 1.2, z: -2.5 }), [{ at: foe, x: 0.9, y: 0.9 }, { at: ball, x: 0.86, y: 0.86 }, { at: hit, x: 0.62, y: 0.6 }], fov, aspect);
      for (const [name, p] of [['球', ball], ['击球点', hit]] as const) {
        const [sx, sy] = onScreen(eye, p, look, fov, aspect);
        assert.ok(Math.abs(sx) < 0.96 && Math.abs(sy) < 0.96, `${aspect} ${x},${y},${z} ${name} 在 ${sx.toFixed(2)}, ${sy.toFixed(2)}`);
      }
      // 对手刚出手，人还在网前，击球点在身后：按跑到位以后看，低头不过 40 度
      const now = { x: 0, y: 1.75, z: 1.6 + back };
      const early = toward(ahead(now, hit, back, 0.6), hit);
      assert.ok(early.pitch > -0.75, `低头 ${early.pitch.toFixed(2)}`);
    }
  }
});

test('推头顶后场：脚下快的站到球后面还能杀，慢的够得到、但杀不下去', () => {
  // 对方站在中场偏前，球被推到离网 6.2 米的反手角。人按真人的脚程后退：脚下快的绕到球后面，
  // 慢的只能在头的高度侧着身子被动地打
  const late = (speed: number) => {
    const skill = skillOf({ ...playerOf('you').ratings, speed });
    const b = { ...newBody(-1, 1, skill.agility, 1), d: 4.2 };
    const from = { ...newBody(1), r: 0, d: 2 };
    const c: Contact = { t: 1, p: { x: 0.3, y: 1.1, z: 1.2 }, incoming: 8, grip: 'fore-net', spot: { r: 0, d: 2 }, stretch: 0, spare: 0.2 };
    const push = hit(from, c, { intent: 'deep', aim: 1, quality: 1, smash: 80, spread: 0, strength: 0.95, defence: 0.6, target: { r: -2.2, d: 6.3 }, flat: 0.5, random: () => 0.5 });
    return plan(b, push.flight, 0, 0.2, 0.5);
  };
  const [slow, mid, quick] = [52, 74, 97].map((v) => ready(late(v)!));
  assert.ok(quick > mid && mid >= slow && quick > slow + 0.2, `${slow} ${mid} ${quick}`);
  // 没到位的杀球：慢一大截，也打不死人
  const p = { x: 0, y: 2.55, z: 5.2 };
  const smash = (stretch: number) => hit(newBody(1), { t: 1, p, incoming: 10, grip: 'over', spot: { r: 0, d: 5.2 }, stretch, spare: 0 }, { intent: 'attack', aim: 0, quality: 1, smash: 90, spread: 0, strength: 1, defence: 0.6, random: () => 0.5 }).v;
  const speed = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z);
  assert.ok(speed(smash(0.55)) < speed(smash(0)) * 0.75);
  const threat = { from: 4.6, quality: 0.95, speed: 97, wide: 1.8, defence: 0.6, away: 0.4, legs: 1, fooled: false, jump: false, spring: 0 };
  assert.ok(killChance({ ...threat, ready: 0 }) < killChance({ ...threat, ready: 1 }) - 0.2);
});

test('打完就往回走：不会站在原地等对方出手，对方要停顿也不会早早把人钉住', () => {
  let n = 0;
  let stood = 0;
  for (let g = 1; g <= 4; g++) {
    const m = new Match(OPPONENTS[6], { random: seeded(g * 41), demo: OPPONENTS[8], target: 11 });
    let start = { side: 0, at: 0, far: 0 };
    for (let i = 0; i < 60 * 200 && m.phase !== 'over'; i++) {
      m.step(1 / 60);
      for (const e of m.take()) {
        const f = e.type === 'hit' ? (e.side === 1 ? m.me : m.foe) : null;
        start = f && m.phase === 'rally' ? { side: f.side, at: m.clock, far: Math.hypot(f.body.r, f.body.d - 3.5) } : { side: 0, at: 0, far: 0 };
      }
      if (!start.side || start.far < 1.2 || m.clock - start.at < 1) continue;
      const f = start.side === 1 ? m.me : m.foe;
      n++;
      if (Math.hypot(f.body.r, f.body.d - 3.5) > start.far * 0.75) stood++;
      start.side = 0;
    }
  }
  assert.ok(n > 25 && stood / n < 0.08, `${stood}/${n}`);
});

test('新手：能力低、不会跳杀；赢点数加点，最多 90，越往上越贵；数据库里的底子和价钱和网页一样', () => {
  const start = playerOf('you').ratings;
  assert.ok(overall(start) < Math.min(...ROSTER.filter((p) => p.id !== 'you').map((p) => overall(p.ratings))) - 8);
  assert.ok(!canLeap(skillOf(start)) && canLeap(skillOf(trainedRatings('you', { jump: JUMP_FROM - start.jump }))) && !canLeap(skillOf(trainedRatings('you', { jump: JUMP_FROM - start.jump - 1 }))));
  // 只限制训练，装备可以突破 100；别人的能力练不了
  const full = Object.fromEntries(RATINGS.map((k) => [k, TRAIN_MAX - start[k]]));
  const base = trainedRatings('you', full);
  for (const k of RATINGS) assert.equal(base[k], TRAIN_MAX);
  const equipped = ratingsOf({ ...OUTFIT, racket: 'hammer', shoes: 'spring' }, full);
  assert.equal(equipped.jump, TRAIN_MAX + 8 + 16);
  assert.equal(equipped.defence, TRAIN_MAX - 6);
  assert.ok(skillOf(equipped).jump > skillOf({ ...equipped, jump: 100 }).jump);
  assert.deepEqual(ratingsOf({ ...OUTFIT, player: 'li' }, full), playerOf('li').ratings);
  // 赢四五场就会跳杀；七项都练满，要比买一个顶尖球员贵
  const wins = trainCost(start.jump, JUMP_FROM - start.jump) / earned(11, true, 2, 11);
  assert.ok(wins > 3 && wins < 7, `${wins}`);
  assert.ok(RATINGS.reduce((n, k) => n + trainCost(start[k], TRAIN_MAX - start[k]), 0) > Math.max(...ROSTER.map((p) => p.price)));
  const sql = readFileSync(new URL('../../supabase/migrations/20270102000000_game_saves.sql', import.meta.url), 'utf8');
  assert.deepEqual(JSON.parse(sql.match(/start constant jsonb := '(\{.*?\})'/)![1]), start);
  assert.ok(sql.includes('when n < 60 then 10 when n < 70 then 20 when n < 80 then 40 else 80') && sql.includes('> 90'));
  assert.deepEqual([59, 60, 69, 70, 79, 80].map((n) => trainCost(n, 1)), [10, 20, 20, 40, 40, 80]);
});

test('接杀挡网：人再狼狈，点准了也挡得到网前一米；点晚了、反应差才会飘出去', () => {
  // 在离网 4 米、贴着膝盖接一记重杀，人已经跨到底了
  const c: Contact = { t: 0.35, p: { x: 1.4, y: 0.6, z: 3.4 }, incoming: 34, grip: 'fore', spot: { r: 0.7, d: 4 }, stretch: 1, spare: 0 };
  const land = (id: string, quality: number, near: number) => {
    const p = playerOf(id);
    const k = humanSkill(p.ratings, { player: id });
    const random = seeded(9);
    const far = Array.from({ length: 80 }, () => -hit(newBody(1, 1, k.agility, k.stamina), c, { intent: 'soft', aim: 0.5, quality, smash: k.smash, spread: k.spread, strength: k.strength, defence: k.defence, target: { r: -1, d: near }, random }).flight.land.z).sort((a, b) => a - b);
    return far[40];
  };
  const middle = DEPTH.block![1];
  assert.ok(land('min-jun', 1, middle) < 1.15 && land('kirito', 1, middle) < 1.05, `${land('min-jun', 1, middle)} ${land('kirito', 1, middle)}`);
  assert.ok(land('min-jun', 1, DEPTH.block![0]) < 0.8);
  assert.ok(land('min-jun', 0.45, middle) > land('min-jun', 1, middle) + 0.15);
});

test('放网高低看控球：手稳的贴着网过，Kirito 点准了常打出滚网，新手打不出', () => {
  const c: Contact = { t: 0.7, p: { x: 1.2, y: 0.7, z: 1.3 }, incoming: 7, grip: 'fore', spot: { r: 0.8, d: 2 }, stretch: 0.6, spare: 0 };
  const nets = (id: string, quality: number) => {
    const p = playerOf(id);
    const k = humanSkill(p.ratings, { player: id });
    const random = seeded(21);
    const shots = Array.from({ length: 300 }, () => hit(newBody(1, 1, k.agility, k.stamina), c, { intent: 'soft', aim: 0.4, quality, smash: k.smash, spread: k.spread, strength: k.strength, defence: k.defence, random }));
    const over = shots.map((x) => x.flight.clearance ?? -1).sort((a, b) => a - b);
    return { high: over[270], miss: over.filter((n) => n < -0.03).length / 300, cord: shots.filter((x) => x.cord).length / 300 };
  };
  const [novice, star] = [nets('you', 0.8), nets('kirito', 0.8)];
  assert.ok(novice.high < 0.4 && star.high < 0.15 && star.high < novice.high * 0.6, `${novice.high} ${star.high}`);
  assert.ok(nets('kirito', 1).cord > 0.3 && star.cord > 0.2 && novice.cord === 0, `${nets('kirito', 1).cord} ${star.cord}`);
  assert.ok(star.miss < 0.03 && novice.miss < 0.15, `${star.miss} ${novice.miss}`);
});

test('滚网：球蹭着白带翻过去，对方接得到', () => {
  let rolled = 0;
  let back = 0;
  for (let g = 0; g < 4; g++) {
    const p = playerOf('kirito');
    const rnd = seeded(g + 3);
    const m = new Match(OPPONENTS[9], { random: seeded(g * 13 + 5), target: 11, human: humanSkill(p.ratings, { player: p.id }), hand: p.hand });
    let seen = -1;
    let open = false;
    for (let i = 0; i < 90 * 400 && m.phase !== 'over'; i++) {
      m.step(1 / 90);
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 1);
      if (m.phase === 'rally' && m.hitter === -1 && m.me.contact && !m.me.swing && m.due !== null && m.due <= 0 && seen !== m.hitAt) {
        seen = m.hitAt;
        m.press(m.me.contact.p.z < 2.9 ? 'soft' : 'deep', rnd() < 0.5 ? -1 : 1);
      }
      for (const e of m.take()) {
        if (e.type === 'tape' && e.cord) {
          assert.ok(e.over);
          if (e.side === 1) [rolled, open] = [rolled + 1, true];
        } else if (e.type === 'hit' && e.side === -1 && open) [back, open] = [back + 1, false];
        else if (e.type === 'point') open = false;
      }
    }
  }
  assert.ok(rolled > 10, String(rolled));
  assert.ok(back / rolled > 0.5, `${back}/${rolled}`);
});

test('教学停球等人的时候，什么时候按都算数：重杀也一样，不会卡住', () => {
  let heavy = 0;
  for (const rival of OPPONENTS) for (let seed = 1; seed <= 2; seed++) {
    const random = seeded(seed * 13 + rival.level);
    const m = new Match(rival, { random: seeded(seed * 31 + rival.level), target: 5 });
    let stops = 0;
    for (let i = 0; i < 60 * 200 && m.phase !== 'over' && stops < 25; i++) {
      m.step(1 / 60);
      m.take();
      if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 0);
      if (m.phase !== 'rally' || m.hitter !== -1 || !m.me.contact || m.me.swing || m.due === null || m.due > 0.06) continue;
      // 和网页的教学一样：比赛的钟停在这里，人慢慢想好了再按
      stops++;
      if (m.me.heavy > 0.9) heavy++;
      m.patient = true;
      m.press((['deep', 'attack', 'soft'] as const)[Math.floor(random() * 3)], random() * 2 - 1);
      assert.ok(m.me.swing, `${rival.name} 第 ${stops} 次停下，按了没反应`);
      m.patient = false;
    }
    assert.ok(stops > 3, `${rival.name} ${stops}`);
  }
  assert.ok(heavy > 0);
});

/** 一个人照自己的习惯打一场；返回他的打法和对手各种球打了多少 */
function habitGame(rival: Rival, seed: number, high: number[], low: number[], cross: number) {
  const random = seeded(seed * 77 + 5);
  const m = new Match(rival, { random: seeded(seed * 131 + 7), target: 11, human: humanSkill(level(playerOf('you').ratings, EVEN)) });
  const log = new HabitLog();
  const foe: Partial<Record<string, number>> = {};
  let [seen, off] = [-1, 0];
  for (let i = 0; i < 60 * 1500 && m.phase !== 'over'; i++) {
    m.step(1 / 60);
    const c = m.me.contact;
    if (m.phase === 'ready' && m.server === 1 && !m.serving && m.wait <= 0) m.press('deep', 0.5);
    if (m.phase === 'rally' && m.hitter === -1 && seen !== m.hitAt) [seen, off] = [m.hitAt, (random() + random() - 1) * 0.1];
    if (c && !m.me.swing && m.phase === 'rally' && m.hitter === -1 && m.since >= c.t - 0.02 + off) {
      const [w, x] = [c.p.y >= 1.9 && Math.abs(c.p.z) > 2.3 ? high : low, random()];
      m.press(x < w[0] ? 'deep' : x < w[0] + w[1] ? 'soft' : 'attack', (Math.sign(c.p.x) || 1) * (random() < cross ? -0.9 : 0.9));
    }
    for (const e of m.take()) {
      log.add(e);
      if (e.type === 'hit' && e.side === -1) foe[e.shot.intent] = (foe[e.shot.intent] ?? 0) + 1;
    }
  }
  return { habit: log.habit, foe, won: m.score[1] > m.score[-1] };
}

test('克隆体照主人的打法打：爱杀的多杀，爱挑的多挑；分数越高越难赢', () => {
  const learned = (high: number[], low: number[]) => {
    for (let s = 1; s < 6; s++) {
      const { habit } = habitGame(OPPONENTS[4], s, high, low, 0.5);
      if (habit?.lift !== undefined && habit.clear !== undefined) return habit;
    }
    throw new Error('没记下打法');
  };
  const twin = (habit: Partial<Habit>, rating = 450) => cloneOf({ name: 'x', rating, level: 5, outfit: OUTFIT, trained: {}, habit });
  const share = (habit: Partial<Habit>, kind: string) => {
    let [all, n] = [0, 0];
    for (let s = 20; s < 24; s++) for (const [k, v] of Object.entries(habitGame(twin(habit), s, [0.35, 0.3, 0.35], [0.4, 0.4, 0.2], 0.5).foe)) [all, n] = [all + v!, n + (k === kind ? v! : 0)];
    return n / all;
  };
  const smasher = learned([0.1, 0.1, 0.8], [0.2, 0.2, 0.6]);
  const lifter = learned([0.85, 0.1, 0.05], [0.85, 0.1, 0.05]);
  assert.ok(smasher.smash! > 0.6 && lifter.clear! > 0.6, JSON.stringify([smasher, lifter]));
  assert.ok(share(smasher, 'attack') > share(lifter, 'attack') + 0.2);
  assert.ok(share(lifter, 'deep') > share(smasher, 'deep') + 0.3);
  const wins = (rating: number) => [1, 2, 3, 4, 5].filter((s) => habitGame(twin({}, rating), s, [0.35, 0.3, 0.35], [0.4, 0.4, 0.2], 0.5).won).length;
  assert.ok(wins(50) === 5 && wins(1400) <= 3, `${wins(50)} ${wins(1400)}`);
});

test('克隆体写明是克隆体；存档里缺东西、有怪数字也打得起来', () => {
  for (const habit of [{}, { clear: 0, drop: 0, smash: 0, lift: 0, soft: 0, drive: 0, jump: 0, cross: 0, body: 0, hold: 0, good: 0 }, { clear: 1, smash: 1, cross: 1, body: 1, hold: 1, good: 1 }])
    for (const rating of [0, 777, 99999]) for (const p of ROSTER) {
      const r = cloneOf({ name: 'x', rating, level: 9, outfit: { ...OUTFIT, player: p.id }, trained: {}, habit });
      assert.equal(r.clone, true);
      for (const [k, v] of [...Object.entries(r.skill), ...Object.entries(r.taste)].filter(([, v]) => v !== undefined)) assert.ok(Number.isFinite(v) && v >= 0, `${p.id} ${rating} ${k} ${v}`);
    }
});

test('手机上的小球场：按哪儿打哪儿，九个地方都选得到', () => {
  const at = (u: number, v: number) => { const a = padAim(u, v); return [Math.round(a.x), a.y]; };
  assert.deepEqual([at(0.1, 0.1), at(0.5, 0.1), at(0.9, 0.1)], [[-1, 1], [0, 1], [1, 1]]);
  assert.deepEqual([at(0.1, 0.5), at(0.5, 0.5), at(0.9, 0.5)], [[-1, 0], [0, 0], [1, 0]]);
  assert.deepEqual([at(0.1, 0.9), at(0.5, 0.9), at(0.9, 0.9)], [[-1, -1], [0, -1], [1, -1]]);
  // 拇指滑出去了：压在边上，不会选到界外
  assert.deepEqual([at(-3, 9), at(5, -4)], [[-1, -1], [1, 1]]);
  // 选正中间也算选了，不会被当成没选、自动往空的那边打
  assert.ok(padAim(0.5, 0.5).x !== 0);
  // 三种球落点都跟着走：左上角比右下角更靠左、更深
  for (const stroke of ['clear', 'smash', 'drop'] as const) {
    const a = padAim(0.1, 0.1), b = padAim(0.9, 0.9);
    const far = spotOf(stroke, a.x, a.y), near = spotOf(stroke, b.x, b.y);
    assert.ok(far.d > near.d && far.r > 2 && near.r < -2, stroke);
  }
});

test('自己的动作：头顶、反手、网前每一拍都轮得到，别的球员一拍也用不到', async () => {
  const { fetch } = globalThis;
  globalThis.fetch = async () => new Response(readFileSync(new URL('../public/game/moves.bin', import.meta.url)));
  const lib = await loadMoves('moves.bin').finally(() => { globalThis.fetch = fetch; });
  const id = (m: { s: number }) => lib.streams[m.s].id;
  const own = lib.moves.filter((m) => id(m)[0] === 'U' && m.g !== 'step');
  assert.ok(own.length > 0);
  const { choose, strange } = Mover.prototype as unknown as Record<string, (...a: unknown[]) => (typeof lib.moves)[number]>;
  // 握法、球多高、往前后跑多远
  const balls: [Record<string, number>, number[], number[]][] = [
    [{ over: 0 }, [2.3, 2.5, 2.6], [-2.4, -1.8, -1.2, -0.6]],
    [{ 'back-over': 0, over: 2.6 }, [2.5, 2.6], [-2.2, -1.6]],
    [{ fore: 0, 'fore-net': 0.35 }, [1.8, 1.9], [-1.4, -0.7]],
    [{ back: 0, 'back-net': 0.35 }, [1.75, 1.9], [-2.2, -1.4]],
    [{ 'fore-net': 0, fore: 0.5 }, [0.3, 0.6, 0.9], [2.4, 3]],
    [{ 'back-net': 0, back: 0.5 }, [0.2, 0.35, 0.5], [2.6, 3.2]],
  ];
  const picked = (style: number | null) => {
    const self = { lib, style, recent: [], strange };
    const seen = new Set<string>();
    for (const [want, heights, runs] of balls)
      for (const y of heights)
        for (const z of runs)
          for (const x of [-1, -0.3, 0.5, 1.2, 2]) {
            const m = choose.call(self, { x, y, z: z - 4 }, want, 1.4, { x: 0, y: 1, z: -4 }, 1, false, 3, false);
            seen.add(`${id(m)} ${m.t[1]}`);
          }
    return seen;
  };
  const mine = picked(3);
  assert.deepEqual(own.map((m) => `${id(m)} ${m.t[1]}`).filter((k) => !mine.has(k)), []);
  for (const style of [0, 1, 2, null]) assert.ok(![...picked(style)].some((k) => k[0] === 'U'), String(style));
});
