// 界面翻译：代码里每个 t('…')、定级题、服务器错误提示和静态页面的 data-t 在所有语言里都有译文，占位符一致；单复数按语言规则选
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { archetypeInfo, axisNames, questions } from '../src/app/assessment.ts';
import { faq } from '../src/app/faq.ts';
import { RACKETS, SHIRTS, SHOES } from '../src/game/kit.ts';
import { STRINGS } from '../src/game/strings.ts';
import { BACK_NAMES, BODY_GROUPS, BUILDS, FRONT_NAMES } from '../src/game/features.ts';
import { OPPONENTS, ROSTER } from '../src/game/roster.ts';
import { because, controls, lessons, ratingName, strokeName, tips } from '../src/game/words.ts';
import { languages, pathInLanguage, t, withoutLanguagePrefix } from '../src/app/i18n.ts';

const app = new URL('../src/app/', import.meta.url);
const sources = (dir: URL, pattern: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => pattern.test(f)).map((f) => readFileSync(new URL(f, dir), 'utf8'));
/** 源码里的 '\n' 是换行，译文文件里存的也是换行 */
const unescape = (text: string) => text.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
const pages = ['pages', 'components', 'layouts'].flatMap((dir) => sources(new URL(`../src/${dir}/`, import.meta.url), /\.astro$/));
const keys = new Set([
  ...sources(app, /\.tsx?$/).flatMap((code) => [...code.matchAll(/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g)].map((m) => unescape(m[1]))),
  // 定级题的题目和选项写在数组里，翻译时才传给 t()，上面扫不到
  ...questions.flatMap((q) => [q.title, q.hint, ...q.options.map((o) => o.text)]),
  // 打法的名字、一句话和六项能力的名字（等级卡片上用）
  ...Object.values(archetypeInfo).flatMap((a) => [a.name, a.line]),
  ...Object.values(axisNames),
  // 关于页的常见问题
  ...faq.flatMap((f) => [f.q, f.a]),
  // 服务器错误的提示也一样（supabase.ts 里的 problems）
  ...[...readFileSync(new URL('supabase.ts', app), 'utf8').match(/const problems[^]*?\n\};/)![0].matchAll(/: '((?:[^'\\\n]|\\.)*)',?$/gm)]
    .map((m) => unescape(m[1])),
  // 静态页面（球馆目录）在浏览器里按 data-t 翻译
  ...pages.flatMap((code) => [...code.matchAll(/\bdata-t(?:-placeholder|-label)?="([^"]+)"/g)].map((m) => m[1])),
  // 首页、等级表、每一档的页面、安卓下载页和分享预览图有 10 种语言，构建时用 t('…') 翻译
  ...['[lang]/index.astro', '[lang]/levels/index.astro', '[...lang]/levels/[tier].astro', '[...lang]/android/index.astro', 'og/levels/[lang]/[tier].png.ts']
    .map((file) => readFileSync(new URL(`../src/pages/${file}`, import.meta.url), 'utf8'))
    .flatMap((code) => [...code.matchAll(/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g)].map((m) => unescape(m[1]))),
  // 小游戏：对手的城市和打法、能选的球员、每一分的点评、球路名字、教学、操作说明；名字里只有“李”“程”要翻
  ...OPPONENTS.flatMap((r) => [r.city, r.line]), ...ROSTER.map((p) => p.line), 'Li', 'Cheng', ...[...RACKETS, ...STRINGS, ...SHOES].flatMap((x) => [x.name, x.line]), ...SHIRTS.map((x) => x.name),
  'Skin', 'Hair color', 'Hair', 'Eyes', 'Eyebrows', 'Mouth', 'Accessories', 'Face', 'Body', ...Object.values(FRONT_NAMES), ...Object.values(BACK_NAMES), ...BUILDS.map(([name]) => name), ...BODY_GROUPS.flatMap(([name, , sliders]) => [name, ...sliders.map(([, label]) => label)]), ...Object.values(because).flat(), ...Object.values(strokeName), ...Object.values(ratingName),
  ...Object.values(lessons), ...tips.flat(), ...controls.map(([, text]) => text),
  // 每一档页面上 −、基础、+ 的意思
  'Just reached this level; some strokes aren’t consistent yet', 'Consistently does everything at this level', 'Solid at this level, with some next-level skills',
]);
const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();

for (const [code] of languages.filter(([code]) => code !== 'en')) {
  test(`${code}：每句都有译文，占位符和原文一致`, () => {
    const catalog: Record<string, string> = JSON.parse(readFileSync(new URL(`locales/${code}.json`, app), 'utf8'));
    for (const key of keys) {
      assert.ok(catalog[key]?.trim(), `缺少译文：${key}`);
      assert.deepEqual(placeholders(catalog[key]), placeholders(key), `占位符不一致：${key}`);
      if (!key.includes('|')) assert.ok(!catalog[key].includes('|'), `多了单复数分隔符：${key}`);
    }
  });
}

// 中文版静态页面（/zh/…）在构建时翻译：页面和 src/lib 里 t('…') 用到的文字都要有简体中文
test('中文版静态页面用到的文字都有简体中文', () => {
  const catalog: Record<string, string> = JSON.parse(readFileSync(new URL('locales/zh-Hans.json', app), 'utf8'));
  const code = pages.join('\n');
  for (const [, key] of code.matchAll(/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g)) assert.ok(catalog[unescape(key)]?.trim(), `缺少简体中文：${unescape(key)}`);
});

test('英文按数量选单复数，并填入参数', () => {
  assert.equal(t('{n} game|{n} games', { n: 1 }), '1 game');
  assert.equal(t('{n} game|{n} games', { n: 3 }), '3 games');
  assert.equal(t('Courts near {place}', { place: 'Irvine' }), 'Courts near Irvine');
  assert.equal(t('Not translated yet'), 'Not translated yet');
});

test('静态页面上换语言：有那种语言的版本就去那一版，没有就回英文版', () => {
  assert.equal(pathInLanguage('/ja/levels/4-plus/', 'ja', 'ko'), '/ko/levels/4-plus/');
  assert.equal(pathInLanguage('/ja/', 'ja', 'en'), '/');
  assert.equal(pathInLanguage('/zh/', 'zh-Hans', 'zh-Hant'), '/zh-hant/');
  assert.equal(pathInLanguage('/zh-hant/levels/', 'zh-Hant', 'zh-Hans'), '/zh/levels/');
  // 关于、球馆目录只有英文和简体中文
  assert.equal(pathInLanguage('/zh/courts/us/', 'zh-Hans', 'ja'), '/courts/us/');
  assert.equal(pathInLanguage('/zh/about/', 'zh-Hans', 'en'), '/about/');
  // 安卓下载页有 10 种语言
  assert.equal(pathInLanguage('/android/', 'en', 'ja'), '/ja/android/');
  assert.equal(pathInLanguage('/zh/android/', 'zh-Hans', 'en'), '/android/');
});

test('去掉地址开头的语言前缀', () => {
  assert.equal(withoutLanguagePrefix('/zh/levels/'), '/levels/');
  assert.equal(withoutLanguagePrefix('/zh-hant/levels/4-plus/'), '/levels/4-plus/');
  assert.equal(withoutLanguagePrefix('/ja/'), '/');
  assert.equal(withoutLanguagePrefix('/levels/'), '/levels/');
  // “/zhongshan/” 不是语言前缀
  assert.equal(withoutLanguagePrefix('/courts/zh/'), '/courts/zh/');
});
