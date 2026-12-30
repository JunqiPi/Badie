// 把全部球拍排成一张图：node scripts/game/rackets.mjs 输出.png（在 web/ 下跑；本机浏览器不在默认位置就设 CHROMIUM）
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log(e.message));
  page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 1500)));
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/rackets.html?look=pop`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60_000 });
  writeFileSync(process.argv[2], Buffer.from((await page.evaluate(() => window.shot)).split(',')[1], 'base64'));
  console.log(await page.evaluate(() => window.count));
} finally {
  await browser.close();
  await server.close();
}
