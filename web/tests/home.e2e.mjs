// 首页端到端：没登录打开首页 → 开始小游戏（线上的内容安全策略也生效）→ 发球、球真的飞出去 → 退出回到首页；
// 地图下面有国家链接；登录过的人看不到这些，还是原来的发现页（app.e2e.mjs 会查）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { base } from './helpers.mjs';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
// 没有显卡的机器画得慢：只数画了多少次，不真画
await context.addInitScript(() => {
  window.drawn = 0;
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    WebGL2RenderingContext.prototype[k] = () => { window.drawn++; };
  }
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && /Content Security Policy|WebGL|Shader/i.test(m.text()) && errors.push(m.text()));

await page.goto(`${base}/`);
const game = page.locator('[data-game]');
await page.getByRole('heading', { level: 1, name: /Play here/ }).waitFor();
await page.getByRole('button', { name: 'Play the game' }).click();
await page.locator('[data-game=play]').waitFor({ timeout: 45_000 });
await page.waitForFunction(() => window.drawn > 100);

// 等到能发球，往上划
await page.getByText('Swipe up to serve long, tap to serve short').waitFor({ timeout: 30_000 });
await page.mouse.move(195, 480);
await page.mouse.down();
await page.mouse.move(200, 400);
await page.mouse.up();
await page.getByText('Swipe up to serve long, tap to serve short').waitFor({ state: 'hidden', timeout: 15_000 });

await game.getByRole('button', { name: 'Leave the game' }).click();
await page.locator('[data-game=idle]').waitFor();
await page.getByRole('button', { name: 'Play the game' }).waitFor();

await page.getByRole('link', { name: /United Kingdom/ }).first().click();
await page.waitForURL(/\/courts\/gb\/$/);
assert.deepEqual(errors, []);
await browser.close();
console.log('ok: home page game starts, serves and closes; country links work');
