#!/usr/bin/env node
// Deterministic screenshot capture for A/B visual diff. Captures four scenes:
//   bedroom-idle, night, wardrobe-open (garments thrown), fragments (mug break).
// Animated outdoor elements and the avatar are hidden so two builds differ only
// by the geometry/material change under test.
//   node tools/shot-scenes.mjs <dist> <out-dir>
//   node tools/shot-scenes.mjs <dist> <out-dir> --venues [--baseline] [--only=bistro,picnic]
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serveDist, launchChromium, openPage, sleep } from './perf/cdp-session.mjs';

const dist = resolve(process.argv[2] || 'dist');
const outDir = resolve(process.argv[3] || '/tmp/wde-shots');
mkdirSync(outDir, { recursive: true });

if (process.argv.includes('--venues')) {
  const { captureVenueEnvironment } = await import('./game-qa/venue-environment.mjs');
  const venueNames = process.argv.find(arg => arg.startsWith('--only='));
  await captureVenueEnvironment(dist, outDir, {
    baseline: process.argv.includes('--baseline'),
    venues: venueNames?.slice('--only='.length).split(',')
  });
  process.exit(0);
}

const server = await serveDist(dist, 0);
const cdpPort = 9800 + Math.floor(Math.random() * 100);
const browser = await launchChromium(cdpPort, { gpu: 'gl' });
const page = await openPage(cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

const freeze = `(() => {
  const bedroom = ${B};
  for (const car of bedroom.scenery.cars ?? []) car.object.visible = false;
  for (const walker of bedroom.scenery.walkers ?? []) walker.object.visible = false;
  for (const bird of bedroom.scenery.birds ?? []) bird.object.visible = false;
  for (const cloud of bedroom.scenery.clouds ?? []) cloud.object.visible = false;
  const avatar = window.__wde.scene.object3D.getObjectByName('Avatar do jogador');
  if (avatar) avatar.visible = false;
  return true;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(5000);

  // 1. idle
  await page.evaluate(freeze);
  await sleep(1200);
  writeFileSync(resolve(outDir, 'bedroom-idle.png'), await page.screenshot());

  // 2. night
  await page.evaluate(`(() => { const phone = ${B}.phone; for (let i=0;i<3 && phone.windowTime()!==2;i++) phone.cycleWindow(); return phone.windowTime(); })()`);
  await sleep(2500);
  writeFileSync(resolve(outDir, 'night.png'), await page.screenshot());

  // 3. wardrobe open + garments thrown (open doors over several steps, toss the shirts)
  await page.evaluate(`(() => {
    const bedroom = ${B};
    const phys = bedroom.scenePhysics;
    for (let step = 0; step < 60; step++) {
      for (const item of phys.wardrobeMechanisms) {
        if (item.kind === 'hinge') item.mech.step(1/30, { target: item.id.includes('left') ? -1.5 : 1.5 });
      }
    }
    let i = 0;
    for (const prop of phys.props.values()) {
      const id = prop.def?.id ?? '';
      if (!id.startsWith('wde_140') && !id.startsWith('wde_143') && !id.startsWith('wde_146') && !id.startsWith('wardrobe-shirt') && !id.startsWith('wardrobe-hanging')) continue;
      prop.body.wakeUp();
      prop.body.position.set(1.1 + (i % 4) * 0.28, 0.55, -1.5 + (i % 5) * 0.18);
      prop.body.velocity.set(0, 0.5, 0);
      i++;
    }
    return i;
  })()`);
  await sleep(7000);
  writeFileSync(resolve(outDir, 'wardrobe.png'), await page.screenshot());

  // 4. fragments (break a mug)
  await page.evaluate(`(() => {
    const phys = ${B}.scenePhysics;
    let random = 12345;
    const rand = () => ((random = (random * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const prop of phys.props.values()) {
      const body = prop.body;
      if (!prop.active || prop.held || !body || body.type !== 1 || !body.world) continue;
      if (Number(prop.def?.breakSpeed) > 0) { body.wakeUp(); body.position.y += .9; body.velocity.set((rand()-.5)*1.5, -7.5, (rand()-.5)*1.5); }
    }
    return true;
  })()`);
  await sleep(3500);
  writeFileSync(resolve(outDir, 'fragments.png'), await page.screenshot());

  console.log('shots ->', outDir);
} catch (error) {
  console.error('shot error:', error.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
