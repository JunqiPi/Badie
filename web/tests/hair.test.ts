// 头发：列表、文件、存档对得上；长头发甩得开、停得住、不穿身体、画面快慢不影响
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { BACKS, banded, BODY, BOTTOMS, cutOf, LEGS, legsOf, SHOWN_BOTTOMS, CUTS, DYES, FACE, FRONTS, hairOf, hairs, pack, SHOWN, shuffleHair, shuffleWear, STREAKS, TOPS, unpack, withBand, withFace, withHair } from '../src/game/features.ts';
import { RIVALS } from '../src/game/rivals.ts';
import type { Outfit } from '../src/game/kit.ts';
import { lookOf, OPPONENTS, ROSTER } from '../src/game/roster.ts';
import { decode } from '../src/game/scene/athlete.ts';
import { CREW, toy } from '../src/game/scene/crew.ts';
import { PORTRAITS } from '../src/game/style.ts';
import { type ChainShape, STEP, strand, swing, whereabouts } from '../src/game/scene/strands.ts';

const folder = new URL('../public/game/hair/', import.meta.url);
type Vec = [number, number, number];
interface Link { bones: number[]; end: Vec; radius: number[]; speed: number; damp: number; air: number }
/** 文件头：骨头和链子 */
function header(name: string): { bones: { name: string; at: Vec }[]; links?: Link[]; parts: { name: string }[] } {
  const raw = gunzipSync(readFileSync(new URL(`${name}.bin`, folder)));
  return JSON.parse(raw.subarray(8, 8 + raw.readUInt32LE(4)).toString());
}
const FILES = [...FRONTS.slice(1, SHOWN.front).map((n) => `front-${n}`), ...BACKS.slice(1, SHOWN.back).map((n) => `back-${n}`)];

test('每一款都有自己的文件，不超过 60 KB，带省面数那一档，读得出来', () => {
  assert.deepEqual(readdirSync(folder).filter((n) => n.endsWith('.bin')).sort(), FILES.map((n) => `${n}.bin`).sort());
  for (const name of FILES) {
    assert.ok(statSync(new URL(`${name}.bin`, folder)).size <= 60 * 1024, name);
    const raw = gunzipSync(readFileSync(new URL(`${name}.bin`, folder)));
    const asset = decode(new Uint8Array(raw).buffer);
    assert.equal(asset.head.bones[0].name, 'Head', name);
    const { position, skinIndex } = asset.parts.get('hair')!.attributes;
    assert.ok(position.count > 200, name);
    for (const x of position.array) assert.ok(Number.isFinite(x), name);
    assert.ok(Math.max(...skinIndex.array) < asset.head.bones.length, name);
    // 后发没配刘海时，前半个头顶要有东西盖
    if (name.startsWith('back') && !['back-buzz', 'back-mohawk'].includes(name)) assert.ok(asset.parts.has('top') || asset.parts.size === 1, name);
  }
});

test('捏人界面的小图：一款一格，都在', () => {
  for (const [sheet, list] of [['fronts', FRONTS.slice(0, SHOWN.front)], ['backs', BACKS.slice(0, SHOWN.back)]] as const) {
    const file = new URL(`${sheet}.webp`, folder);
    assert.ok(existsSync(file) && statSync(file).size < 80 * 1024);
    const b = readFileSync(file);
    // 带透明的 webp：宽、高各存三个字节，都减了一
    assert.equal(b.subarray(12, 16).toString(), 'VP8X');
    assert.equal(b.readUIntLE(24, 3) + 1, (b.readUIntLE(27, 3) + 1) * list.length, `${sheet} 少拍了：跑 scripts/game/styles.mjs`);
  }
});

test('存过的六种旧发型换成新的刘海加后发，挑过的照挑的来', () => {
  for (const cut of CUTS) {
    const { front, back } = hairOf({ cut });
    assert.ok(FRONTS.includes((front || 'none') as never) && BACKS.includes(back as never), cut);
    assert.ok(back, `${cut} 不能变光头`);
    const f = { ...FACE, cut: CUTS.indexOf(cut) };
    assert.deepEqual(hairs(f), [FRONTS.indexOf((front || 'none') as never), BACKS.indexOf(back as never)]);
    assert.equal(pack(f).split('.').length, 7, '没动过新的就还是七个数');
    assert.deepEqual(hairOf(withFace(RIVALS[0].look, f)), { front, back });
  }
  assert.deepEqual(hairOf({ cut: 'bun', front: 'comma', back: 'wolf' }), { front: 'comma', back: 'wolf' });
});

