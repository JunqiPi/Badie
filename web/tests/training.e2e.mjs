// 训练端到端：真的网页、真的数据库。没登录能练、写着登录才涨 → 登录的人练完一次，成绩卡、存档、能力条对得上 →
// 第二档没开之前点不了，过了七个就开 → 从菜单能走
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

const email = `train${Date.now()}@badie.test`;
const headers = { apikey: keys.SERVICE_ROLE_KEY, Authorization: `Bearer ${keys.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
const { id } = await (await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
const session = await (await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: keys.PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
assert.ok(session.access_token, 'signed in');
sql(`insert into public.profiles (id, nickname, gender) values ('${id}', 'Train Ann', 'female') on conflict (id) do update set nickname = excluded.nickname, gender = 'female'`);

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
  await page.goto(`${base}/arena/?training`);
  await page.getByRole('heading', { name: 'Training' }).waitFor({ timeout: SLOW });
  return { page, context };
}
const saved = () => JSON.parse(sql(`select jsonb_build_object('drills', drills, 'reps', reps, 'trained', trained) from public.game_saves where user_id = '${id}'`));

try {
  {
    // 没登录：八项都在，写着登录以后会涨；从更衣室也进得来
    const { page, context } = await visit(null);
    assert.equal(await page.getByRole('radio', { name: /Stage/ }).count(), 3);
    assert.equal(await page.getByRole('list').getByRole('radio').count() || (await page.locator('.game-gym ul [role=radio]').count()), 8);
    await page.getByRole('link', { name: /Sign in and your player gets better/ }).waitFor();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('heading', { name: 'Your player' }).waitFor();
    await page.getByRole('button', { name: 'Training' }).click();
    await page.getByRole('heading', { name: 'Training' }).waitFor();
    await context.close();
  }

  const { page, context } = await visit(session);
  const stage = (n) => page.getByRole('radio', { name: new RegExp(`^Stage ${n}`) });
  assert.ok(await stage(2).isDisabled(), 'stage 2 is locked');
  await page.locator('.game-gym').getByRole('radio', { name: /^Net shot/ }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  const bar = page.getByRole('progressbar', { name: 'Net shot' });
  await bar.waitFor({ timeout: SLOW });
  // 一直点：打到几个算几个，十个喂完就出成绩卡
  const card = page.getByRole('dialog', { name: /Net shot/ });
  const court = await page.locator('.game-court').boundingBox();
  const end = Date.now() + SLOW * 3;
  while (!(await card.isVisible()) && Date.now() < end) {
    await page.mouse.click(court.x + court.width / 2, court.y + court.height * 0.6);
    await page.waitForTimeout(180);
  }
  await card.waitFor();
  const hits = Number((await card.innerText()).match(/(\d+)\s*\/\s*10/)[1]);
  await page.locator('[aria-busy=true]').waitFor({ state: 'detached', timeout: 20_000 });
  let now = saved();
  assert.deepEqual(now.drills.net, [hits, 0, 0], 'the best is on the account');
  assert.equal((now.reps.touch ?? 0) + 10 * (now.trained.touch ?? 0), hits, 'every one that landed counts');
  await card.getByRole('button', { name: 'Train something else' }).click();
  await page.getByRole('heading', { name: 'Training' }).waitFor();

  // 过了七个：第二档开了，能力条照账号里的写
  sql(`update public.game_saves set drills = '{"net": [8, 0, 0]}', trained = '{"touch": 5}', reps = '{"touch": 4}' where user_id = '${id}'`);
  await page.reload();
  await page.getByRole('heading', { name: 'Training' }).waitFor({ timeout: SLOW });
  await page.locator('.game-gym').getByRole('radio', { name: /^Net shot.*55/ }).click({ timeout: 20_000 });
  assert.equal(await stage(2).getAttribute('aria-checked'), 'true', 'the next stage is picked');
  assert.ok(await stage(3).isDisabled());
  await page.getByRole('button', { name: 'Start' }).click();
  await bar.waitFor({ timeout: SLOW });
  // 练到一半走：不记
  await page.getByRole('button', { name: /^(Pause|Menu)$/ }).click();
  await page.getByRole('button', { name: 'Train something else' }).click();
  await page.getByRole('heading', { name: 'Training' }).waitFor();
  now = saved();
  assert.deepEqual(now.drills.net, [8, 0, 0]);
  await context.close();
  assert.deepEqual(errors, []);
  console.log('training e2e passed');
} finally {
  await browser.close();
  sql(`delete from auth.users where id = '${id}'`);
}
