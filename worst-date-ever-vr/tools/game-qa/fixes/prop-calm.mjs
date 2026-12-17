#!/usr/bin/env node
// Prop-calm probe (emulated Quest 3 via IWER, ?xremu=1&perf&opening=off&venue=<id>).
//
// Table props at rest must be still and silent: they settle quickly, go to
// sleep and produce no impact events / sounds until something really hits
// them. For every venue this probe
//   1. enters immersive VR and steps the date deterministically to the seated
//      dialogue, counting every `impact` event (the bus that drives impact
//      audio, haptics, breakage and liquid splashes) from the first tick;
//   2. records the awake dynamic bodies at the start of the dialogue, after ~5 s
//      and counts impact events / prop speeds over the next 10 s at rest;
//   3. (--shots) captures the player's left-eye VR view of the table food at
//      rest; in the bar also the ice bucket with the bottle in and taken out.
//
//   npm run build && node tools/game-qa/fixes/prop-calm.mjs --dist dist --label after
//     [--out docs/fixes/prop-collision-calm] [--venues bar,sushi,bistro,picnic] [--shots]
//
// One headless Chromium at a time; it is always closed in `finally`.

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { SEAT_HEAD } from '../../../src/date/event-causes.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = name => args.includes('--' + name);
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/prop-collision-calm'));
const label = option('label', 'run');
const venueFilter = (option('venues', 'bar,sushi,bistro,picnic') || '').split(',').filter(Boolean);
const shots = flag('shots');
const live = flag('live');   // do not freeze the real-time loop; wait wall-clock seconds
const REST_SECONDS = Number(option('rest', 10));
const SETTLE_SECONDS = 5;
const DT = 1 / 60;
const VENUES = { bar: 'bar', sushi: 'sushi', bistro: 'bistro', picnic: 'picnic' };

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

const HIDE_HUD = `(() => {
  const renderer = __wde.scene.renderer;
  if (window.__hudWrap) return true;
  const original = renderer.render.bind(renderer);
  renderer.render = (scene, camera) => {
    const hidden = [];
    const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
    __wde.scene.object3D.traverseVisible(node => {
      const cameraCaption = node.parent === __wde.scene.camera.parent && node.material?.depthTest === false;
      const flatUi = node.isMesh && node.material?.depthTest === false;
      if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption && !flatUi) return;
      hide(node);
    });
    const camRoot = __wde.camera.object3D;
    if (camRoot) for (const child of [...camRoot.children]) hide(child);
    try { return original(scene, camera); }
    finally { for (const node of hidden) node.visible = true; }
  };
  window.__hudWrap = true;
  return true;
})()`;

// Count impact events on the venue bus from the moment the venue exists.
const INSTALL_COUNTER = `(() => {
  const active = __wde.date.active();
  const qa = active.propQA();
  const log = window.__impactLog = [];
  active.events.on('impact', e => {
    log.push({ t: +__wde.date.getView().time.toFixed(3), a: qa.labelOf(e.bodyA), b: qa.labelOf(e.bodyB),
      speed: +e.normalSpeed.toFixed(3), impulse: +(e.impulse ?? 0).toFixed(4) });
  });
  return true;
})()`;

const SNAPSHOT = `(() => {
  const qa = __wde.date.active().propQA();
  const bodies = qa.worldBodies();
  const props = qa.bodies();
  const awake = list => list.filter(b => b.sleepState !== 2);
  return JSON.stringify({
    dynamicBodies: bodies.length,
    awakeDynamic: awake(bodies).length,
    awakeIds: awake(bodies).map(b => b.id + ':' + b.speed.toFixed(3)),
    props: props.filter(p => p.mass > 0).length,
    awakeProps: awake(props.filter(p => p.mass > 0)).length,
    awakePropIds: awake(props.filter(p => p.mass > 0)).map(p => p.id + ':' + p.speed.toFixed(3)),
    contacts: qa.contacts(), iterations: qa.iterations?.(), trims: qa.trims?.()
  });
})()`;

