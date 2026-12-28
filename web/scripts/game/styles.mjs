// 发型改了以后重拍捏人界面里的小图：node scripts/game/styles.mjs（在 web/ 下跑，十来秒；本机浏览器不在默认位置就设 CHROMIUM）
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/styles.html`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 90_000 });
  for (const [name, url] of Object.entries(await page.evaluate(() => window.shots))) {
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(`public/game/hair/${name}.webp`, bytes);
    console.log(name, (bytes.length / 1024).toFixed(1), 'KB');
  }
} finally {
  await browser.close();
  await server.close();
}
