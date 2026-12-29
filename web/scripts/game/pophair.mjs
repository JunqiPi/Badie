// 拍潮玩发型的大表：node scripts/game/pophair.mjs 输出.jpg "show=curls:curls,crumb:short&size=230&across=2&tip=%23fed9b8"（在 web/ 下跑）
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const [out, query = ''] = process.argv.slice(2);
const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.log(e.message); process.exit(1); });
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/pophair.html?look=pop&${query}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60_000 });
  writeFileSync(out, Buffer.from((await page.evaluate(() => window.sheet)).split(',')[1], 'base64'));
} finally {
  await browser.close();
  await server.close();
}
