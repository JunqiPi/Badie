// 小游戏的点数收款，用 Stripe 的付款页（Managed Payments：它是卖方，替交各国的税、管退款和撤单）。网页调：
// - GET：现在卖多少钱。没配好密钥时价目是空的，网页不显示任何买点数的入口
// - POST { buy, amount, locale }：开一个付款页，返回地址，网页跳过去。价钱这里自己算，和网页显示的不一样就不开
// - POST { check }：付完款回到网页时主动问一下。不等通知，几乎马上到账
// - POST { refund }：自己退款（14 天内没花掉的）
// Stripe 的通知（带 Stripe-Signature）：核对签名后只拿里面的编号，再去 Stripe 问现在的样子。
// 所以通知重发、乱序、和网页同时来都没关系。人关了网页，点数靠通知到账。
//
// Secrets（Supabase → Edge Functions → Secrets）：
//   STRIPE_SECRET_KEY      rk_live_… 受限密钥。填测试的（…_test_…）时只有管理员看得到、买得了
//   STRIPE_WEBHOOK_SECRET  whsec_…
//   STRIPE_TAX_CODE        不填就是下面的 TAX_CODE
//   STRIPE_MANAGED         填 off = 不用 Managed Payments（那样税要自己报）
//   STRIPE_PAUSED          填 on = 停卖。已经付的照样到账，退款照常。停卖用这个，不要删密钥

import { CURRENCY, MAX, MIN, PACKS, priceOf } from './prices.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
/** 电子游戏，在线玩，非订阅，期限有限的使用权 */
const TAX_CODE = 'txcd_10201003';
const site = () => env('SITE_URL') || 'https://badie.rsvp';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const no = (message: string, status: number) => json({ message }, status);
const ready = () => Boolean(env('STRIPE_SECRET_KEY') && env('STRIPE_WEBHOOK_SECRET'));
/** 付款页的语言；Stripe 没有印地语 */
const LOCALES: Record<string, string> = { en: 'en', 'zh-Hans': 'zh', 'zh-Hant': 'zh-TW', ja: 'ja', ko: 'ko', id: 'id', ms: 'ms', th: 'th', vi: 'vi' };

// deno-lint-ignore no-explicit-any
type Any = any;

async function stripe(path: string, body?: Record<string, string>): Promise<{ status: number; data: Any }> {
  const reply = await fetch(`${env('STRIPE_API') || 'https://api.stripe.com'}/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}`,
      'Stripe-Version': '2026-04-22.dahlia',
      ...(body && { 'Content-Type': 'application/x-www-form-urlencoded' }),
    },
    ...(body && { body: new URLSearchParams(body).toString() }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) console.error('stripe', path.split('?')[0].replace(/(cs|pi)_[^/]+/, '$1_…'), reply.status, data.error?.code ?? data.error?.type ?? '');
  return { status: reply.status, data };
}
async function ask(path: string) {
  const { status, data } = await stripe(path);
  if (status !== 200) throw Object.assign(new Error(`stripe ${status}`), { status });
  return data;
}

/** 用服务端密钥调数据库函数。新式密钥是 JSON（取 default），旧式是一串 JWT */
async function rpc(name: string, args: Record<string, unknown>): Promise<Any> {
  const key: string = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY');
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
  const reply = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const data = await reply.json().catch(() => null);
  if (!reply.ok) throw Object.assign(new Error(data?.message ?? `${name} ${reply.status}`), { known: reply.status === 400 });
  return data;
}

/** 谁在调：把网页带来的登录交给 Supabase 核对 */
async function caller(request: Request, path = 'auth/v1/user', init: RequestInit = {}) {
  const reply = await fetch(`${env('SUPABASE_URL')}/${path}`, {
    ...init,
    headers: { Authorization: request.headers.get('Authorization') ?? '', apikey: request.headers.get('apikey') ?? '', 'Content-Type': 'application/json' },
  });
  return reply.ok ? await reply.json() : null;
}
/** 密钥是测试的：测试卡谁都有，只给管理员试，不然人人都能白拿点数 */
const open = async (request: Request) =>
  ready() && (!env('STRIPE_SECRET_KEY').includes('_test_') || (await caller(request, 'rest/v1/rpc/is_admin', { method: 'POST', body: '{}' })) === true);

