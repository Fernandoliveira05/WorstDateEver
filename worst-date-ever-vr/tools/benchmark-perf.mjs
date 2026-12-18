#!/usr/bin/env node
// Reproducible Quest-budget benchmark for the bedroom scene.
//
// Serves the production build (dist/) and drives headless Chromium over the
// DevTools Protocol to report, in one frame:
//   - renderer.info: draw calls, triangles, shader programs, geometries, textures
//   - per-material draw-call / triangle breakdown (top contributors)
//   - physics: bodies, shapes, contacts, solver iterations, ms per tick, and
//     how many dynamic bodies remain awake after settling
//
// Usage:
//   npm run build
//   node tools/benchmark-perf.mjs [--port 4191] [--cdp-port 9223] [--screenshot out.png] [--dist dist]
//
// Requires `chromium` on PATH and the `ws` package (already a dependency).

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { resolve, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
// --dist <dir>: benchmark another build output (e.g. `vite build --outDir`),
// so parallel checkouts/agents do not overwrite each other's dist/.
const dist = resolve(root, option('--dist', 'dist'));
if (!existsSync(join(dist, 'index.html'))) {
  console.error(`${dist} is missing — run \`npm run build\` first.`);
  process.exit(2);
}
const port = Number(option('--port', 4191));
const cdpPort = Number(option('--cdp-port', 9223));
const screenshot = option('--screenshot', null);
// --probe <file>: evaluate the file's expression in the loaded page instead of
// the benchmark (after load) and print its JSON result. For investigations.
const probe = option('--probe', null);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'application/octet-stream',
  '.gz': 'application/octet-stream', // served raw: the app detects the gzip magic bytes
  '.woff2': 'font/woff2'
};

// --- Minimal static server for dist/ ----------------------------------------
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = normalize(join(dist, pathname));
  if (!file.startsWith(dist)) { response.statusCode = 403; return response.end(); }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    response.statusCode = 200;
    response.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
    response.setHeader('Content-Length', info.size);
    createReadStream(file).pipe(response);
  } catch {
    response.statusCode = 404;
    response.end('not found');
  }
});
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));

