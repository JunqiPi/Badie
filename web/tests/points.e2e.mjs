// 买点数端到端：真的网页、真的数据库、真的收款函数（用 deno 跑），只有 Stripe 是这里假扮的。
// 没开卖时一个入口都没有 → 差多少买多少 → 付款页取消、按后退、付好回来 → 点数只加一次 → 换到东西 →
// 退款、花掉以后被退、银行慢、关网页、换账号、没登录、断网、改价、连点 → 10 种语言最窄的手机上不撑破
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { base, password } from './helpers.mjs';

const db = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const api = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const sql = (query) => execFileSync('psql', [db, '-qtAc', query]).toString().trim();
// 本机 Supabase 的密钥（每台机器都一样，不是秘密）
const keys = Object.fromEntries(execFileSync(...(process.env.SUPABASE_KEYS ? ['cat', [process.env.SUPABASE_KEYS]] : ['supabase', ['status', '-o', 'env'], { cwd: '..', stdio: ['ignore', 'pipe', 'ignore'] }]))
  .toString().split('\n').map((line) => line.match(/^(\w+)="?(.*?)"?$/)?.slice(1)).filter(Boolean));
/** 开一次三维场景最多等多久 */
const SLOW = Number(process.env.SLOW ?? 45_000);
const FUNCTION = 54399;
const STRIPE = 54400;
const SECRET = 'whsec_local_only';

// ———— 假的 Stripe：开付款页、付款、退款、发通知
const sessions = new Map();
const refunded = new Map();
/** 付款页上点“Pay”以后，银行还要等 */
let slow = false;
/** 通知一直不来 */
let silent = false;
let made = 0;
const fields = (body) => Object.fromEntries(new URLSearchParams(body));
async function notify(type, object, times = 1) {
  const body = JSON.stringify({ type, data: { object } });
  const now = Math.floor(Date.now() / 1000);
  const signature = `t=${now},v1=${createHmac('sha256', SECRET).update(`${now}.${body}`).digest('hex')}`;
  return Promise.all(Array.from({ length: times }, () => fetch(`http://127.0.0.1:${FUNCTION}/`, { method: 'POST', headers: { 'stripe-signature': signature }, body }).then((r) => r.status)));
}
const charge = (s) => ({ amount: s.amount_total, amount_refunded: refunded.get(s.payment_intent) ?? 0, disputed: false });
const show = (s) => ({ ...s, payment_intent: s.payment_intent && { id: s.payment_intent, status: s.payment_status === 'paid' ? 'succeeded' : s.failed ? 'canceled' : 'processing', latest_charge: s.payment_status === 'paid' ? charge(s) : null } });
async function settle(s, how = 'paid') {
  if (how === 'paid') s.payment_status = 'paid';
  else s.failed = true;
  // 同一条通知一次来三遍
  if (!silent) assert.deepEqual(await notify('checkout.session.completed', { id: s.id, metadata: s.metadata }, 3), [200, 200, 200]);
}
const stripe = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const { pathname, searchParams } = new URL(request.url, 'http://x');
  const [, , kind, id] = pathname.replace('/v1/checkout', '/v1').split('/');
  const json = (data, status = 200) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (pathname.startsWith('/pay/')) {
    const s = sessions.get(pathname.split('/')[2]);
    if (request.method === 'POST') {
      s.status = 'complete';
      s.payment_intent = `pi_${s.id.slice(8)}`;
      if (!slow) await settle(s);
      return response.writeHead(303, { Location: s.success_url.replace('{CHECKOUT_SESSION_ID}', s.id) }).end();
    }
    return response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<h1>${s.name}</h1><p>${s.amount_total}</p><form method="post"><button>Pay</button></form><a href="${s.cancel_url}">Cancel</a>`);
  }
  if (kind === 'sessions' && request.method === 'POST') {
    const f = fields(body);
    const s = {
      id: `cs_live_${String(++made).padStart(4, '0')}${Date.now()}`, status: 'open', payment_status: 'unpaid', payment_intent: null, currency: 'usd', amount_total: Number(f['line_items[0][price_data][unit_amount]']),
      metadata: { kind: f['metadata[kind]'], user_id: f['metadata[user_id]'], points: f['metadata[points]'] }, success_url: f.success_url, cancel_url: f.cancel_url, name: f['line_items[0][price_data][product_data][name]'],
    };
    sessions.set(s.id, s);
    return json({ ...s, url: `http://127.0.0.1:${STRIPE}/pay/${s.id}` });
  }
  if (kind === 'sessions') return sessions.has(id) ? json(show(sessions.get(id))) : json({ error: { code: 'resource_missing' } }, 404);
  const payment = id ?? searchParams.get('payment_intent') ?? fields(body).payment_intent;
  const s = [...sessions.values()].find((x) => x.payment_intent === payment);
  if (kind === 'refunds' && request.method === 'GET') return json({ data: refunded.has(payment) ? [{ status: 'succeeded', amount: refunded.get(payment) }] : [] });
  if (kind === 'refunds') {
    refunded.set(payment, s.amount_total);
    return json({ id: 're_1' });
  }
  if (kind === 'payment_intents') return json({ latest_charge: charge(s) });
  json({ data: [] });
}).listen(STRIPE, '127.0.0.1');

