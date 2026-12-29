// 商店截图：第一张是主视觉，后面六张是游戏画面＋冲出画框的人物。人物和主视觉在 art/（怎么画的见 docs/character-art.md）。node Store/frames.mjs 画面目录 输出目录 [只做哪种语言]
// 画面目录里是 iphone/<语言>/1.png…7.png 和 ipad/<语言>/…；输出一样的目录，1320×2868 和 2064×2752 的 jpg
import { mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), web = join(here, "../../web/");
const { chromium } = createRequire(web)("playwright");
const [from, to, only] = process.argv.slice(2).map((p, i) => (i < 2 ? resolve(p) : p));
const words = JSON.parse(readFileSync(join(here, "listing.json"), "utf8"));
const INK = "#17140f", YELLOW = "#ffd322", PINK = "#ff5a9d", NIGHT = "#3d1c8f", COURT = "#0b86b8", MINT = "#7ff0c0", VIOLET = "#a236d5", CREAM = "#fff6e8", ORANGE = "#ff8000";
/* 第一张是主视觉（五个人＋标题字 art/logo.png，用抠好的人物摆的）。后面六张：一个人物冲出画面框，一张一种颜色。
   ground/ray 两块平的底色，tone 人物后面错开的那层影子和框边，face/deep 标题的字面和厚度，who 哪张人物，
   side 人在左还是右，tall 人有多高（占整张），x/y 人往里挪、往下沉多少，from 画面从上往下多少开始截 */
const looks = [
  null,
  { ground: "#ffb300", ray: YELLOW, tone: PINK, face: CREAM, deep: NIGHT, who: "boy", side: 1, tall: 0.57, x: 0, y: -0.012, from: 0.14 },
  { ground: "#e93f86", ray: PINK, tone: YELLOW, face: YELLOW, deep: NIGHT, who: "girl_smash", side: -1, tall: 0.6, x: -0.03, y: -0.006, from: 0.1 },
  { ground: "#0a6f9b", ray: COURT, tone: PINK, face: YELLOW, deep: NIGHT, who: "nok", side: 1, tall: 0.53, x: -0.01, y: -0.012, from: 0.03 },
  { ground: "#5fd8a6", ray: MINT, tone: VIOLET, face: YELLOW, deep: NIGHT, who: "yang", side: -1, tall: 0.57, x: -0.03, y: -0.012, from: 0.05 },
  { ground: "#8a2bbb", ray: VIOLET, tone: MINT, face: YELLOW, deep: INK, who: "miao", side: 1, tall: 0.56, x: -0.07, y: -0.012, from: 0.36 },
  { ground: "#2c1270", ray: NIGHT, tone: YELLOW, face: YELLOW, deep: PINK, who: "li", side: -1, tall: 0.6, x: -0.01, y: -0.012, from: 0.12 },
];
const sizes = { iphone: [1320, 2868, 1], ipad: [2064, 2752, 1.35] };
const url = (p) => pathToFileURL(p).href;
const face = (name, dir, part) => `@font-face{font-family:"${name}";font-weight:900;src:url("${url(join(web, `node_modules/@fontsource/${dir}/files/${dir}-${part}`))}.woff2")}`;
const noto = { "zh-Hans": ["noto-sans-sc", "chinese-simplified"], "zh-Hant": ["noto-sans-tc", "chinese-traditional"], ja: ["noto-sans-jp", "japanese"], ko: ["noto-sans-kr", "korean"], th: ["noto-sans-thai", "thai"], hi: ["noto-sans-devanagari", "devanagari"] };

/** 标题：*…* 里的字大一号、换颜色 */
function title(lang, i) {
  let inside = false;
  return words[lang].captions[i].split("|").map((line) => `<div>${line.split("*").map((s, n) => {
    if (n) inside = !inside;
    return s.trim() ? `<span class="${inside ? "big" : "small"}" data-t="${s.trim()}">${s.trim()}</span>` : "";
  }).join(" ")}</div>`).join("");
}