const STEP = seconds => live ? `(async () => {
  const qa = __wde.date.active().propQA();
  const maxSpeed = {};
  const end = performance.now() + ${seconds} * 1000;
  while (performance.now() < end) {
    for (const p of qa.bodies()) if (p.mass > 0) maxSpeed[p.id] = Math.max(maxSpeed[p.id] ?? 0, p.speed);
    await new Promise(r => setTimeout(r, 50));
  }
  return JSON.stringify({ maxSpeed: Object.fromEntries(Object.entries(maxSpeed).map(([k, v]) => [k, +v.toFixed(3)])), drift: {} });
})()` : `(() => {
  const qa = __wde.date.active().propQA();
  const maxSpeed = {};
  const positions = {};
  const n = Math.round(${seconds} / ${DT});
  for (let i = 0; i < n; i++) {
    __wde.date.tick(${DT});
    if (i % 6 === 0) for (const p of qa.bodies()) {
      if (p.mass <= 0) continue;
      maxSpeed[p.id] = Math.max(maxSpeed[p.id] ?? 0, p.speed);
      positions[p.id] ??= { lo: p.position.slice(), hi: p.position.slice() };
      for (let k = 0; k < 3; k++) { positions[p.id].lo[k] = Math.min(positions[p.id].lo[k], p.position[k]);
        positions[p.id].hi[k] = Math.max(positions[p.id].hi[k], p.position[k]); }
    }
  }
  const drift = Object.fromEntries(Object.entries(positions).map(([id, { lo, hi }]) =>
    [id, +Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]).toFixed(4)]));
  return JSON.stringify({ maxSpeed: Object.fromEntries(Object.entries(maxSpeed).map(([k, v]) => [k, +v.toFixed(3)])), drift });
})()`;

