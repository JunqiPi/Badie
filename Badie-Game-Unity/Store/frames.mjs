// 商店截图：给画面配上标题和底色。node Store/frames.mjs 画面目录 输出目录 [只做哪种语言]
// 画面目录里是 iphone/<语言>/1.png…7.png 和 ipad/<语言>/…；输出一样的目录，1320×2868 和 2064×2752 的 jpg
import { mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), web = join(here, "../../web/");
const { chromium } = createRequire(web)("playwright");
const [from, to, only] = process.argv.slice(2).map((p, i) => (i < 2 ? resolve(p) : p));
const words = JSON.parse(readFileSync(join(here, "listing.json"), "utf8"));
const INK = "#17140f", YELLOW = "#ffd322", PINK = "#ff5a9d", NIGHT = "#3d1c8f", COURT = "#0b86b8", MINT = "#7ff0c0", VIOLET = "#a236d5", CREAM = "#fff6e8";
// 底色、斜着的那一块、标题的字、色块、色块里的字：和新画风的按钮、球馆是一套颜色
const looks = [
  [NIGHT, PINK, CREAM, YELLOW, INK],
  [YELLOW, PINK, INK, INK, YELLOW],
  [PINK, YELLOW, INK, INK, CREAM],
  [COURT, NIGHT, CREAM, YELLOW, INK],
  [MINT, VIOLET, INK, PINK, INK],
  [VIOLET, YELLOW, CREAM, INK, YELLOW],
  [NIGHT, YELLOW, CREAM, PINK, INK],
];
const sizes = { iphone: [1320, 2868, 1], ipad: [2064, 2752, 1.35] };
const url = (p) => pathToFileURL(p).href;
const face = (name, dir, part) => `@font-face{font-family:"${name}";font-weight:900;src:url("${url(join(web, `node_modules/@fontsource/${dir}/files/${dir}-${part}`))}.woff2")}`;
const noto = { "zh-Hans": ["noto-sans-sc", "chinese-simplified"], "zh-Hant": ["noto-sans-tc", "chinese-traditional"], ja: ["noto-sans-jp", "japanese"], ko: ["noto-sans-kr", "korean"], th: ["noto-sans-thai", "thai"], hi: ["noto-sans-devanagari", "devanagari"] };

function page(size, lang, i, picture) {
  const [w, h, k] = sizes[size], [ground, slash, ink, slab, on] = looks[i], tall = ["th", "hi"].includes(lang);
  const rim = ground === INK ? YELLOW : INK;
  const caption = words[lang].captions[i];
  // *…* 是色块；色块里换行就拆成两块
  let inside = false;
  const lines = caption.split("|").map((line) => line.split("*").map((s, n) => {
    if (n) inside = !inside;
    return s.trim() ? (inside ? `<b><i>${s.trim()}</i></b>` : `<span>${s.trim()}</span>`) : "";
  }).join(" "));
  const up = i % 2 ? -1 : 1, pw = size === "ipad" ? w * 0.74 : w * 0.8;
  return `<!doctype html><meta charset=utf-8><style>
${face("N", "nunito", "latin-900-normal")}${face("N", "nunito", "latin-ext-900-normal")}${face("N", "nunito", "vietnamese-900-normal")}
${noto[lang] ? face("L", noto[lang][0], `${noto[lang][1]}-800-normal`) : ""}
*{margin:0;box-sizing:border-box}
body{width:${w}px;height:${h}px;overflow:hidden;position:relative;background:${ground};font-family:N,L;font-weight:900;color:${ink}}
.slash{position:absolute;left:-10%;width:120%;top:${h * 0.5}px;height:${h}px;background:${slash};transform:skewY(${-9 * up}deg);border-top:${16 * k}px solid ${INK}}
.dots{position:absolute;inset:0 0 55% 0;background:radial-gradient(circle,${ink}22 32%,transparent 34%) 0 0/${44 * k}px ${44 * k}px;mask:linear-gradient(${up > 0 ? 100 : 260}deg,#000,transparent 55%)}
h1{position:absolute;left:0;right:0;top:${h * 0.045}px;height:${h * 0.175}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${(tall ? 26 : 14) * k}px;font-size:${148 * k}px;line-height:${tall ? 1.3 : 1.08};letter-spacing:${noto[lang] ? 0 : -0.015}em;white-space:nowrap}
h1 div{display:flex;gap:.25em;align-items:center}
b{background:${slab};color:${on};padding:${tall ? "0 .24em" : ".02em .24em .06em"};transform:skewX(-9deg)}
b i{display:block;font-style:normal;transform:skewX(9deg)}
.phone{position:absolute;left:${(w - pw) / 2}px;width:${pw}px;top:${h * 0.245}px;border:${18 * k}px solid ${rim};border-bottom:0;border-radius:${(size === "ipad" ? 60 : 116) * k}px ${(size === "ipad" ? 60 : 116) * k}px 0 0;overflow:hidden;box-shadow:${22 * k}px ${22 * k}px 0 ${INK}}
.phone img{display:block;width:100%}
</style><body><div class=slash></div><div class=dots></div><h1>${lines.map((l) => `<div>${l}</div>`).join("")}</h1><div class=phone><img src="${url(picture)}"></div>
<script>document.fonts.ready.then(()=>{const h=document.querySelector("h1");const most=Math.max(...[...h.children].map(c=>[...c.children].reduce((a,x)=>a+x.offsetWidth,0)+(c.children.length-1)*37));const room=${w * 0.87};if(most>room)h.style.fontSize=${148 * k}*room/most+"px";document.title="ok"})</script>`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
for (const size of Object.keys(sizes)) {
  if (!existsSync(join(from, size))) continue;
  const [width, height] = sizes[size], tab = await browser.newPage({ viewport: { width, height } });
  // file:// 的页面才读得到本机的图和字体
  await tab.goto(url(join(here, "listing.json")));
  for (const lang of readdirSync(join(from, size)).filter((l) => !only || l === only)) {
    mkdirSync(join(to, size, lang), { recursive: true });
    for (const f of readdirSync(join(from, size, lang)).filter((f) => /^\d\.png$/.test(f))) {
      const i = +f[0] - 1;
      await tab.setContent(page(size, lang, i, join(from, size, lang, f)), { waitUntil: "load" });
      await tab.waitForFunction(() => document.title === "ok" && [...document.fonts].some((x) => x.status === "loaded"));
      await tab.screenshot({ path: join(to, size, lang, `${i + 1}.jpg`), type: "jpeg", quality: 92 });
    }
    console.log(size, lang);
  }
}
await browser.close();
