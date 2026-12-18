#!/usr/bin/env node
// Self-contained CDP harness for the runtime game QA scenarios in this
// folder (`qa-*.mjs`).
//
// Serves the production build in `dist/` through `vite preview`, boots
// headless Chromium with SwiftShader WebGL, waits for the bedroom controller
// and pauses A-Frame's own bedroom tick so each scenario can step
// `scenePhysics.tick()` deterministically.
//
//   npm run build
//   node tools/game-qa/qa-drinking.mjs
//
// Set WDE_QA_BASE_URL to reuse an already running `vite preview` instead of
// spawning one. This harness is intentionally separate from the shared
// `lib/harness.mjs` suite so the two QA sets cannot overwrite each other.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

const ROOT = new URL('../../../', import.meta.url).pathname;
const PLAYER = (process.env.WDE_QA_CHROMIUM || 'chromium').trim();
// WDE_QA_DIST picks another build folder (e.g. `npm run build -- --outDir dist-carry`).
const DIST = (process.env.WDE_QA_DIST || 'dist').trim();
const DEBUG = process.env.WDE_QA_DEBUG === '1';
const debug = (...args) => { if (DEBUG) console.error('[qa]', ...args); };
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitFor(check, { timeout = 30000, interval = 100, label = 'condition' } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    last = await check();
    if (last) return last;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${last === undefined ? '' : ': ' + String(last)}`);
}

function spawnPreview(port) {
  const child = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: process.env
  });
  const log = [];
  child.stdout.on('data', chunk => log.push(chunk.toString()));
  child.stderr.on('data', chunk => log.push(chunk.toString()));
  child.log = () => log.join('');
  return child;
}

function spawnChromium(port, userDataDir) {
  const child = spawn(PLAYER, [
    '--headless=new', '--password-store=basic', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=' + port, '--user-data-dir=' + userDataDir, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', chunk => log.push(chunk.toString()));
  child.stderr.on('data', chunk => log.push(chunk.toString()));
  child.log = () => log.join('');
  return child;
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    this.console = [];
    this.exceptions = [];
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.consoleAPICalled') {
        const text = message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
        if (!text.startsWith('[vite]')) this.console.push(text);
      }
      if (message.method === 'Runtime.exceptionThrown')
        this.exceptions.push(JSON.stringify(message.params.exceptionDetails));
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, { awaitPromise = false } = {}) {
    const response = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, userGesture: true
    });
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      const message = details.exception?.description || details.text || JSON.stringify(details);
      throw new Error('Page evaluation failed: ' + message);
    }
    return response.result?.value;
  }
}

async function connectTarget(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const cdp = new Cdp(socket);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  return cdp;
}

export function ensureDist() {
  return access(join(ROOT, DIST, 'index.html')).catch(() => {
    throw new Error(`${DIST}/index.html is missing. Run \`npm run build\` first.`);
  });
}

/**
 * Boot the production build and run `scenario` with `{ evaluate, cdp, baseUrl, pageErrors }`.
 * The game's own bedroom tick is stopped before the callback runs.
 */
export async function withGame(scenario, { query = '', wait = 150000 } = {}) {
  await ensureDist();
  const external = process.env.WDE_QA_BASE_URL;
  const pagePort = external ? null : await freePort();
  const cdpPort = await freePort();
  const profile = await mkdtemp(join(tmpdir(), 'wde-runtime-qa-'));
  debug('preview port', pagePort, 'cdp port', cdpPort, 'profile', profile);
  const preview = pagePort ? spawnPreview(pagePort) : null;
  const chrome = spawnChromium(cdpPort, profile);
  const baseUrl = external || `http://127.0.0.1:${pagePort}/`;
  let cdp;
  try {
    if (preview) {
      try {
        await waitFor(async () => {
          try { return (await fetch(baseUrl)).ok; } catch { return false; }
        }, { timeout: 60000, label: 'vite preview' });
        debug('preview ready');
      } catch (error) {
        throw new Error(error.message + '\npreview log:\n' + preview.log());
      }
    }
    try {
      await waitFor(async () => {
        try { return (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok; } catch { return false; }
      }, { timeout: 30000, label: 'Chromium CDP' });
      debug('cdp ready');
    } catch (error) {
      throw new Error(error.message + '\nchromium log:\n' + chrome.log().slice(-4000));
    }
    const targetUrl = baseUrl + (query ? '?' + query : '');
    const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
    if (!targetResponse.ok) throw new Error('Could not create CDP target: ' + targetResponse.status);
    const target = await targetResponse.json();
    debug('target', target.id);
    cdp = await connectTarget(target.webSocketDebuggerUrl);
    debug('socket connected');
    await waitFor(async () => cdp.evaluate('document.readyState !== "loading"'), { timeout: 30000, label: 'page load' });
    debug('page loaded');
    await waitFor(async () => {
      const response = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const scene = document.querySelector('a-scene');
          const component = scene && scene.components && scene.components['wde-bedroom'];
          const bedroom = component && component.bedroom;
          return Boolean(bedroom && bedroom.scenePhysics && bedroom.scenePhysics.props);
        })()`, returnByValue: true
      });
      return response.result?.value;
    }, { timeout: wait, label: 'the bedroom controller' });
    debug('bedroom ready');
    // Stop A-Frame's bedroom tick; scenarios step scenePhysics themselves.
    await cdp.evaluate(`(() => {
      document.querySelector('a-scene').components['wde-bedroom'].tick = function () {};
      return true;
    })()`);
    await sleep(300);
    return await scenario({ evaluate: cdp.evaluate.bind(cdp), cdp, baseUrl, pageErrors: cdp.exceptions });
  } finally {
    try { await cdp?.send('Page.close'); } catch {}
    try { cdp?.socket.close(); } catch {}
    chrome.kill('SIGKILL');
    preview?.kill('SIGKILL');
    await sleep(80);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

/** Run a scenario module's `run()` and print its JSON result. */
export async function runScenario(name, run, options = {}) {
  const started = Date.now();
  let payload;
  try {
    const result = await withGame(run, options);
    payload = { scenario: name, seconds: +((Date.now() - started) / 1000).toFixed(1), ...result };
    process.exitCode = result?.pass === false ? 1 : 0;
  } catch (error) {
    payload = { scenario: name, pass: false, error: error.message };
    process.exitCode = 1;
  }
  // Child Chromium/preview helpers can keep handles alive after teardown;
  // flush the result and exit explicitly so `qa-run-all.mjs` never hangs.
  await new Promise(resolve => process.stdout.write(JSON.stringify(payload, null, 2) + '\n', resolve));
  process.exit(process.exitCode ?? 0);
}
