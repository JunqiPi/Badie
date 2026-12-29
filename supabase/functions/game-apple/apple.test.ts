// 苹果内购的测试：deno test --allow-env --allow-read supabase/functions/
// 不连网：证书链自己造一条假的（根证书的指纹也换成它的），数据库、登录都是假的，记下调了谁、带了什么
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { handle, share, smallest } from './apple.ts';
import { opened, trust } from './jws.ts';
import { BUNDLE, PRODUCTS } from './products.ts';
import { PACKS } from '../game-points/prices.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
type Bytes = Uint8Array<ArrayBuffer>;
const ME = '00000000-0000-0000-0000-0000000000a1';
const OTHER = '00000000-0000-0000-0000-0000000000b2';

// ———— 造证书：够用的那一点点 DER
const cat = (...all: Uint8Array[]): Bytes => {
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  all.reduce((at, a) => (out.set(a, at), at + a.length), 0);
  return out;
};
const der = (tag: number, ...inside: Uint8Array[]): Bytes => {
  const body = cat(...inside);
  const n = body.length;
  return cat(Uint8Array.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body);
};
const text = (s: string) => new TextEncoder().encode(s);
const oid = (s: string) => {
  const [a, b, ...rest] = s.split('.').map(Number);
  return der(6, Uint8Array.from([a * 40 + b, ...rest.flatMap((v) => {
    const out = [v % 128];
    while ((v = Math.floor(v / 128))) out.unshift((v % 128) | 128);
    return out;
  })]));
};
const number = (b: Uint8Array) => {
  const at = Math.max(0, b.findIndex((x) => x !== 0));
  return der(2, b[at] & 0x80 ? cat(Uint8Array.of(0), b.slice(at)) : b.slice(at));
};
const name = (s: string) => der(0x30, der(0x31, der(0x30, oid('2.5.4.3'), der(0x0c, text(s)))));
const when = (t: number) => der(0x17, text(new Date(t).toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const both = (raw: Uint8Array) => der(0x30, number(raw.slice(0, raw.length / 2)), number(raw.slice(raw.length / 2)));
const YEAR = 365 * 86_400_000;
const NOW = Date.now();

interface Holder { name: string; curve: string; keys: CryptoKeyPair; raw: Bytes }
const holder = async (called: string, curve: string): Promise<Holder> => ({ name: called, curve, keys: await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: curve }, true, ['sign', 'verify']) as CryptoKeyPair, raw: new Uint8Array() });
async function issue(to: Holder, by: Holder, mark: string, from = NOW - YEAR, until = NOW + YEAR) {
  const hash = der(0x30, oid('1.2.840.10045.4.3.3'));
  const body = der(0x30, der(0xa0, der(2, Uint8Array.of(2))), der(2, Uint8Array.of(7)), hash, name(by.name), der(0x30, when(from), when(until)), name(to.name),
    new Uint8Array(await crypto.subtle.exportKey('spki', to.keys.publicKey)), ...(mark ? [der(0xa3, der(0x30, der(0x30, oid(mark), der(4, der(5)))))] : []));
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-384' }, by.keys.privateKey, body));
  to.raw = der(0x30, body, hash, der(3, Uint8Array.of(0), both(sign)));
  return to;
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const MARKS = ['1.2.840.113635.100.6.11.1', '1.2.840.113635.100.6.2.1'];
async function chain(over: { marks?: string[]; until?: number } = {}) {
  const marks = over.marks ?? MARKS;
  const root = await holder('Root', 'P-384');
  await issue(root, root, '');
  const middle = await issue(await holder('Middle', 'P-384'), root, marks[1]);
  const leaf = await issue(await holder('Leaf', 'P-256'), middle, marks[0], NOW - YEAR, over.until);
  return { root, middle, leaf };
}
type Chain = Awaited<ReturnType<typeof chain>>;
async function sign(c: Chain, inside: object, x5c = [c.leaf, c.middle, c.root].map((h) => b64(h.raw)), alg = 'ES256') {
  const head = `${url(text(JSON.stringify({ alg, x5c })))}.${url(text(JSON.stringify(inside)))}`;
  return `${head}.${url(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, c.leaf.keys.privateKey, text(head))))}`;
}
const apple = await chain();
const print = async (h: Holder) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', h.raw))].map((x) => x.toString(16).padStart(2, '0')).join('');
const REAL = trust.root;
trust.root = await print(apple.root);

const sale = (over: object = {}) => ({
  transactionId: '2000000123456789', originalTransactionId: '2000000123456789', bundleId: BUNDLE, productId: PRODUCTS[0].id, type: 'Consumable', quantity: 1, environment: 'Production',
  appAccountToken: ME, price: 1990, currency: 'USD', purchaseDate: NOW - 1000, signedDate: NOW, ...over,
});

// ———— 假的数据库和登录
let world: { user: string | null; answers: Record<string, [number, Any]>; seen: Set<string>; owed: number };
let calls: { name: string; body: Any; headers: Headers }[] = [];
const of = (n: string) => calls.filter((c) => c.name === n).map((c) => c.body);
function fresh(over: Partial<typeof world> = {}, env: Record<string, string> = {}) {
  for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-jwt', APPLE_PAUSED: '', APPLE_SANDBOX: '', APPLE_GAME_BUNDLE: '', ...env })) Deno.env.set(k, v);
  calls = [];
  world = { user: ME, answers: {}, seen: new Set(), owed: 0, ...over };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const called = String(input).split('/').pop()!;
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ name: called, body, headers: new Headers(init?.headers) });
    const forced = world.answers[called];
    if (forced?.[0] === 0) return Promise.reject(new TypeError('network'));
    const again = called === 'game_apple_paid' && world.seen.has(body.p_transaction);
    if (called === 'game_apple_paid') world.seen.add(body.p_transaction);
    const [status, data] = forced ?? (called === 'user' ? (world.user ? [200, { id: world.user }] : [401, {}])
      : called === 'game_apple_paid' ? [200, again ? 'again' : 'new'] : called === 'game_open' ? [200, { points: 1000 }] : called === 'game_points_allowed' ? [200, true] : [200, true]);
    return Promise.resolve(Response.json(data, { status }));
  }) as typeof fetch;
}
const post = async (body: unknown, signed = true): Promise<[number, Any]> => {
  const reply = await handle(new Request('http://fn.test', { method: 'POST', headers: signed ? { Authorization: 'Bearer x' } : {}, body: JSON.stringify(body) }));
  return [reply.status, await reply.json()];
};
const buy = async (over: object = {}, signed = true) => post({ transaction: await sign(apple, sale(over)) }, signed);
const tell = async (type: string, over: object = {}) => post({ signedPayload: await sign(apple, { notificationType: type, signedDate: NOW, data: { bundleId: BUNDLE, signedTransactionInfo: await sign(apple, sale(over)) } }) }, false);

