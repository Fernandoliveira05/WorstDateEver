#!/usr/bin/env node
// Shared CDP harness for the runtime game QA scenarios.
//
// Serves the production build in `dist-qa/` (built with
// `npx vite build --outDir dist-qa`) through the same tiny static server the
// perf harness uses, boots headless Chromium with SwiftShader WebGL and opens
// the game with `?perf` so `window.__wde` is published.
//
// The game's own bedroom tick is paused before the scenario runs; scenarios
// step `scenePhysics.tick()` themselves so they are deterministic. Chromium and
// the server are torn down on the way out.

import { mkdir, writeFile, access } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { serveDist, launchChromium, openPage, sleep } from '../../perf/cdp-session.mjs';

const ROOT = new URL('../../../', import.meta.url).pathname;
export const DIST = process.env.WDE_QA_DIST || join(ROOT, 'dist-qa');
export const EVIDENCE = join(ROOT, 'docs/evidence/interaction-framework/game-qa');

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

export function ensureDist() {
  return access(join(DIST, 'index.html')).catch(() => {
    throw new Error(`${DIST}/index.html is missing. Run \`npx vite build --outDir dist-qa\` first.`);
  });
}

async function waitFor(check, { timeout = 30000, interval = 150, label = 'condition' } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    last = await check();
    if (last) return last;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${last === undefined ? '' : ': ' + String(last)}`);
}

/**
 * Boot the production build and run `scenario` with
 * `{ evaluate, page, screenshot, pageErrors }`. The bedroom tick is stopped
 * before the callback runs.
 */
export async function withGame(scenario, { wait = 150000, viewport = { width: 1280, height: 720 } } = {}) {
  await ensureDist();
  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await serveDist(DIST, httpPort);
  const browser = await launchChromium(cdpPort, { gpu: 'swiftshader', ...viewport });
  let page;
  const pageErrors = [];
  try {
    page = await openPage(cdpPort, `${server.url}?perf`, {
      onLog: text => { if (/^EXCEPTION /.test(text)) pageErrors.push(text); }
    });
    await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
    await page.waitFor(`(() => {
      const scene = document.querySelector('a-scene');
      const component = scene && scene.components && scene.components['wde-bedroom'];
      const bedroom = component && component.bedroom;
      return Boolean(bedroom && bedroom.scenePhysics && bedroom.scenePhysics.props && bedroom.scenePhysics.props.size);
    })()`, wait, 'the bedroom controller');
    // Stop A-Frame's bedroom tick; scenarios step scenePhysics themselves.
    await page.evaluate(`(() => {
      const scene = document.querySelector('a-scene');
      const component = scene.components['wde-bedroom'];
      component.tick = function () {};
      return true;
    })()`);
    await sleep(300);
    const screenshot = async name => {
      await mkdir(EVIDENCE, { recursive: true });
      const file = join(EVIDENCE, `${name}.png`);
      await writeFile(file, await page.screenshot());
      return file;
    };
    return await scenario({ evaluate: page.evaluate.bind(page), page, screenshot, pageErrors });
  } finally {
    try { await page?.close(); } catch { /* already gone */ }
    browser.close();
    server.close();
    await sleep(80);
  }
}

/** CLI wrapper: run a scenario module's `run()` and print its JSON result. */
export async function runScenario(name, run, options = {}) {
  const started = Date.now();
  try {
    const result = await withGame(run, options);
    console.log(JSON.stringify({ scenario: name, seconds: +((Date.now() - started) / 1000).toFixed(1), ...result }, null, 2));
    if (result?.pass === false) process.exitCode = 1;
    return result;
  } catch (error) {
    console.error(JSON.stringify({ scenario: name, pass: false, error: error.message }, null, 2));
    process.exitCode = 1;
    return { pass: false, error: error.message };
  }
}
