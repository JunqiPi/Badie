// 体型：每根滑杆越往一头拉越明显，标准身材一点不变，关节一直在肉里，左右对称
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BODY, BODY_MAX, BUILDS, FACE, pack, shuffleBody, tall, unpack, withBuild, withFace } from '../src/game/features.ts';
import { RIVALS, type Look } from '../src/game/rivals.ts';
import { ROSTER } from '../src/game/roster.ts';
import { type AthleteAsset, B, loadAthlete } from '../src/game/scene/athlete.ts';
import { STANDARD } from '../src/game/scene/shape.ts';

const read = (name: string) => readFileSync(new URL(`../public/game/${name}`, import.meta.url));
const { fetch } = globalThis;
globalThis.fetch = async (url) => new Response(read(String(url)));
const asset: AthleteAsset = await loadAthlete('athlete.bin', 'shape.bin').finally(() => { globalThis.fetch = fetch; });
const shapes = asset.shapes!;
const PARTS = ['skin', 'head', 'shirt', 'trim', 'shorts', 'shortsTrim', 'sock'];

/** 这副身材的每个零件：点和法线 */
function made(shape: Record<string, number>, height = STANDARD) {
  const body = shapes.body({ height, shape } as unknown as Look);
  const parts = Object.fromEntries(PARTS.map((name) => {
    const { position, normal } = asset.parts.get(name)!.attributes;
    const spots = new Float32Array(position.array.length);
    const normals = new Int8Array(normal.array.length);
    shapes.carve(name, body, position.array as Float32Array, normal.array as Int8Array, spots, normals);
    return [name, { from: position.array as Float32Array, spots, normals, facing: normal.array as Int8Array }];
  }));
  return { body, parts };
}
const at = (body: { rest: Float32Array }, b: number) => {
  const { at: home } = asset.head.bones[b];
  return [0, 1, 2].map((i) => home[i] + body.rest[b * 3 + i]);
};

test('标准身材：一点都不变', () => {
  const { body, parts } = made({});
  assert.ok(body.rest.every((x) => Math.abs(x) < 1e-6));
  assert.ok(body.skull.scale === 1 && !body.skull.x && !body.skull.y && !body.skull.z);
  for (const [name, p] of Object.entries(parts)) assert.ok(p.spots.every((x, i) => Math.abs(x - p.from[i]) < 1e-6), name);
});

test('每一项都有数据，越往一头拉变得越多，两头方向相反', () => {
  for (const k of BODY) {
    const run = (v: number) => (k === 'height' ? made({}, STANDARD + v * 0.225) : made({ [k]: v })).parts;
    const [low, high] = [run(-1), run(1)];
    // 沿着“最小 → 最大”的方向量，每一档都要往前走
    const along = (p: ReturnType<typeof run>) => PARTS.reduce((sum, n) => sum + p[n].spots.reduce((s, x, i) => s + (x - p[n].from[i]) * (high[n].spots[i] - low[n].spots[i]), 0), 0);
    const steps = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1].map((v) => along(run(v)));
    steps.slice(1).forEach((x, i) => assert.ok(x > steps[i], `${k} 第 ${i + 1} 档没有变大：${steps}`));
    const most = Math.max(...PARTS.map((n) => high[n].spots.reduce((m, x, i) => Math.max(m, Math.abs(x - low[n].spots[i])), 0)));
    assert.ok(most > 0.012, `${k} 两头只差 ${most} 米，看不出来`);
  }
});