// ———— 真的收款函数
let server;
/** npx 底下还有一层 deno：整组一起停，不然端口一直占着 */
const halt = () => new Promise((done) => {
  if (!server || server.exitCode !== null || server.signalCode) return done();
  server.once('exit', done);
  process.kill(-server.pid, 'SIGTERM');
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => void halt().then(() => process.exit(1)));
async function serve(env) {
  await halt();
  server = spawn(process.env.DENO ?? 'npx', [...(process.env.DENO ? [] : ['--yes', 'deno@2.9.6']), 'run', '--allow-env', '--allow-net', '../supabase/functions/game-points/index.ts'], {
    detached: true,
    env: { ...process.env, NO_PROXY: '127.0.0.1', DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FUNCTION}`, SUPABASE_URL: api, SUPABASE_SERVICE_ROLE_KEY: keys.SERVICE_ROLE_KEY, SITE_URL: base, STRIPE_API: `http://127.0.0.1:${STRIPE}`, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 240; i++) {
    if (await fetch(`http://127.0.0.1:${FUNCTION}/`, { method: 'OPTIONS' }).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('the function did not start');
}

// ———— 人
let people = 0;
async function person(points) {
  const email = `points${Date.now()}${++people}@badie.test`;
  const headers = { apikey: keys.SERVICE_ROLE_KEY, Authorization: `Bearer ${keys.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
  const { id } = await (await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
  const session = await (await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: keys.PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
  assert.ok(session.access_token, 'signed in');
  sql(`insert into public.profiles (id, nickname, gender) values ('${id}', 'Ann', 'female') on conflict (id) do update set nickname = 'Ann', gender = 'female'; insert into public.game_saves (user_id, points) values ('${id}', ${points})`);
  return { id, session };
}
const have = (who) => Number(sql(`select points from public.game_saves where user_id = '${who.id}'`));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
/** 开一个浏览器，登录好。offline：连不上收款函数；packs：服务器给的价目 */
async function visit(who, { width = 1280, height = 800, locale = 'en-US', language, look = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale });
  await context.addInitScript(([session, code, draw]) => {
    if (session && !sessionStorage.getItem('out')) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('tour.done', '1');
    if (code) localStorage.setItem('badie-language', code);
    // 捏过脸的人：不然第一次进更衣室先去捏脸
    if (!localStorage.getItem('badie-game')) localStorage.setItem('badie-game', JSON.stringify({ outfit: { player: 'you', racket: 'even', shoes: 'court', shirt: 'own', win: 'monkey', face: '3.2.2.3.2.3.0' } }));
    // 没有显卡的机器画得慢：不真画
    if (!draw) for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = () => {};
  }, [who?.session, language, look]);
  const net = { offline: false, packs: null, asked: [] };
  await context.route('**/functions/v1/game-points', async (route) => {
    if (net.offline) return route.abort();
    const request = route.request();
    if (request.method() === 'POST') net.asked.push(request.postDataJSON());
    const reply = await route.fetch({ url: `http://127.0.0.1:${FUNCTION}/` });
    if (request.method() === 'GET' && net.packs) return route.fulfill({ response: reply, json: { ...(await reply.json()), packs: net.packs } });
    await route.fulfill({ response: reply });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  return { page, context, net };
}
const locker = async (page, query = '?locker') => {
  await page.goto(`${base}/arena/${query}`);
  await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
};
const near = (page) => page.locator('.game-me');
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const shown = (page, n) => page.getByText(`Points: ${n}`, { exact: true }).waitFor({ timeout: 20_000 });
const PLAYER = 'Zack';
const COST = Number(sql(`select price from public.game_items where id = 'player:zack'`));
const n = (x) => x.toLocaleString('en-US');

try {
  // ———— 没开卖：和以前一样，差多少点写着，没有任何买点数的入口
  await serve({ STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '' });
  const ann = await person(400);
  {
    const { page, context } = await visit(ann);
    await locker(page);
    await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
    assert.ok(await near(page).getByRole('button', { name: `${n(COST - 400)} more points needed` }).isDisabled());
    assert.equal(await page.getByText(/US?\$|Purchases|Purchase terms|buy points/i).count(), 0);
    // 电脑上：退出没被两边的面板盖住，一步回到发现页
    await page.getByText('Points: 400', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Quit' }).click();
    await page.getByRole('heading', { name: 'Discover' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  }
  // 填的是测试密钥：普通人还是看不到（测试卡谁都有）
  await serve({ STRIPE_SECRET_KEY: 'rk_test_1', STRIPE_WEBHOOK_SECRET: SECRET });
  {
    const { page, context } = await visit(ann);
    await locker(page);
    await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
    await near(page).getByRole('button', { name: /more points needed/ }).waitFor();
    assert.equal(await page.getByText(/US?\$/).count(), 0);
    await context.close();
  }

  // ———— 开卖
  await serve({ STRIPE_SECRET_KEY: 'rk_live_1', STRIPE_WEBHOOK_SECRET: SECRET });
  const need = COST - 400;
  const { page, context, net } = await visit(ann);
  await locker(page);
  await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
  await page.getByText(new RegExp(`^${n(COST)} points, about \\$\\d`)).waitFor();
  const get = page.getByRole('button', { name: `Get ${n(need)} more points` });
  await get.click();
  // 焦点在标题上，Esc 回去，焦点回到刚才的按钮
  await page.waitForFunction((name) => document.activeElement?.textContent === name, PLAYER);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.dataset.page === 'points');
  await page.keyboard.press('Enter');
  const options = page.getByRole('radio', { name: /points/ });
  assert.ok((await options.count()) <= 3 && (await options.count()) >= 1);
  assert.ok(await options.first().isChecked(), 'the smallest amount is the default');
  assert.match(await page.locator('fieldset label').first().innerText(), new RegExp(`\\+${n(need)} points\\s+Balance: 0`));
  await page.getByText(/About \d+ more wins? to level up/).waitFor();
  const pay = page.getByRole('button', { name: /^Continue · \$\d/ });

  // 断网：说清没扣钱，还能再按
  net.offline = true;
  await page.waitForTimeout(450);
  await pay.click();
  await page.getByText('Couldn’t open the payment page. Nothing was charged. Try again.').waitFor();
  assert.ok(await pay.isEnabled());
  net.offline = false;
  assert.equal(made, 0);

  // 连点三下：只开一个付款页；取消回来：没扣钱，还是刚才那一件
  const price = (await pay.innerText()).match(/\$([\d.]+)/)[1];
  await pay.click({ clickCount: 3 });
  await page.getByRole('button', { name: 'Pay' }).waitFor();
  assert.equal(made, 1);
  assert.equal(await page.locator('p').innerText(), String(Math.round(Number(price) * 100)), 'the payment page charges what the game showed');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByText('Nothing was charged.').waitFor({ timeout: SLOW });
  assert.equal(new URL(page.url()).search, '?locker');
  await get.click({ timeout: SLOW });
  // 按浏览器的后退回来：按钮不会一直转
  await page.waitForTimeout(450);
  await pay.click();
  await page.getByRole('button', { name: 'Pay' }).waitFor();
  await page.goBack();
  await page.getByRole('heading', { name: 'Your player' }).or(pay).first().waitFor({ timeout: SLOW });
  assert.equal(await page.locator('[aria-busy=true]').count(), 0);

  // 付款：回来点数加上，还试着那一件，自己点买下
  await locker(page);
  await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
  await get.click();
  await page.waitForTimeout(450);
  await pay.click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await page.getByText(`${n(need)} points added.`).waitFor({ timeout: SLOW });
  await shown(page, n(COST));
  assert.equal(new URL(page.url()).search, '?locker');
  assert.equal(have(ann), COST, 'three notices and the page asking at the same time add the points once');
  // 刷新不会再来一遍
  await page.reload();
  await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
  assert.equal(await page.getByText(/points added/).count(), 0);
  await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
  await near(page).getByRole('button', { name: `Buy for ${n(COST)} points` }).click();
  await shown(page, 0);
  assert.equal(sql(`select 'player:zack' = any(owned) from public.game_saves where user_id = '${ann.id}'`), 't');
  // 花掉了：没有退款按钮
  const purchases = near(page).getByRole('button', { name: 'Purchases' });
  await purchases.click();
  await page.getByText(`+${n(need)} points`).waitFor();
  await page.getByRole('button', { name: 'Refund', exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // ———— 花掉以后又被退了（Stripe 那边退的）：欠着，下次买先还上，写清楚
  const first = [...sessions.values()].find((s) => s.payment_status === 'paid');
  refunded.set(first.payment_intent, first.amount_total);
  await notify('charge.refunded', { payment_intent: first.payment_intent });
  await locker(page);
  await near(page).getByRole('button', { name: /Wayne/ }).click();
  await near(page).getByRole('button', { name: /^Get / }).click();
  await page.getByText(new RegExp(`${n(need)} of them owed from a refund`)).waitFor();
  await context.close();

  // ———— 没花掉的：自己退
  const bob = await person(100);
  {
    const { page, context, net } = await visit(bob);
    await locker(page);
    await tab(page, 'Shoes');
    await near(page).getByRole('button', { name: /Berry/ }).click();
    await near(page).getByRole('button', { name: 'Get 500 more points' }).click();
    // 价钱变了：不开付款页，换成新的价钱
    net.packs = [[3000, 99], [8000, 399], [18000, 899]];
    await page.reload();
    await page.getByRole('heading', { name: 'Your player' }).waitFor({ timeout: SLOW });
    await tab(page, 'Shoes');
    await near(page).getByRole('button', { name: /Berry/ }).click();
    await near(page).getByRole('button', { name: 'Get 500 more points' }).click();
    await page.waitForTimeout(450);
    net.packs = null;
    await page.getByRole('button', { name: 'Continue · $0.49' }).click();
    await page.getByText('The price has changed. Check it and try again.').waitFor();
    await page.getByRole('button', { name: 'Continue · $0.99' }).click();
    await page.getByRole('button', { name: 'Pay' }).click();
    await page.getByText('1,500 points added.').waitFor({ timeout: SLOW });
    assert.equal(have(bob), 1600);
    // 回来还在鞋子那一栏，能直接买；先不买，退掉
    await near(page).getByRole('button', { name: 'Buy for 600 points' }).waitFor();
    await near(page).getByRole('button', { name: 'Purchases' }).click();
    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await page.getByText('Refund $0.99? The 1,500 points go back.').waitFor();
    await page.getByRole('button', { name: 'Keep the points' }).click();
    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await page.getByText('Refunded', { exact: true }).waitFor();
    assert.equal(have(bob), 100);
    await shown(page, 100);
    await context.close();
  }

  // ———— 银行慢：先说清楚，确认了自己冒出来
  {
    const { page, context } = await visit(bob);
    slow = true;
    await locker(page);
    await tab(page, 'Shoes');
    await near(page).getByRole('button', { name: /Berry/ }).click();
    await near(page).getByRole('button', { name: 'Get 500 more points' }).click();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: 'Pay' }).click();
    await page.getByText('Your bank is still confirming the payment. The points will show up here.').waitFor({ timeout: SLOW });
    assert.equal(have(bob), 100);
    // 这一笔没到之前，不让再买一份
    assert.ok(await near(page).getByRole('button', { name: '500 more points needed' }).isDisabled());
    assert.equal(await near(page).locator('[data-page=points]').count(), 0);
    slow = false;
    await settle([...sessions.values()].at(-1));
    await page.getByText('1,500 points added.').waitFor({ timeout: 20_000 });
    assert.equal(have(bob), 1600);
    await context.close();
  }

  // ———— 付完就把网页关了、通知也丢了：换个浏览器登录，通知补来，点数在
  const cat = await person(0);
  {
    const { page, context } = await visit(cat);
    silent = true;
    await locker(page);
    await tab(page, 'Shirt');
    await near(page).getByRole('button', { name: /Tiger/ }).click();
    await near(page).getByRole('button', { name: 'Get 300 more points' }).click();
    // 最少买 1,500：写明还剩 1,200
    await page.getByText('Balance: 1,200').waitFor();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: 'Pay' }).waitFor();
    // 付款页点了 Pay，跳回来之前网页就没了
    const at = page.url();
    await context.close();
    await fetch(at, { method: 'POST', redirect: 'manual' });
    assert.equal(have(cat), 0);
    silent = false;
    await settle([...sessions.values()].at(-1));
    assert.equal(have(cat), 1500);
  }

  // ———— 钱收到了、点数一时没记上（数据库出错）：照实说，好了自己到账。之后停卖：入口没了，记录还在，没花的照样能退
  const dan = await person(100);
  {
    const { page, context } = await visit(dan);
    await locker(page);
    await tab(page, 'Shoes');
    await near(page).getByRole('button', { name: /Berry/ }).click();
    await near(page).getByRole('button', { name: 'Get 500 more points' }).click();
    await page.waitForTimeout(450);
    sql('revoke execute on function public.game_points_paid from service_role');
    silent = true;
    try {
      await page.getByRole('button', { name: /^Continue/ }).click();
      await page.getByRole('button', { name: 'Pay' }).click();
      await page.getByText('Payment received. The points will show up here soon, you can keep playing.').first().waitFor({ timeout: SLOW });
      assert.equal(have(dan), 100);
    } finally {
      sql('grant execute on function public.game_points_paid to service_role');
      silent = false;
    }
    await page.getByText('1,500 points added.').waitFor({ timeout: 20_000 });
    assert.equal(have(dan), 1600);
    await context.close();
    await serve({ STRIPE_SECRET_KEY: 'rk_live_1', STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_PAUSED: 'on' });
    const again = await visit(dan);
    await locker(again.page);
    await near(again.page).getByRole('button', { name: new RegExp(PLAYER) }).click();
    await near(again.page).getByRole('button', { name: /more points needed/ }).waitFor();
    assert.equal(await again.page.getByText(/about \$/).count(), 0);
    await near(again.page).getByRole('button', { name: 'Purchases' }).click();
    await again.page.getByRole('button', { name: 'Refund', exact: true }).click();
    await again.page.getByRole('button', { name: 'Refund', exact: true }).click();
    await again.page.getByText('Refunded', { exact: true }).waitFor();
    assert.equal(have(dan), 100);
    // 退过的那一笔，拿着编号再回来也领不到
    await locker(again.page, `?locker&paid=${[...sessions.values()].at(-1).id}`);
    await again.page.getByText('This was already refunded.').waitFor();
    assert.equal(have(dan), 100);
    await again.context.close();
    await serve({ STRIPE_SECRET_KEY: 'rk_live_1', STRIPE_WEBHOOK_SECRET: SECRET });
  }

  // ———— 给自己加点：先加到想要的样子，再补差的；付完回来刚才加的还在
  {
    const eve = await person(0);
    const { page, context } = await visit(eve, { width: 390, height: 844 });
    await locker(page);
    const plus = page.getByRole('button', { name: 'Add to Speed' });
    for (let i = 0; i < 3; i++) await plus.click();
    await near(page).locator('[data-page=points]').click();
    await page.getByRole('heading', { name: 'Upgrade your player' }).waitFor();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: 'Pay' }).click();
    await page.getByText('1,500 points added.').waitFor({ timeout: SLOW });
    await near(page).getByRole('button', { name: /^Upgrade for \d+ points$/ }).click();
    await page.waitForFunction(() => !document.querySelector('.game-me')?.textContent.includes('Upgrade for'));
    assert.equal(sql(`select trained->>'speed' from public.game_saves where user_id = '${eve.id}'`), '3');
    assert.ok(have(eve) < 1500);
    await context.close();
  }

  // ———— 拿别人的付款编号回来：点数在别人那里；没登录回来：请他登录；乱写的编号：没扣钱
  const other = [...sessions.values()].find((s) => s.metadata.user_id === cat.id).id;
  {
    const { page, context } = await visit(bob);
    await locker(page, `?locker&paid=${other}`);
    await page.getByText('This payment came from another account. The points are there.').waitFor();
    assert.equal(have(bob), 1600);
    await locker(page, '?locker&paid=cs_live_0000000000000');
    await page.getByText('The payment didn’t go through. Nothing was charged.').waitFor();
    await context.close();
  }
  {
    const { page, context } = await visit(null);
    await locker(page, `?locker&paid=${other}`);
    await page.getByText('Sign in with the account that paid to see your points.').waitFor();
    await context.close();
  }

  // ———— 一天最多五次
  sql(`insert into public.game_orders (id, user_id, points, amount, currency, payment) select 'cs_live_' || md5(random()::text), '${cat.id}', 500, 99, 'USD', 'pi_' || md5(random()::text) from generate_series(1, 5) i`);
  {
    const { page, context } = await visit(cat);
    await locker(page);
    await near(page).getByRole('button', { name: new RegExp(PLAYER) }).click();
    await near(page).locator('[data-page=points]').click();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByText('That’s 5 purchases in a day, the most we allow. Try again tomorrow.').waitFor();
    await context.close();
  }

  // ———— 10 种语言、最窄的手机和横屏：字不撑破，按钮够大
  const narrow = async (language, width = 320, height = 640) => {
    const { page, context } = await visit(ann, { width, height, language });
    await page.goto(`${base}/arena/?locker`);
    await page.locator('#locker').waitFor({ timeout: SLOW, state: 'attached' });
    await near(page).locator('li button').nth(2).click();
    await near(page).locator('[data-page=points]').click();
    await page.locator('fieldset label').first().waitFor();
    await page.waitForTimeout(300);
    const check = () => page.evaluate(() => {
      const panel = document.querySelector('.game-me');
      const out = [];
      const box = panel.getBoundingClientRect();
      if (box.left < 0 || box.right > innerWidth + 1 || box.top < 0 || box.bottom > innerHeight + 1) out.push(`panel ${[box.left, box.top, box.right, box.bottom].map(Math.round)}`);
      for (const el of panel.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width > 1 && !el.closest('.sr-only') && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(`${el.tagName} “${el.textContent.slice(0, 30)}” sticks out`);
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline' && !el.closest('.sr-only')) out.push(`${el.tagName}.${el.className} “${el.textContent.slice(0, 30)}” overflows`);
      }
      for (const b of panel.querySelectorAll('button:not(.link), label')) if (b.getBoundingClientRect().height < 43.5) out.push(`${b.textContent.slice(0, 30)} is ${b.getBoundingClientRect().height}px tall`);
      return out;
    });
    assert.deepEqual(await check(), [], `${language}: buying`);
    await page.keyboard.press('Escape');
    await near(page).locator('[data-page=orders]').click();
    await page.waitForTimeout(300);
    assert.deepEqual(await check(), [], `${language}: purchases`);
    await context.close();
  };
  await Promise.all(['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko'].map((l) => narrow(l)));
  await Promise.all(['id', 'ms', 'th', 'vi', 'hi'].map((l) => narrow(l)));
  await Promise.all([narrow('en', 740, 360), narrow('vi', 1024, 640), narrow('hi', 768, 1024)]);
  assert.deepEqual(errors, []);
  console.log('ok: points — not for sale without keys; exact amount, cancel, back, pay, arrive once, refund, owed, slow bank, closed page, other account, 10 languages');
} catch (error) {
  // 停在哪一步，留张图
  const page = browser.contexts().at(-1)?.pages().at(-1);
  console.error(page?.url(), errors);
  if (process.env.SHOT) await page?.screenshot({ path: process.env.SHOT });
  throw error;
} finally {
  await halt();
  stripe.close();
  await browser.close();
}