async function openVrDate(page, server, venueKey) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venueKey}&v=${Date.now()}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await page.evaluate(INSTALL_COUNTER);
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component && !${live}) component.tick = function () {};
    if (${live}) { while (date.starting() || date.getView().session.phase !== 'dialogue') await new Promise(r => setTimeout(r, 100)); return true; }
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; i < 540; i++) date.tick(${DT * 2});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 3000; i++) date.tick(${DT * 2});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    return true;
  })()`);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(`window.__wde.date.recenter()`);
    await settle(page);
    await sleep(250);
  }
  await page.evaluate(HIDE_HUD);
}

const summarise = log => {
  const byPair = {};
  for (const e of log) {
    const key = [e.a, e.b].sort().join(' x ');
    byPair[key] = (byPair[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(byPair).sort((x, y) => y[1] - x[1]).slice(0, 12));
};

async function look(page, pitch, yaw) {
  await page.evaluate(`(() => { const T = AFRAME.THREE;
    const q = new T.Quaternion().setFromEuler(new T.Euler(${-pitch * Math.PI / 180}, ${-yaw * Math.PI / 180}, 0, 'YXZ'));
    __xrDevice.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`);
  await sleep(160);
  await settle(page);
}

async function shoot(page, name, pitch, yaw) {
  await look(page, pitch, yaw);
  const data = await page.screenshot();
  const eye = await sharpEye(data);
  await writeFile(join(out, `${name}.png`), eye);
  return join(out, `${name}.png`);
}

let sharpMod;
async function sharpEye(data) {
  sharpMod ??= (await import('sharp')).default;
  const meta = await sharpMod(data).metadata();
  return sharpMod(data).extract({ left: 0, top: 0, width: Math.floor(meta.width / 2), height: meta.height }).png().toBuffer();
}

await mkdir(out, { recursive: true });
const port = await freePort();
const cdpPort = await freePort();
const server = await serveDist(dist, port);
const browser = await launchChromium(cdpPort, { width: 1280, height: 720 });
const report = { label, venues: {} };
const shotPaths = [];
try {
  for (const key of venueFilter) {
    const page = await openPage(cdpPort, 'about:blank');
    try {
    await openVrDate(page, server, key);
    const load = await page.evaluate('JSON.stringify(window.__impactLog)');
    const loadLog = JSON.parse(load);
    await page.evaluate('window.__impactLog.length = 0; true');
    const start = JSON.parse(await page.evaluate(SNAPSHOT));
    const settleStep = JSON.parse(await page.evaluate(STEP(SETTLE_SECONDS)));
    const afterSettleLog = JSON.parse(await page.evaluate('JSON.stringify(window.__impactLog)'));
    const afterSettle = JSON.parse(await page.evaluate(SNAPSHOT));
    await page.evaluate('window.__impactLog.length = 0; true');
    const rest = JSON.parse(await page.evaluate(STEP(REST_SECONDS)));
    const restLog = JSON.parse(await page.evaluate('JSON.stringify(window.__impactLog)'));
    const end = JSON.parse(await page.evaluate(SNAPSHOT));
    // A bump to the table wakes every prop: they must settle and sleep again,
    // quietly (a few small impacts at most, none once they rest).
    await page.evaluate('window.__impactLog.length = 0; __wde.date.active().propQA().wakeAll(); true');
    const bump = { awakeAfter: {}, impactsUpTo: {}, byPair: null };
    let elapsed = 0;
    for (const mark of [0.5, 1, 2, 3, 5, 8, 12]) {
      await page.evaluate(STEP(mark - elapsed));
      elapsed = mark;
      const snap = JSON.parse(await page.evaluate(SNAPSHOT));
      bump.awakeAfter[mark + 's'] = snap.awakeProps;
      bump.impactsUpTo[mark + 's'] = JSON.parse(await page.evaluate('JSON.stringify(window.__impactLog)')).length;
      if (mark === 12) bump.awakeIds = snap.awakePropIds;
    }
    bump.byPair = summarise(JSON.parse(await page.evaluate('JSON.stringify(window.__impactLog)')));
    report.venues[key] = {
      loadImpactEvents: loadLog.length,
      atDialogueStart: start,
      settleWindow: { seconds: SETTLE_SECONDS, impactEvents: afterSettleLog.length, byPair: summarise(afterSettleLog) },
      after5s: afterSettle,
      rest: { seconds: REST_SECONDS, impactEvents: restLog.length, impactEventsPer10s: +(restLog.length * 10 / REST_SECONDS).toFixed(1),
        byPair: summarise(restLog), maxSpeed: rest.maxSpeed, drift: rest.drift },
      after15s: end
    };
    report.venues[key].bump = bump;
    if (shots) {
      const seat = SEAT_HEAD[key];
      const view = { bar: [28, 0], sushi: [30, 0], bistro: [28, 0], picnic: [32, 0] }[key];
      shotPaths.push(await shoot(page, `${label}-${key}-table-food`, view[0], view[1]));
      if (key === 'bar') {
        // The ice bucket sits beside the beer bottle: bottle in, bottle taken out,
        // bottle put back (head fixed at the seat; the date's view).
        const bucket = await page.evaluate(`(() => { const T = AFRAME.THREE; let o; __wde.scene.object3D.traverse(n => { if (!o && n.name === 'beer-bucket') o = n; });
          const p = o.getWorldPosition(new T.Vector3()); return [p.x, p.y, p.z]; })()`);
        const head = await page.evaluate(`(() => { const T = AFRAME.THREE;
          const p = __wde.camera.object3D.getWorldPosition(new T.Vector3()); return [p.x, p.y, p.z]; })()`);
        report.venues[key].bucketAt = bucket;
        const dx = bucket[0] - head[0], dy = bucket[1] + .04 - head[1], dz = bucket[2] - head[2];
        const yaw = Math.atan2(dx, -dz) * 180 / Math.PI;
        const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
        const tick = seconds => page.evaluate(`(() => { for (let i = 0; i < ${Math.round(seconds / DT)}; i++) __wde.date.tick(${DT}); return true; })()`);
        shotPaths.push(await shoot(page, `${label}-bar-ice-bucket-bottle-in`, pitch, yaw));
        const canMove = await page.evaluate(`typeof __wde.date.active().propQA().placeProp === 'function'`);
        if (canMove) {
        // Taken out, held in the air above and in front of the bucket (as a hand
        // or the bird holds it), then put back in.
        const hold = (x, y, z) => page.evaluate(`__wde.date.active().propQA().placeProp('bar-bottle', [${x}, ${y}, ${z}], true)`);
        await hold(bucket[0] - .039, bucket[1] + .14, bucket[2] - .035);
        await tick(0.2);
        shotPaths.push(await shoot(page, `${label}-bar-ice-bucket-bottle-lifting`, pitch, yaw));
        await hold(bucket[0] - .02, bucket[1] + .34, bucket[2] + .12);
        await tick(1.6);
        shotPaths.push(await shoot(page, `${label}-bar-ice-bucket-bottle-out`, pitch, yaw));
        await hold(bucket[0] - .039, bucket[1] + .15, bucket[2] - .035);
        await tick(0.15);
        shotPaths.push(await shoot(page, `${label}-bar-ice-bucket-bottle-back-mid`, pitch, yaw));
        await page.evaluate(`__wde.date.active().propQA().placeProp('bar-bottle', [${bucket[0] - .039}, ${bucket[1] + .052}, ${bucket[2] - .035}], false)`);
        await tick(1.8);
        shotPaths.push(await shoot(page, `${label}-bar-ice-bucket-bottle-back-in`, pitch, yaw));
        // Contact sheet: the bucket cropped from each VR-eye frame, enlarged.
        const sharp = (await import('sharp')).default;
        const names = ['in', 'lifting', 'out', 'back-mid', 'back-in'];
        const box = await page.evaluate(`(() => { const e = __wde.scene.renderer.xr.getCamera().cameras?.[0];
          if (!e) return null; const T = AFRAME.THREE; let o; __wde.scene.object3D.traverse(n => { if (!o && n.name === 'beer-bucket') o = n; });
          const p = o.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, .03, 0)).project(e);
          return { x: p.x, y: p.y }; })()`);
        const probeSize = shotPaths.length ? await sharp(shotPaths[1]).metadata() : null;
        if (box && probeSize) {
          const cx = Math.round((box.x * .5 + .5) * probeSize.width), cy = Math.round((-box.y * .5 + .5) * probeSize.height);
          const w = 210, h = 200;
          const crop = { left: Math.max(0, Math.min(probeSize.width - w, cx - w / 2)), top: Math.max(0, Math.min(probeSize.height - h, cy - h * .62)), width: w, height: h };
          report.venues[key].cropBox = crop;
          const tiles = [];
          for (const name of names) tiles.push(await sharp(join(out, `${label}-bar-ice-bucket-bottle-${name}.png`)).extract(crop).resize(w * 2, h * 2, { kernel: 'lanczos3' }).png().toBuffer());
          await sharp({ create: { width: w * 2 * names.length, height: h * 2, channels: 3, background: '#111' } })
            .composite(tiles.map((input, i) => ({ input, left: i * w * 2, top: 0 }))).png().toFile(join(out, `${label}-bar-ice-bucket-sequence.png`));
          shotPaths.push(join(out, `${label}-bar-ice-bucket-sequence.png`));
        }
        report.venues[key].iceAfterRoundTrip = await page.evaluate(`JSON.stringify(__wde.date.active().propQA().ice()?.asleep)`);
        } else {
          // A build without the QA mover (the "before" baseline): just the bucket, bottle in.
          const sharp = (await import('sharp')).default;
          const crop = { left: 255, top: 215, width: 210, height: 200 };
          await sharp(join(out, `${label}-bar-ice-bucket-bottle-in.png`)).extract(crop).resize(420, 400, { kernel: 'lanczos3' }).png()
            .toFile(join(out, `${label}-bar-ice-bucket-bottle-in-crop.png`));
          shotPaths.push(join(out, `${label}-bar-ice-bucket-bottle-in-crop.png`));
        }
      }
    }
    } finally { await Promise.race([page.close().catch(() => {}), sleep(3000)]); }
  }
} finally {
  browser.close?.();
  server.close();
}
await writeFile(join(out, `${label}-metrics.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
for (const p of shotPaths) console.log('shot', p);
process.exit(0);
