// 从网页版的代码里导出场馆、球拍、羽毛球：node props.mjs [classic|pop]   两种画风各一份，不写就都导。（要先在 web/ 下装好依赖；浏览器路径用环境变量 CHROMIUM 给）
import fs from 'node:fs';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const web = path.resolve(here, '../../web');
const from = (p) => import(pathToFileURL(path.join(web, 'node_modules', p)).href);
const { build } = await from('vite/dist/node/index.js');
const { chromium } = await from('playwright/index.mjs');
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'badie-props-'));
await build({ configFile: false, root: path.join(here, 'props'), base: './', publicDir: false, logLevel: 'error', resolve: { alias: { game: path.join(web, 'src/game'), 'three/addons': path.join(web, 'node_modules/three/examples/jsm'), three: path.join(web, 'node_modules/three') } }, build: { outDir: dist, emptyOutDir: true, target: 'esnext', minify: false } });

const roots = { '/game/': path.join(web, 'public/game/'), '/font/': path.resolve(here, '../Assets/Game/Resources/fonts/') + path.sep };
const type = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((q, s) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  const at = Object.keys(roots).find((k) => p.startsWith(k));
  const f = at ? path.join(roots[at], path.basename(p)) : path.join(dist, p === '/' ? 'index.html' : path.normalize(p));
  fs.readFile(f, (e, d) => (e ? s.writeHead(404).end() : s.writeHead(200, { 'content-type': type[path.extname(f)] ?? 'application/octet-stream' }).end(d)));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const look of process.argv[2] ? [process.argv[2]] : ['classic', 'pop']) await take(look);
} finally {
  await browser.close();
  server.close();
  fs.rmSync(dist, { recursive: true, force: true });
}

async function take(look) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e.message); process.exitCode = 1; });
  await page.goto(`http://127.0.0.1:${server.address().port}/?look=${look}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 45000 });
  const files = await page.evaluate(() => window.files);
  const out = path.resolve(here, '../Assets/Game/Resources/art');
  fs.mkdirSync(out, { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    // 两种画风里一样的（地上的字、锦旗）只留一份
    if (look === 'pop' && ['word', 'pennants'].includes(name)) continue;
    const own = look === 'pop' && ['boards', 'props.bytes'].includes(name) ? name.replace(/^\w+/, '$&-pop') : name;
    const f = path.join(out, own.includes('.') ? own : `${own}.png`);
    const raw = Buffer.from(data, 'base64');
    fs.writeFileSync(f, name.endsWith('.bytes') ? gzipSync(raw, { level: 9 }) : raw);
    console.log(path.basename(f), fs.statSync(f).size);
  }
  const head = await page.evaluate(() => window.head);
  for (const m of head.meshes) console.log(m.name, m.verts, '点', m.indices / 3, '三角形');
  console.log('观众', head.fans, '环境光', head.ambient.map((x) => x.toFixed(3)).join(' '));
  await page.close();
}
