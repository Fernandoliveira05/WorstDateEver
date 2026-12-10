#!/usr/bin/env node
// Dev helper: jump the opening to states and screenshot each (one page load).
//   node tools/opening-qa/jump-shots.mjs <outDir> STATE:at:name [...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';
const [out, ...specs] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5184/';
const port = 9600 + Math.floor(Math.random() * 150);
await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const errors = [];
const page = await openPage(port, BASE + (process.env.QUERY ?? '?opening=city'), { onLog: t => { if (/EXCEPTION|\[opening\]/i.test(t)) errors.push(t.slice(0, 400)); } });
const end = Date.now() + 90000;
while (Date.now() < end && !(await page.evaluate('Boolean(window.__wde?.openingShots)'))) await sleep(250);
await sleep(1500);
for (const spec of specs) {
  const [state, at, name] = spec.split(':');
  const info = await page.evaluate(`(async () => { const o = window.__wde.opening; o.jump('${state}', ${Number(at)});
    await new Promise(r => { let k = 0; const f = () => (++k >= 8 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const T = AFRAME.THREE; const c = window.__wde.scene.camera.getWorldPosition(new T.Vector3());
    const b = window.__wde.scene.object3D.getObjectByName('Opening bird');
    return JSON.stringify({ state: o.state, t: window.__wde.openingShots.birdTime.toFixed(2), cam: c.toArray().map(v => +v.toFixed(2)), bird: b.position.toArray().map(v => +v.toFixed(3)), phase: b && window.__wde.openingShots && null }); })()`);
  writeFileSync(join(out, name + '.png'), await page.screenshot());
  console.log(name, info);
}
if (errors.length) console.log('LOG\n' + [...new Set(errors)].slice(0, 20).join('\n'));
process.exit(0);
