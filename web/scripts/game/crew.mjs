// 全部球员的合影：node scripts/game/crew.mjs 输出.png "who=li,tom&w=300&h=600"（在 web/ 下跑）
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600)));
  page.on('pageerror', (e) => { console.log(e.stack); process.exit(1); });
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/crew.html?look=pop&${process.argv[3] ?? ''}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 50_000 });
  writeFileSync(process.argv[2], Buffer.from((await page.evaluate(() => window.sheet)).split(',')[1], 'base64'));
} finally {
  await browser.close();
  await server.close();
}
