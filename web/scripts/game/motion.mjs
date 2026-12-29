// 量动作顺不顺：node scripts/game/motion.mjs（在 web/ 下跑，十几秒；本机浏览器不在默认位置就设 CHROMIUM）。量的内容见 motion.ts。加 flow 量脚步：和真人比；前面写 LOOK=pop 量新人物，回位有没有站住、步子有没有飘（flow why 列出对不上的）
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  page.on('console', (m) => ['log', 'error'].includes(m.type()) && console.log(m.text()));
  page.on('pageerror', (e) => console.log(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}scripts/game/${process.argv[2] ?? 'motion'}.html${process.env.LOOK ? `?look=${process.env.LOOK}` : ''}${process.argv[3] ? `#${process.argv[3]}` : ''}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 90_000 });
} finally {
  await browser.close();
  await server.close();
}