/** 签名：HMAC-SHA256(密钥, "时间.原文")。换密钥期间 v1 会有两个，对上一个就行；超过 5 分钟的不收 */
export async function signed(header: string, body: string, secret: string, now = Date.now()) {
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const ts = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!secret || !/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, hex] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/i.test(hex ?? '')) continue;
    const mac = Uint8Array.from(hex.match(/../g)!, (x) => parseInt(x, 16));
    if (await crypto.subtle.verify('HMAC', key, mac, new TextEncoder().encode(`${ts}.${body}`))) return true;
  }
  return false;
}

const lost = (refund: Any) => ['failed', 'canceled'].includes(refund?.status);
/** 这笔付款现在退了多少、是不是被撤单了 → 数据库照着收回或还回点数 */
async function settle(payment: string) {
  const { latest_charge: charge } = await ask(`payment_intents/${payment}?expand[]=latest_charge`);
  if (!charge?.amount) return;
  // 银行来问一声（warning_…）和已经赢了的不算，钱还在
  const disputed = charge.disputed
    && (await ask(`disputes?payment_intent=${payment}&limit=10`)).data.some((d: Any) => ['needs_response', 'under_review', 'lost', 'appeal_needs_response', 'appeal_under_review'].includes(d.status));
  // 退款可能退到一半失败（银行退回来）：那一笔不算退了
  let back = charge.amount_refunded;
  if (back) {
    const sum = (list: Any[]) => list.reduce((all, r) => all + r.amount, 0);
    const refunds: Any[] = (await ask(`refunds?payment_intent=${payment}&limit=100`)).data;
    const bounced = sum(refunds.filter(lost));
    if (bounced && back === sum(refunds)) back -= bounced;
  }
  await rpc('game_points_settle', { p_payment: payment, p_share: back / charge.amount, p_disputed: Boolean(disputed) });
}

/** 付款页：付好了就记账。返回 paid / processing（银行转账那类要等）/ open（还没付）/ failed / refunded（付过，又全退了） */
async function fulfil(session: Any): Promise<string> {
  const payment = session.payment_intent?.id ?? session.payment_intent ?? null;
  if (session.payment_status !== 'paid') {
    if (session.status === 'open') return 'open';
    const stuck = ['requires_payment_method', 'canceled'].includes(session.payment_intent?.status);
    return session.status === 'complete' && !stuck ? 'processing' : 'failed';
  }
  const result = await rpc('game_points_paid', {
    p_order: session.id, p_user: session.metadata.user_id, p_points: Number(session.metadata.points), p_amount: session.amount_total, p_currency: session.currency, p_payment: payment,
  });
  if (result === 'no_user') console.error('paid but the account is gone', session.id);
  // 退款、撤单的通知可能比到账的先来（那时候还没有这笔订单）：记完账马上照现在的样子收回
  const charge = session.payment_intent?.latest_charge;
  if (charge?.amount_refunded || charge?.disputed) await settle(payment);
  return charge?.amount && charge.amount_refunded >= charge.amount ? 'refunded' : 'paid';
}
const ours = (session: Any) => session.metadata?.kind === 'game_points';
const session = (id: string) => ask(`checkout/sessions/${id}?expand[]=payment_intent.latest_charge`);

async function notified(request: Request) {
  const body = await request.text();
  if (!(await signed(request.headers.get('stripe-signature') ?? '', body, env('STRIPE_WEBHOOK_SECRET')))) return no('bad_signature', 401);
  const { type, data } = JSON.parse(body);
  // 后台建通知时选了 Thin 格式：里面没有付款编号。回错，Stripe 后台看得见
  if (!data?.object) return no('use_the_snapshot_payload', 400);
  const { object } = data;
  try {
    // 同一个 Stripe 账号以后可能卖别的：不是点数的不管
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(type) && ours(object)) {
      await fulfil(await session(object.id));
    } else if (/^(charge\.refund|charge\.dispute\.|refund\.)/.test(type) && object.payment_intent) {
      await settle(object.payment_intent);
    }
  } catch (error) {
    // 没记上：回 500，Stripe 过会儿再发，最多发三天
    console.error(type, (error as Error).message);
    return no('failed', 500);
  }
  return json({ ok: true });
}