Deno.test('产品：和网页卖的几档一样多，编号不重复；认的是苹果公布的那张根证书', () => {
  assert.deepEqual(PRODUCTS.map((p) => p.points), PACKS.map(([points]) => points));
  assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, PRODUCTS.length);
  assert.equal(REAL, '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179');
});

Deno.test('造的证书是真的证书：Node 自己的解析器也认，也说是一张签一张', () => {
  const [root, middle, leaf] = [apple.root, apple.middle, apple.leaf].map((h) => new X509Certificate(h.raw));
  assert.equal(leaf.subject, 'CN=Leaf');
  assert.equal(leaf.issuer, middle.subject);
  assert.equal(middle.issuer, root.subject);
  assert.equal(root.fingerprint256.replace(/:/g, '').toLowerCase(), trust.root);
});

Deno.test('签名：对的打得开；改过内容、改过签名、换过证书的都不收', async () => {
  const good = await sign(apple, sale());
  assert.equal((await opened(good))?.productId, PRODUCTS[0].id);
  const [head, body, end] = good.split('.');
  const more = url(text(JSON.stringify(sale({ productId: PRODUCTS[2].id }))));
  assert.equal(await opened(`${head}.${more}.${end}`), null, '内容换成了贵的那一档');
  assert.equal(await opened(`${head}.${body}.${end.slice(0, -6)}AAAAAA`), null);
  assert.equal(await opened(`${head}.${body}`), null);
  assert.equal(await opened(`${good}.x`), null);
  for (const bad of ['', 'a.b.c', null, 7, {}, `${url(text('{"alg":"none"}'))}.${body}.`]) assert.equal(await opened(bad), null);
  assert.equal(await opened(await sign(apple, sale(), undefined, 'HS256')), null);
  const fake = await chain();
  assert.equal(await opened(await sign(fake, sale())), null, '自己造的一整条链');
  assert.equal(await opened(await sign(fake, sale(), [fake.leaf, fake.middle, apple.root].map((h) => b64(h.raw)))), null, '只把根换成苹果的');
  assert.equal(await opened(await sign(fake, sale(), [fake.leaf, apple.middle, apple.root].map((h) => b64(h.raw)))), null, '中间那张也换成苹果的');
  assert.equal(await opened(await sign(fake, sale(), [apple.leaf, apple.middle, apple.root].map((h) => b64(h.raw)))), null, '三张都是苹果的，签名是自己的');
  assert.equal(await opened(await sign(apple, sale(), [apple.leaf, apple.middle].map((h) => b64(h.raw)))), null, '少一张');
});

