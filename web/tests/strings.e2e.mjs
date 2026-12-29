// 穿线端到端：真的网页、真的数据库。没登录能看、收费的线要先登录 → 登录的人买一种线、调磅数、上机器按住拉完 →
// 存档里是新的线和磅数，关掉再回来还在；换磅数不花点数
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

const email = `string${Date.now()}@badie.test`;
const headers = { apikey: keys.SERVICE_ROLE_KEY, Authorization: `Bearer ${keys.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
const { id } = await (await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
const session = await (await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: keys.PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
assert.ok(session.access_token, 'signed in');
sql(`insert into public.profiles (id, nickname, gender) values ('${id}', 'String Ann', 'female') on conflict (id) do update set nickname = excluded.nickname, gender = 'female'`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
async function visit(who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  await context.addInitScript(([session]) => {
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('tour.done', '1');
    if (!localStorage.getItem('badie-game')) localStorage.setItem('badie-game', JSON.stringify({ taught: true, drilled: true, outfit: { player: 'you', racket: 'even', shoes: 'court', shirt: 'own', win: 'monkey', face: '3.2.2.3.2.3.0' } }));
    // 没有显卡的机器画得慢：不真画
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => {};
  }, [who]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/arena/?locker`);
  await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
  return { page, context };
}
const saved = () => JSON.parse(sql(`select jsonb_build_object('points', points, 'owned', to_jsonb(owned), 'string', outfit->'string', 'tension', outfit->'tension') from public.game_saves where user_id = '${id}'`));
async function bench(page) {
  await page.getByRole('tab', { name: 'Racket' }).click();
  await page.getByRole('button', { name: /Change strings and tension/ }).click();
  await page.getByRole('heading', { name: 'Strings' }).waitFor();
}

try {
  {
    const { page, context } = await visit(null);
    await bench(page);
    assert.equal(await page.locator('.game-strings [role=radio]').count(), 5);
    await page.locator('.game-strings').getByRole('radio', { name: /^Boom/ }).click();
    await page.getByRole('link', { name: 'Sign in to buy players and gear' }).waitFor();
    // 不花钱的那种，没登录也能穿；跳过也算穿好
    await page.locator('.game-strings').getByRole('radio', { name: /^House/ }).click();
    await page.getByLabel('Tension').fill('21');
    await page.getByRole('button', { name: 'String it' }).click();
    await page.getByRole('button', { name: 'Skip' }).click();
    await page.getByText('House · 21 lb').waitFor();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: /House · 21 lb/ }).waitFor();
    await context.close();
  }

  const { page, context } = await visit(session);
  sql(`insert into public.game_saves (user_id, points) values ('${id}', 250) on conflict (user_id) do update set points = 250`);
  await page.reload();
  await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
  await bench(page);
  await page.locator('.game-strings').getByRole('radio', { name: /^Snap/ }).click();
  await page.getByLabel('Tension').fill('28');
  await page.getByRole('button', { name: 'Buy for 200 points' }).click();
  const bar = page.getByRole('progressbar', { name: 'Snap · 28 lb' });
  await bar.waitFor({ timeout: 20_000 });
  // 按住：一根接一根，直到穿完
  const court = await page.locator('.game-bench').boundingBox();
  await page.mouse.move(court.x + court.width / 2, court.y + court.height * 0.4);
  await page.mouse.down();
  await page.getByText('Run a finger across the strings.').waitFor({ timeout: SLOW * 2 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: /Snap · 28 lb/ }).waitFor();
  for (let i = 0; i < 40 && saved().tension !== 28; i++) await page.waitForTimeout(250);
  assert.deepEqual(saved(), { points: 50, owned: ['string:snap'], string: 'snap', tension: 28 });

  // 关掉再回来还在；只调磅数不花点数
  await page.reload();
  await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
  await bench(page);
  await page.getByLabel('Tension').fill('25');
  await page.getByRole('button', { name: 'String it' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  for (let i = 0; i < 40 && saved().tension !== 25; i++) await page.waitForTimeout(250);
  assert.deepEqual(saved(), { points: 50, owned: ['string:snap'], string: 'snap', tension: 25 });
  await context.close();
  assert.deepEqual(errors, []);
  console.log('strings e2e passed');
} finally {
  await browser.close();
  sql(`delete from auth.users where id = '${id}'`);
}