// --- Headless Chromium -------------------------------------------------------
const userData = mkdtempSync(join(tmpdir(), 'wde-bench-'));
const chromium = spawn('chromium', [
  '--headless=new', '--password-store=basic', '--no-sandbox', '--disable-dev-shm-usage',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--hide-scrollbars', '--mute-audio',
  `--window-size=1280,720`,
  `--remote-debugging-port=${cdpPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitForCdp() {
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (response.ok) return;
    } catch { /* not up yet */ }
    await sleep(150);
  }
  throw new Error('Chromium CDP endpoint did not come up');
}
await waitForCdp();

const pageUrl = `http://127.0.0.1:${port}/?perf&benchmark=1`;
const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(pageUrl)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create target: ${targetResponse.status}`);
const target = await targetResponse.json();

const socket = new WebSocket(target.webSocketDebuggerUrl);
let sequence = 0;
const pending = new Map();
const logs = [];
socket.on('message', raw => {
  const message = JSON.parse(raw.toString());
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.consoleAPICalled') {
    const text = message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
    if (!text.startsWith('[vite]')) logs.push(text);
  }
  if (message.method === 'Runtime.exceptionThrown') {
    logs.push('EXCEPTION ' + JSON.stringify(message.params.exceptionDetails).slice(0, 800));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
await new Promise((resolve, reject) => {
  socket.once('open', resolve);
  socket.once('error', reject);
});
await send('Runtime.enable');
await send('Page.enable');

// Wait for the game to finish loading (the loading overlay is hidden).
async function waitForReady(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await send('Runtime.evaluate', {
      expression: `document.getElementById('loading')?.hidden === true && !!window.__wde`,
      returnByValue: true
    });
    if (response.result.value === true) return;
    await sleep(500);
  }
  throw new Error('Timed out waiting for the bedroom to load');
}
await waitForReady();
// Let the first frames render so renderer.info is populated.
await sleep(2500);

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) {
    throw new Error('Page exception: ' + JSON.stringify(response.exceptionDetails).slice(0, 1500));
  }
  return response.result.value;
}

if (probe) {
  const expression = await (await import('node:fs/promises')).readFile(resolve(probe), 'utf8');
  console.log(JSON.stringify(await evaluate(expression), null, 1));
  await send('Page.close').catch(() => {});
  socket.close();
  chromium.kill('SIGTERM');
  server.close();
  process.exit(0);
}

const render = await evaluate(`(() => {
  const scene = document.getElementById('scene');
  const info = scene.renderer.info;
  const byMaterial = new Map();
  scene.object3D.traverse(object => {
    if (!object.isMesh || !object.visible) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const triangles = object.geometry?.index
      ? object.geometry.index.count / 3
      : (object.geometry?.attributes?.position?.count ?? 0) / 3;
    for (const material of materials) {
      if (!material) continue;
      const key = (material.name || material.uuid);
      const entry = byMaterial.get(key) ?? { material: key, transparent: !!material.transparent, meshes: 0, triangles: 0 };
      entry.meshes += 1;
      entry.triangles += triangles;
      byMaterial.set(key, entry);
    }
  });
  const materials = [...byMaterial.values()].sort((a, b) => b.meshes - a.meshes);
  return {
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    programs: info.programs?.length ?? null,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    topMaterials: materials.slice(0, 25)
  };
})()`);

const physics = await evaluate(`(async () => {
  const scene = document.getElementById('scene');
  const physics = window.__wde.scenePhysics;
  const world = physics.world;
  scene.pause();

  // Settle: step the world for 4 simulated seconds.
  for (let i = 0; i < 480; i++) physics.tick(1 / 120);

  const summary = () => {
    let dynamic = 0, awakeDynamic = 0, asleep = 0, noSleep = 0;
    const awake = [];
    for (const body of world.bodies) {
      if (body.type !== 1) continue; // Body.DYNAMIC (STATIC = 2, KINEMATIC = 4)
      dynamic++;
      if (!body.allowSleep) { noSleep++; continue; }
      if (body.sleepState === 2) asleep++; // Body.SLEEPING
      else {
        awakeDynamic++;
        awake.push({
          id: body.userData?.interactionId ?? body.userData?.profileId ?? '?',
          lin: Math.sqrt(body.velocity.lengthSquared()).toFixed(4),
          ang: Math.sqrt(body.angularVelocity.lengthSquared()).toFixed(4)
        });
      }
    }
    return { dynamic, allowSleep: dynamic - noSleep, noSleep, asleep, awakeDynamic, awake };
  };
  const afterSettle = summary();

  // Wake every dynamic body (as a shake of the room would) and settle 6 s at
  // the headset frame rate: resting props and cloth must go back to sleep.
  for (const body of world.bodies) if (body.type === 1) body.wakeUp();
  for (let i = 0; i < 72 * 6; i++) physics.tick(1 / 72);
  const afterWake = summary();

  // Time a single 72 Hz frame's physics tick, averaged over 200 frames.
  const start = performance.now();
  for (let i = 0; i < 200; i++) physics.tick(1 / 72);
  const tickMs = (performance.now() - start) / 200;

  // Time a raw world.step at the bedroom fixed step.
  const s2 = performance.now();
  for (let i = 0; i < 200; i++) world.step(1 / 120);
  const stepMs = (performance.now() - s2) / 200;

  return {
    bodies: world.bodies.length,
    shapes: world.bodies.reduce((n, b) => n + b.shapes.length, 0),
    contacts: world.contacts.length,
    solverIterations: world.solver.iterations,
    broadphase: world.broadphase.type,
    allowSleep: world.allowSleep,
    tickMs,
    stepMs,
    afterSettle,
    afterWake
  };
})()`);

let screenshotPath = null;
if (screenshot) {
  screenshotPath = resolve(root, screenshot);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(screenshotPath, Buffer.from(shot.data, 'base64'));
}

const summary = { render, physics };
console.log(JSON.stringify(summary, null, 2));
if (screenshotPath) console.log('screenshot', screenshotPath);
for (const line of logs.filter(l => l.startsWith('[wde perf]'))) console.log(line);

await send('Page.close').catch(() => {});
socket.close();
chromium.kill('SIGTERM');
server.close();
process.exit(0);
