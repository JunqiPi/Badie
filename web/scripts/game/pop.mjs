// 拍潮玩人物的几个角度：node scripts/game/pop.mjs 输出文件夹 "who=boy&look={…}"（在 web/ 下跑）
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  // 页面一出错就停，不干等
  page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 900)));
  page.on('pageerror', (e) => { console.log(e.message, e.stack); process.exit(1); });
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/pop.html?${process.argv[3] ?? ""}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 40_000 });
  for (const [name, url] of Object.entries(await page.evaluate(() => window.shots))) {
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(`${process.argv[2]}/${name}.png`, bytes);
    console.log(name, (bytes.length / 1024).toFixed(1), 'KB');
  }
} finally {
  await browser.close();
  await server.close();
}
