// 量动作顺不顺：node scripts/game/motion.mjs（在 web/ 下跑，十几秒；本机浏览器不在默认位置就设 CHROMIUM）。量的内容见 motion.ts
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  page.on('console', (m) => ['log', 'error'].includes(m.type()) && console.log(m.text()));
  page.on('pageerror', (e) => console.log(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/motion.html`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 90_000 });
} finally {
  await browser.close();
  await server.close();
}
