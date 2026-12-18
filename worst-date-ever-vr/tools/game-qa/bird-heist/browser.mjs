// Headless Chromium + static server for the bird-heist smoke and scene test.
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import WebSocket from 'ws';

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ktx2': 'image/ktx2', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};

export async function freePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

/** Serve a built `dist` folder. Unknown paths fall back to index.html (SPA). */
export async function serveDist(dist) {
  const port = await freePort();
  const server = createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://x');
      let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      let file = join(dist, path);
      if (!file.startsWith(dist)) { response.writeHead(403).end(); return; }
      const info = await stat(file).catch(() => null);
      if (!info || info.isDirectory()) file = info ? join(file, 'index.html') : join(dist, 'index.html');
      if (!info && extname(path)) { response.writeHead(404).end('not found'); return; }
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      response.end(body);
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${port}/`, close: () => new Promise(resolve => server.close(resolve)) };
}

export async function launchChromium({ width = 1280, height = 720 } = {}) {
  const binary = process.env.WDE_CHROMIUM || 'chromium';
  const port = await freePort();
  const profile = await mkdtemp(join(tmpdir(), 'orch-chromium-'));
  const child = spawn(binary, [
    '--headless=new', '--password-store=basic', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio',
    `--window-size=${width},${height}`, `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  child.stderr.on('data', chunk => { log = (log + chunk).slice(-8000); });
  const cdp = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(cdp + '/json/version')).ok) break; } catch {}
    if (i > 150 || child.exitCode != null) throw new Error('Chromium did not start:\n' + log);
    await sleep(200);
  }
  return {
    cdp,
    async close() {
      child.kill('SIGKILL');
      await sleep(100);
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    }
  };
}

/**
 * Open a tab and collect everything the check fails on: uncaught
 * exceptions, console errors, failed requests and HTTP >= 400 responses.
 */
export async function openPage(cdp, url, { width = 1280, height = 720, ignore = [] } = {}) {
  const tab = await (await fetch(`${cdp}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl, { maxPayload: 512 * 1024 * 1024 });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  let id = 0;
  const pending = new Map();
  const problems = [];
  const ignored = ignore.map(pattern => new RegExp(pattern));
  const record = (kind, text) => {
    if (ignored.some(re => re.test(text))) return;
    if (problems.length < 200) problems.push({ kind, text: String(text).slice(0, 2000) });
  };
  const requests = new Map();
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
      return;
    }
    const p = message.params;
    switch (message.method) {
      case 'Runtime.exceptionThrown': {
        const d = p.exceptionDetails;
        record('exception', (d.exception?.description || d.text) + (d.url ? ` @ ${d.url}:${d.lineNumber}` : ''));
        break;
      }
      case 'Runtime.consoleAPICalled': {
        const text = p.args.map(a => a.value ?? a.description ?? '').join(' ');
        if (p.type === 'error' || p.type === 'assert') record('console.error', text);
        // A-Frame warns instead of throwing when an entity uses an unregistered component.
        else if (p.type === 'warning' && /unknown component|has not been registered|is not registered/i.test(text))
          record('component', text);
        break;
      }
      case 'Log.entryAdded':
        if (p.entry.level === 'error' && p.entry.source !== 'network') record('log.error', p.entry.text + (p.entry.url ? ` ${p.entry.url}` : ''));
        break;
      case 'Network.requestWillBeSent': requests.set(p.requestId, p.request.url); break;
      case 'Network.responseReceived':
        if (p.response.status >= 400) record('http', `${p.response.status} ${p.response.url}`);
        break;
      case 'Network.loadingFailed':
        if (!p.canceled && p.errorText !== 'net::ERR_ABORTED') record('asset', `${p.errorText} ${requests.get(p.requestId) ?? ''}`);
        break;
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  const evaluate = async (expression, { timeout = 120000 } = {}) => {
    const result = await Promise.race([
      send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }),
      sleep(timeout).then(() => { throw new Error(`evaluate timed out after ${timeout} ms: ${expression.slice(0, 120)}`); })
    ]);
    if (result.exceptionDetails) {
      const d = result.exceptionDetails;
      throw new Error((d.exception?.description || d.text || 'evaluate failed').slice(0, 2000));
    }
    return result.result?.value;
  };
  const waitFor = async (expression, timeout, label) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try { if (await evaluate(expression, { timeout: 15000 })) return true; } catch {}
      await sleep(250);
    }
    throw new Error(`timed out after ${timeout} ms waiting for ${label}`);
  };
  const click = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const screenshot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data;
  const close = async () => {
    try { await fetch(`${cdp}/json/close/${tab.id}`); } catch {}
    socket.close();
  };
  return { send, evaluate, waitFor, click, screenshot, close, problems };
}

/**
 * Open the date for the current query (`?perf&venue=...`) the same way
 * tools/hit-qa/live-page.mjs does: wait for `window.__wde`, close the menu,
 * click into the scene until the date is active, and tick through the warm-up.
 */
export async function openDate(page, { timeout = 150000 } = {}) {
  await page.waitFor('!!window.__wde?.scene', timeout, 'window.__wde (load with ?perf or ?venue=...)');
  await page.evaluate(`(() => { window.__wde.menu?.close?.();
    const g = window.__wde.scene.object3D.getObjectByName('Menu 3D'); if (g) g.visible = false; return true; })()`);
  const started = Date.now();
  for (let i = 0; !(await page.evaluate('!!window.__wde?.date?.active?.()')); i++) {
    if (Date.now() - started > timeout) throw new Error('the date never became active');
    if (i % 8 === 0) await page.click(640, 420);
    await sleep(250);
  }
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    for (let i = 0; date.starting() && i < 400; i++) {
      date.tick(1 / 30);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    if (!date.active() || date.starting()) throw new Error('date did not exit warm-up');
    return true;
  })()`);
}
