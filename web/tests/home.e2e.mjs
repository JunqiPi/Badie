// 首页端到端：没登录打开首页 → 选人、开始小游戏（线上的内容安全策略也生效）→ 发球、球真的飞出去 → 从菜单退出回到首页；
// 地图下面有国家链接；登录过的人看不到这些，还是原来的发现页（app.e2e.mjs 会查）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { base } from './helpers.mjs';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
// 没有显卡的机器画得慢：只数画了多少次，不真画
await context.addInitScript(() => {
  window.drawn = 0;
  // 学 iPhone：开着静音时要声明自己是“播放”才出声；记下声音开着没有
  Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
  window.AudioContext = class extends window.AudioContext { constructor(o) { super(o); window.ear = this; } };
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
// 先选人、选对手，再开始
await page.getByRole('button', { name: /^Play Aino/ }).click({ timeout: 45_000 });
await page.locator('[data-game=play]').waitFor({ timeout: 45_000 });
await page.waitForFunction(() => window.drawn > 100);

assert.equal(await page.evaluate(() => navigator.audioSession.type), 'playback');
// 接了个电话回来（声音被系统停掉）：再碰一下屏幕就又有声音
await page.evaluate(() => window.ear.suspend());

// 等到能发球，往上滑发高远球，球飞出去以后发球的提示就没了
const serve = game.getByText('Your serve');
await serve.waitFor({ timeout: 30_000 });
await page.mouse.move(195, 440);
await page.mouse.down();
await page.mouse.move(198, 350, { steps: 4 });
await page.mouse.up();
await serve.waitFor({ state: 'hidden', timeout: 15_000 });

await page.waitForFunction(() => window.ear.state === 'running');
// 状态说在播、时钟却停了（iPhone 上有）：碰几下屏幕就换一个新的声音通道
await page.evaluate(() => {
  window.old = window.ear;
  Object.defineProperty(window.ear, 'currentTime', { get: () => 1 });
});
for (let i = 0; i < 5; i++) {
  await page.keyboard.press('Shift');
  await page.waitForTimeout(450);
}
await page.waitForFunction(() => window.ear !== window.old && window.ear.state === 'running');
// 关了喇叭：还给手机的静音键管
await game.getByRole('button', { name: 'Turn sound off' }).click();
assert.equal(await page.evaluate(() => navigator.audioSession.type), 'auto');

// 第一次玩先进新手关；跳过就直接打第一场，以后不再出来
await game.getByRole('progressbar', { name: 'How to play' }).waitFor();
await game.getByRole('button', { name: 'Skip' }).click();
await game.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {});
await game.locator('.game-board').waitFor({ timeout: 30_000 });
assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('badie-game')).drilled), true);

await game.getByRole('button', { name: 'Menu' }).click();
await game.getByRole('button', { name: 'Leave the game' }).click();
await page.locator('[data-game=idle]').waitFor();
await page.getByRole('button', { name: 'Play the game' }).waitFor();

await page.getByRole('link', { name: /United Kingdom/ }).first().click();
await page.waitForURL(/\/courts\/gb\/$/);
assert.deepEqual(errors, []);
await browser.close();
console.log('ok: home page game starts, serves and closes; country links work');
