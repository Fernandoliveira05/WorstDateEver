// Shared plumbing for the perf harness: a static server for a production
// build, a headless Chromium and a tiny DevTools Protocol client.
//
// Nothing here talks to the network beyond 127.0.0.1.

import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.gz': 'application/octet-stream',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.svg': 'image/svg+xml'
};

export const sleep = ms => new Promise(done => setTimeout(done, ms));

export async function serveDist(dist, port) {
  const root = resolve(dist);
  if (!existsSync(join(root, 'index.html'))) throw new Error(`${root}/index.html is missing — run \`npm run build\` first`);
  const server = createServer(async (request, response) => {
    let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = normalize(join(root, pathname));
    if (!file.startsWith(root)) { response.statusCode = 403; return response.end(); }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      response.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
      response.setHeader('Content-Length', info.size);
      createReadStream(file).pipe(response);
    } catch {
      response.statusCode = 404;
      response.end('not found');
    }
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

// GPU backends:
//   gl          real GPU through ANGLE/OpenGL (default). Exposes
//               KHR_parallel_shader_compile like desktop Chrome and the Quest
//               browser, so shader compile stalls look like they do on a device.
//   swiftshader CPU rasteriser: reproducible anywhere (CI), but every shader
//               compile is 10-50x slower than on a real driver.
// GPU time is never budgeted: the harness measures main-thread CPU time and the
// renderer counters (draw calls, triangles, programs), which do not depend on
// the backend.
const GPU_FLAGS = {
  // Draft/privileged extensions expose EXT_disjoint_timer_query_webgl2 for GPU frame times.
  gl: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl-draft-extensions', '--enable-privileged-webgl-extensions'],
  vulkan: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
  swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
};

export async function launchChromium(cdpPort, { width = 1280, height = 720, gpu = 'gl' } = {}) {
  if (!GPU_FLAGS[gpu]) throw new Error(`Unknown --gpu ${gpu} (use ${Object.keys(GPU_FLAGS).join(', ')})`);
  const userData = mkdtempSync(join(tmpdir(), 'wde-perf-'));
  const browser = spawn(process.env.CHROMIUM ?? 'chromium', [
    '--headless=new', '--password-store=basic', '--no-sandbox', '--disable-dev-shm-usage',
    ...GPU_FLAGS[gpu],
    '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    // Cold shader caches: every run pays the first-compile cost a player pays.
    '--disable-gpu-program-cache', '--disable-gpu-shader-disk-cache',
    `--window-size=${width},${height}`, `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userData}`, 'about:blank'
  ], { stdio: 'ignore', env: { ...process.env, MESA_SHADER_CACHE_DISABLE: 'true', MESA_GLSL_CACHE_DISABLE: 'true' } });
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch { /* booting */ }
    if (i === 199) throw new Error('Chromium CDP endpoint did not come up');
    await sleep(100);
  }
  return {
    cdpPort,
    close() { browser.kill('SIGTERM'); try { rmSync(userData, { recursive: true, force: true }); } catch { /* best effort */ } }
  };
}

export async function openPage(cdpPort, url, { onLog, preload } = {}) {
  const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Could not create CDP target: ${response.status}`);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 30 });
  let sequence = 0;
  const pending = new Map();
  const logs = [];
  const listeners = new Set();
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.id && pending.has(message.id)) {
      const { resolve: done, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else done(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
      logs.push(text);
      onLog?.(text);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const text = 'EXCEPTION ' + (message.params.exceptionDetails.exception?.description ?? JSON.stringify(message.params.exceptionDetails)).slice(0, 1200);
      logs.push(text);
      onLog?.(text);
    }
    for (const listener of listeners) listener(message);
  });
  await new Promise((done, fail) => { socket.once('open', done); socket.once('error', fail); });
  const send = (method, params = {}) => new Promise((done, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve: done, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error('Page exception: ' + (result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails)).slice(0, 1500));
    return result.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  // Script that must run before any page script (patch WebGL, observers…).
  if (preload) await send('Page.addScriptToEvaluateOnNewDocument', { source: preload });
  await send('Page.navigate', { url });
  return {
    send, evaluate, logs,
    on: listener => listeners.add(listener),
    async waitFor(expression, timeoutMs = 120000, label = expression) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try { if (await evaluate(expression)) return; } catch { /* page still booting */ }
        await sleep(250);
      }
      throw new Error(`Timed out (${timeoutMs} ms) waiting for ${label}`);
    },
    async screenshot() { return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'); },
    async close() { await send('Page.close').catch(() => {}); socket.close(); }
  };
}
