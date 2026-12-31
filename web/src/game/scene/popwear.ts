// 潮玩人物的衣橱和体型。
// 衣橱：上衣一件、下装一件、腿上一件，用到才下载，和鞋子拼成一块网格（画一次）。模型是 scripts/game/popwear.py、popstreet.py 做的。
// 体型：不用数据文件。每根骨头挪到哪、变粗多少直接算，模型上的点按自己跟哪几根骨头走来变。

import * as THREE from 'three';
import { cutOf, legsOf } from '../features.ts';
import type { Look } from '../rivals.ts';
import type { Header } from './athlete.ts';
import type { HairPiece, HairStore } from './hair.ts';
import { type Body, STANDARD } from './shape.ts';

export interface Outfitted { wear: THREE.BufferGeometry; wearLite: THREE.BufferGeometry; legs: THREE.BufferGeometry | null; legsLite: THREE.BufferGeometry | null }

const NAMES = ['position', 'normal', 'line', 'paint', 'skinIndex', 'skinWeight'];
/** 几块拼成一块：点挨着放，三角形的编号往后挪 */
function join(list: THREE.BufferGeometry[], index: (THREE.BufferAttribute | null)[]) {
  const g = new THREE.BufferGeometry();
  for (const k of NAMES) {
    const all = list.map((x) => x.getAttribute(k) as THREE.BufferAttribute);
    const { array, itemSize, normalized } = all[0];
    const out = new (array.constructor as new (n: number) => Float32Array)(all.reduce((n, a) => n + a.array.length, 0));
    let at = 0;
    for (const a of all) {
      out.set(a.array as Float32Array, at);
      at += a.array.length;
    }
    g.setAttribute(k, new THREE.BufferAttribute(out, itemSize, normalized));
  }
  const tris = new Uint16Array(index.reduce((n, i) => n + (i?.count ?? 0), 0));
  let at = 0;
  let first = 0;
  index.forEach((i, k) => {
    for (let n = 0; n < (i?.count ?? 0); n++) tris[at++] = i!.array[n] + first;
    first += list[k].getAttribute('position').count;
  });
  return g.setIndex(new THREE.BufferAttribute(tris, 1));
}
const sharing = (g: THREE.BufferGeometry, index: THREE.BufferAttribute) => {
  const out = new THREE.BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  return out.setIndex(index);
};

/** 一块皮肤：全的，和省面数的 */
type HairPart = { full: THREE.BufferGeometry; few?: THREE.BufferGeometry } | undefined;

export class Closet {
  private store: HairStore;
  private shoes: THREE.BufferGeometry;
  private few: THREE.BufferGeometry | undefined;
  private shoulders: HairPart;
  private arms: HairPart;
  private made = new Map<string, Outfitted>();
  constructor(store: HairStore, shoes: THREE.BufferGeometry, few?: THREE.BufferGeometry, shoulders?: HairPart, arms?: HairPart) {
    this.store = store;
    this.shoes = shoes;
    this.few = few;
    this.shoulders = shoulders;
    this.arms = arms;
  }
  static key = (look: Look) => `${look.top ?? 'zip'}/${cutOf(look.bottom ?? 'wide')}/${legsOf(look) ?? ''}`;
  now = (key: string) => this.made.get(key);
  async get(key: string): Promise<Outfitted> {
    const [top, bottom, legs] = key.split('/');
    const got = await Promise.all([`top-${top}`, `bottom-${bottom}`, ...(legs ? [`legs-${legs}`] : [])].map((n) => this.store.get(n)));
    return this.made.get(key) ?? this.make(key, got);
  }
  private make(key: string, pieces: HairPiece[]) {
    const full = [this.shoes, ...pieces.map((p) => p.parts.get('wear')!)];
    const lite = [this.few ?? this.shoes, ...pieces.map((p) => p.lite.get('wear') ?? p.parts.get('wear')!)];
    const wear = join(full, full.map((g) => g.index));
    // 露在外面的皮肤：没袖子的上衣露肩膀，长袖里面的手臂不画（弯起来会从袖子里顶出来），下装带着腰，腿上那件带着腿
    const bare = [
      /^(tank|vest|slouch|armlet)\//.test(key) ? this.shoulders : undefined, /^(bomber|shell|slouch|puffer|jacket)\//.test(key) ? undefined : this.arms,
      ...pieces.slice(1).map((p) => ({ full: p.parts.get('legs')!, few: p.lite.get('legs') })),
    ].filter((g) => g?.full) as NonNullable<HairPart>[];
    const legs = bare.length ? join(bare.map((g) => g.full), bare.map((g) => g.full.index)) : null;
    const out = { wear, wearLite: sharing(wear, join(full, lite.map((g) => g.index)).index!), legs, legsLite: legs && sharing(legs, join(bare.map((g) => g.full), bare.map((g) => (g.few ?? g.full).index)).index!) };
    this.made.set(key, out);
    return out;
  }
}

