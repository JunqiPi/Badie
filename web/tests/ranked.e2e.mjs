// 排位端到端：真的网页、真的数据库。登录后找得到小游戏 → 等 8 秒 → 和分数相近的玩家的克隆体开打（写明是克隆体）→
// 中途走了算输 → 刚按取消就配上的不算 → 附近没有玩家就和电脑对手打 → 拦不到人也不会一直等。
// 两个真人：配上 → 说一句 → 一个人刷新网页接着打 → 一个人走了，另一个赢 → 上了周榜、看得到名片和战绩 → 和名片上的人的克隆体打着玩，不算排位。
// 普通对战：两个真人配上，一个人走了算另一个赢，分数都不动
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { base, password, relay } from './helpers.mjs';

const db = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const api = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const sql = (query) => execFileSync('psql', [db, '-qtAc', query]).toString().trim();
// 本机 Supabase 的密钥（每台机器都一样，不是秘密）
const keys = Object.fromEntries(execFileSync(...(process.env.SUPABASE_KEYS ? ['cat', [process.env.SUPABASE_KEYS]] : ['supabase', ['status', '-o', 'env'], { cwd: '..', stdio: ['ignore', 'pipe', 'ignore'] }]))
  .toString().split('\n').map((line) => line.match(/^(\w+)="?(.*?)"?$/)?.slice(1)).filter(Boolean));
const SLOW = Number(process.env.SLOW ?? 45_000);
const stamp = Date.now();

const people = [];
async function person(name, rating, save) {
  const email = `ranked${stamp}${people.length}@badie.test`;
  const headers = { apikey: keys.SERVICE_ROLE_KEY, Authorization: `Bearer ${keys.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
  const { id } = await (await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
  people.push(id);
  const session = await (await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: keys.PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
  assert.ok(session.access_token, 'signed in');
  const json = (o = {}) => `'${JSON.stringify(o)}'`;
  sql(`insert into public.profiles (id, nickname, gender) values ('${id}', '${name}', 'female') on conflict (id) do update set nickname = excluded.nickname, gender = 'female';
    insert into public.game_ladder (user_id, rating) values ('${id}', ${rating});
    insert into public.game_saves (user_id, outfit, trained, habit) values ('${id}', ${json(save.outfit)}, ${json(save.trained)}, ${json(save.habit)})`);
  return { id, session };
}

const FACE = { player: 'you', racket: 'even', shoes: 'court', shirt: 'own', win: 'monkey', face: '3.2.2.3.2.3.0' };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
async function visit(who, wire) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  await context.addInitScript(([session]) => {
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('tour.done', '1');
    // 没有显卡的机器画得慢：不真画
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => {};
  }, [who?.session]);
  const page = await context.newPage();
  await wire?.(page);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/arena/?ranked`);
  await page.getByRole('heading', { name: 'Online' }).waitFor({ timeout: SLOW });
  return { page, context };
}
const find = (page, way = 'Ranked') => page.locator('.game-rank').getByRole('button', { name: way, exact: true });
const leave = async (page) => {
  await page.getByRole('button', { name: /^(Pause|Menu)$/ }).click();
  await page.getByRole('button', { name: 'Change players' }).click();
  await page.getByRole('heading', { name: 'Your player' }).waitFor();
};
const last = (who) => JSON.parse(sql(`select to_jsonb(d) from public.game_duels d where a = '${who.id}' order by created_at desc limit 1`) || 'null');
/** 等到结果定下来 */
const settled = async (who) => {
  for (let i = 0; i < 40 && !last(who)?.settled_at; i++) await new Promise((r) => setTimeout(r, 250));
  return last(who);
};

