// 从可变粗细的 Nunito 里抽出固定的一档：node font.mjs 输入.ttf 输出.ttf 900
// Unity 只会画可变字体的默认那一档（最细的），所以先把粗细烤进轮廓里
import fs from 'node:fs';

const [, , from, to, want = '900'] = process.argv;
const b = fs.readFileSync(from);
const tables = {};
for (let i = 0; i < b.readUInt16BE(4); i++) {
  const o = 12 + i * 16;
  tables[b.toString('latin1', o, o + 4)] = b.subarray(b.readUInt32BE(o + 8), b.readUInt32BE(o + 8) + b.readUInt32BE(o + 12));
}
const { fvar, avar, gvar, glyf, loca, head, hhea, hmtx, maxp } = tables;

// 粗细换成 −1…1，再过一遍 avar 的折线
const axis = fvar.readUInt16BE(4);
const [low, usual, high] = [4, 8, 12].map((k) => fvar.readInt32BE(axis + k) / 65536);
let at = +want < usual ? (want - usual) / (usual - low) : (want - usual) / (high - usual);
if (avar) {
  const map = Array.from({ length: avar.readUInt16BE(8) }, (_, i) => [avar.readInt16BE(10 + i * 4) / 16384, avar.readInt16BE(12 + i * 4) / 16384]);
  const i = Math.max(1, map.findIndex(([x]) => x >= at));
  const [[x0, y0], [x1, y1]] = [map[i - 1], map[i]];
  at = y0 + ((at - x0) / (x1 - x0)) * (y1 - y0);
}

const count = maxp.readUInt16BE(4);
const long = head.readInt16BE(50) === 1;
const place = (i) => (long ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2);
const metrics = hhea.readUInt16BE(34);
const advance = (i) => hmtx.readUInt16BE(Math.min(i, metrics - 1) * 4);
const bearing = (i) => (i < metrics ? hmtx.readInt16BE(i * 4 + 2) : hmtx.readInt16BE(metrics * 4 + (i - metrics) * 2));

const shared = Array.from({ length: gvar.readUInt16BE(6) }, (_, i) => gvar.readInt16BE(gvar.readUInt32BE(8) + i * 2) / 16384);
const gvarLong = gvar.readUInt16BE(14) & 1;
const gvarAt = (i) => gvar.readUInt32BE(16) + (gvarLong ? gvar.readUInt32BE(20 + i * 4) : gvar.readUInt16BE(20 + i * 2) * 2);

function points(d, p) {
  let n = d[p++];
  if (n & 0x80) n = ((n & 0x7f) << 8) | d[p++];
  if (!n) return [null, p];
  const list = [];
  let last = 0;
  while (list.length < n) {
    const c = d[p++];
    for (let k = 0; k <= (c & 0x7f); k++) {
      if (c & 0x80) { last += d.readUInt16BE(p); p += 2; } else last += d[p++];
      list.push(last);
    }
  }
  return [list, p];
}
function deltas(d, p, n) {
  const list = [];
  while (list.length < n) {
    const c = d[p++];
    for (let k = 0; k <= (c & 0x3f); k++) {
      if (c & 0x80) list.push(0);
      else if (c & 0x40) { list.push(d.readInt16BE(p)); p += 2; } else list.push(d.readInt8(p++));
    }
  }
  return [list, p];
}

