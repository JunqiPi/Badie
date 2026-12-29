// 排位没有真人时端到端：真的网页、真的数据库。登录后找得到小游戏 → 等 8 秒 → 和分数相近的玩家的克隆体开打（写明是克隆体）→
// 中途走了算输 → 刚按取消就配上的不算 → 附近没有玩家就和电脑对手打 → 拦不到人也不会一直等
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { base, password } from './helpers.mjs';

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
async function visit(who) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  await context.addInitScript(([session]) => {
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('tour.done', '1');
    // 没有显卡的机器画得慢：不真画
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => {};
  }, [who?.session]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/arena/?ranked`);
  await page.getByRole('heading', { name: 'Ranked' }).waitFor({ timeout: SLOW });
  return { page, context };
}
const find = (page) => page.getByRole('button', { name: 'Find an opponent' });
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
  // 开过两局：中途退出的那一局，和刚才这一局排位
  assert.equal(counted(), 'new:1,player:1,seen:1,start:2');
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

  assert.deepEqual(errors, []);
  console.log('ranked e2e ok');
} finally {
  if (people.length) sql(`delete from auth.users where id in (${people.map((id) => `'${id}'`).join(',')})`);
  await browser.close();
}
