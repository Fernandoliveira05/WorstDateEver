#!/usr/bin/env node
// Render character QA images with headless Chromium (one browser at a time).
//   node tools/character-qa/render.mjs <out.png> "mode=lineup&fit=bbox" [width height]
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.wasm': 'application/wasm' };
const [out, query = 'mode=lineup', width = '1600', height = '700'] = process.argv.slice(2);

const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = normalize(join(ROOT, pathname));
  if (!file.startsWith(ROOT)) { response.statusCode = 403; return response.end(); }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    response.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(response);
  } catch { response.statusCode = 404; response.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const browser = await launchChromium(9700 + Math.floor(Math.random() * 90), { width: +width, height: +height, gpu: 'swiftshader' });
try {
  const page = await openPage(browser.cdpPort,
    `http://127.0.0.1:${server.address().port}/tools/character-qa/lineup.html?${query}`, { onLog: text => console.log('[page]', text) });
  await page.waitFor('window.__ready === true || !!window.__error', 180000, 'render');
  const error = await page.evaluate('window.__error ?? null');
  if (error) throw new Error(error);
  await sleep(200);
  await writeFile(out, await page.screenshot());
  console.log('wrote', out);
  await page.close();
} finally {
  browser.close();
  server.close();
}