const clamp = (x: number) => (x > 1 ? 1 : x < -1 ? -1 : x);
const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

interface PopBody extends Body { /** 每根骨头九个数：原来在哪、现在在哪、朝哪；再加沿着骨头拉长多少、变粗多少、根上变粗多少 */ way: Float64Array; /** 裙子一圈的点（腰、中间、裙边挨着放），大腿多粗 */ hem: Float64Array; thigh: number; face: number; jaw: number; chin: number }
const W = 13;
/** 鞋比做好的大多少 */
const SHOE = 1.28;
/** 手臂的皮肤离骨头多远（米） */
const SKIN = 0.044;
/** 脖子缩短多少（米）：头大身子小，脖子一长头就像插在上面 */
const SHORT = 0.030;
const SOLE = new Set(['Foot', 'ToeBase']);

/** 和 shape.ts 的 Shapes 一样用：body() 算体型，carve() 把一个零件变过去 */
export class PopShapes {
  readonly bones: string[];
  private at: THREE.Vector3[];
  private parent: number[];
  private pivot: number[];
  private hem: THREE.Vector3[];
  constructor(head: Header) {
    this.bones = head.bones.map((b) => b.name);
    this.at = head.bones.map((b) => new THREE.Vector3(...b.at));
    this.parent = head.bones.map((b, i) => (i < head.moving ? i : b.parent));
    this.pivot = [0, 1.448, -0.056];
    const first = this.bones.findIndex((n) => n.startsWith('Skirt'));
    this.hem = (head.skirt?.ends ?? []).flatMap((end, k) => [...this.at.slice(first + k * head.skirt!.links, first + (k + 1) * head.skirt!.links), new THREE.Vector3(...end)]);
  }

