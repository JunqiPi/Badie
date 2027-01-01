// 点数收款函数的测试：deno test --allow-env --allow-read supabase/functions/
// 不连网：Stripe、数据库、登录都换成假的，记下调了谁、带了什么
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handle, signed } from './points.ts';
import { MAX, MIN, PACKS, priceOf } from './prices.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const ID = 'cs_live_0000000001';
const env = (all: Record<string, string>) => { for (const k in all) Deno.env.set(k, all[k]); };
const KEYS = { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-jwt', STRIPE_SECRET_KEY: 'rk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec' };

/** 假的 Stripe 和数据库。改 world 就是改“现在的样子” */
let world: { session: Any; charge: Any; refunds: Any[]; disputes: Any[]; answers: Record<string, [number, Any]>; user: string | null; admin: boolean };
let calls: { url: string; body: Any; headers: Headers }[] = [];
const names = () => calls.map((c) => c.url.replace(/\?.*/, '').replace(/^.*\/(rpc|v1)\//, ''));
const rpc = (name: string) => calls.filter((c) => c.url.endsWith(`/rpc/${name}`)).map((c) => c.body);
function fresh(over: Partial<typeof world> = {}) {
  env(KEYS);
  calls = [];
  world = {
    session: { id: ID, status: 'complete', payment_status: 'paid', amount_total: 893, currency: 'usd', payment_intent: { id: 'pi_1', status: 'succeeded' }, metadata: { kind: 'game_points', user_id: 'u1', points: '6550' } },
    charge: { amount: 893, amount_refunded: 0, disputed: false },
    refunds: [], disputes: [], answers: {}, user: 'u1', admin: false, ...over,
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const raw = String(init?.body ?? '');
    calls.push({ url, body: raw.startsWith('{') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw)), headers: new Headers(init?.headers) });
    const forced = Object.entries(world.answers).find(([k]) => url.includes(k))?.[1];
    if (forced?.[0] === 0) throw new TypeError('network');
    const [status, body] = forced ?? (
      url.includes('/auth/v1/user') ? (world.user ? [200, { id: world.user }] : [401, {}])
        : url.includes('/rpc/is_admin') ? [200, world.admin]
          : url.includes('/rpc/game_points_allowed') ? [200, true]
            : url.includes('/rpc/game_points_paid') ? [200, 'new']
              : url.includes('/rpc/game_refund_start') ? [200, 'pi_1']
                : url.includes('/rpc/') ? [200, true]
                  : url.includes('/refunds?') ? [200, { data: world.refunds }]
                  : url.includes('/disputes') ? [200, { data: world.disputes }]
                    : url.includes('/payment_intents/') ? [200, { id: 'pi_1', latest_charge: world.charge }]
                      : url.endsWith('/checkout/sessions') ? [200, { id: ID, url: 'https://checkout.stripe.com/c/pay/x' }]
                        : url.includes('/checkout/sessions/') ? [200, { ...world.session, payment_intent: world.session.payment_intent && { ...world.session.payment_intent, latest_charge: world.charge } }]
                          : url.endsWith('/refunds') ? [200, { status: 'succeeded' }] : [404, {}]) as [number, Any];
    return Response.json(body, { status });
  }) as typeof fetch;
}
const sign = (body: string, ts = Math.floor(Date.now() / 1000), secret = 'whsec') => `t=${ts},v1=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`;
const notify = (type: string, object: Any, signature?: string) => {
  const body = JSON.stringify({ id: 'evt_1', type, data: { object } });
  return handle(new Request('http://fn.test', { method: 'POST', body, headers: { 'stripe-signature': signature ?? sign(body) } }));
};
const post = async (body: unknown) => {
  const reply = await handle(new Request('http://fn.test', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify(body) }));
  return [reply.status, await reply.json()] as [number, Any];
};
const get = () => handle(new Request('http://fn.test'));

Deno.test('价钱：几档照写的来，中间按直线，越多越便宜，不会买多反而便宜', () => {
  for (const [p, c] of PACKS) assert.equal(priceOf(p), c);
  assert.equal(priceOf(MIN), 99);
  for (let p = MIN + 10; p <= MAX; p += 10) {
    assert.ok(priceOf(p) >= priceOf(p - 10), `${p} 不比少买的便宜`);
    assert.ok(priceOf(p) / p <= priceOf(p - 10) / (p - 10) + 0.002, `${p} 的单价不比少买的贵`);
  }
});

