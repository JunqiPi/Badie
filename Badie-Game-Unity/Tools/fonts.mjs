// 中文、日文、韩文、泰文、印地文的字体：从网页版已经在用的 Noto Sans（OFL）里挑出用得到的字，存到 Resources/fonts/语言.ttf。
// 不能靠手机自带的：iOS 18 起“苹方”换了格式，Unity 找不到，简体中文会缺字；自带的泰文每个声调下面带一个虚线圈。
// 改了译文以后，跑完 words.mjs 再跑它：node Tools/fonts.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const res = join(here, "../Assets/Game/Resources"), web = join(here, "../../web");
/** woff → ttf：每张表单独压过，解开重新排 */
function unwrap(w) {
  const n = w.readUInt16BE(12), head = Buffer.alloc(12 + n * 16), body = [];
  w.copy(head, 0, 4, 8);
  const top = Math.floor(Math.log2(n));
  [n, 2 ** top * 16, top, (n - 2 ** top) * 16].forEach((v, i) => head.writeUInt16BE(v, 4 + i * 2));
  let at = head.length;
  for (let i = 0; i < n; i++) {
    const row = 44 + i * 20, from = w.readUInt32BE(row + 4), size = w.readUInt32BE(row + 8), full = w.readUInt32BE(row + 12);
    const raw = w.subarray(from, from + size), table = size < full ? inflateSync(raw) : raw, to = 12 + i * 16;
    w.copy(head, to, row, row + 4);
    [w.readUInt32BE(row + 16), at, full].forEach((v, k) => head.writeUInt32BE(v, to + 4 + k * 4));
    body.push(table, Buffer.alloc(-full & 3));
    at += (full + 3) & ~3;
  }
  return Buffer.concat([head, ...body]);
}
/** 只留这些字。用网页版 node_modules 里现成的 harfbuzz */
async function subset(font, text) {
  const { instance: { exports: hb } } = await WebAssembly.instantiate(readFileSync(join(web, "node_modules/harfbuzzjs/hb-subset.wasm")));
  const at = hb.malloc(font.length);
  new Uint8Array(hb.memory.buffer).set(font, at);
  const face = hb.hb_face_create(hb.hb_blob_create(at, font.length, 2, 0, 0), 0), input = hb.hb_subset_input_create_or_fail();
  for (const c of text) hb.hb_set_add(hb.hb_subset_input_unicode_set(input), c.codePointAt(0));
  const blob = hb.hb_face_reference_blob(hb.hb_subset_or_fail(face, input)), size = hb.hb_blob_get_length(blob);
  if (!size) throw new Error("字体没挑出来");
  const from = hb.hb_blob_get_data(blob, 0);
  return Buffer.from(hb.memory.buffer.slice(from, from + size));
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join("");
/** 国标一级字：3755 个最常用的，以后加句子不用担心缺字 */
const common = () => {
  const b = [];
  for (let hi = 0xb0; hi <= 0xd7; hi++) for (let lo = 0xa1; lo <= (hi === 0xd7 ? 0xf9 : 0xfe); lo++) b.push(hi, lo);
  return new TextDecoder("gb18030").decode(Uint8Array.from(b));
};
const marks = range(0x3000, 0x301f) + range(0xff00, 0xff5e) + "·…—“”‘’";
const fonts = {
  "zh-Hans": ["sc", "chinese-simplified", common() + marks],
  "zh-Hant": ["tc", "chinese-traditional", marks],
  ja: ["jp", "japanese", range(0x3040, 0x30ff) + marks],
  ko: ["kr", "korean", marks],
  th: ["thai", "thai", range(0x0e01, 0x0e5b)],
  hi: ["devanagari", "devanagari", range(0x0900, 0x097f)],
};
for (const [lang, [family, part, always]] of Object.entries(fonts)) {
  const from = readFileSync(join(web, `node_modules/@fontsource/noto-sans-${family}/files/noto-sans-${family}-${part}-800-normal.woff`));
  // 英文和数字用 Nunito，这里不要
  const text = [...new Set(Object.values(JSON.parse(readFileSync(join(res, "words", lang + ".json"), "utf8"))).join("") + always)].filter((c) => c > "\u007f").sort().join("");
  const out = await subset(unwrap(from), text);
  writeFileSync(join(res, "fonts", lang + ".ttf"), out);
  console.log(lang, [...text].length, "字", Math.round(out.length / 1024), "KB");
}
