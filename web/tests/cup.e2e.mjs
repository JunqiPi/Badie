// 锦标赛端到端：真的网页、真的数据库。没登录能看、大师杯锁着 → 登录的人报名、打完一场，对阵图、名次、存档对得上 →
// 上一站进过决赛，下一站就开；关掉网页再回来，对阵图还在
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

const email = `cup${Date.now()}@badie.test`;
const headers = { apikey: keys.SERVICE_ROLE_KEY, Authorization: `Bearer ${keys.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
const { id } = await (await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
const session = await (await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: keys.PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
assert.ok(session.access_token, 'signed in');
sql(`insert into public.profiles (id, nickname, gender) values ('${id}', 'Cup Ann', 'female') on conflict (id) do update set nickname = excluded.nickname, gender = 'female'`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
async function visit(who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  await context.addInitScript(([session]) => {
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('tour.done', '1');
    if (!localStorage.getItem('badie-game')) localStorage.setItem('badie-game', JSON.stringify({ taught: true, guide: 3, drilled: true, target: 5, outfit: { player: 'you', racket: 'even', shoes: 'court', shirt: 'own', win: 'monkey', face: '3.2.2.3.2.3.0' } }));
    // 没有显卡的机器画得慢：不真画
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => {};
  }, [who]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/arena/?tournament`);
  await page.getByRole('heading', { name: 'Tournament' }).waitFor({ timeout: SLOW });
  return { page, context };
}
const saved = () => JSON.parse(sql(`select jsonb_build_object('cups', cups, 'points', points, 'at', cupped_at is not null) from public.game_saves where user_id = '${id}'`));
const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('badie-game')));

try {
  {
    // 没登录：三站都在，后两站锁着；从更衣室也进得来
    const { page, context } = await visit(null);
    const cups = page.locator('.game-cup-pick').getByRole('radio');
    assert.equal(await cups.count(), 3);
    await cups.filter({ hasText: 'Masters Cup' }).click();
    await page.getByText('Reach the final of the National Cup to open this one.').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Enter', exact: true }).isDisabled(), 'the last cup is locked');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('heading', { name: 'Your player' }).waitFor();
    await page.getByRole('button', { name: 'Tournament' }).click();
    await page.getByRole('heading', { name: 'Tournament' }).waitFor();
    await context.close();
  }

  const { page, context } = await visit(session);
  await page.getByRole('button', { name: 'Enter', exact: true }).click();
  const go = page.getByRole('button', { name: /^Quarterfinal · / });
  await go.waitFor();
  assert.equal(await page.locator('.cup-cell[data-round="0"]').count(), 8);
  const draw = (await local(page)).runs.city.draw;
  // 关掉再回来：还是这张对阵图
  await page.reload();
  await go.waitFor({ timeout: SLOW });
  assert.deepEqual((await local(page)).runs.city.draw, draw);
  await go.click();
  const card = page.locator('[data-cup-place], .game-card .cup-tree').first();
  const court = await page.locator('.game-court').boundingBox();
  const end = Date.now() + SLOW * 6;
  while (!(await card.isVisible()) && Date.now() < end) {
    await page.mouse.click(court.x + court.width * 0.4, court.y + court.height * 0.6);
    await page.waitForTimeout(180);
  }
  await card.waitFor();
  const { runs } = await local(page);
  assert.equal(runs.city.results.length, 1, 'one round is played');
  assert.equal(runs.city.results[0].length, 4, 'the other matches have results too');
  const won = await page.getByRole('heading', { name: 'You’re in the semifinal' }).isVisible();
  if (!won) {
    await page.getByRole('heading', { name: 'Out in the quarterfinal' }).waitFor();
    for (let i = 0; i < 40 && !saved().at; i++) await page.waitForTimeout(250);
    assert.deepEqual(saved().cups, { city: { best: 8, wins: 0 } }, 'the place is on the account');
  } else assert.deepEqual(saved().cups, {}, 'nothing is recorded until the run is over');

  // 进过第一站的决赛：第二站开了，第三站还锁着
  sql(`update public.game_saves set cups = '{"city": {"wins": 1, "best": 1}}' where user_id = '${id}'`);
  await page.goto(`${base}/arena/?tournament`);
  await page.getByRole('heading', { name: 'Tournament' }).waitFor({ timeout: SLOW });
  const cups = page.locator('.game-cup-pick').getByRole('radio');
  await cups.filter({ hasText: '×1' }).waitFor({ timeout: 20_000 });
  await cups.filter({ hasText: 'National Cup' }).click();
  assert.ok(await page.getByRole('button', { name: 'Enter', exact: true }).isEnabled(), 'the second cup is open');
  await context.close();
  assert.deepEqual(errors, []);
  console.log('cup e2e passed');
} finally {
  await browser.close();
  sql(`delete from auth.users where id = '${id}'`);
}