function page(size, lang, i, picture) {
  const [w, h, k] = sizes[size], pad = size === "ipad", o = looks[i], tall = ["th", "hi"].includes(lang);
  const art = (name) => url(join(here, "art", `${name}.png`));
  const base = `
${face("N", "nunito", "latin-900-normal")}${face("N", "nunito", "latin-ext-900-normal")}${face("N", "nunito", "vietnamese-900-normal")}
${noto[lang] ? face("L", noto[lang][0], `${noto[lang][1]}-800-normal`) : ""}
*{margin:0;box-sizing:border-box}
body{width:${w}px;height:${h}px;overflow:hidden;position:relative;font-family:N,L;font-weight:900}
h1{position:absolute;left:0;right:0;display:flex;flex-direction:column;align-items:center;font-size:${150 * k}px;line-height:${tall ? 1.32 : 1.02};letter-spacing:${noto[lang] ? 0 : -0.02}em;white-space:nowrap;transform:rotate(-4deg) skewX(-7deg)}
h1 div{display:flex;gap:.22em;align-items:baseline}
h1 span{position:relative;z-index:1;-webkit-text-stroke:.2em ${INK};paint-order:stroke fill;stroke-linejoin:round}
.big{font-size:1.28em}
.small{font-size:.86em}`;
  const fit = `<script>document.fonts.ready.then(()=>{const h=document.querySelector("h1");if(h){const most=Math.max(...[...h.children].map(c=>[...c.children].reduce((a,x)=>a+x.offsetWidth,0)+(c.children.length-1)*37));const room=${w * 0.84};h.style.fontSize=Math.min(${(pad ? 160 : 250) * k},${150 * k}*room/most)+"px"}Promise.all([...document.images].map(m=>m.decode().catch(()=>{}))).then(()=>{document.title="ok"})})</script>`;
  // 第一张：五个人和标题字，没有游戏画面。[谁, 中心在横向哪里, 脚在哪里, 多高]，都是占整张的几分之几
  if (!o) {
    const crowd = pad ? [["li", 0.7, 0.5, 0.47], ["nok", 0.27, 0.47, 0.4], ["yang", 0.87, 0.71, 0.5], ["boy", 0.12, 0.7, 0.46], ["girl_smash", 0.5, 0.765, 0.56]]
      : [["li", 0.68, 0.47, 0.44], ["nok", 0.33, 0.47, 0.38], ["yang", 0.87, 0.65, 0.42], ["boy", 0.14, 0.61, 0.4], ["girl_smash", 0.53, 0.745, 0.5]];
    return `<!doctype html><meta charset=utf-8><style>${base}
body{background:linear-gradient(172deg,${NIGHT} 0 47%,${COURT} 47% 100%)}
.band{position:absolute;left:-10%;right:-10%;top:${h * 0.13}px;height:${h * 0.2}px;background:${PINK};transform:rotate(-8deg)}
.foot{position:absolute;left:-10%;right:-10%;top:${h * 0.745}px;bottom:-10%;background:${"#2c1270"};transform:rotate(-3deg)}
.who{position:absolute;transform:translateX(-50%)}
.logo{position:absolute;left:50%;transform:translateX(-50%);width:${pad ? 58 : 86}%;bottom:${pad ? 5.2 : 6.4}%}
h1{bottom:${h * (pad ? 0.018 : 0.026)}px;font-size:${84 * k}px;flex-direction:row;justify-content:center;gap:.25em;transform:none}
h1 .big{color:${YELLOW};font-size:1em} h1 .small{color:${CREAM};font-size:1em}
</style><body><div class=band></div>${crowd.map(([n, x, y, t], q) => `${q === 4 ? "<div class=foot></div>" : ""}<img class=who src="${art(n)}" style="left:${x * 100}%;bottom:${(1 - y) * 100}%;height:${t * 100}%">`).join("")}<img class=logo src="${art("logo")}"><h1>${title(lang, i)}</h1>
<script>document.fonts.ready.then(()=>{const h=document.querySelector("h1");const most=[...h.children].reduce((a,x)=>a+x.offsetWidth,0)+40;const room=${w * 0.88};if(most>room)h.style.fontSize=${84 * k}*room/most+"px";Promise.all([...document.images].map(m=>m.decode().catch(()=>{}))).then(()=>{document.title="ok"})})</script>`;
  }
  const pw = w * (pad ? 0.74 : 0.86), ph = h * (pad ? 0.62 : 0.6), left = o.side > 0 ? -w * 0.02 : w * 1.02 - pw;
  return `<!doctype html><meta charset=utf-8><style>${base}
body{background:linear-gradient(${o.side > 0 ? 108 : 252}deg,${o.ground} 0 58%,${o.ray} 58%)}
h1{top:0;height:${h * 0.225}px;justify-content:center}
h1 .big{color:${o.face};text-shadow:0 ${0.045}em 0 ${INK}}
h1 .small{color:#fff}
h1 span::after{content:attr(data-t);position:absolute;left:.05em;top:.075em;z-index:-1;color:${o.deep};-webkit-text-stroke:.2em ${o.deep}}
.shot{position:absolute;left:${left}px;width:${pw}px;top:${h * (tall ? 0.235 : 0.215)}px;height:${ph}px;transform:rotate(${-3.5 * o.side}deg);background:${INK};box-shadow:${26 * k * -o.side}px ${26 * k}px 0 ${o.tone},${26 * k * -o.side}px ${26 * k}px 0 ${12 * k}px ${INK};padding:${16 * k}px;border-radius:${34 * k}px}
.shot div{width:100%;height:100%;overflow:hidden;border-radius:${22 * k}px}
.shot img{display:block;width:100%;margin-top:${-o.from * 100}%}
.who{position:absolute;${o.side > 0 ? "right" : "left"}:${o.x * 100}%;bottom:${-o.y * 100}%;height:${o.tall * 100}%;filter:drop-shadow(${-24 * k * o.side}px ${10 * k}px 0 ${o.tone}) drop-shadow(0 0 0 ${INK})}
</style><body><div class=shot><div><img src="${url(picture)}"></div></div><img class=who src="${art(o.who)}"><h1>${title(lang, i)}</h1>${fit}`;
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
