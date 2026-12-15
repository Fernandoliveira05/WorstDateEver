#!/usr/bin/env node
// Reproduce the "Added geometry missing color" exception by breaking a mug and
// a plate, with BatchedMesh.addGeometry monkeypatched to report the exact
// geometry attribute mismatch.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist');

const server = await serveDist(dist, 0);
const browser = await launchChromium(9900 + Math.floor(Math.random() * 60), { gpu: 'gl' });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog: t => { if (/color|BatchedMesh|EXCEPTION/i.test(t)) console.log('  page:', t.slice(0, 500)); } });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

const PATCH = `(() => {
  const THREE = window.__wde?.THREE ?? window.THREE;
  const BM = THREE.BatchedMesh;
  if (!BM.__patched) {
    const orig = BM.prototype.addGeometry;
    BM.prototype.addGeometry = function (g, ...rest) {
      try { return orig.call(this, g, ...rest); }
      catch (e) {
        const batchAttrs = Object.keys(this.geometry.attributes);
        const geomAttrs = Object.keys(g.attributes);
        const mat = this.material;
        console.log('PATCH-ADD-GEOMETRY-FAIL', JSON.stringify({
          msg: e.message,
          batchAttrs, geomAttrs,
          matName: mat?.name, vc: mat?.vertexColors, matColor: mat?.color?.getHexString?.()
        }));
        throw e;
      }
    };
    BM.__patched = true;
  }
  return true;
})()`;

const BREAK = `(() => {
  const phys = ${B}.scenePhysics;
  let random = 12345;
  const rand = () => ((random = (random * 1103515245 + 12345) % 2147483648) / 2147483648);
  const broken = [];
  for (const prop of phys.props.values()) {
    const body = prop.body;
    if (!prop.active || prop.held || !body || body.type !== 1 || !body.world) continue;
    if (Number(prop.def?.breakSpeed) > 0) {
      body.wakeUp();
      body.position.y += .9;
      body.velocity.set((rand()-.5)*1.5, -7.5, (rand()-.5)*1.5);
      broken.push(prop.def?.id);
    }
  }
  return broken;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  await page.evaluate(PATCH);
  const broken = await page.evaluate(BREAK);
  console.log('broke:', broken);
  await sleep(4000);
  const fragments = await page.evaluate(`${B}.scenePhysics.fragments.length`);
  console.log('fragments tracked:', fragments);
} catch (e) {
  console.error('probe error:', e.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