/** 这个字的每个点（含最后 4 个定宽度的点）要挪多少 */
function moved(glyph, xy, ends) {
  const n = xy.length;
  const sum = xy.map(() => [0, 0]);
  const start = gvarAt(glyph);
  if (gvarAt(glyph + 1) === start) return sum;
  const d = gvar.subarray(start, gvarAt(glyph + 1));
  const tuples = d.readUInt16BE(0);
  let p = d.readUInt16BE(2);
  let common = null;
  if (tuples & 0x8000) [common, p] = points(d, p);
  let h = 4;
  for (let t = 0; t < (tuples & 0xfff); t++) {
    const size = d.readUInt16BE(h);
    const flags = d.readUInt16BE(h + 2);
    h += 4;
    let peak = shared[flags & 0xfff];
    if (flags & 0x8000) { peak = d.readInt16BE(h) / 16384; h += 2; }
    let [a, c] = [Math.min(0, peak), Math.max(0, peak)];
    if (flags & 0x4000) { a = d.readInt16BE(h) / 16384; c = d.readInt16BE(h + 2) / 16384; h += 4; }
    const next = p + size;
    const k = peak === 0 ? 1 : at === peak ? 1 : at <= a || at >= c ? 0 : at < peak ? (at - a) / (peak - a) : (c - at) / (c - peak);
    if (k) {
      let q = p;
      let which = common;
      if (flags & 0x2000) [which, q] = points(d, q);
      const m = which ? which.length : n;
      let dx, dy;
      [dx, q] = deltas(d, q, m);
      [dy, q] = deltas(d, q, m);
      const own = xy.map(() => null);
      for (let i = 0; i < m; i++) own[which ? which[i] : i] = [dx[i], dy[i]];
      if (which && ends) fill(own, xy, ends);
      own.forEach((o, i) => { if (o) { sum[i][0] += o[0] * k; sum[i][1] += o[1] * k; } });
    }
    p = next;
  }
  return sum;
}
/** 没写的点按同一圈里前后两个写了的点推出来 */
function fill(own, xy, ends) {
  let s = 0;
  for (const e of ends) {
    const set = [];
    for (let i = s; i <= e; i++) if (own[i]) set.push(i);
    if (set.length) for (let i = s; i <= e; i++) {
      if (own[i]) continue;
      const after = set.find((j) => j > i) ?? set[0];
      const before = [...set].reverse().find((j) => j < i) ?? set[set.length - 1];
      own[i] = [0, 1].map((k) => {
        let [c1, c2, d1, d2] = [xy[before][k], xy[after][k], own[before][k], own[after][k]];
        const c = xy[i][k];
        if (c1 === c2) return d1 === d2 ? d1 : 0;
        if (c1 > c2) [c1, c2, d1, d2] = [c2, c1, d2, d1];
        return c <= c1 ? d1 : c >= c2 ? d2 : d1 + ((c - c1) / (c2 - c1)) * (d2 - d1);
      });
      own[i].guess = true;
    }
    s = e + 1;
  }
}

