#!/usr/bin/env node
// Dump lights and shadow state of the bedroom for the light-budget lever.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist');

const server = await serveDist(dist, 0);
const browser = await launchChromium(9900 + Math.floor(Math.random() * 60), { gpu: 'gl' });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

const PROBE = `(() => {
  const bedroom = ${B};
  const sceneEl = document.querySelector('a-scene');
  const renderer = sceneEl.renderer;
  const root = bedroom.root;
  const out = { shadowMap: renderer.shadowMap.enabled, lights: [] };
  // replicate the budget apply, then inspect
  const before = bedroom.lightBudget?.apply(sceneEl.object3D, sceneEl.camera);
  sceneEl.object3D.traverseVisible(o => {
    if (!o.isLight) return;
    out.lights.push({
      type: o.type, name: o.name || '', castShadow: o.castShadow,
      intensity: o.intensity, visible: o.visible, distance: o.distance,
      x: o.position.x.toFixed(2), y: o.position.y.toFixed(2), z: o.position.z.toFixed(2)
    });
  });
  bedroom.lightBudget?.restore();
  return out;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  const data = await page.evaluate(PROBE);
  console.log('shadowMap enabled:', data.shadowMap);
  console.log('light count (non-ambient/hemi, intensity>0, after budget):', data.lights.filter(l => l.intensity > 0).length);
  for (const l of data.lights) {
    console.log(`  ${l.type.padEnd(15)} shadow=${l.castShadow} int=${l.intensity} vis=${l.visible} dist=${l.distance} @(${l.x},${l.y},${l.z}) ${l.name}`);
  }
} catch (e) {
  console.error('probe error:', e.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
