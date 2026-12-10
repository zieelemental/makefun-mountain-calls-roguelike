// Takes the entry's screenshots in headless desktop Chrome (Playwright) and verifies the game
// makes no network request while doing it. Reads shots.json, serves game/ on localhost, waits
// for window.__shotReady on each staged scene, and saves a JPEG into screenshots/.
//   node take-shots.mjs [--port 8091]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/lemo-opuscar/node_modules/playwright-core/index.js');

const here = fileURLToPath(new URL('.', import.meta.url));
const gameRoot = resolve(join(here, 'game'));
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
const portIndex = process.argv.indexOf('--port');
const port = portIndex === -1 ? 8091 : Number(process.argv[portIndex + 1]) || 8091;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(gameRoot, normalize(pathname)));
  if (file !== gameRoot && !file.startsWith(gameRoot + sep)) { res.writeHead(403).end(); return; }
  try {
    const size = statSync(file).size;
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': size });
    readFileSync(file);
    res.end(readFileSync(file));
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(port, '127.0.0.1', r));

const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const external = [];
const errors = [];
page.on('request', (req) => {
  if (!req.url().startsWith(`http://localhost:${port}`) && !req.url().startsWith('data:')) {
    external.push(req.url());
  }
});
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (err) => errors.push(String(err)));

for (const shot of shots) {
  await page.goto(`http://localhost:${port}/${shot.query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, { timeout: 30000 });
  const out = join(here, 'screenshots', shot.name);
  await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
  const bytes = statSync(out).size;
  console.log(`${shot.name}: ${bytes} bytes${bytes > 262144 ? '  OVER 256 KiB!' : ''}`);
}
console.log(`external requests: ${external.length}`, external);
console.log(`console/page errors: ${errors.length}`, errors);
await browser.close();
server.close();