test('换刘海不动后发，换后发不动刘海，戴发带两边都不动', () => {
  const old = { ...FACE, cut: CUTS.indexOf('tail') };
  const [front, back] = hairs(old);
  assert.deepEqual(hairs(withHair(old, 'front', 3)), [3, back]);
  assert.deepEqual(hairs(withHair(old, 'back', 6)), [front, 6]);
  const on = withBand(old, true);
  assert.ok(banded(on) && !banded(withBand(on, false)));
  assert.deepEqual(hairs(on), [front, back]);
  assert.deepEqual(hairs(withBand(on, false)), [front, back]);
  assert.deepEqual(hairs(withHair(on, 'back', 0)), [front, 0]);
});

test('刘海、后发、染发存了再读一模一样；不认得的新款退回原来的发型', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 300; i++) {
    const f = shuffleHair(FACE, random);
    assert.ok(f.back > 0, '随机不给光头');
    assert.deepEqual(unpack(pack(f)), f);
    assert.match(pack(f), /^[0-9]{1,2}([.][0-9]{1,2}){6,47}$/, '数据库只收这个样子');
  }
  const later = [...pack(FACE).split('.'), 90, 91, 60, ...BODY.map(() => 10)].join('.');
  assert.deepEqual(unpack(later), FACE);
});

test('染发：先是一束一束的十一种，再是发梢的十一种，顺序一样', () => {
  assert.equal(STREAKS[0], '');
  DYES.forEach((c, i) => {
    assert.equal(STREAKS[1 + i], c);
    assert.equal(STREAKS[1 + i + DYES.length], `tip:${c}`);
  });
  assert.ok(Math.max(FRONTS.length, BACKS.length, STREAKS.length) < 99, '99 留给“没挑过”');
});

