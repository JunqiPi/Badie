// 外观包收款函数的测试：deno test --allow-env --allow-read supabase/functions/
// 不连网：fetch 换成假的，记下调了谁、带了什么
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handle, signed } from './pack.ts';

const calls: { url: string; body: string }[] = [];
function network(answer: (url: string) => [number, object]) {
  calls.length = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? '') });
    const [status, body] = answer(String(input));
    return Response.json(body, { status });
  }) as typeof fetch;
}
const set = (all: Record<string, string>) => { for (const k in all) Deno.env.set(k, all[k]); };
set({ SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-jwt', PADDLE_PRICE_ID: 'pri_1', PADDLE_WEBHOOK_SECRET: 'whsec' });

const sign = (body: string, ts = Math.floor(Date.now() / 1000), secret = 'whsec') => `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')}`;
const notify = (event: object, signature?: string) => {
  const body = JSON.stringify(event);
  return handle(new Request('http://fn.test', { method: 'POST', body, headers: { 'paddle-signature': signature ?? sign(body) } }));
};
const paid = (over: object = {}) => ({ event_type: 'transaction.completed', data: { id: 'txn_01', custom_data: { user_id: 'u1' }, items: [{ price: { id: 'pri_1' } }], details: { totals: { grand_total: '499', currency_code: 'USD' } }, ...over } });

Deno.test('签名：对的收，改过的、旧的、别的密钥的不收', async () => {
  assert.equal(await signed(sign('{}'), '{}', 'whsec'), true);
  assert.equal(await signed(sign('{}'), '{ }', 'whsec'), false);
  assert.equal(await signed(sign('{}', 1000), '{}', 'whsec'), false);
  assert.equal(await signed(sign('{}', undefined, 'other'), '{}', 'whsec'), false);
  assert.equal(await signed(sign('{}').replace(';', `;h1=${'0'.repeat(64)};`), '{}', 'whsec'), true);
});

Deno.test('付好了：按交易号记一笔，解锁', async () => {
  network(() => [200, {}]);
  assert.equal((await notify(paid())).status, 200);
  assert.deepEqual([calls.length, calls[0].url, JSON.parse(calls[0].body)], [1, 'http://db.test/rest/v1/rpc/game_pack_paid', { p_order: 'txn_01', p_user: 'u1', p_amount: 499, p_currency: 'USD' }]);
});

Deno.test('签名不对、不是外观包：不碰数据库；数据库出错让 Paddle 重发', async () => {
  network(() => [200, {}]);
  assert.equal((await notify(paid(), 'ts=1;h1=00')).status, 401);
  assert.equal((await notify(paid({ items: [{ price: { id: 'pri_other' } }] }))).status, 200);
  assert.equal(calls.length, 0);
  network(() => [500, {}]);
  assert.equal((await notify(paid())).status, 500);
});

Deno.test('退款：批了、全额才收回', async () => {
  network(() => [200, {}]);
  const refund = (over: object) => notify({ event_type: 'adjustment.updated', data: { action: 'refund', status: 'approved', type: 'full', transaction_id: 'txn_01', ...over } });
  await refund({ status: 'pending_approval' });
  await refund({ type: 'partial' });
  await refund({ action: 'credit' });
  assert.equal(calls.length, 0);
  await refund({});
  assert.deepEqual([calls[0].url, calls[0].body], ['http://db.test/rest/v1/rpc/game_pack_refunded', '{"p_order":"txn_01"}']);
});

Deno.test('没配收款：告诉网页不卖；配好了：登录的人拿到付款页，用户 id 由服务器填', async () => {
  const buy = () => handle(new Request('http://fn.test', { method: 'POST', headers: { Authorization: 'Bearer x' } }));
  network(() => [200, {}]);
  assert.equal((await buy()).status, 503);
  set({ PADDLE_API_KEY: 'key', PADDLE_CHECKOUT_URL: 'https://pay.paddle.io/checkout/hsc_1' });
  network((url) => (url.includes('/auth/v1/user') ? [401, {}] : [200, {}]));
  assert.equal((await buy()).status, 401);
  network((url) => (url.includes('/auth/v1/user') ? [200, { id: 'u1' }] : [201, { data: { id: 'txn_02', checkout: { url: 'https://badie.rsvp/?_ptxn=txn_02' } } }]));
  assert.deepEqual(await (await buy()).json(), { url: 'https://pay.paddle.io/checkout/hsc_1?transaction_id=txn_02' });
  assert.deepEqual(JSON.parse(calls[1].body), { items: [{ price_id: 'pri_1', quantity: 1 }], custom_data: { user_id: 'u1' } });
});
