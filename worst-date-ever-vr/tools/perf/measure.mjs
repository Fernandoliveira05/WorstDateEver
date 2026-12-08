#!/usr/bin/env node
// Minimal idle + night CPU measurement (no stress, no date): the two windows
// the Quest budget cares about, with the same instrumentation as run.mjs.
//   node tools/perf/measure.mjs --dist <dir>
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const dist = resolve(root, option('--dist', 'dist-perf'));

const INSTRUMENT = `(() => {
  const sceneEl = document.querySelector('a-scene');
  const renderer = sceneEl.renderer;
  const P = window.__measure = { frames: [] };
  renderer.info.autoReset = false;
  renderer.setAnimationLoop((time, frame) => {
    renderer.info.reset();
    const start = performance.now();
    sceneEl.render(time, frame);
    P.frames.push([start, performance.now() - start, renderer.info.render.calls, renderer.info.render.triangles]);
    if (P.frames.length > 40000) P.frames.splice(0, 20000);
  });
  P.now = () => performance.now();
  P.window = (from, to) => {
    const frames = P.frames.filter(f => f[0] >= from && f[0] <= to);
    const cpu = frames.map(f => f[1]).sort((a, b) => a - b);
    const q = p => cpu.length ? cpu[Math.min(cpu.length - 1, Math.floor(p * cpu.length))] : 0;
    return {
      frames: frames.length,
      avg: cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : 0,
      p95: q(.95),
      dc: frames.length ? Math.max(...frames.map(f => f[2])) : 0,
      tri: frames.length ? Math.max(...frames.map(f => f[3])) : 0
    };
  };
  return true;
})()`;

const server = await serveDist(dist, 0);
const browser = await launchChromium(9600 + Math.floor(Math.random() * 200), { gpu: 'gl' });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
const now = () => page.evaluate('window.__measure.now()');
const win = (from, to) => page.evaluate(`window.__measure.window(${from}, ${to})`);
const fmt = m => `cpu ${m.avg.toFixed(1)}/${m.p95.toFixed(1)}ms dc ${m.dc} tri ${m.tri}`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await page.evaluate(INSTRUMENT);
  await sleep(3000);
  let from = await now();
  await sleep(5000);
  const idle = await win(from, await now());
  await page.evaluate(`(() => { const phone = ${B}.phone; for (let i = 0; i < 3 && phone.windowTime() !== 2; i++) phone.cycleWindow(); return phone.windowTime(); })()`);
  await sleep(1500);
  from = await now();
  await sleep(5000);
  const night = await win(from, await now());
  console.log('idle ' + fmt(idle));
  console.log('night ' + fmt(night));
} catch (error) {
  console.error('measure error:', error.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
