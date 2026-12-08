#!/usr/bin/env node
// Deterministic screenshot for A/B visual comparison: hide the moving outdoor
// elements (walkers, cars) and the animated avatar so the diff is only the
// geometry/material change under test. Usage:
//   node tools/shot.mjs <dist> <out.png>
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { serveDist, launchChromium, openPage, sleep } from './perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist-perf');
const out = process.argv[3] || '/tmp/wde/shot.png';
const server = await serveDist(dist, 0);
const browser = await launchChromium(9600 + Math.floor(Math.random() * 200), { gpu: 'gl' });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  // Freeze the animated street (walkers + cars) and the avatar so the two
  // builds differ only where the merge changed geometry, not by animation phase.
  await page.evaluate(`(() => {
    const bedroom = ${B};
    for (const car of bedroom.scenery.cars ?? []) car.object.visible = false;
    for (const walker of bedroom.scenery.walkers ?? []) walker.object.visible = false;
    return true;
  })()`);
  await sleep(1200);
  writeFileSync(out, await page.screenshot());
  console.log('shot', out);
} catch (error) {
  console.error('shot error:', error.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
