// 核对苹果签过名的东西（JWS）：交易和通知都是“头.内容.签名”，头里带三张证书。
// 三样都对上才算数：最上面那张就是苹果公布的 Apple Root CA - G3；一张签一张；内容是最下面那张签的。
// 只用系统自带的 WebCrypto，不装苹果那个库：它在这里的运行环境里核对不了证书链

import { verify as nodeVerify } from 'node:crypto';

/** Apple Root CA - G3 的 SHA-256 指纹，苹果在 support.apple.com 的根证书列表里公布的。测试时换成假的根 */
export const trust = { root: '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179' };

/** 苹果给这两张证书打的记号：中间那张是开发者关系的，最下面那张是给 App Store 收据签名用的 */
const MIDDLE = '1.2.840.113635.100.6.2.1';
const LEAF = '1.2.840.113635.100.6.11.1';
const CURVES: Record<string, [name: string, size: number]> = { '1.2.840.10045.3.1.7': ['P-256', 32], '1.3.132.0.34': ['P-384', 48] };
const HASHES: Record<string, string> = { '1.2.840.10045.4.3.2': 'SHA-256', '1.2.840.10045.4.3.3': 'SHA-384' };

type Bytes = Uint8Array<ArrayBuffer>;
const bytes = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** DER 里的一块：all 是带着头的整块，body 是里面的 */
interface Part { tag: number; all: Bytes; body: Bytes }
function part(b: Bytes, at = 0): Part {
  let size = b[at + 1];
  let head = 2;
  if (size & 0x80) {
    const n = size & 0x7f;
    if (n < 1 || n > 3) throw new Error('bad_der');
    size = 0;
    for (let i = 0; i < n; i++) size = size * 256 + b[at + 2 + i];
    head += n;
  }
  if (!(at + head + size <= b.length)) throw new Error('bad_der');
  return { tag: b[at], all: b.slice(at, at + head + size), body: b.slice(at + head, at + head + size) };
}
function parts(b: Bytes): Part[] {
  const all: Part[] = [];
  for (let at = 0; at < b.length;) {
    const p = part(b, at);
    all.push(p);
    at += p.all.length;
  }
  return all;
}
function oid(p: Part): string {
  const n = [Math.floor(p.body[0] / 40), p.body[0] % 40];
  let v = 0;
  for (const x of p.body.slice(1)) {
    v = v * 128 + (x & 0x7f);
    if (!(x & 0x80)) {
      n.push(v);
      v = 0;
    }
  }
  return n.join('.');
}
/** UTCTime 是两位数的年，GeneralizedTime 是四位 */
function time(p: Part): number {
  const s = new TextDecoder().decode(p.body);
  const full = p.tag === 0x17 ? (Number(s.slice(0, 2)) < 50 ? '20' : '19') + s : s;
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(full);
  if (!m) throw new Error('bad_der');
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

interface Cert {
  raw: Bytes;
  /** 被签名的那一段，和签名 */
  signed: Bytes;
  signature: Bytes;
  hash: string;
  issuer: Bytes;
  subject: Bytes;
  from: number;
  to: number;
  key: Bytes;
  curve: [string, number];
  marks: string[];
}
function cert(raw: Bytes): Cert {
  const [body, algorithm, sign] = parts(part(raw).body);
  const all = parts(body.body);
  // 版本号可以没有
  const [, , issuer, valid, subject, key, ...rest] = all[0].tag === 0xa0 ? all.slice(1) : all;
  const [from, to] = parts(valid.body).map(time);
  const curve = CURVES[oid(parts(parts(key.body)[0].body)[1])];
  const hash = HASHES[oid(parts(algorithm.body)[0])];
  if (!curve || !hash) throw new Error('bad_algorithm');
  const extra = rest.find((p) => p.tag === 0xa3);
  return {
    raw, signed: body.all, signature: sign.body.slice(1), hash, issuer: issuer.all, subject: subject.all, from, to, key: key.all, curve,
    marks: extra ? parts(part(extra.body).body).map((p) => oid(parts(p.body)[0])) : [],
  };
}

/** 证书里的签名是 DER 的两个整数，WebCrypto 要两个定长的拼在一起 */
function flat(der: Bytes, size: number): Bytes {
  const out = new Uint8Array(size * 2);
  parts(part(der).body).forEach((p, i) => {
    const n = p.body[0] === 0 ? p.body.slice(1) : p.body;
    if (i > 1 || n.length > size) throw new Error('bad_signature');
    out.set(n, size * (i + 1) - n.length);
  });
  return out;
}
async function check(by: Cert, hash: string, signature: Bytes, data: Bytes): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('spki', by.key, { name: 'ECDSA', namedCurve: by.curve[0] }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash }, key, signature, data);
  } catch (error) {
    if ((error as Error).name !== 'NotSupportedError') return false;
    // 有的运行环境只认“曲线配同样长的哈希”
    return nodeVerify(hash.replace('-', '').toLowerCase(), data, { key: by.key as never, format: 'der', type: 'spki', dsaEncoding: 'ieee-p1363' }, signature);
  }
}

/** 是苹果签的就返回里面的内容，不是就返回空。now 是测试用的 */
// deno-lint-ignore no-explicit-any
export async function opened(jws: unknown, now = Date.now()): Promise<Record<string, any> | null> {
  try {
    const [head, body, sign, more] = String(jws).split('.');
    if (!sign || more !== undefined || String(jws).length > 40_000) return null;
    const { alg, x5c } = JSON.parse(new TextDecoder().decode(bytes(head)));
    if (alg !== 'ES256' || !Array.isArray(x5c) || x5c.length !== 3) return null;
    const [leaf, middle, root] = x5c.map((x) => cert(bytes(String(x))));
    if (hex(await crypto.subtle.digest('SHA-256', root.raw)) !== trust.root) return null;
    if (!same(leaf.issuer, middle.subject) || !same(middle.issuer, root.subject)) return null;
    if (!leaf.marks.includes(LEAF) || !middle.marks.includes(MIDDLE) || leaf.curve[0] !== 'P-256') return null;
    if (!(await check(root, middle.hash, flat(middle.signature, root.curve[1]), middle.signed))) return null;
    if (!(await check(middle, leaf.hash, flat(leaf.signature, middle.curve[1]), leaf.signed))) return null;
    if (!(await check(leaf, 'SHA-256', bytes(sign), new TextEncoder().encode(`${head}.${body}`)))) return null;
    const inside = JSON.parse(new TextDecoder().decode(bytes(body)));
    // 签的那一刻证书得是有效的。以后证书过期了，以前签的还算数：手机断网很久才报上来
    const at = Number(inside.signedDate);
    if (!Number.isFinite(at) || at > now + 5 * 60_000 || [leaf, middle, root].some((c) => at < c.from || at > c.to)) return null;
    return inside;
  } catch {
    return null;
  }
}