async function buy(user: string, points: unknown, amount: unknown, locale: unknown) {
  if (!Number.isInteger(points) || (points as number) < MIN || (points as number) > MAX) return no('invalid_points', 400);
  const n = points as number;
  if (amount !== priceOf(n)) return no('price_changed', 409);
  if (!(await rpc('game_points_allowed', { p_user: user }))) return no('too_many_purchases', 429);
  const { status, data } = await stripe('checkout/sessions', {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': CURRENCY,
    'line_items[0][price_data][unit_amount]': String(priceOf(n)),
    // 含税：网页上写多少，付款页就收多少
    'line_items[0][price_data][tax_behavior]': 'inclusive',
    'line_items[0][price_data][product_data][name]': `Badie: ${n.toLocaleString('en-US')} points`,
    'line_items[0][price_data][product_data][description]': 'Points for the badminton game on badie.rsvp',
    'line_items[0][price_data][product_data][tax_code]': env('STRIPE_TAX_CODE') || TAX_CODE,
    ...(env('STRIPE_MANAGED') !== 'off' && { 'managed_payments[enabled]': 'true' }),
    'metadata[kind]': 'game_points',
    'metadata[user_id]': user,
    'metadata[points]': String(n),
    client_reference_id: user,
    success_url: `${site()}/arena/?locker&paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${site()}/arena/?locker&unpaid`,
    // 两小时没付就作废，免得以后翻到旧页面又付一次
    expires_at: String(Math.floor(Date.now() / 1000) + 7200),
    locale: LOCALES[String(locale)] ?? 'auto',
  });
  return status === 200 && data.url ? json({ url: data.url }) : no('checkout_failed', 502);
}

async function check(user: string, id: string) {
  const now = await session(id).catch((error) => {
    // Stripe 说没有这个编号：不是断网，别让网页一直问
    if (error.status === 404) return null;
    throw error;
  });
  if (!now || !ours(now)) return no('order_not_found', 404);
  // 付款的是另一个账号：点数在那边，不告诉他别的
  if (now.metadata.user_id !== user) return no('other_account', 403);
  const points = Number(now.metadata.points);
  try {
    return json({ state: await fulfil(now), points });
  } catch (error) {
    if (now.payment_status !== 'paid') throw error;
    // 钱收到了，点数没记上：照实说，网页过会儿再问，通知也会再来
    console.error((error as Error).message);
    return json({ state: 'late', points });
  }
}

async function refund(user: string, id: string) {
  const payment = await rpc('game_refund_start', { p_order: id, p_user: user });
  // 从这里往后点数已经收回了：Stripe 说不行就还回去；说不清（断网、5xx）就先放着，再点一次会接着退，不会多退
  // 全额退款 Stripe 只肯退一次，所以不用 Idempotency-Key：带了它，上次的 5xx 会被原样重放一整天
  const { status, data } = await stripe('refunds', { payment_intent: payment, reason: 'requested_by_customer' }).catch(() => ({ status: 0, data: null as Any }));
  const sure = (status >= 400 && status < 500 && status !== 409 && status !== 429) || (status === 200 && lost(data));
  if (sure && data?.error?.code !== 'charge_already_refunded') {
    await rpc('game_refund_undo', { p_order: id });
    return no('refund_failed', 400);
  }
  if (status !== 200 && !sure) return no('refund_unsure', 502);
  await settle(payment);
  return json({ ok: true });
}

export async function handle(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.headers.has('stripe-signature')) return notified(request);
  try {
    if (!['GET', 'POST'].includes(request.method)) return no('method_not_allowed', 405);
    // 没开卖不是出错：每次进更衣室都会问价，回 503 会把日志填满
    const want = request.method === 'POST' ? ((await request.json().catch(() => null)) ?? {}) : {};
    const buying = request.method === 'GET' || want.buy !== undefined;
    if ((buying && env('STRIPE_PAUSED')) || !(await open(request))) return request.method === 'GET' ? json({ message: 'not_configured', packs: [] }) : no('not_configured', 503);
    if (request.method === 'GET') return json({ currency: CURRENCY, packs: PACKS, min: MIN, max: MAX });
    const user = (await caller(request))?.id;
    if (!user) return no('not_signed_in', 401);
    const order = [want.check, want.refund].find((x) => typeof x === 'string' && /^cs_[a-zA-Z0-9_]{10,120}$/.test(x));
    if (want.buy !== undefined) return await buy(user, want.buy, want.amount, want.locale);
    if (!order) return no('order_not_found', 404);
    return await (want.check ? check(user, order) : refund(user, order));
  } catch (error) {
    const { message, known } = error as Error & { known?: boolean };
    // 数据库说得清的原因（不能退、退过了）原样告诉网页
    if (known) return no(message, 400);
    console.error(message);
    return no('failed', 502);
  }
}