test('现成的角色都配了头发，没有两个人一样', () => {
  const seen = new Map<string, string>();
  for (const { name, look } of [...ROSTER.map((p) => ({ name: p.name, look: p.look })), ...RIVALS.map((p) => ({ name: p.name, look: p.look }))]) {
    assert.ok(FRONTS.includes(look.front as never) && BACKS.includes(look.back as never), name);
    assert.match(look.streak ?? '', /^((tip:)?#[0-9a-f]{6})?$/, name);
    const key = `${look.front}/${look.back}`;
    assert.ok(!seen.has(key) || seen.get(key) === name, `${name} 和 ${seen.get(key)} 撞了发型`);
    seen.set(key, name);
  }
});

// ———— 长头发
/** 标准身材的脖子、肩、背、头：两头和半径 */
const BODY_CAPS: [Vec, Vec, number][] = [
  [[0, 1.44, -0.075], [0, 1.575, -0.022], 0.062], [[0.145, 1.402, -0.062], [0.055, 1.452, -0.056], 0.057], [[-0.145, 1.402, -0.062], [-0.055, 1.452, -0.056], 0.057],
  [[0.07, 1.375, -0.078], [0.06, 1.12, -0.066], 0.106], [[-0.07, 1.375, -0.078], [-0.06, 1.12, -0.066], 0.106], [[0, 1.712, -0.022], [0, 1.7, 0.01], 0.088],
];
const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/** 身子怎么动：t 秒时的位置、转身、低头 */
type Motion = (t: number) => [z: number, y: number, yaw: number, pitch: number];
const still: Motion = () => [0, 0, 0, 0];
/** 跑到 4.5 米/秒，1.2 秒时急停，0.18 秒站住 */
const dash: Motion = (t) => [t < 0.35 ? (4.5 / 0.7) * t * t : t < 1.2 ? 0.7875 + 4.5 * (t - 0.35) : 4.6125 + 4.5 * Math.min(t - 1.2, 0.18) - 12.5 * Math.min(t - 1.2, 0.18) ** 2, 0, 0, 0];
const leap: Motion = (t) => { const u = t - 0.4; return [0, u > 0 && u < 0.53 ? 2.6 * u - 4.9 * u * u : 0, 1.6 * ease(u / 0.5), -0.5 * ease(u / 0.3) + 0.9 * ease((u - 0.35) / 0.15) - 0.4 * ease((u - 0.7) / 0.3)]; };
const turn: Motion = (t) => [0, 0, Math.PI * ease((t - 0.3) / 0.28), 0];

const CHAINS = FILES.flatMap((name) => {
  const { bones, links } = header(name);
  return (links ?? []).map((l) => {
    const head = bones[0].at;
    const points = [...l.bones.map((b) => bones[b].at), l.end];
    return { name, head, shape: { at: points.flatMap((p) => p.map((x, k) => x - head[k])), radius: l.radius, speed: l.speed, damp: l.damp, air: l.air } satisfies ChainShape };
  });
});

/** 让一条链子跟着身子动。返回每一帧里每个点的位置（身子的坐标系）和陷进身体多深 */
function ride({ shape, head }: { shape: ChainShape; head: Vec }, move: Motion, seconds: number, fps = 60) {
  const s = strand(shape);
  const out = { x: 0, y: 0, z: 0 };
  const track: Vec[][] = [];
  let deep = 0;
  for (let i = 0; i <= seconds * fps; i++) {
    const [z, y, yaw, pitch] = move(i / fps);
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const world = (p: Vec): Vec => [cy * p[0] + sy * p[2], p[1] + y, -sy * p[0] + cy * p[2] + z];
    const caps = Float64Array.from(BODY_CAPS.flatMap(([a, b, r]) => [...world(a), ...world(b), r]));
    swing(s, [cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp, ...world(head)], caps, BODY_CAPS.length, i ? 1 / fps : 0);
    const row: Vec[] = [];
    for (let j = 0; j < s.n; j++) {
      whereabouts(s, j, out);
      for (const x of [out.x, out.y, out.z]) assert.ok(Number.isFinite(x));
      row.push([cy * out.x - sy * (out.z - z), out.y - y, sy * out.x + cy * (out.z - z)]);
      if (j) for (let c = 0; c < caps.length; c += 7) {
        const [ax, ay, az, bx, by, bz, r] = caps.subarray(c, c + 7);
        const d = [bx - ax, by - ay, bz - az];
        const u = Math.min(1, Math.max(0, ((out.x - ax) * d[0] + (out.y - ay) * d[1] + (out.z - az) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
        deep = Math.max(deep, r + Math.min(0, shape.radius[j]) - Math.hypot(out.x - ax - d[0] * u, out.y - ay - d[1] * u, out.z - az - d[2] * u));
      }
    }
    track.push(row);
  }
  return { track, deep };
}
const far = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('长发一共十二款会动，每条链子三到五节', () => {
  assert.equal(new Set(CHAINS.map((c) => c.name)).size, 12);
  for (const { name, shape } of CHAINS) {
    const bends = shape.at.length / 3 - 1;
    assert.ok(bends >= 3 && bends <= 5, `${name} ${bends} 节`);
    assert.equal(shape.radius.length, bends + 1, name);
  }
});

test('站着不动就不动：不抖、不慢慢垮下去', () => {
  for (const c of CHAINS) {
    const { track } = ride(c, still, 2);
    const tip = track.map((r) => r.at(-1)!);
    assert.ok(far(tip.at(-1)!, tip[0]) < 0.03, `${c.name} 走样 ${far(tip.at(-1)!, tip[0])}`);
    for (let i = 90; i < tip.length; i++) assert.ok(far(tip[i], tip[i - 1]) < 1e-4, c.name);
  }
});

test('匀速跑的时候稳稳飘在后面，不拍背', () => {
  for (const c of CHAINS) {
    const { track } = ride(c, (t) => [4.5 * t, 0, 0, 0], 2.5);
    const tip = track.map((r) => r.at(-1)!);
    for (let i = 90; i < tip.length; i++) assert.ok(far(tip[i], tip.at(-1)!) < 0.004, `${c.name} 晃了 ${(far(tip[i], tip.at(-1)!) * 1000).toFixed(1)} 毫米`);
  }
});

test('急停后 0.7 秒内停稳，跑和跳杀时真的甩开了', () => {
  for (const c of CHAINS) {
    const { track } = ride(c, dash, 3);
    const tip = track.map((r) => r.at(-1)!);
    const end = tip.at(-1)!;
    const most = Math.max(...tip.map((p) => far(p, end)));
    assert.ok(most > 0.02, `${c.name} 跑起来没动`);
    const calm = Math.max(0.012, most * 0.06);
    let last = tip.length - 1;
    while (last > 0 && far(tip[last], end) < calm) last--;
    assert.ok(last / 60 - 1.38 < 0.7, `${c.name} 停稳用了 ${(last / 60 - 1.38).toFixed(2)} 秒`);
  }
});

test('跑、跳杀、转身都不穿进身体', () => {
  for (const c of CHAINS) for (const move of [dash, leap, turn]) {
    const { deep } = ride(c, move, 2);
    assert.ok(deep < 0.012, `${c.name} ${move.name} 陷进 ${(deep * 1000).toFixed(1)} 毫米`);
  }
});

test('相邻两节不会折成之字，每节的长短不变', () => {
  for (const c of CHAINS) {
    const { at } = c.shape;
    const long = Array.from({ length: at.length / 3 - 1 }, (_, i) => Math.hypot(at[i * 3 + 3] - at[i * 3], at[i * 3 + 4] - at[i * 3 + 1], at[i * 3 + 5] - at[i * 3 + 2]));
    for (const row of ride(c, leap, 1.6).track) for (let i = 1; i < row.length; i++) assert.ok(Math.abs(far(row[i], row[i - 1]) / long[i - 1] - 1) < 0.12, c.name);
  }
});

test('画面 60 帧和 144 帧甩出来一样；30 帧看得见头的位置少，差几厘米以内，停下来都回到一处', () => {
  for (const c of CHAINS) {
    const [a, b, d] = [30, 60, 144].map((fps) => ride(c, dash, 2.5, fps).track.map((r) => r.at(-1)!));
    for (const t of [0.25, 0.5, 1, 1.25, 1.5, 1.75, 2.5]) {
      assert.ok(far(d[t * 144], b[t * 60]) < 0.02, `${c.name} 144 帧 ${t}`);
      assert.ok(far(a[Math.round(t * 30)], b[Math.round(t * 30) * 2]) < 0.07, `${c.name} 30 帧 ${t}`);
    }
    assert.ok(far(a[75], b[150]) < 0.005 && far(d[360], b[150]) < 0.005, `${c.name} 停下来的地方不一样`);
  }
});

test('换了地方从静止的样子重新来，卡了一下不会乱飞', () => {
  const { shape, head } = CHAINS[0];
  const s = strand(shape);
  const frame = (x: number) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, head[1], 0];
  const none = new Float64Array(0);
  swing(s, frame(0), none, 0, STEP);
  swing(s, frame(5), none, 0, STEP);
  const out = { x: 0, y: 0, z: 0 };
  whereabouts(s, s.n - 1, out);
  assert.ok(Math.abs(out.x - 5 - shape.at[(s.n - 1) * 3]) < 1e-9);
  // 弯着腰换地方：一出来就已经让开身体、停稳了，下一帧不弹
  for (const c of CHAINS) {
    const { track, deep } = ride(c, () => [0, 0, 0, -0.6], 0.5);
    assert.ok(deep < 0.012, `${c.name} 一出来就插在身体里`);
    assert.ok(far(track[0].at(-1)!, track[1].at(-1)!) < 0.004, `${c.name} 弹了一下`);
  }
  // 卡了三秒，只挪了半米
  swing(s, frame(5.5), none, 0, 3);
  whereabouts(s, s.n - 1, out);
  assert.ok(Math.abs(out.x - 5.5) < 0.5 && Number.isFinite(out.y));
});

test('潮玩画风：每款发型、上衣、下装都有文件，小图一款一格', () => {
  const pop = new URL('../public/game/pop/', import.meta.url);
  const files = [...FRONTS.slice(1).map((n) => `hair/front-${n}`), ...BACKS.slice(1).map((n) => `hair/back-${n}`), ...TOPS.map((n) => `wear/top-${n}`), ...new Set(BOTTOMS.map((n) => `wear/bottom-${cutOf(n)}`)), ...LEGS.map((n) => `wear/legs-${n}`)];
  const shoes = decode(new Uint8Array(gunzipSync(readFileSync(new URL('athlete.bin', pop)))).buffer);
  for (const name of files) {
    const file = new URL(`${name}.bin`, pop);
    assert.ok(statSync(file).size <= 260 * 1024, name);
    const asset = decode(new Uint8Array(gunzipSync(readFileSync(file))).buffer);
    if (name.startsWith('hair')) continue;
    // 衣服要能和鞋子拼成一块：骨头和调色板一样，拼完点数不超过 65535
    assert.deepEqual(asset.head.colours, shoes.head.colours, name);
    assert.deepEqual(asset.head.bones.map((b) => b.name), shoes.head.bones.map((b) => b.name), name);
    assert.ok(asset.parts.get('wear')!.attributes.position.count < 25_000, name);
  }
  for (const [sheet, n] of [['fronts', FRONTS.length], ['backs', BACKS.length], ['tops', TOPS.length], ['bottoms', BOTTOMS.length], ['legs', LEGS.length]] as const) {
    const b = readFileSync(new URL(`icons/${sheet}.webp`, pop));
    assert.equal(b.readUIntLE(24, 3) + 1, (b.readUIntLE(27, 3) + 1) * n, `${sheet} 少拍了：跑 scripts/game/styles.mjs pop`);
  }
});

test('运动短裤只展示一种，随机穿搭不再选旧款，旧存档仍按原编号读取', () => {
  assert.deepEqual(SHOWN_BOTTOMS.map(i => BOTTOMS[i]).filter(id => id.startsWith('puff')), ['puff']);
  for (const bottom of [4, 5, 6]) assert.equal(unpack(pack({ ...FACE, bottom })).bottom, bottom);
  for (let i = 0; i < 100; i++) assert.ok(SHOWN_BOTTOMS.includes(shuffleWear(FACE, () => i / 100).bottom));
});

test('腿部单独一栏：存得下，长裤里看不见，不挑就照下装配', () => {
  const f = { ...FACE, bottom: BOTTOMS.indexOf('belted'), legs: 1 + LEGS.indexOf('tights'), hose: 9 };
  assert.deepEqual(unpack(pack(f)), f);
  assert.equal(pack(f).split('.').length, 35);
  assert.equal(legsOf({ bottom: 'belted', legs: 'tights' }), 'tights');
  assert.equal(legsOf({ bottom: 'pants', legs: 'tights' }), undefined);
  assert.deepEqual(['bubble', 'skirt', 'puff', 'swing'].map((bottom) => legsOf({ bottom })), ['pads', 'tights', 'slouch', 'warmers']);
});

test('上衣、下装、睫毛存得下，老版本存的读得回来', () => {
  const f = { ...shuffleWear(FACE), lash: 1 };
  assert.deepEqual(unpack(pack(f)), f);
  assert.match(pack(f), /^[0-9]{1,2}([.][0-9]{1,2}){6,47}$/);
  const old = [...pack({ ...FACE, front: 2, back: 3 }).split('.')].slice(0, 28).join('.');
  assert.deepEqual(unpack(old), { ...FACE, front: 2, back: 3 });
  assert.deepEqual(unpack(`${old}.90.91.7`), { ...FACE, front: 2, back: 3 });
});

test('新画风按球员的 id 认人：叫 Li 的朋友还是自己的样子，用 Li 这位球员的才是 Li', () => {
  const kit = { racket: 'basic', shirt: 'own', shoes: 'court' };
  const mine = lookOf({ player: 'you', ...kit } as Outfit);
  assert.equal(mine.who, undefined);
  assert.equal(toy({ ...mine, name: 'Li' }).hair, toy(mine).hair);
  assert.equal(toy(lookOf({ player: 'li', ...kit } as Outfit)).hair, CREW.li.hair);
  for (const { look, name } of OPPONENTS) assert.ok(look.who && CREW[look.who] && PORTRAITS.includes(look.who), name);
  for (const { id, look } of ROSTER.slice(1)) assert.equal(look.who, id);
  assert.deepEqual(PORTRAITS, Object.keys(CREW));
});