Deno.test('签名：对的收，改过的、旧的、别的密钥的不收；换密钥期间有两个也认', async () => {
  assert.equal(await signed(sign('{}'), '{}', 'whsec'), true);
  assert.equal(await signed(sign('{}'), '{ }', 'whsec'), false);
  assert.equal(await signed(sign('{}', 1000), '{}', 'whsec'), false);
  assert.equal(await signed(sign('{}', undefined, 'other'), '{}', 'whsec'), false);
  assert.equal(await signed(sign('{}').replace(',v1', `,v1=${'0'.repeat(64)},v1`), '{}', 'whsec'), true);
  assert.equal(await signed('', '{}', 'whsec'), false);
  assert.equal(await signed(sign('{}', undefined, ''), '{}', ''), false);
});

Deno.test('没配齐密钥：不卖，什么也不调', async () => {
  for (const missing of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']) {
    fresh();
    Deno.env.delete(missing);
    assert.deepEqual((await (await get()).json()).packs, []);
    assert.equal((await post({ buy: 3000, amount: 199 }))[0], 503);
    assert.equal(calls.length, 0);
  }
});

Deno.test('密钥是测试的：只有管理员看得到，别人拿测试卡买不了', async () => {
  fresh();
  env({ STRIPE_SECRET_KEY: 'rk_test_x' });
  assert.deepEqual((await (await get()).json()).packs, []);
  assert.equal((await post({ buy: 3000, amount: 199 }))[0], 503);
  world.admin = true;
  assert.deepEqual(await (await get()).json(), { currency: 'usd', packs: PACKS, min: MIN, max: MAX });
  assert.equal((await post({ buy: 3000, amount: 199 }))[0], 200);
});

Deno.test('开付款页：价钱、买的人、点数都由服务器填，含税', async () => {
  fresh();
  const [status, body] = await post({ buy: 6550, amount: priceOf(6550), locale: 'zh-Hant', user_id: 'u2', metadata: { user_id: 'u2' } });
  assert.deepEqual([status, body], [200, { url: 'https://checkout.stripe.com/c/pay/x' }]);
  const { body: sent, headers } = calls.at(-1)!;
  assert.deepEqual(
    [sent['line_items[0][price_data][unit_amount]'], sent['line_items[0][price_data][tax_behavior]'], sent['metadata[user_id]'], sent['metadata[points]'], sent.locale, sent['managed_payments[enabled]']],
    [String(priceOf(6550)), 'inclusive', 'u1', '6550', 'zh-TW', 'true'],
  );
  assert.equal(headers.get('Authorization'), 'Bearer rk_live_x');
  assert.match(sent.success_url, /^https:\/\/badie\.rsvp\/arena\/\?locker&paid=\{CHECKOUT_SESSION_ID\}$/);
  assert.ok(!JSON.stringify(sent).includes('@'), '不把邮箱交给 Stripe');
});

Deno.test('开不了付款页：没登录、点数不对、价钱变了、今天买太多次、Stripe 不通', async () => {
  fresh({ user: null });
  assert.deepEqual(await post({ buy: 3000, amount: 199 }), [401, { message: 'not_signed_in' }]);
  fresh();
  for (const buy of [MIN - 1, MAX + 1, 1000.5, '1000', null, -1000]) assert.equal((await post({ buy, amount: 199 }))[1].message, 'invalid_points', String(buy));
  assert.deepEqual(await post({ buy: 3000, amount: 1 }), [409, { message: 'price_changed' }]);
  assert.ok(!names().includes('checkout/sessions'));
  fresh({ answers: { game_points_allowed: [200, false] } });
  assert.deepEqual(await post({ buy: 3000, amount: 199 }), [429, { message: 'too_many_purchases' }]);
  fresh({ answers: { '/checkout/sessions': [500, {}] } });
  assert.deepEqual(await post({ buy: 3000, amount: 199 }), [502, { message: 'checkout_failed' }]);
  fresh({ answers: { '/checkout/sessions': [0, {}] } });
  assert.deepEqual(await post({ buy: 3000, amount: 199 }), [502, { message: 'failed' }]);
  fresh();
  for (const junk of [{}, null, [], { check: 'x' }, { check: '../refunds' }, { refund: 1 }]) assert.equal((await post(junk))[0], 404, JSON.stringify(junk));
});