try {
  // 库里别的测试留下的人不掺进来：这几个人的分数都很高
  const BASE = 40_000 + (stamp % 10_000) * 10;
  const ann = await person('Rank Ann', BASE, { outfit: FACE });
  const ben = await person('Rank Ben', BASE + 40, { outfit: { ...FACE, shirt: 'own' }, trained: { power: 2 }, habit: { smash: 0.8, clear: 0.1, drop: 0.1, games: 3 } });

  // 统计：新浏览器打一局，看到、开打、第一次各加一
  const counted = () => sql(`select string_agg(event || ':' || n, ',' order by event) from (select event, sum(n) n from public.game_counts where event in ('seen', 'start', 'player', 'new') group by event) t`);
  sql('delete from public.game_counts');

  const { page, context } = await visit(ann);
  // 登录后首页是发现页：顶栏上写着字的入口，点了就是小游戏
  await page.goto(`${base}/`);
  await page.getByRole('banner').getByRole('link', { name: 'Mini game', exact: true }).click();
  await page.getByRole('button', { name: 'Play the game' }).waitFor({ timeout: SLOW });
  assert.equal(new URL(page.url()).pathname, '/arena/');
  // 封面上的“找球馆”：这里没有首页那段地图，打开球馆页
  await page.getByRole('link', { name: 'Find a court', exact: true }).click();
  await page.waitForURL(/\/courts\/$/);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  // 打到一半从菜单退出：一步回到发现页
  await page.goto(`${base}/arena/?locker`);
  await page.getByRole('button', { name: /^Play Aino/ }).click({ timeout: SLOW });
  await page.getByRole('button', { name: 'Menu' }).click({ timeout: SLOW });
  await page.getByRole('button', { name: 'Leave the game' }).click();
  await page.getByRole('heading', { name: 'Discover' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/');
  await page.goto(`${base}/arena/?ranked`);
  await find(page).click({ timeout: SLOW });
  await page.getByText('If nobody is free, you’ll play a clone of another player, run by the computer.').waitFor();
  const from = Date.now();
  await page.getByText('Rank Ben').first().waitFor({ timeout: 25_000 });
  assert.ok(Date.now() - from < 20_000, `${Date.now() - from}`);
  await page.getByText('Clone', { exact: true }).first().waitFor();
  let duel = last(ann);
  assert.deepEqual([duel.bot, duel.clone, duel.b, duel.settled_at], [true, ben.id, null, null]);
  // 打到一半走了：算输，对方的分数不动
  sql(`update public.game_duels set created_at = created_at - interval '1 minute' where id = '${duel.id}'`);
  await page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {});
  await leave(page);
  duel = await settled(ann);
  assert.ok(duel.a_change < 0 && duel.winner === null, JSON.stringify(duel));
  // 前面进去的是新手关，不算一局
  assert.equal(counted(), 'new:1,player:1,seen:1,start:1');
  assert.equal(sql(`select rating from public.game_ladder where user_id = '${ben.id}'`), String(BASE + 40));
  await context.close();

  // 关了“在排行榜显示”：不会被克隆，换成球馆里的电脑对手，照样有得打
  sql(`update public.profiles set show_on_boards = false where id = '${ben.id}'`);
  {
    const { page, context } = await visit(ann);
    await find(page).click();
    await page.getByRole('button', { name: /^(Pause|Menu)$/ }).waitFor({ timeout: 25_000 });
    duel = last(ann);
    assert.ok(duel.bot && duel.house >= 1 && duel.clone === null, JSON.stringify(duel));
    // 刚开场就走：不算
    await page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {});
    await leave(page);
    duel = await settled(ann);
    assert.deepEqual([duel.a_change, duel.winner], [0, null]);
    await context.close();
  }

  // 刚按取消，那边正好配上：退掉，不算输赢
  {
    const { page, context } = await visit(ann);
    const before = sql(`select count(*) from public.game_duels where a = '${ann.id}'`);
    await page.route('**/rpc/game_seek', async (route) => {
      const reply = await route.fetch();
      if ((await reply.text()).includes('duel')) await page.getByRole('button', { name: 'Cancel' }).click();
      await route.fulfill({ response: reply });
    });
    await find(page).click();
    await find(page).waitFor({ state: 'hidden' });
    await find(page).waitFor({ timeout: 25_000 });
    duel = await settled(ann);
    assert.equal(Number(sql(`select count(*) from public.game_duels where a = '${ann.id}'`)), Number(before) + 1);
    assert.deepEqual([duel.a_change, duel.winner, duel.a_how], [0, null, 'i_left']);
    await context.close();
  }

  // 两个真人
  {
    const cat = await person('Rank Cat', BASE + 20_000, { outfit: { ...FACE, racket: 'even', string: 'house', tension: 27 } });
    const dan = await person('Rank Dan', BASE + 20_010, { outfit: FACE });
    const wire = relay();
    const [c, d] = [await visit(cat, wire), await visit(dan, wire)];
    const board = (page) => page.locator('.game-board');
    const score = async (page) => (await board(page).locator('.game-score').allInnerTexts()).map(Number);
    await Promise.all([c, d].map(({ page }) => find(page).click()));
    await Promise.all([c, d].map(({ page }) => page.getByRole('button', { name: /^(Pause|Menu)$/ }).waitFor({ timeout: SLOW })));
    await Promise.all([c, d].map(({ page }) => page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {})));
    await board(c.page).getByText('Rank Dan').waitFor();
    await board(d.page).getByText('Rank Cat').waitFor();

    // 说一句，对方头顶上看得到
    const said = d.page.locator('.game-says').filter({ hasText: 'Nice shot' });
    const say = async () => {
      await c.page.getByRole('button', { name: 'Say something' }).click();
      await c.page.getByRole('menuitem', { name: 'Nice shot' }).click();
    };
    await say();
    await said.waitFor({ state: 'attached', timeout: SLOW });

    // 刷新网页：回到同一场，比分两边对得上
    await c.page.reload();
    await board(c.page).getByText('Rank Dan').waitFor({ timeout: SLOW });
    const [mine, theirs] = [await score(c.page), await score(d.page)];
    assert.equal(mine.length, 2);
    assert.deepEqual(mine, theirs.reverse());
    assert.equal(sql(`select count(*) from public.game_duels where '${cat.id}' in (a, b)`), '1');

    // 对方走了：这边赢
    sql(`update public.game_duels set created_at = created_at - interval '1 minute' where '${cat.id}' in (a, b)`);
    await leave(d.page);
    await c.page.getByRole('button', { name: 'Leaderboard' }).waitFor({ timeout: SLOW });
    const rating = () => Number(sql(`select rating from public.game_ladder where user_id = '${cat.id}'`));
    for (let i = 0; i < 40 && rating() === BASE + 20_000; i++) await new Promise((r) => setTimeout(r, 250));
    const gained = rating() - (BASE + 20_000);
    assert.ok(gained > 0, `${gained}`);

    // 周榜上有他，名片上有战绩
    await c.page.goto(`${base}/arena/?ranked`);
    const row = c.page.locator('.game-rank ol button').filter({ hasText: 'Rank Cat' });
    await row.waitFor({ timeout: SLOW });
    assert.match(await row.innerText(), new RegExp(`\\+${gained}$`));
    await row.click();
    await c.page.getByText('1 won, 0 lost').waitFor();
    await c.page.getByRole('heading', { name: 'Recent matches' }).waitFor();
    await c.page.locator('.game-rank li').filter({ hasText: 'Rank Dan' }).waitFor();
    await c.page.getByRole('button', { name: 'Back' }).click();

    // 总榜上点开对方，和他的克隆体打着玩：写明是克隆体，不记成排位
    await c.page.getByRole('tab', { name: 'All time' }).click();
    await c.page.locator('.game-rank ol button').filter({ hasText: 'Rank Dan' }).click();
    await c.page.getByText('0 won, 1 lost').waitFor();
    await c.page.getByRole('button', { name: 'Play their clone' }).click();
    await c.page.getByRole('button', { name: /^(Pause|Menu)$/ }).waitFor({ timeout: SLOW });
    await c.page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {});
    await board(c.page).getByText('Rank Dan').waitFor();
    await leave(c.page);
    assert.equal(sql(`select count(*) from public.game_duels where '${cat.id}' in (a, b)`), '1');
    assert.equal(rating(), BASE + 20_000 + gained);

    // 不想上榜的人，名片也打不开
    sql(`update public.profiles set show_on_boards = false where id = '${dan.id}'`);
    await c.page.goto(`${base}/arena/?ranked`);
    await c.page.getByRole('tab', { name: 'All time' }).click();
    await c.page.locator('.game-rank ol button').filter({ hasText: 'Rank Cat' }).waitFor({ timeout: SLOW });
    assert.equal(await c.page.locator('.game-rank ol button').filter({ hasText: 'Rank Dan' }).count(), 0);
    await Promise.all([c.context.close(), d.context.close()]);
  }

  // 普通对战：不算分
  {
    const eve = await person('Rank Eve', BASE + 30_000, { outfit: FACE });
    const fay = await person('Rank Fay', BASE + 30_010, { outfit: FACE });
    const wire = relay();
    const [e, f] = [await visit(eve, wire), await visit(fay, wire)];
    await Promise.all([e, f].map(({ page }) => find(page, 'Quick match').click()));
    await Promise.all([e, f].map(({ page }) => page.getByRole('button', { name: /^(Pause|Menu)$/ }).waitFor({ timeout: SLOW })));
    await Promise.all([e, f].map(({ page }) => page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {})));
    await e.page.locator('.game-board').getByText('Rank Fay').waitFor();
    sql(`update public.game_duels set created_at = created_at - interval '1 minute' where '${eve.id}' in (a, b)`);
    await leave(f.page);
    await e.page.getByText('Quick matches don’t change your level.').waitFor({ timeout: SLOW });
    await e.page.getByRole('button', { name: 'Find the next opponent' }).waitFor();
    const both = () => JSON.parse(sql(`select to_jsonb(d) from public.game_duels d where '${eve.id}' in (a, b)`));
    for (let i = 0; i < 40 && !both().settled_at; i++) await new Promise((r) => setTimeout(r, 250));
    const { casual, bot, winner, a_change, b_change } = both();
    assert.deepEqual([casual, bot, winner, a_change, b_change], [true, false, eve.id, 0, 0]);
    assert.equal(sql(`select string_agg(rating || '/' || wins || '/' || losses, ' ' order by rating) from public.game_ladder where user_id in ('${eve.id}', '${fay.id}')`), `${BASE + 30_000}/0/0 ${BASE + 30_010}/0/0`);
    await Promise.all([e.context.close(), f.context.close()]);
  }

  assert.deepEqual(errors, []);
  console.log('ranked e2e ok');
} finally {
  if (people.length) sql(`delete from auth.users where id in (${people.map((id) => `'${id}'`).join(',')})`);
  await browser.close();
}
