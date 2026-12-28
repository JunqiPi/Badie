// 外观包收款。Paddle 是卖方：它收钱、交各国的税、管退款，再把钱打给我们。
// - 登录的用户点“买”：在 Paddle 建一笔交易，带上用户 id，返回付款页的地址，网页跳过去
// - Paddle 的通知（带 Paddle-Signature）：核对签名，付好了就解锁，全额退款、撤单就收回
// 价格在 Paddle 后台定，这里只认 PADDLE_PRICE_ID 这一样东西，网页传什么价都没用。
//
// Secrets（Supabase → Edge Functions → Secrets；没配齐时返回 not_configured，网页不显示购买）：
//   PADDLE_API_KEY         Paddle → Developer tools → Authentication，只给 price 的读、transaction 的读写
//   PADDLE_PRICE_ID        外观包的 pri_…
//   PADDLE_WEBHOOK_SECRET  Paddle → Developer tools → Notifications 那条的 Secret key。事件选 transaction.completed、adjustment.created、adjustment.updated
//   PADDLE_CHECKOUT_URL    托管付款页 https://pay.paddle.io/checkout/hsc_…（要先让 Paddle 开通）；没填就用交易自带的地址
//   PADDLE_ENV             sandbox = 沙盒；不写就是正式

const env = (name: string) => Deno.env.get(name) ?? '';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const api = () => (env('PADDLE_ENV') === 'sandbox' ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com');
const ready = () => Boolean(env('PADDLE_API_KEY') && env('PADDLE_PRICE_ID') && env('PADDLE_WEBHOOK_SECRET'));
const paddle = (path: string, init: RequestInit = {}) =>
  fetch(`${api()}${path}`, { ...init, headers: { Authorization: `Bearer ${env('PADDLE_API_KEY')}`, 'Content-Type': 'application/json' } });

/** 签名：HMAC-SHA256(密钥, "时间:原文")。换密钥期间 h1 会有两个，对上一个就行；太旧的不收，防重放 */
export async function signed(header: string, body: string, secret: string, now = Date.now()) {
  const parts = header.split(';').map((p) => p.split('=') as [string, string]);
  const ts = parts.find(([k]) => k === 'ts')?.[1] ?? '';
  // 文档的示例只留 5 秒；服务器之间的钟会差一点，放宽到 5 分钟。同一条重发也没事：数据库按交易号只认一次
  if (!secret || !/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, hex] of parts) {
    if (k !== 'h1' || !/^[0-9a-f]{64}$/i.test(hex ?? '')) continue;
    const mac = Uint8Array.from(hex.match(/../g)!, (x) => parseInt(x, 16));
    if (await crypto.subtle.verify('HMAC', key, mac, new TextEncoder().encode(`${ts}:${body}`))) return true;
  }
  return false;
}

/** 用服务端密钥调数据库函数。新式密钥是 JSON（取 default），旧式是一串 JWT */
function rpc(name: 'game_pack_paid' | 'game_pack_refunded', args: Record<string, unknown>) {
  const key: string = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY');
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
  return fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
}

async function notified(request: Request) {
  const body = await request.text();
  if (!(await signed(request.headers.get('paddle-signature') ?? '', body, env('PADDLE_WEBHOOK_SECRET')))) return json({ message: 'bad_signature' }, 401);
  const { event_type: type, data } = JSON.parse(body);
  let answer: Response | null = null;
  if (type === 'transaction.completed') {
    const user = data.custom_data?.user_id;
    // 同一个 Paddle 账号以后可能卖别的：不是外观包、没带用户的不管
    if (user && data.items?.some((i: { price?: { id?: string } }) => i.price?.id === env('PADDLE_PRICE_ID'))) {
      const { grand_total: total, currency_code: currency } = data.details?.totals ?? {};
      answer = await rpc('game_pack_paid', { p_order: data.id, p_user: user, p_amount: Number(total ?? 0), p_currency: currency ?? data.currency_code });
    }
  } else if (type === 'adjustment.created' || type === 'adjustment.updated') {
    // 只退一部分的不收回；退款要等 Paddle 批了才算
    if (['refund', 'chargeback'].includes(data.action) && data.status === 'approved' && data.type !== 'partial') answer = await rpc('game_pack_refunded', { p_order: data.transaction_id });
  }
  // 数据库没记上：回 500，Paddle 过会儿再发
  if (answer && !answer.ok) {
    console.error(type, data.id, answer.status);
    return json({ message: 'failed' }, 500);
  }
  return json({ ok: true });
}

export async function handle(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.headers.has('paddle-signature')) return notified(request);
  if (!ready()) return json({ message: 'not_configured' }, 503);
  // 现在卖多少钱：网页在按钮上写
  if (request.method === 'GET') {
    const reply = await paddle(`/prices/${env('PADDLE_PRICE_ID')}`);
    const price = (await reply.json().catch(() => ({}))).data?.unit_price;
    return reply.ok && price ? json({ amount: Number(price.amount), currency: price.currency_code }) : json({ message: 'failed' }, 502);
  }
  if (request.method !== 'POST') return json({ message: 'method_not_allowed' }, 405);

  const caller = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
    headers: { Authorization: request.headers.get('Authorization') ?? '', apikey: request.headers.get('apikey') ?? '' },
  });
  if (!caller.ok) return json({ message: 'not_signed_in' }, 401);
  const { id } = await caller.json();
  const reply = await paddle('/transactions', { method: 'POST', body: JSON.stringify({ items: [{ price_id: env('PADDLE_PRICE_ID'), quantity: 1 }], custom_data: { user_id: id } }) });
  const { data } = await reply.json().catch(() => ({}));
  if (!reply.ok || !data?.id) {
    console.error('transactions', reply.status);
    return json({ message: 'failed' }, 502);
  }
  const page = env('PADDLE_CHECKOUT_URL');
  const url = page ? `${page}${page.includes('?') ? '&' : '?'}transaction_id=${data.id}` : data.checkout?.url;
  return url ? json({ url }) : json({ message: 'failed' }, 502);
}
