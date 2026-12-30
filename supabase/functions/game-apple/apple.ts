// iPhone 游戏里用苹果内购买的点数。钱是苹果收的，这里只核对苹果签过名的交易、记账、退款时收回。说明见 docs/iap.md。
// - GET：现在卖哪几样、各多少点。停卖时是空的，App 里就没有买的入口。价钱 App 自己问苹果
// - POST { transaction }：手机刚买好（或者上次没报成）的一笔。记上账，手机才跟苹果说“给了”，所以断网、关掉 App 都不会丢
// - POST { signedPayload }：苹果的通知（App Store Server Notifications V2）：退款、退款又撤回、手机一直没来报的
// 点数加给谁只看交易里的 appAccountToken（买的时候写进去的用户编号），不看是谁送来的：换了账号也不会加错人。
//
// 沙盒（TestFlight、苹果审核员）买的不花钱，但点数照样到：审核员买了看不到点数会被拒。
// 订单编号是 aps_ 开头，和真的（ap_）分开；每个账号 30 天最多 100,000 点
//
// Secrets（都可以不填）：
//   APPLE_GAME_BUNDLE  包名，不填就是下面的 BUNDLE
//   APPLE_PAUSED       填 on = 停卖。买过的照样到账
//   APPLE_SANDBOX      填 off = 沙盒的不给点数。审核期间不要关

import { opened } from './jws.ts';
import { BUNDLE, PRODUCTS } from './products.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
const no = (message: string, status: number) => json({ message }, status);
// deno-lint-ignore no-explicit-any
type Any = any;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** 用服务端密钥调数据库函数。新式密钥是 JSON（取 default），旧式是一串 JWT */
async function rpc(name: string, args: Record<string, unknown>): Promise<Any> {
  const key: string = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY');
  const reply = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', ...(!key.startsWith('sb_secret_') && { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify(args),
  });
  const data = await reply.json().catch(() => null);
  if (!reply.ok) throw new Error(data?.message ?? `${name} ${reply.status}`);
  return data;
}
/** 用送来的人自己的登录去问。没登录是空的 */
async function asCaller(request: Request, path: string, init: RequestInit = {}) {
  const token = request.headers.get('Authorization') ?? '';
  if (!token) return null;
  const reply = await fetch(`${env('SUPABASE_URL')}/${path}`, { ...init, headers: { Authorization: token, apikey: request.headers.get('apikey') ?? '', 'Content-Type': 'application/json' } });
  return reply.ok ? await reply.json() : null;
}

/** 苹果给的价钱是千分之一：$1.99 是 1990。换成订单表里的最小单位：美元是分，日元就是元 */
export function smallest(price: unknown, currency: string) {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return Math.max(0, Math.min(2_000_000_000, Math.round((Number(price) || 0) / 1000 * 10 ** digits)));
}
/** 退了几成。按比例退的，百分数也是千分之一：一半是 50000 */
export function share(t: Any) {
  if (!t.revocationDate) return 0;
  const part = Number(t.revocationPercentage) / 100_000;
  return t.revocationType === 'REFUND_PRORATED' && part > 0 && part < 1 ? part : 1;
}

const BAD = Symbol('不是我们的交易');
interface Told { state: 'paid' | 'full' | 'refunded'; points: number; owner: string }
/** 记一笔。refund：照现在的样子收回或还回点数 */
async function record(t: Any, caller: string, refund: boolean): Promise<Told | typeof BAD> {
  const pack = PRODUCTS.find((p) => p.id === t?.productId);
  const sandbox = t?.environment === 'Sandbox';
  if (!pack || t.bundleId !== (env('APPLE_GAME_BUNDLE') || BUNDLE) || !(sandbox || t.environment === 'Production') || !/^\d{4,40}$/.test(String(t.transactionId))) return BAD;
  if (sandbox && env('APPLE_SANDBOX') === 'off') return BAD;
  const token = String(t.appAccountToken ?? '').toLowerCase();
  const owner = UUID.test(token) ? token : caller;
  // 没写给谁、又没登录：先不收，手机登录以后会再送
  if (!owner) return BAD;
  const count = Math.max(1, Math.min(10, Math.floor(Number(t.quantity) || 1)));
  const currency = /^[A-Z]{3}$/.test(t.currency) ? t.currency : 'USD';
  const points = pack.points * count;
  const result = await rpc('game_apple_paid', { p_transaction: String(t.transactionId), p_user: owner, p_points: points, p_amount: smallest(t.price, currency), p_currency: currency, p_sandbox: sandbox });
  if (result === 'no_user') console.error('paid but the account is gone', t.transactionId);
  if (result === 'full') return { state: 'full', points: 0, owner };
  if (refund || t.revocationDate) await rpc('game_apple_settle', { p_transaction: String(t.transactionId), p_sandbox: sandbox, p_share: share(t), p_at: new Date(Number(t.signedDate)).toISOString() });
  return { state: share(t) === 1 ? 'refunded' : 'paid', points, owner };
}

async function bought(request: Request, jws: unknown) {
  const t = await opened(jws);
  if (!t) return no('bad_signature', 400);
  const user = (await asCaller(request, 'auth/v1/user'))?.id ?? '';
  const told = await record(t, user, false);
  if (told === BAD) return no(user ? 'unknown_product' : 'not_signed_in', user ? 400 : 401);
  // 顺便带上最新的存档，手机少问一次
  const save = user === told.owner ? await asCaller(request, 'rest/v1/rpc/game_open', { method: 'POST', body: '{}' }).catch(() => null) : null;
  return json({ state: told.state, points: told.points, mine: user === told.owner, save });
}

async function notified(jws: unknown) {
  const note = await opened(jws);
  if (!note) return no('bad_signature', 401);
  const { notificationType: type, data } = note;
  try {
    // 买好了（手机可能一直没来报）、退款、退款撤回。别的（测试、问用掉多少、不同意退）不用做事
    if (['ONE_TIME_CHARGE', 'REFUND', 'REFUND_REVERSED', 'REVOKE'].includes(type)) {
      const t = await opened(data?.signedTransactionInfo);
      if (!t) return no('bad_signature', 401);
      await record(t, '', type !== 'ONE_TIME_CHARGE');
    }
  } catch (error) {
    // 没记上：回 500，苹果过会儿再发，前后五次、大约三天
    console.error(type, (error as Error).message);
    return no('failed', 500);
  }
  return json({ ok: true });
}

export async function handle(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  try {
    if (request.method === 'GET') {
      if (env('APPLE_PAUSED')) return json({ products: [], limit: false });
      const user = (await asCaller(request, 'auth/v1/user'))?.id;
      return json({ products: PRODUCTS, limit: Boolean(user) && !(await rpc('game_points_allowed', { p_user: user })) });
    }
    if (request.method !== 'POST') return no('method_not_allowed', 405);
    const want = (await request.json().catch(() => null)) ?? {};
    if (want.signedPayload) return await notified(want.signedPayload);
    if (want.transaction) return await bought(request, want.transaction);
    return no('invalid_request', 400);
  } catch (error) {
    console.error((error as Error).message);
    return no('failed', 502);
  }
}
