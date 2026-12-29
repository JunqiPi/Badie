// 界面文字：C# 里写英文原文，这里从网页的译文里只挑用得到的，抄到 Resources/words/。
// 网页没有、手机版自己要的句子写在 Tools/words.json：{ "英文": { "zh-Hans": "…", … } }
// 用法：node Tools/words.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const game = join(here, "../Assets/Game"), web = join(here, "../../web/src/app/locales");
// 各写各的：words.json、words-*.json 都算
const own = Object.assign({}, ...readdirSync(here).filter((f) => /^words(-\w+)?\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(here, f), "utf8"))));
const text = (dir) => readdirSync(join(game, dir)).filter((f) => f.endsWith(".cs")).map((f) => readFileSync(join(game, dir, f), "utf8")).join("\n");
const strings = (code) => new Set([...code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1].replace(/\\'/g, "'")}"`)));
const app = text("App");
const used = new Set([...strings(app), ...strings(text("Rules"))]);
/** 直接写在 Say(…) 里的，每种语言都必须有 */
const said = new Set([...app.matchAll(/\bSay\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));

mkdirSync(join(game, "Resources/words"), { recursive: true });
let bad = 0;
for (const f of readdirSync(web)) {
  const lang = f.replace(".json", "");
  const from = JSON.parse(readFileSync(join(web, f), "utf8"));
  const out = {};
  for (const k of [...used].sort()) if (own[k]?.[lang] ?? from[k]) out[k] = own[k]?.[lang] ?? from[k];
  for (const k of said) if (!out[k]) { console.log(`${lang} 缺：${k}`); bad++; }
  writeFileSync(join(game, "Resources/words", f), JSON.stringify(out, null, 1) + "\n");
  if (lang === "zh-Hans") console.log(`${Object.keys(out).length} 句`);
}
process.exit(bad ? 1 : 0);