Deno.test('付好了的通知：只认去 Stripe 问到的，不认通知里写的', async () => {
  fresh();
  assert.equal((await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points', user_id: 'u9', points: '999999' } })).status, 200);
  assert.deepEqual(rpc('game_points_paid'), [{ p_order: ID, p_user: 'u1', p_points: 6550, p_amount: 893, p_currency: 'usd', p_payment: 'pi_1' }]);
  assert.equal(rpc('game_points_settle').length, 0);
  // 退款的通知先来过了（那时候还没有订单）：记完马上收回
  fresh({ charge: { amount: 893, amount_refunded: 893, disputed: false } });
  await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points' } });
  assert.deepEqual(names().filter((n) => n.startsWith('game_')), ['game_points_paid', 'game_points_settle']);
  // 后台把通知选成了 Thin 格式
  const thin = JSON.stringify({ type: 'v1.checkout.session.completed', related_object: { id: ID } });
  assert.equal((await handle(new Request('http://fn.test', { method: 'POST', body: thin, headers: { 'stripe-signature': sign(thin) } }))).status, 400);
});

Deno.test('通知：签名不对、不是点数、还没付、别的事件，都不记；数据库或 Stripe 出错让它重发', async () => {
  fresh();
  assert.equal((await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points' } }, 't=1,v1=00')).status, 401);
  assert.equal((await notify('checkout.session.completed', { id: ID, metadata: {} })).status, 200);
  assert.equal((await notify('customer.created', { id: 'cus_1' })).status, 200);
  assert.equal(calls.length, 0);
  world.session.payment_status = 'unpaid';
  assert.equal((await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points' } })).status, 200);
  assert.equal(rpc('game_points_paid').length, 0);
  for (const broken of ['game_points_paid', '/checkout/sessions/']) {
    fresh({ answers: { [broken]: [500, {}] } });
    assert.equal((await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points' } })).status, 500, broken);
  }
  // 转账那类晚到的钱
  fresh();
  await notify('checkout.session.async_payment_succeeded', { id: ID, metadata: { kind: 'game_points' } });
  assert.equal(rpc('game_points_paid').length, 1);
});

Deno.test('退款、撤单的通知：照现在的样子算，不看通知本身', async () => {
  for (const type of ['charge.refunded', 'refund.created', 'refund.updated', 'refund.failed', 'charge.refund.updated']) {
    fresh({ charge: { amount: 893, amount_refunded: 893, disputed: false } });
    assert.equal((await notify(type, { payment_intent: 'pi_1' })).status, 200);
    assert.deepEqual(rpc('game_points_settle'), [{ p_payment: 'pi_1', p_share: 1, p_disputed: false }], type);
  }
  for (const [status, taken] of [['needs_response', true], ['under_review', true], ['lost', true], ['won', false], ['warning_needs_response', false]] as const) {
    fresh({ charge: { amount: 893, amount_refunded: 0, disputed: true }, disputes: [{ status }] });
    await notify('charge.dispute.updated', { payment_intent: 'pi_1' });
    assert.deepEqual(rpc('game_points_settle')[0].p_disputed, taken, status);
  }
  // 退款退到一半失败：那一笔不算，点数还回去；有的退了有的没退成，只算退成的
  for (const [amount_refunded, list, share] of [[893, [['failed', 893]], 0], [0, [['failed', 893]], 0], [893, [['failed', 893], ['succeeded', 893]], 1], [893, [['succeeded', 400], ['canceled', 493]], 400 / 893], [400, [['pending', 400]], 400 / 893]] as const) {
    fresh({ charge: { amount: 893, amount_refunded, disputed: false }, refunds: list.map(([status, amount]) => ({ status, amount })) });
    await notify('refund.failed', { payment_intent: 'pi_1' });
    assert.equal(rpc('game_points_settle')[0].p_share, share, JSON.stringify(list));
  }
  fresh();
  assert.equal((await notify('charge.refunded', { payment_intent: null })).status, 200);
  assert.equal(calls.length, 0);
});

Deno.test('付完回到网页：主动问，马上到账；别人的付款页看不了', async () => {
  fresh();
  assert.deepEqual(await post({ check: ID }), [200, { state: 'paid', points: 6550 }]);
  assert.equal(rpc('game_points_paid').length, 1);
  for (const [status, payment_status, intent, state] of [['open', 'unpaid', null, 'open'], ['expired', 'unpaid', null, 'failed'], ['complete', 'unpaid', { id: 'pi_1', status: 'processing' }, 'processing'], ['complete', 'unpaid', { id: 'pi_1', status: 'requires_payment_method' }, 'failed']]) {
    fresh();
    Object.assign(world.session, { status, payment_status, payment_intent: intent });
    assert.deepEqual((await post({ check: ID }))[1].state, state);
    assert.equal(rpc('game_points_paid').length, 0);
  }
  // 付过又全退了的：不能再领一次点数
  fresh({ charge: { amount: 893, amount_refunded: 893, disputed: false } });
  assert.deepEqual(await post({ check: ID }), [200, { state: 'refunded', points: 6550 }]);
  assert.equal(rpc('game_points_settle')[0].p_share, 1);
  // 钱收到了、数据库出错：照实说付款收到了
  fresh({ answers: { game_points_paid: [500, {}] } });
  assert.deepEqual(await post({ check: ID }), [200, { state: 'late', points: 6550 }]);
  fresh({ user: 'u2' });
  assert.deepEqual(await post({ check: ID }), [403, { message: 'other_account' }]);
  fresh();
  world.session.metadata = {};
  assert.equal((await post({ check: ID }))[0], 404);
  // 没有这个编号：说没有，网页就不再问了；Stripe 不通：说不清，网页过会儿再问
  fresh({ answers: { '/checkout/sessions/': [404, {}] } });
  assert.deepEqual(await post({ check: ID }), [404, { message: 'order_not_found' }]);
  fresh({ answers: { '/checkout/sessions/': [500, {}] } });
  assert.deepEqual(await post({ check: ID }), [502, { message: 'failed' }]);
});

Deno.test('自己退款：先收回点数再退钱；Stripe 不肯就还回去；断网就先放着', async () => {
  fresh();
  const order = () => names().filter((n) => /refund|settle/.test(n));
  assert.deepEqual(await post({ refund: ID }), [200, { ok: true }]);
  assert.deepEqual(order(), ['game_refund_start', 'refunds', 'game_points_settle']);
  // 说收到了、其实没退成
  fresh({ answers: { '/refunds': [200, { status: 'failed' }] } });
  assert.deepEqual(await post({ refund: ID }), [400, { message: 'refund_failed' }]);
  assert.deepEqual(order(), ['game_refund_start', 'refunds', 'game_refund_undo']);

  fresh({ answers: { game_refund_start: [400, { message: 'not_refundable' }] } });
  assert.deepEqual(await post({ refund: ID }), [400, { message: 'not_refundable' }]);
  assert.ok(!names().includes('refunds'), '数据库不让退，就不碰钱');

  fresh({ answers: { '/refunds': [400, { error: { code: 'charge_disputed' } }] } });
  assert.deepEqual(await post({ refund: ID }), [400, { message: 'refund_failed' }]);
  assert.deepEqual(order(), ['game_refund_start', 'refunds', 'game_refund_undo']);

  fresh({ answers: { '/refunds': [400, { error: { code: 'charge_already_refunded' } }] } });
  assert.deepEqual(await post({ refund: ID }), [200, { ok: true }]);
  assert.deepEqual(order(), ['game_refund_start', 'refunds', 'game_points_settle']);

  for (const status of [0, 500, 409, 429]) {
    fresh({ answers: { '/refunds': [status, {}] } });
    assert.deepEqual(await post({ refund: ID }), [502, { message: 'refund_unsure' }], String(status));
    assert.deepEqual(order(), ['game_refund_start', 'refunds'], '不知道退没退，点数先不还');
  }
});

Deno.test('停卖：不给价钱、不开付款页；已经付的照样到账，退款照常', async () => {
  fresh();
  Deno.env.set('STRIPE_PAUSED', 'on');
  try {
    assert.deepEqual((await (await get()).json()).packs, []);
    assert.equal((await post({ buy: 3000, amount: 199 }))[0], 503);
    assert.equal((await post({ check: ID }))[1].state, 'paid');
    assert.equal((await post({ refund: ID }))[0], 200);
    assert.equal((await notify('checkout.session.completed', { id: ID, metadata: { kind: 'game_points' } })).status, 200);
    assert.equal(rpc('game_points_paid').length, 2);
  } finally {
    Deno.env.delete('STRIPE_PAUSED');
  }
});