Deno.test('证书：不是给 App Store 用的不收；签的时候已经过期的不收，后来才过期的照收', async () => {
  const swap = async (c: Chain, inside: object, now?: number) => {
    const was = trust.root;
    trust.root = await print(c.root);
    const got = await opened(await sign(c, inside), now);
    trust.root = was;
    return got;
  };
  assert.equal(await swap(await chain({ marks: ['1.2.840.113635.100.6.1.4', MARKS[1]] }), sale()), null, '苹果发给开发者签 App 的证书');
  assert.equal(await swap(await chain({ marks: [MARKS[0], ''] }), sale()), null);
  const old = await chain({ until: NOW - 86_400_000 });
  assert.equal(await swap(old, sale()), null, '昨天就过期了，今天签的');
  assert.ok(await swap(old, sale({ signedDate: NOW - 2 * 86_400_000 })), '前天签的，今天才报上来');
  assert.equal(await swap(apple, sale({ signedDate: NOW + 3_600_000 })), null, '说是一小时以后签的');
  assert.equal(await swap(apple, sale({ signedDate: undefined })), null);
});

Deno.test('买：点数记给交易里写着的人，回答里带最新的存档', async () => {
  fresh();
  assert.deepEqual(await buy(), [200, { state: 'paid', points: 1000, mine: true, save: { points: 1000 } }]);
  assert.deepEqual(of('game_apple_paid'), [{ p_transaction: '2000000123456789', p_user: ME, p_points: 1000, p_amount: 199, p_currency: 'USD', p_sandbox: false }]);
  assert.equal(calls.find((c) => c.name === 'game_apple_paid')!.headers.get('Authorization'), 'Bearer service-jwt');
  assert.equal(calls.find((c) => c.name === 'game_open')!.headers.get('Authorization'), 'Bearer x', '存档用他自己的登录去读');
  assert.equal(of('game_apple_settle').length, 0);
  // 没报成又报一次：照样说到了，手机好收尾
  assert.equal((await buy())[1].state, 'paid');
  assert.equal(of('game_apple_paid').length, 2);
});

Deno.test('买的人和送来的人不一样：加给买的人，不把他的存档给别人看', async () => {
  fresh({ user: OTHER });
  assert.deepEqual(await buy(), [200, { state: 'paid', points: 1000, mine: false, save: null }]);
  assert.equal(of('game_apple_paid')[0].p_user, ME);
  fresh({ user: null });
  assert.deepEqual(await buy({}, false), [200, { state: 'paid', points: 1000, mine: false, save: null }], '退出登录以后才报上来');
  fresh({ user: null });
  assert.deepEqual(await buy({ appAccountToken: undefined }, false), [401, { message: 'not_signed_in' }], '没写给谁，又没登录');
  fresh();
  assert.equal((await buy({ appAccountToken: undefined }))[0], 200);
  assert.equal(of('game_apple_paid')[0].p_user, ME, '没写给谁：给登录的人');
});

Deno.test('别的 App、别的产品、别的环境的交易不收', async () => {
  for (const over of [{ bundleId: 'com.badie.app' }, { productId: 'rsvp.badie.game.points.999999' }, { productId: undefined }, { environment: 'Xcode' }, { environment: undefined }, { transactionId: "1' or 1=1" }]) {
    fresh();
    assert.deepEqual(await buy(over), [400, { message: 'unknown_product' }], JSON.stringify(over));
    assert.equal(of('game_apple_paid').length, 0);
  }
  fresh({}, { APPLE_GAME_BUNDLE: 'rsvp.badie.together' });
  assert.equal((await buy())[0], 400);
  assert.equal((await buy({ bundleId: 'rsvp.badie.together' }))[0], 200, '包名可以在后台改');
  fresh();
  assert.deepEqual(await post({ transaction: 'x.y.z' }), [400, { message: 'bad_signature' }]);
  assert.equal(calls.length, 0, '签名不对，数据库一下都不碰');
});

Deno.test('沙盒：审核员买了看得到点数，和真的分开记；给够了说一声；能关掉', async () => {
  fresh();
  assert.equal((await buy({ environment: 'Sandbox' }))[1].state, 'paid');
  assert.equal(of('game_apple_paid')[0].p_sandbox, true);
  fresh({ answers: { game_apple_paid: [200, 'full'] } });
  assert.deepEqual((await buy({ environment: 'Sandbox' }))[1], { state: 'full', points: 0, mine: true, save: { points: 1000 } });
  fresh({}, { APPLE_SANDBOX: 'off' });
  assert.equal((await buy({ environment: 'Sandbox' }))[0], 400);
  assert.equal((await buy())[0], 200);
});

