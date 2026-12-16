#!/usr/bin/env node
// Headless check for the bird-heist event: the smoke test and the scene test.
// Prints one JSON line prefixed with RESULT. Build first (npm run build).
//
//   npm run build && node tools/game-qa/bird-heist/run.mjs --dist dist --smoke --tests bird-heist.mjs
//     [--evidence <dir>] [--query perf&venue=bar] [--ignore extra-ignores.json]

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchChromium, openPage, openDate, serveDist, sleep } from './browser.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const flag = name => args.includes('--' + name);
const here = new URL('.', import.meta.url).pathname;

const dist = resolve(option('dist', 'dist'));
const evidence = resolve(option('evidence', 'docs/bird-heist/evidence'));
const query = option('query', 'perf&venue=bar');
const tests = (option('tests', '') || '').split(',').filter(Boolean)
  .map(file => isAbsolute(file) ? file : join(here, file));
// Console noise that is not a game error (regex sources).
const ignore = ['favicon\\.ico', '\\[vite\\]', 'AudioContext was not allowed to start', 'WebXR', 'THREE.WebGLRenderer: .*extension',
  ...(option('ignore') ? JSON.parse(await readFile(option('ignore'), 'utf8')) : [])];
await mkdir(evidence, { recursive: true });

const result = { smoke: null, scenes: [] };
const server = await serveDist(dist);
const browser = await launchChromium();
const shoot = async (page, name) => {
  try {
    const file = join(evidence, name.replace(/[^\w.-]+/g, '_') + '.png');
    await writeFile(file, Buffer.from(await page.screenshot(), 'base64'));
    return file;
  } catch { return null; }
};
const context = { server, browser, evidence, ignore, shoot, sleep,
  open: (search = query) => openPage(browser.cdp, server.url + (search ? '?' + search : ''), { ignore }),
  openDate };

try {
  if (flag('smoke')) {
    const started = Date.now();
    const page = await context.open();
    const checks = [];
    try {
      await openDate(page);
      // Let the scene run for a few real seconds so late asset loads, per-frame
      // component errors and audio decode failures have time to show up.
      await sleep(4000);
      const stats = await page.evaluate(`(() => {
        const scene = document.querySelector('a-scene');
        const date = window.__wde.date;
        return { hasScene: !!scene, loaded: !!scene?.hasLoaded, dateActive: !!date.active(),
          phase: date.getView()?.session?.phase ?? null,
          entities: document.querySelectorAll('a-entity').length };
      })()`);
      checks.push({ name: 'scene loaded and bar date active', pass: stats.loaded && stats.dateActive, detail: stats });
    } catch (error) {
      checks.push({ name: 'scene loaded and bar date active', pass: false, detail: error.message });
    }
    checks.push({ name: 'no console errors, exceptions, failed assets or unregistered components',
      pass: page.problems.length === 0, detail: page.problems.slice(0, 25) });
    const failed = checks.some(c => !c.pass);
    result.smoke = { pass: !failed, seconds: (Date.now() - started) / 1000, checks,
      screenshot: failed ? await shoot(page, 'smoke-failure') : null };
    await page.close();
  }
  for (const file of tests) {
    const started = Date.now();
    const name = basename(file, '.mjs');
    let entry;
    try {
      const module = await import(pathToFileURL(file).href);
      const out = await module.default(context);
      const checks = out?.checks ?? [];
      entry = { name, pass: checks.length > 0 && checks.every(c => c.pass), checks,
        screenshots: out?.screenshots ?? [], seconds: (Date.now() - started) / 1000 };
    } catch (error) {
      entry = { name, pass: false, checks: [{ name: 'scene test ran to completion', pass: false,
        detail: String(error?.stack || error).slice(0, 3000) }], screenshots: error?.screenshots ?? [],
        seconds: (Date.now() - started) / 1000 };
    }
    result.scenes.push(entry);
  }
} finally {
  await browser.close();
  await server.close();
}
process.stdout.write('\nRESULT ' + JSON.stringify(result) + '\n', () => process.exit(0));
