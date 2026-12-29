// 一帧有多重：node scripts/game/weigh.mjs（在 web/ 下跑）。用软件渲染画新旧两种画风，比每帧几毫秒。只看倍数，不是手机上的真数字
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  for (const look of ['', 'pop']) {
    const page = await browser.newPage();
    await page.goto(`${server.resolvedUrls.local[0]}scripts/game/film.html?look=${look}&w=390&h=844&seed=3&skip=2${process.argv[2] ?? ''}`);
    await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60_000 });
    const ms = await page.evaluate(() => {
      const { renderer: r } = window.stage;
      const gl = r.getContext();
      const one = new Uint8Array(4);
      const time = [];
      for (let i = 0; i < 14; i++) {
        const from = performance.now();
        window.stage.tick(1 / 60);
        const mid = performance.now();
        window.stage.render();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one);
        if (i > 3) time.push([mid - from, performance.now() - mid]);
      }
      return [0, 1].map((k) => time.map((t) => t[k]).sort((a, b) => a - b)[5].toFixed(1));
    });
    console.log(look || '旧', `算动作 ${ms[0]} 毫秒，画 ${ms[1]} 毫秒`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