  body(look: Pick<Look, 'height' | 'shape'>): PopBody {
    const s = Object.fromEntries(Object.entries(look.shape ?? {}).map(([k, v]) => [k, clamp(v ?? 0)])) as Partial<Record<string, number>>;
    const v = (k: string) => s[k] ?? 0;
    const tall = clamp((look.height - STANDARD) / 0.225);
    // 往胖、往壮走得比往瘦走得远：比赛里人小，要一眼看出来
    const [fat, big] = [v('weight') * (v('weight') > 0 ? 1.5 : 1), v('muscle') * (v('muscle') > 0 ? 1.5 : 1)];
    const leg = 1 + 0.12 * v('legs') + 0.055 * tall;
    const arm = 1 + 0.08 * v('reach') + 0.03 * tall;
    const trunk = 1 - 0.06 * v('legs');
    const at = (n: string) => this.at[this.bones.indexOf(n)];
    const now = this.at.map((p) => p.clone());
    const up = (leg - 1) * (at('LeftLeg').y - at('LeftFoot').y);
    const set = (n: string, p: THREE.Vector3) => now[this.bones.indexOf(n)].copy(p);
    const get = (n: string) => now[this.bones.indexOf(n)];
    const hips = at('Hips');
    for (const n of ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head', 'LeftShoulder', 'RightShoulder']) set(n, at(n).clone().setY(hips.y + up + (at(n).y - hips.y) * trunk));
    get('Neck2').y -= SHORT / 2;
    get('Head').y -= SHORT;
    const wide = 0.010 + 0.05 * v('shoulders') + 0.018 * big + 0.012 * fat;
    const hipWide = 0.014 * v('hips') + 0.012 * fat;
    for (const [side, x] of [['Left', 1], ['Right', -1]] as const) {
      const go = (a: string, b: string, k: number, dx = 0) => set(side + b, get(side + a).clone().add(at(side + b).clone().sub(at(side + a)).multiplyScalar(k)).add(new THREE.Vector3(x * dx, 0, 0)));
      go('Shoulder', 'Arm', 1, wide);
      go('Arm', 'ForeArm', arm);
      go('ForeArm', 'Hand', arm);
      set(`${side}Leg`, at(`${side}Leg`).clone().add(new THREE.Vector3(x * hipWide, up, 0)));
      go('Leg', 'Shin', leg);
      go('Shin', 'Foot', leg);
      go('Foot', 'ToeBase', 1);
    }
    const girth: Record<string, number> = {
      Hips: 1.05 + 0.22 * fat + 0.05 * big + 0.12 * v('hips'), Spine1: 1.18 + 0.33 * fat + 0.02 * big + 0.14 * v('waist'), Spine2: 1.19 + 0.32 * fat + 0.08 * big + 0.13 * v('waist'), Chest: 1.13 + 0.24 * fat + 0.20 * big + 0.13 * v('chest') + 0.07 * v('shoulders'),
      Neck1: 1 + 0.10 * fat + 0.13 * big + 0.16 * v('neck'), Neck2: 1 + 0.10 * fat + 0.13 * big + 0.16 * v('neck'), Shoulder: 1 + 0.08 * fat + 0.10 * big,
      Arm: 1.18 + 0.20 * fat + 0.50 * big + 0.34 * v('arms'), ForeArm: 1.22 + 0.15 * fat + 0.30 * big + 0.24 * v('forearms'), Hand: 1.10 + 0.05 * fat + 0.08 * big,
      Foot: SHOE, ToeBase: SHOE, Leg: 1.10 + 0.18 * fat + 0.13 * big + 0.14 * v('thighs'), Shin: 1.10 + 0.13 * fat + 0.15 * big + 0.16 * v('calves'),
    };
    const next: Record<string, string> = { Arm: 'ForeArm', ForeArm: 'Hand', Leg: 'Shin', Shin: 'Foot' };
    const long: Record<string, number> = { Arm: arm, ForeArm: arm, Leg: leg, Shin: leg, Hips: trunk, Spine1: trunk, Spine2: trunk, Chest: trunk };
    const way = new Float64Array(this.bones.length * W);
    this.bones.forEach((_, i) => {
      const p = this.parent[i];
      const name = this.bones[p];
      const side = name.startsWith('Left') ? 'Left' : name.startsWith('Right') ? 'Right' : '';
      const kind = name.slice(side.length);
      const axis = next[kind] ? at(side + next[kind]).clone().sub(at(name)).normalize() : new THREE.Vector3(0, 1, 0);
      // 鞋从脚腕正下方的地面往外放大，鞋底还踩在地上
      const foot = SOLE.has(kind) ? this.bones.indexOf(`${side}Foot`) : p;
      const [from, to] = SOLE.has(kind) ? [this.at[foot].clone().setY(0), now[foot].clone().setY(0)] : [this.at[p], now[p].clone()];
      // 肩膀宽了，衣服的肩头跟着出去，不和手臂脱开
      if (kind === 'Shoulder') to.x += (side === 'Left' ? 1 : -1) * wide;
      way.set([...from.toArray(), ...to.toArray(), ...axis.toArray(), long[kind] ?? (SOLE.has(kind) ? SHOE : 1), girth[kind] ?? 1, kind === 'Arm' ? Math.min(1, girth.Arm) : girth[kind] ?? 1, kind === 'Arm' || kind === 'ForeArm' ? 1 : 0], i * W);
    });
    // 裙子跟着胯放大
    const hem = new Float64Array(this.hem.length * 3);
    this.hem.forEach((p, i) => hem.set([0, 1, 2].map((k) => way[3 + k] + (p.getComponent(k) - way[k]) * (k === 1 ? way[9] : way[10])), i * 3));
    // 转子骨头跟着自己那一节
    const rest = new Float32Array(this.bones.length * 3);
    this.bones.forEach((_, i) => {
      const p = this.parent[i];
      rest.set([now[p].x - this.at[p].x, now[p].y - this.at[p].y, now[p].z - this.at[p].z], i * 3);
    });
    const scale = 1 + 0.07 * v('head') - 0.035 * tall;
    const [px, py, pz] = this.pivot;
    const h = this.bones.indexOf('Head') * 3;
    const g = girth;
    return {
      rest, way, hem, thigh: 0.070 * girth.Leg, face: v('face'), jaw: v('jaw'), chin: v('chin'), move: [], turn: [],
      skull: { scale, x: px * (1 - scale) + rest[h], y: py * (1 - scale) + rest[h + 1], z: pz * (1 - scale) + rest[h + 2] },
      thick: [0.12 * (g.Spine1 - 1), 0.1 * (g.Spine1 - 1), 0.1 * (g.Spine1 - 1), 0.07 * (g.Leg - 1), 0.05 * (g.Shin - 1), 0.04 * (g.Arm - 1)],
    };
  }

  has = () => true;

  carve(part: string, body: Body, still: Float32Array, facing: Int8Array, spots: Float32Array, normals: Int8Array, g?: THREE.BufferGeometry) {
    const { way, skull, face, jaw, chin } = body as PopBody;
    if (part === 'head') {
      for (let p = 0, n = 0; p < still.length; p += 3, n += 4) {
        const y = still[p + 1];
        // 脸宽管太阳穴往下，下颌管下巴两边，下巴管最底下那一截
        const x = still[p] * (1 + 0.06 * face * smooth((1.78 - y) / 0.16) + 0.085 * jaw * smooth((1.60 - y) / 0.1));
        const low = y - 0.016 * chin * smooth((1.56 - y) / 0.1);
        spots[p] = x * skull.scale + skull.x;
        spots[p + 1] = low * skull.scale + skull.y;
        spots[p + 2] = still[p + 2] * skull.scale + skull.z;
        for (let k = 0; k < 3; k++) normals[n + k] = facing[n + k];
      }
      return;
    }
    const bone = g!.getAttribute('skinIndex').array;
    const weight = g!.getAttribute('skinWeight').array;
    for (let p = 0, n = 0; p < still.length; p += 3, n += 4) {
      let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0, sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight[n + k];
        if (!w) continue;
        const o = bone[n + k] * W;
        const dx = still[p] - way[o], dy = still[p + 1] - way[o + 1], dz = still[p + 2] - way[o + 2];
        const ax = way[o + 6], ay = way[o + 7], az = way[o + 8];
        const along = dx * ax + dy * ay + dz * az;
        const long = way[o + 9], root = way[o + 11];
        // 手臂从肩头往下才粗起来，不从背心里顶出去
        let thick = root === way[o + 10] ? root : root + (way[o + 10] - root) * smooth((along - 0.01) / 0.11);
        // 袖子只跟着手臂往外让，不跟着放大：胖壮的人袖口才不会撑成尖角
        if (thick > 1 && way[o + 12]) {
          const far = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
          if (far > SKIN) thick = 1 + (thick - 1) * SKIN / far;
        }
        const t = along * (long - thick);
        x += w * (way[o + 3] + dx * thick + ax * t);
        y += w * (way[o + 4] + dy * thick + ay * t);
        z += w * (way[o + 5] + dz * thick + az * t);
        const u = (facing[n] * ax + facing[n + 1] * ay + facing[n + 2] * az) * (1 / long - 1 / thick);
        a += w * (facing[n] / thick + ax * u);
        b += w * (facing[n + 1] / thick + ay * u);
        c += w * (facing[n + 2] / thick + az * u);
        sum += w;
      }
      spots[p] = x / sum;
      spots[p + 1] = y / sum;
      spots[p + 2] = z / sum;
      const l = 127 / Math.max(1e-6, Math.hypot(a, b, c));
      normals[n] = Math.round(a * l);
      normals[n + 1] = Math.round(b * l);
      normals[n + 2] = Math.round(c * l);
    }
  }
}