const out = [];
const spots = [0];
const wide = Buffer.alloc(count * 4);
const boxes = [];
for (let i = 0; i < count; i++) {
  const g = glyf.subarray(place(i), place(i + 1));
  let made = Buffer.alloc(0);
  let ghosts;
  if (!g.length) {
    const xy = [[0, 0], [advance(i), 0], [0, 0], [0, 0]];
    const m = moved(i, xy, null);
    ghosts = xy.map(([x, y], k) => [x + m[k][0], y + m[k][1]]);
    boxes.push(null);
  } else if (g.readInt16BE(0) >= 0) {
    const rings = g.readInt16BE(0);
    const ends = Array.from({ length: rings }, (_, k) => g.readUInt16BE(10 + k * 2));
    const n = rings ? ends[rings - 1] + 1 : 0;
    let p = 10 + rings * 2;
    p += 2 + g.readUInt16BE(p);
    const flags = [];
    while (flags.length < n) { const f = g[p++]; flags.push(f); if (f & 8) for (let r = g[p++]; r > 0; r--) flags.push(f); }
    const read = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) v += f & same ? g[p++] : -g[p++]; else if (!(f & same)) { v += g.readInt16BE(p); p += 2; } return v; }); };
    const xs = read(2, 16), ys = read(4, 32);
    const left = g.readInt16BE(2) - bearing(i);
    const xy = xs.map((x, k) => [x, ys[k]]).concat([[left, 0], [left + advance(i), 0], [0, 0], [0, 0]]);
    const m = moved(i, xy, ends);
    const now = xy.map(([x, y], k) => [Math.round(x + m[k][0]), Math.round(y + m[k][1])]);
    ghosts = now.slice(n);
    const ink = now.slice(0, n);
    const box = [Math.min(...ink.map((q) => q[0])), Math.min(...ink.map((q) => q[1])), Math.max(...ink.map((q) => q[0])), Math.max(...ink.map((q) => q[1]))];
    made = Buffer.alloc(10 + rings * 2 + 2 + n * 5);
    made.writeInt16BE(rings, 0);
    box.forEach((v, k) => made.writeInt16BE(v, 2 + k * 2));
    ends.forEach((v, k) => made.writeUInt16BE(v, 10 + k * 2));
    let w = 12 + rings * 2;
    // 第一个点带 0x40：笔画有重叠，画的时候别抠出洞
    ink.forEach((_, k) => { made[w++] = (flags[k] & 1) | (k ? 0 : 0x40); });
    for (const k of [0, 1]) { let v = 0; for (const q of ink) { made.writeInt16BE(q[k] - v, w); w += 2; v = q[k]; } }
    boxes.push(box);
  } else {
    made = Buffer.from(g);
    const parts = [];
    for (let p = 10, more = true; more;) {
      const f = g.readUInt16BE(p);
      const words = f & 1;
      parts.push({ p, words, id: g.readUInt16BE(p + 2), xy: words ? [g.readInt16BE(p + 4), g.readInt16BE(p + 6)] : [g.readInt8(p + 4), g.readInt8(p + 5)] });
      p += (words ? 8 : 6) + (f & 8 ? 2 : f & 0x40 ? 4 : f & 0x80 ? 8 : 0);
      more = Boolean(f & 0x20);
    }
    const left = g.readInt16BE(2) - bearing(i);
    const xy = parts.map((q) => q.xy).concat([[left, 0], [left + advance(i), 0], [0, 0], [0, 0]]);
    const m = moved(i, xy, null);
    // 位移可能放不进一个字节，统一换成两个字节
    const chunks = [made.subarray(0, 10)];
    parts.forEach((q, k) => {
      const end = parts[k + 1]?.p ?? g.length;
      const c = Buffer.alloc(8);
      c.writeUInt16BE(g.readUInt16BE(q.p) | 1, 0);
      c.writeUInt16BE(q.id, 2);
      c.writeInt16BE(Math.round(q.xy[0] + m[k][0]), 4);
      c.writeInt16BE(Math.round(q.xy[1] + m[k][1]), 6);
      chunks.push(c, g.subarray(q.p + (q.words ? 8 : 6), end));
    });
    made = Buffer.concat(chunks);
    ghosts = xy.slice(parts.length).map(([x, y], k) => [x + m[parts.length + k][0], y + m[parts.length + k][1]]);
    boxes.push(null);
  }
  const from0 = Math.round(ghosts[0][0]);
  wide.writeUInt16BE(Math.max(0, Math.round(ghosts[1][0]) - from0), i * 4);
  wide.writeInt16BE(boxes[i] ? boxes[i][0] - from0 : g.length ? made.readInt16BE(2) - from0 : 0, i * 4 + 2);
  const pad = Buffer.alloc((4 - (made.length % 4)) % 4);
  out.push(made, pad);
  spots.push(spots[i] + made.length + pad.length);
}
const where = Buffer.alloc(spots.length * 4);
spots.forEach((v, i) => where.writeUInt32BE(v, i * 4));
const top = Buffer.from(head);
top.writeInt16BE(1, 50);
top.writeUInt32BE(0, 8);
const rows = Buffer.from(hhea);
rows.writeUInt16BE(count, 34);
const os2 = Buffer.from(tables['OS/2']);
os2.writeUInt16BE(+want, 4);
const keep = { GDEF: tables.GDEF, GPOS: tables.GPOS, GSUB: tables.GSUB, 'OS/2': os2, cmap: tables.cmap, gasp: tables.gasp, glyf: Buffer.concat(out), head: top, hhea: rows, hmtx: wide, loca: where, maxp, name: tables.name, post: tables.post, prep: tables.prep };
const names = Object.keys(keep).filter((k) => keep[k]).sort();
const sum = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s = (s + ((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0))) >>> 0; return s; };
const dir = Buffer.alloc(12 + names.length * 16);
dir.writeUInt32BE(0x00010000, 0);
dir.writeUInt16BE(names.length, 4);
const e = Math.floor(Math.log2(names.length));
dir.writeUInt16BE(2 ** e * 16, 6);
dir.writeUInt16BE(e, 8);
dir.writeUInt16BE(names.length * 16 - 2 ** e * 16, 10);
let o = dir.length;
const body = [];
names.forEach((k, i) => {
  const d = keep[k];
  dir.write(k, 12 + i * 16, 'latin1');
  dir.writeUInt32BE(sum(d), 16 + i * 16);
  dir.writeUInt32BE(o, 20 + i * 16);
  dir.writeUInt32BE(d.length, 24 + i * 16);
  const pad = Buffer.alloc((4 - (d.length % 4)) % 4);
  body.push(d, pad);
  o += d.length + pad.length;
});
const file = Buffer.concat([dir, ...body]);
const h = file.readUInt32BE(20 + names.indexOf('head') * 16);
file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, h + 8);
fs.writeFileSync(to, file);
console.log(to, file.length);
