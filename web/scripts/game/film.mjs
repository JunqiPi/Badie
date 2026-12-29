// 拍一段对打（第一个参数写 hits 就列出 skip 秒内每一拍）：node scripts/game/film.mjs 输出.mp4 秒数 "look=pop&seed=3&view=behind&skip=2"（在 web/ 下跑，要有 ffmpeg；输出写 .jpg 就只拍一张）
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const [out, long = '8', query = ''] = process.argv.slice(2);
const q = new URLSearchParams(query);
const [w, h, fps] = [Number(q.get('w') ?? 720), Number(q.get('h') ?? 1280), Number(q.get('fps') ?? 30)];
const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => { console.log(e.message); process.exit(1); });
  page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600)));
  const open = async () => {
    await page.goto(`${server.resolvedUrls.local[0]}scripts/game/film.html?${q}`);
    await page.waitForFunction(() => document.title === 'ready', null, { timeout: 40_000 });
  };
  await open();
  // find=smash&early=0.7：找到那一拍，从它前面 0.7 秒开始重拍
  if (q.has('find')) {
    const at = await page.evaluate(() => window.found);
    q.set('skip', String(Math.max(0, at - Number(q.get('early') ?? 0.7))));
    q.delete('find');
    await open();
  }
  const shot = async () => Buffer.from((await page.evaluate(() => window.next())).split(',')[1], 'base64');
  // 特写切进来以后拍
  if (q.has('cut')) await page.evaluate(() => { window.cutin(); window.next(10); });
  // info：一帧画多少个三角形、多少次
  if (out === 'info') console.log(await page.evaluate(() => { window.next(3); const { render: r, memory: m } = window.stage.renderer.info; return JSON.stringify({ triangles: r.triangles, calls: r.calls, geometries: m.geometries, textures: m.textures }); }));
  else if (out === 'hits') console.log((await page.evaluate(() => window.hits)).join('\n'));
  else if (/\.jpg$/.test(out)) writeFileSync(out, await shot());
  else {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let i = 0; i < Number(long) * fps; i++) if (!ff.stdin.write(await shot())) await new Promise((r) => ff.stdin.once('drain', r));
    ff.stdin.end();
    await new Promise((r) => ff.on('close', r));
  }
} finally {
  await browser.close();
  await server.close();
}