test('随便什么身材：关节在肉里，左右对称，没有坏点', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ends = [-1, 1].flatMap((v) => [{ weight: v }, Object.fromEntries(BODY.slice(1).map((k) => [k, v]))]);
  const all = [...ends, ...Array.from({ length: 24 }, () => Object.fromEntries(BODY.slice(1).map((k) => [k, random() * 2 - 1])))];
  for (const shape of all) {
    const { body, parts } = made(shape, 1.55 + random() * 0.45);
    for (const [name, p] of Object.entries(parts)) {
      assert.ok(p.spots.every((x) => Number.isFinite(x) && Math.abs(x) < 2.2), name);
      // 法线还是一个长
      for (let i = 0; i < p.normals.length; i += 4 * 97) assert.ok(Math.abs(Math.hypot(p.normals[i], p.normals[i + 1], p.normals[i + 2]) - Math.hypot(p.facing[i], p.facing[i + 1], p.facing[i + 2])) < 4, `${name} 法线`);
    }
    for (const [bone, name] of [['ForeArm', 'skin'], ['Hand', 'skin'], ['Shin', 'skin'], ['Foot', 'sock'], ['Leg', 'shorts']] as const) {
      const [l, r] = [at(body, B[`Left${bone}`]), at(body, B[`Right${bone}`])];
      assert.ok(Math.abs(l[0] + r[0]) < 1e-3 && Math.abs(l[1] - r[1]) < 1e-3, `${bone} 左右不对称`);
      // 前后左右都要有肉
      const { spots } = parts[name];
      const near = [Infinity, Infinity, Infinity, Infinity];
      for (let i = 0; i < spots.length; i += 3) {
        const d = [spots[i] - l[0], spots[i + 1] - l[1], spots[i + 2] - l[2]];
        // 胳膊是横着的：量上下和前后；腿是竖着的：量左右和前后
        const [a, b, c] = bone === 'ForeArm' || bone === 'Hand' ? [d[1], d[2], d[0]] : [d[0], d[2], d[1]];
        if (Math.abs(c) > 0.05 || Math.hypot(a, b) > 0.2) continue;
        const side = Math.abs(a) > Math.abs(b) ? (a > 0 ? 0 : 1) : b > 0 ? 2 : 3;
        near[side] = Math.min(near[side], Math.hypot(a, b));
      }
      // 两条腿之间没有布
      if (bone === 'Leg') near[1] = 0;
      assert.ok(near.every((x) => x < 0.2), `${bone} 露在外面：${near} ${JSON.stringify(shape)}`);
    }
  }
});

test('文件不大，算一次很快', () => {
  assert.ok(read('shape.bin').length < 200_000);
  made({ weight: 0.5 });
  const from = performance.now();
  for (let i = 0; i < 20; i++) made({ weight: Math.sin(i), muscle: Math.cos(i), legs: 0.3, face: -0.2 });
  assert.ok((performance.now() - from) / 20 < 60);
});

test('现成的角色都有自己的身材，写法不出格', () => {
  const people = [...RIVALS, ...ROSTER.filter((p) => p.id !== 'you')];
  for (const { name, look } of people) {
    assert.ok(look.shape, `${name} 没有身材`);
    for (const [k, v] of Object.entries(look.shape)) assert.ok((BODY as readonly string[]).includes(k) && k !== 'height' && Math.abs(v) <= 1, `${name} ${k}`);
  }
  // 同一个人在两张表里是同一副身材
  for (const p of ROSTER) for (const r of RIVALS) if (p.name === r.name) assert.deepEqual(p.look.shape, r.look.shape, p.name);
});

test('一键体型：不出格，不动脸型；存下来再读一样', () => {
  const face = { ...FACE, body: BODY.map((_, i) => i) };
  const [from, to] = [BODY.indexOf('face'), BODY.length];
  for (const [name, build] of BUILDS) {
    const f = withBuild(face, build);
    assert.ok(f.body.every((x) => Number.isInteger(x) && x >= 0 && x <= BODY_MAX), name);
    assert.deepEqual(f.body.slice(from, to), face.body.slice(from, to));
    assert.deepEqual(unpack(pack(f)).body, f.body);
  }
  assert.ok(withBuild(FACE, {}).body.every((x) => x === BODY_MAX / 2));
  for (let i = 0; i < 50; i++) assert.ok(shuffleBody(FACE).body.every((x) => Number.isInteger(x) && x >= 0 && x <= BODY_MAX));
  assert.equal(tall(BODY_MAX / 2).toFixed(3), STANDARD.toFixed(3));
  const { shape } = withFace(ROSTER[0].look, FACE);
  assert.ok(Object.values(shape!).every((x) => x === 0));
});