Deno.test('价钱：各国的钱换成最小单位', () => {
  assert.equal(smallest(1990, 'USD'), 199);
  assert.equal(smallest(300_000, 'JPY'), 300);
  assert.equal(smallest(49_000_000, 'VND'), 49_000);
  assert.equal(smallest(35_000, 'THB'), 3500);
  assert.equal(smallest(undefined, 'USD'), 0);
});

Deno.test('通知：退款收回，按比例退的收一部分，撤回的还回去；手机没来报的也到账', async () => {
  assert.equal(share({}), 0);
  assert.equal(share({ revocationDate: NOW }), 1);
  assert.equal(share({ revocationDate: NOW, revocationType: 'REFUND_PRORATED', revocationPercentage: 25_000 }), 0.25);
  assert.equal(share({ revocationDate: NOW, revocationType: 'REFUND_FULL', revocationPercentage: 100_000 }), 1);

  fresh();
  assert.deepEqual(await tell('REFUND', { revocationDate: NOW }), [200, { ok: true }]);
  assert.equal(of('game_apple_paid').length, 1, '退款比到账先来：先补上这笔，再收回');
  assert.deepEqual(of('game_apple_settle'), [{ p_transaction: '2000000123456789', p_sandbox: false, p_share: 1, p_at: new Date(NOW).toISOString() }]);
  fresh();
  await tell('REFUND_REVERSED');
  assert.equal(of('game_apple_settle')[0].p_share, 0);
  fresh();
  await tell('ONE_TIME_CHARGE');
  assert.deepEqual([of('game_apple_paid').length, of('game_apple_settle').length], [1, 0]);
  for (const type of ['TEST', 'CONSUMPTION_REQUEST', 'REFUND_DECLINED']) {
    fresh();
    assert.equal((await tell(type))[0], 200);
    assert.equal(calls.length, 0);
  }
});

Deno.test('通知：不是苹果发的不收；里面那笔交易也要核对；没记上就让苹果再发', async () => {
  fresh();
  assert.deepEqual(await post({ signedPayload: await sign(await chain(), { notificationType: 'REFUND', signedDate: NOW, data: {} }) }, false), [401, { message: 'bad_signature' }]);
  const inner = await sign(await chain(), sale({ revocationDate: NOW }));
  assert.equal((await post({ signedPayload: await sign(apple, { notificationType: 'REFUND', signedDate: NOW, data: { signedTransactionInfo: inner } }) }, false))[0], 401);
  assert.equal(calls.length, 0);
  fresh({ answers: { game_apple_settle: [500, {}] } });
  assert.equal((await tell('REFUND', { revocationDate: NOW }))[0], 500);
  fresh({ answers: { game_apple_paid: [0, null] } });
  assert.equal((await tell('ONE_TIME_CHARGE'))[0], 500);
});

Deno.test('退过款的交易又从手机送来一次：说退了，不会再给一遍', async () => {
  fresh();
  assert.equal((await buy({ revocationDate: NOW }))[1].state, 'refunded');
  assert.equal(of('game_apple_settle')[0].p_share, 1);
});

Deno.test('断网、数据库忙：不说到了，手机过会儿再送', async () => {
  fresh({ answers: { game_apple_paid: [500, {}] } });
  assert.equal((await buy())[0], 502);
  fresh({ answers: { game_open: [0, null] } });
  assert.deepEqual(await buy(), [200, { state: 'paid', points: 1000, mine: true, save: null }], '点数到了，只是存档没读到');
});

Deno.test('问价：卖哪几样；停卖时是空的；今天买满五次了会说', async () => {
  const get = async (signed = true) => (await handle(new Request('http://fn.test', { headers: signed ? { Authorization: 'Bearer x' } : {} }))).json();
  fresh();
  assert.deepEqual(await get(), { products: PRODUCTS, limit: false });
  assert.deepEqual(await get(false), { products: PRODUCTS, limit: false }, '没登录也能看价钱');
  fresh({ answers: { game_points_allowed: [200, false] } });
  assert.equal((await get()).limit, true);
  fresh({}, { APPLE_PAUSED: 'on' });
  assert.deepEqual(await get(), { products: [], limit: false });
  assert.equal((await buy())[0], 200, '停卖以后，付过的照样到账');
  assert.equal((await handle(new Request('http://fn.test', { method: 'OPTIONS' }))).status, 200);
  assert.equal((await post({}))[0], 400);
});
