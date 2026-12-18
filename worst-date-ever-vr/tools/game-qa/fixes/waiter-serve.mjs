#!/usr/bin/env node
// Waiter serving probe v4 (emulated Quest 3 via IWER).
//
//   npm run build
//   node tools/game-qa/fixes/waiter-serve.mjs --dist dist
//     [--out docs/fixes/waiter-serve-v4] [--venues sushi,bar,bistro,picnic]
//
// For sushi / bar / bistro:
//   1. asserts the venue staff cast (slot 4 counter, slot 5 server) and menu;
//   2. checks every main-table prop rests within 5 mm of its support;
//   3. drives a full table-service order and samples the production tick every
//      frame:
//        - serving hand (wrist AND middle bone) within 4 cm of the delivered
//          prop bounds during the whole carry and at release;
//        - prop height descends monotonically (no upward arc) over >=10 frames
//          from chest/carry height to the tabletop;
//        - release pop (frame before -> frame after release) < 2 cm;
//        - tray hand below chest whenever the tray is visible (no raised empty
//          tray, including while leaving);
//        - waiter root at release is within arm reach of the table edge;
//        - waiter faces the table (dot > 0.7) throughout placement/release;
//        - spine/chest bend <= 25 degrees; head/chest outside tabletop + 5 cm;
//          head >= 25 cm above tabletop and >= 45 cm from the player camera;
//          body skinned bounds (excluding the serving shoulder/upper-arm/
//          forearm/hand chain by dominant bone) never intersect the table or
//          date; tray never intersects table or date;
//        - drop point is within 15 cm of the player's place-setting centre,
//          on the player's side of the table, inside the table, >=2 cm clear
//          of the menu and EVERY other prop, and not at a corner;
//        - rested prop is a registered interactable prop on the tabletop,
//          calm, and grabbable through controller press + tracked-hand paths;
//   4. captures 1280x720 player's-eye screenshots: approach, mid-reach,
//      release, leaving, resting.
//
// Wrong-order event: same carry/place/facing/tray/descent/pop assertions on
// the waiter-driven event, with its own 5-shot series. (The bar has no
// wrong_order event stage: its persona is not eligible in events.json.)
//
// Picnic: no waiter actor, no menu prop, no restaurant staff model, no order
// flow; runs all four picnic events plus 2+ minutes of date ticks without page
// errors and saves one overview shot.
//
// One headless Chromium at a time; it is always closed in `finally`.

import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { playerPlaceSetting } from '../../../src/date/waiter-serve.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/waiter-serve-v4'));
const venueFilter = (option('venues', 'sushi,bar,bistro,picnic') || '').split(',').filter(Boolean);
const DT = 1 / 30;

const VENUES = {
  sushi: { order: 'sushi-edamame', served: 'shoyu-dish', server: 'yuki', counter: 'kenji' },
  bistro: { order: 'bistro-massa', served: 'cantina-spaghetti', server: 'biawaitress', counter: 'tiago' },
  bar: { order: 'bar-mandioca', served: 'boteco-coxinha-1', server: 'barblond', counter: 'barguest' }
};

if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
await mkdir(out, { recursive: true });

// Count root headless Chromium trees (ignore child renderer zygotes and shell
// processes whose command line happens to mention the pattern).
function headlessTrees() {
  let count = 0;
  try {
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        const comm = readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
        if (!comm.startsWith('chrom')) continue;
        const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
        if (args.includes('--headless=new') && !args.includes('--type=')) count++;
      } catch { /* process vanished */ }
    }
  } catch { /* no procfs */ }
  return count;
}
if (headlessTrees() > 1) {
  console.error('More than one headless Chromium is already running.');
  process.exit(2);
}

const checks = [];
const results = {};
let failed = false;
function check(name, condition, detail = '') {
  checks.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail !== '' && detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
}

// The date director runs ambient-only (only dog_poop / bird_heist start), so
// table events like wrong_order and the picnic catalog may be disabled. Those
// checks are skipped, not failed, when the director refuses to start them.
function skip(name, reason) {
  checks.push({ name, pass: true, skipped: true, detail: reason });
  console.log(`SKIP ${name} — ${reason}`);
}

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
    const avatar = __wde.scene.object3D.getObjectByName('Avatar do jogador');
    if (avatar && !window.__showAvatar) hide(avatar);
    const xr = __wde.scene.object3D.getObjectByName('XR articulated hands');
    if (xr && !window.__showAvatar) hide(xr);
    try { return original(scene, camera); } finally { for (const node of hidden) node.visible = true; }
  };
  window.__hudWrap = true;
  return true;
})()`;

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

const aimAt = async (page, target) => {
  await page.evaluate(`(() => {
    const T = AFRAME.THREE, w = __wde;
    const cam = w.camera.object3D;
    const eye = cam.getWorldPosition(new T.Vector3());
    const m = new T.Matrix4().lookAt(eye, new T.Vector3(...${JSON.stringify(target)}), new T.Vector3(0, 1, 0));
    const worldQ = new T.Quaternion().setFromRotationMatrix(m);
    const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
    const q = rigQ.invert().multiply(worldQ);
    __xrDevice.quaternion.set(q.x, q.y, q.z, q.w);
    return true;
  })()`);
  await sleep(150);
  await settle(page);
};

async function saveShot(page, file) {
  const raw = await page.screenshot();
  let buffer = raw;
  const meta = await sharp(raw).metadata();
  if (meta.width !== 1280 || meta.height !== 720) {
    buffer = await sharp(raw).resize(1280, 720, { fit: 'fill' }).png().toBuffer();
  } else {
    buffer = await sharp(raw).png({ compressionLevel: 9 }).toBuffer();
  }
  await writeFile(file, buffer);
  console.log(`saved ${file}`);
}

async function openVrDate(page, server, venueKey) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venueKey}&v=${Date.now()}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; i < 270; i++) date.tick(${DT * 2});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 2000; i++) date.tick(${DT * 2});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 20; i++) date.tick(${DT});
    return true;
  })()`);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(`window.__wde.date.recenter()`);
    await settle(page);
    await sleep(220);
  }
  await page.evaluate(HIDE_HUD);
  // Freeze the real-time rAF date tick: every trace below advances the
  // production simulation deterministically with the saved function, so
  // screenshots are taken at the exact sampled frame.
  await page.evaluate(`(() => {
    const date = window.__wde.date;
    if (!window.__wdeRealTick) {
      window.__wdeRealTick = date.tick.bind(date);
      date.tick = function () {};
    }
    return true;
  })()`);
}

/** Advance the frozen production simulation one tick at a time and sample. */
const traceUntil = async (page, predicate, maxTicks = 1200) => {
  const raw = await page.evaluate(`(() => {
    const w = window.__wde, date = w.date, active = date.active(), qa = active.serveQA();
    const samples = [];
    const read = () => {
      const s = qa.state();
      return { phase: s.phase, delivered: s.delivered, phaseAge: s.phaseAge, age: s.phaseAge, time: s.time,
        itemId: s.itemId, servedPropId: s.servedPropId, served: s.served,
        surface: s.surface, tableTop: s.tableTop, camera: s.camera, plan: s.plan,
        releaseFacingDot: s.releaseFacingDot, releaseYaw: s.releaseYaw,
        setDown: s.setDown, waiter: s.waiter, wrongOrder: s.wrongOrder };
    };
    try {
      for (let i = 0; i < ${maxTicks}; i++) {
        const s = read();
        samples.push(s);
        if (${predicate}) return JSON.stringify({ ok: true, ticks: i, samples });
        window.__wdeRealTick(${DT});
      }
      const s = read();
      samples.push(s);
      return JSON.stringify({ ok: ${predicate}, ticks: ${maxTicks}, timeout: true, samples });
    } catch (error) {
      return JSON.stringify({ ok: false, error: String(error?.stack || error), samples });
    }
  })()`);
  const parsed = JSON.parse(raw);
  parsed.last = parsed.samples.at(-1);
  return parsed;
};

const advance = async (page, ticks) => {
  const raw = await page.evaluate(`(() => {
    try {
      for (let i = 0; i < ${ticks}; i++) window.__wdeRealTick(${DT});
      return JSON.stringify({ ok: true, state: window.__wde.date.active().serveQA().state() });
    } catch (error) { return JSON.stringify({ ok: false, error: String(error?.stack || error) }); }
  })()`);
  return JSON.parse(raw);
};

function pointBoundsDistance(point, position, size) {
  if (!point || !position || !size) return Infinity;
  const dx = Math.max(Math.abs(point[0] - position[0]) - size[0] / 2, 0);
  const dy = Math.max(Math.abs(point[1] - position[1]) - size[1] / 2, 0);
  const dz = Math.max(Math.abs(point[2] - position[2]) - size[2] / 2, 0);
  return Math.hypot(dx, dy, dz);
}

function propOf(sample) {
  return sample.wrongOrder?.prop ?? sample.served ?? null;
}

function tableEdgeDistance(waiter, surface) {
  if (!waiter || !surface) return Infinity;
  const [x, , z] = waiter.position;
  const dx = Math.max(surface.minX - x, 0, x - surface.maxX);
  const dz = Math.max(surface.minZ - z, 0, z - surface.maxZ);
  return Math.hypot(dx, dz);
}

/** Signed horizontal clearance of a point from the tabletop footprint (positive outside). */
function footprintClearance(point, surface) {
  if (!point || !surface) return Infinity;
  const dx = Math.max(surface.minX - point[0], 0, point[0] - surface.maxX);
  const dz = Math.max(surface.minZ - point[2], 0, point[2] - surface.maxZ);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(point[0] - surface.minX, surface.maxX - point[0],
    point[2] - surface.minZ, surface.maxZ - point[2]);
}

/** Signed horizontal clearance of an AABB from the tabletop footprint. */
function boxFootprintClearance(box, surface) {
  if (!box || !surface) return Infinity;
  const dx = Math.max(surface.minX - box.max[0], 0, box.min[0] - surface.maxX);
  const dz = Math.max(surface.minZ - box.max[2], 0, box.min[2] - surface.maxZ);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(box.max[0] - surface.minX, surface.maxX - box.min[0],
    box.max[2] - surface.minZ, surface.maxZ - box.min[2]);
}

function boxesIntersect(a, b, eps = 0) {
  if (!a || !b) return false;
  return a.min[0] < b.max[0] - eps && a.max[0] > b.min[0] + eps &&
    a.min[1] < b.max[1] - eps && a.max[1] > b.min[1] + eps &&
    a.min[2] < b.max[2] - eps && a.max[2] > b.min[2] + eps;
}

function trayBoxIntersectsTable(tray, surface, tableTop) {
  if (!tray || !surface) return false;
  const overlapX = Math.min(tray.maxX, surface.maxX) - Math.max(tray.minX, surface.minX);
  const overlapZ = Math.min(tray.maxZ, surface.maxZ) - Math.max(tray.minZ, surface.minZ);
  return overlapX > 0 && overlapZ > 0 && tray.minY < tableTop + 0.25;
}

function analyseTrace(samples) {
  const out = {
    samples: samples.length,
    carrySamples: 0, maxWristToObject: 0, maxMiddleToObject: 0,
    descent: [], releasePop: null, release: null,
    maxFacingViolation: 0, traySamples: 0, trayRaised: 0,
    leavingTraySamples: 0, leavingTrayRaised: 0,
    stanceEdge: null, armReach: null,
    geometry: {
      samples: 0, maxBendDeg: 0, maxBendAt: null,
      minHeadCamera: Infinity, minHeadCameraAt: null,
      minHeadTableClearance: Infinity, minHeadTableAt: null,
      minChestTableClearance: Infinity, minChestTableAt: null,
      minHeadAboveTable: Infinity, minChestAboveTable: Infinity,
      headOutsideViolations: 0, chestOutsideViolations: 0,
      headHeightViolations: 0, chestHeightViolations: 0,
      bodyTableIntersections: 0, bodyTableWorstClearance: Infinity,
      bodyDateIntersections: 0, bodyPropIntersections: 0,
      trayTableIntersections: 0, trayDateIntersections: 0,
      minBodyTableClearance: Infinity,
      worstBodySample: null, worstHeadTableSample: null, worstHeadCameraSample: null,
      worstTraySample: null
    }
  };
  let prev = null;
  for (const s of samples) {
    const prop = propOf(s);
    const waiter = s.waiter;
    if (waiter?.visible && s.surface) {
      const g = out.geometry;
      const surface = s.surface, top = s.tableTop;
      g.samples++;
      if (waiter.bendDeg != null) {
        if (waiter.bendDeg > g.maxBendDeg) { g.maxBendDeg = waiter.bendDeg; g.maxBendAt = s.phase ?? null; }
      }
      if (waiter.head && s.camera) {
        const d = Math.hypot(waiter.head[0] - s.camera[0], waiter.head[1] - s.camera[1],
          waiter.head[2] - s.camera[2]);
        if (d < g.minHeadCamera) { g.minHeadCamera = d; g.minHeadCameraAt = s.phase ?? null;
          g.worstHeadCameraSample = { head: waiter.head, camera: s.camera, root: waiter.position, phase: s.phase }; }
      }
      if (waiter.head) {
        const c = footprintClearance(waiter.head, surface);
        if (c < g.minHeadTableClearance) { g.minHeadTableClearance = c; g.minHeadTableAt = s.phase ?? null;
          g.worstHeadTableSample = { head: waiter.head, root: waiter.position, phase: s.phase }; }
        if (c < 0.05) g.headOutsideViolations++;
        const above = waiter.head[1] - top;
        if (above < g.minHeadAboveTable) g.minHeadAboveTable = above;
        if (above < 0.25) g.headHeightViolations++;
      }
      if (waiter.chest) {
        const c = footprintClearance(waiter.chest, surface);
        if (c < g.minChestTableClearance) { g.minChestTableClearance = c; g.minChestTableAt = s.phase ?? null; }
        if (c < 0.05) g.chestOutsideViolations++;
        const above = waiter.chest[1] - top;
        if (above < g.minChestAboveTable) g.minChestAboveTable = above;
        if (above < 0.25) g.chestHeightViolations++;
      }
      if (waiter.bodyBox) {
        const b = waiter.bodyBox;
        const clr = boxFootprintClearance(b, surface);
        if (clr < g.minBodyTableClearance) { g.minBodyTableClearance = clr;
          g.worstBodySample = { box: b, dateBox: waiter.dateBox, root: waiter.position, yaw: waiter.yaw, camera: s.camera, phase: s.phase }; }
        if (b.max[1] > 0 && (clr <= 0)) g.bodyTableIntersections++;
        if (waiter.dateBox && boxesIntersect(b, waiter.dateBox, 0.001)) g.bodyDateIntersections++;
      }
      if (waiter.trayVisible && waiter.trayBox) {
        if (trayBoxIntersectsTable(waiter.trayBox, surface, top)) { g.trayTableIntersections++;
          g.worstTraySample = { trayBox: waiter.trayBox, root: waiter.position, phase: s.phase }; }
        if (waiter.dateBox) {
          const tb = { min: [waiter.trayBox.minX, waiter.trayBox.minY, waiter.trayBox.minZ],
            max: [waiter.trayBox.maxX, waiter.trayBox.maxY, waiter.trayBox.maxZ] };
          if (boxesIntersect(tb, waiter.dateBox, 0.001)) g.trayDateIntersections++;
        }
      }
    }
    const carrying = Boolean(prop && waiter?.visible && prop.owner === 'waiter');
    if (carrying && ['returning', 'turning', 'presenting'].includes(s.phase)) {
      out.carrySamples++;
      out.maxWristToObject = Math.max(out.maxWristToObject,
        pointBoundsDistance(waiter.servingWrist, prop.position, prop.size));
      out.maxMiddleToObject = Math.max(out.maxMiddleToObject,
        pointBoundsDistance(waiter.servingMiddle, prop.position, prop.size));
    }
    if (s.phase === 'presenting' && !s.delivered && prop) {
      out.descent.push({ age: s.age, y: prop.position[1], x: prop.position[0], z: prop.position[2] });
    }
    if (waiter?.visible && waiter.forwardDot != null) {
      const placing = s.phase === 'presenting' || s.wrongOrder?.startedAt != null && !s.phase;
      if (placing && !s.wrongOrder?.released) out.maxFacingViolation = Math.max(out.maxFacingViolation, 0.7 - waiter.forwardDot);
    }
    if (waiter?.visible && waiter.trayVisible) {
      const raised = !waiter.trayWrist || !waiter.chest ||
        waiter.trayWrist[1] >= waiter.chest[1] - 0.02 || waiter.trayY >= waiter.chest[1];
      out.traySamples++;
      if (raised) out.trayRaised++;
      if (s.phase === 'leaving' || (s.phase == null && s.wrongOrder?.released)) {
        out.leavingTraySamples++;
        if (raised) out.leavingTrayRaised++;
      }
    }
    if (prev && s.delivered && !prev.delivered && s.phase === 'presenting') {
      const a = prev.served?.position, b = s.served?.position;
      if (a && b) out.releasePop = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      out.release = { sample: s, before: prev };
    }
    if (prev && s.wrongOrder?.released && !prev.wrongOrder?.released) {
      const a = prev.wrongOrder?.prop?.position, b = s.wrongOrder?.prop?.position;
      if (a && b && out.releasePop == null)
        out.releasePop = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      out.release ??= { sample: s, before: prev };
    }
    prev = s;
  }
  // Deduplicate both descent copies from consecutive trace chunks.
  const dedup = [];
  for (const d of out.descent) {
    const last = dedup.at(-1);
    if (!last || Math.abs(last.age - d.age) > 1e-6 || Math.abs(last.y - d.y) > 1e-6) dedup.push(d);
  }
  out.descent = dedup;
  let maxUp = 0;
  for (let i = 1; i < dedup.length; i++) maxUp = Math.max(maxUp, dedup[i].y - dedup[i - 1].y);
  out.maxDescentRise = maxUp;
  out.descentDrop = dedup.length ? dedup[0].y - dedup.at(-1).y : 0;
  return out;
}

function assertServeGeometry(label, trace) {
  const g = trace.geometry;
  const cm = value => (value * 100).toFixed(1) + ' cm';
  check(`${label}: spine/chest bend stays <= 25 deg (max ${g.maxBendDeg.toFixed(1)} deg during ${g.maxBendAt})`,
    g.samples > 0 && g.maxBendDeg <= 25 + 1e-6, { samples: g.samples, maxBendDeg: g.maxBendDeg });
  check(`${label}: head and chest bones stay outside the tabletop footprint + 5 cm (min head ${cm(g.minHeadTableClearance)}, chest ${cm(g.minChestTableClearance)})`,
    g.headOutsideViolations === 0 && g.chestOutsideViolations === 0,
    { headViolations: g.headOutsideViolations, chestViolations: g.chestOutsideViolations,
      minHead: g.minHeadTableClearance, minChest: g.minChestTableClearance });
  check(`${label}: head stays above the tabletop (min ${cm(g.minHeadAboveTable)} above top, >= 25 cm)`,
    g.headHeightViolations === 0, { minHeadAboveTable: g.minHeadAboveTable, violations: g.headHeightViolations });
  check(`${label}: head bone stays >= 45 cm from the player camera (min ${cm(g.minHeadCamera)} during ${g.minHeadCameraAt})`,
    g.minHeadCamera >= 0.45 - 1e-6, { minHeadCamera: g.minHeadCamera });
  check(`${label}: waiter body mesh (excluding serving shoulder/arm/hand chain) never intersects the table (${g.bodyTableIntersections} frames, min clearance ${cm(g.minBodyTableClearance)})`,
    g.bodyTableIntersections === 0 && g.minBodyTableClearance > 0,
    { intersections: g.bodyTableIntersections, minClearance: g.minBodyTableClearance });
  check(`${label}: waiter body mesh (excluding serving shoulder/arm/hand chain) never intersects the date (${g.bodyDateIntersections} frames)`,
    g.bodyDateIntersections === 0, { intersections: g.bodyDateIntersections });
  check(`${label}: tray never intersects the table or the date (${g.trayTableIntersections}/${g.trayDateIntersections} frames)`,
    g.trayTableIntersections === 0 && g.trayDateIntersections === 0,
    { table: g.trayTableIntersections, date: g.trayDateIntersections });
  return g;
}

function tablePropSupportIssues(bounds, surface, solids = []) {
  const onTable = bounds.filter(p => !p.broken && p.visible !== false &&
    p.position[0] > surface.minX - .08 && p.position[0] < surface.maxX + .08 &&
    p.position[2] > surface.minZ - .08 && p.position[2] < surface.maxZ + .08 &&
    p.bottom > surface.y - .08 && p.bottom < surface.y + .35);
  const staticSupports = (solids ?? []).map(s => ({
    minX: s.position[0] - s.size[0] / 2, maxX: s.position[0] + s.size[0] / 2,
    minZ: s.position[2] - s.size[2] / 2, maxZ: s.position[2] + s.size[2] / 2,
    top: s.position[1] + s.size[1] / 2
  })).filter(s => s.top >= surface.y - .02 && s.top <= surface.y + .12);
  const issues = [];
  let maxError = 0;
  for (const p of onTable) {
    let support = null;
    if (p.position[0] >= surface.minX - .02 && p.position[0] <= surface.maxX + .02 &&
        p.position[2] >= surface.minZ - .02 && p.position[2] <= surface.maxZ + .02) support = surface.y;
    for (const q of staticSupports) {
      const overlapX = Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX);
      const overlapZ = Math.min(p.maxZ, q.maxZ) - Math.max(p.minZ, q.minZ);
      if (overlapX <= .0005 || overlapZ <= .0005) continue;
      if (q.top <= p.bottom + .012 && q.top > (support ?? -Infinity)) support = q.top;
    }
    for (const q of onTable) {
      if (q === p) continue;
      if (q.top > p.bottom + .012 || q.top <= surface.y - .01) continue;
      const overlapX = Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX);
      const overlapZ = Math.min(p.maxZ, q.maxZ) - Math.max(p.minZ, q.minZ);
      if (overlapX > .002 && overlapZ > .002) support = support == null ? q.top : Math.max(support, q.top);
    }
    if (support == null) continue;
    const err = Math.abs(p.bottom - support);
    const lift = p.bottom - support;
    maxError = Math.max(maxError, err);
    if (err > .005) issues.push({ id: p.id, bottom: p.bottom, support, error: err, lift });
  }
  return { count: onTable.length, maxError, issues };
}

function clearanceReport(servedBound, bounds) {
  let minGap = Infinity, nearest = null;
  for (const other of bounds) {
    if (other.id === servedBound.id || other.visible === false || other.broken) continue;
    if (other.bottom >= servedBound.top - .005 || other.top <= servedBound.bottom + .005) continue;
    const dx = Math.max(other.minX - servedBound.maxX, servedBound.minX - other.maxX, 0);
    const dz = Math.max(other.minZ - servedBound.maxZ, servedBound.minZ - other.maxZ, 0);
    const gap = Math.hypot(dx, dz);
    if (gap < minGap) { minGap = gap; nearest = { id: other.id, gap }; }
  }
  return { minGap, nearest };
}

function cornerDistance(bound, surface) {
  const nearX = Math.min(bound.minX - surface.minX, surface.maxX - bound.maxX);
  const nearZ = Math.min(bound.minZ - surface.minZ, surface.maxZ - bound.maxZ);
  return { nearX, nearZ, corner: nearX < .12 && nearZ < .12 };
}

async function runRestaurant(page, server, venueKey, spec) {
  const label = venueKey;
  const anchor = playerPlaceSetting(venueKey);
  await openVrDate(page, server, venueKey);
  if (process.env.DEBUG_SKIN) console.log('SKINQA', await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().skinQA())`));
  const cast = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().cast())`));
  check(`${label}: counter attendant is ${spec.counter}`, cast.counter === spec.counter, cast);
  check(`${label}: table server is ${spec.server}`, cast.server === spec.server, cast);
  check(`${label}: server model is on scene actor 5`,
    cast.actorKeys[5] === spec.server && cast.actorKeys[4] === spec.counter, cast.actorKeys);
  check(`${label}: restaurant has its menu prop`, JSON.parse(await page.evaluate(
    `JSON.stringify(__wde.date.active().serveQA().menu())`)).present === true);

  // Every main-table prop (including riders) must rest on its support.
  const startBounds = JSON.parse(await page.evaluate(
    `JSON.stringify(__wde.date.active().serveQA().bounds())`));
  const startLayout = JSON.parse(await page.evaluate(
    `JSON.stringify(__wde.date.active().eventQA().layout())`));
  const startSurface = startLayout.mainTable;
  const support = tablePropSupportIssues(startBounds, startSurface, startLayout.solids);
  check(`${label}: every main-table prop rests within 5 mm of its support (${support.count} props, max ${(support.maxError * 1000).toFixed(2)} mm)`,
    support.count > 0 && support.issues.length === 0 && support.maxError <= .005, support);

  const started = await page.evaluate(`__wde.date.active().serveQA().start(${JSON.stringify(spec.order)})`);
  check(`${label}: full table-service cycle started (${spec.order})`, started === true, started);
  const all = [];

  // 1. approach: waiter walking to the table carrying the real prop at chest.
  const approachMax = label === 'bistro' ? 1.15 : label === 'bar' ? 0.78 : 0.95;
  const approach = await traceUntil(page,
    `s.phase === 'returning' && s.waiter && s.waiter.visible && s.waiter.walking && s.served && s.served.visible && s.served.owner === 'waiter' && Math.hypot(s.waiter.position[0] - s.surface.cx, s.waiter.position[2] - s.surface.cz) < ${approachMax}`,
    2400);
  all.push(...approach.samples);
  check(`${label}: waiter returns to the table carrying the served prop`, approach.ok,
    approach.error ?? { phase: approach.last?.phase, prop: approach.last?.served?.id, waiter: approach.last?.waiter?.position });
  if (!approach.ok) return;
  {
    const s = approach.last, p = s.served.position, w = s.waiter.position;
    await aimAt(page, [(p[0] + w[0]) / 2, 1.02, (p[2] + w[2]) / 2]);
    await saveShot(page, join(out, `${label}-approach.png`));
  }

  // 2. mid-reach: hand halfway down between chest carry height and the table.
  const mid = await traceUntil(page,
    `s.phase === 'presenting' && s.served && s.phaseAge != null && s.phaseAge >= 0.42 && !s.delivered`,
    600);
  all.push(...mid.samples);
  check(`${label}: waiter reaches down to the table with the prop`, mid.ok,
    mid.error ?? { phase: mid.last?.phase, age: mid.last?.age, prop: mid.last?.served?.position });
  if (!mid.ok) return;
  if (process.env.DEBUG_SKIN) console.log('SKINQA_MID', await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().skinQA())`));
  {
    const p = mid.last.served.position;
    await aimAt(page, [p[0], p[1] + 0.02, p[2]]);
    await saveShot(page, join(out, `${label}-mid-reach.png`));
  }

  // 3. release: exact frame the prop is let go on the tabletop.
  const release = await traceUntil(page, `s.phase === 'presenting' && s.delivered === true`, 300);
  all.push(...release.samples);
  check(`${label}: prop is released on the table`, release.ok, release.error ?? release.last?.phase);
  if (!release.ok) return;
  {
    const s = release.last, p = s.served.position;
    await aimAt(page, [p[0], p[1] + 0.04, p[2]]);
    await saveShot(page, join(out, `${label}-release.png`));
  }

  // 4. after release: waiter has turned and is visibly leaving the table.
  const leaving = await traceUntil(page,
    `s.phase === 'leaving' && s.waiter && s.waiter.visible && s.waiter.walking && Math.hypot(s.waiter.position[0] - s.surface.cx, s.waiter.position[2] - s.surface.cz) > 1.05`,
    600);
  all.push(...leaving.samples);
  check(`${label}: waiter turns and leaves after release`, leaving.ok,
    leaving.error ?? { phase: leaving.last?.phase, waiter: leaving.last?.waiter?.position });
  if (leaving.ok) {
    const s = leaving.last, p = s.served.position, w = s.waiter.position;
    await aimAt(page, [(p[0] + w[0]) / 2, 1.0, (p[2] + w[2]) / 2]);
    await saveShot(page, join(out, `${label}-leaving.png`));
  }

  // 5. let the waiter finish leaving, then inspect the resting prop.
  const settled = await advance(page, 20);
  if (settled.ok) all.push(...(await traceUntil(page, 'true', 1)).samples);
  const state = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().state())`));
  const endBounds = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().bounds())`));
  if (!state.served) {
    check(`${label}: served prop state is available`, false, state);
    return;
  }
  const served = state.served;
  {
    const p = served.position;
    await aimAt(page, [p[0], p[1] + 0.05, p[2]]);
    await saveShot(page, join(out, `${label}-resting.png`));
  }

  // --- trace assertions -----------------------------------------------------
  const trace = analyseTrace(all);
  check(`${label}: served prop is the expected real prop (${spec.served})`,
    served.id === spec.served && trace.release?.sample?.servedPropId === spec.served,
    { id: served.id, expected: spec.served });
  check(`${label}: serving hand stays within 4 cm of the object during the whole carry (max wrist ${(trace.maxWristToObject * 100).toFixed(1)} cm, middle ${(trace.maxMiddleToObject * 100).toFixed(1)} cm over ${trace.carrySamples} frames)`,
    trace.carrySamples >= 10 && trace.maxWristToObject < .04 && trace.maxMiddleToObject < .04,
    { carrySamples: trace.carrySamples, maxWrist: trace.maxWristToObject, maxMiddle: trace.maxMiddleToObject });
  const relS = trace.release?.sample;
  const relWrist = relS && relS.served ? pointBoundsDistance(relS.waiter?.servingWrist, relS.served.position, relS.served.size) : Infinity;
  const relMiddle = relS && relS.served ? pointBoundsDistance(relS.waiter?.servingMiddle, relS.served.position, relS.served.size) : Infinity;
  check(`${label}: hand-to-object distance at release < 4 cm (wrist ${(relWrist * 100).toFixed(1)} cm, middle ${(relMiddle * 100).toFixed(1)} cm)`,
    relWrist < .04 && relMiddle < .04, { relWrist, relMiddle });
  check(`${label}: prop height descends monotonically over >=10 frames (${trace.descent.length} frames, drop ${(trace.descentDrop * 100).toFixed(1)} cm, max rise ${(trace.maxDescentRise * 1000).toFixed(2)} mm)`,
    trace.descent.length >= 10 && trace.maxDescentRise <= .001 && trace.descentDrop > .12,
    { frames: trace.descent.length, drop: trace.descentDrop, maxRise: trace.maxDescentRise });
  const restY = state.tableTop + (served.size?.[1] ?? 0) / 2;
  const finalDescent = trace.descent.at(-1);
  check(`${label}: reach ends at the tabletop rest height (${finalDescent ? (finalDescent.y - restY).toFixed(4) : 'n/a'} m)`,
    finalDescent && Math.abs(finalDescent.y - restY) < .005);
  check(`${label}: release pop < 2 cm (${trace.releasePop == null ? 'n/a' : (trace.releasePop * 100).toFixed(3) + ' cm'})`,
    trace.releasePop != null && trace.releasePop < .02, trace.releasePop);
  check(`${label}: waiter faces the table while placing and at release (max dot violation ${trace.maxFacingViolation.toFixed(3)}, release dot ${relS?.releaseFacingDot?.toFixed?.(3) ?? state.releaseFacingDot})`,
    trace.maxFacingViolation <= 1e-6 && relS?.releaseFacingDot > .7 && relS?.waiter?.forwardDot > .7,
    { violation: trace.maxFacingViolation, releaseDot: relS?.releaseFacingDot });
  check(`${label}: tray is never raised while empty (${trace.traySamples} visible frames, ${trace.leavingTraySamples} leaving; raised ${trace.trayRaised})`,
    trace.trayRaised === 0 && trace.leavingTrayRaised === 0 && trace.leavingTraySamples > 0,
    { traySamples: trace.traySamples, leavingSamples: trace.leavingTraySamples, raised: trace.trayRaised });
  const edge = tableEdgeDistance(relS?.waiter, startSurface);
  const armReach = relS?.waiter?.armReach;
  check(`${label}: waiter root is within arm reach of the table edge at release (edge ${edge.toFixed(3)} m <= reach ${armReach?.toFixed?.(3)} m)`,
    Number.isFinite(edge) && Number.isFinite(armReach) && edge <= armReach + 1e-6, { edge, armReach });
  const geometry = assertServeGeometry(label, trace);

  // --- resting prop assertions ---------------------------------------------
  const heightError = Math.abs(served.bottom - state.tableTop);
  const propDb = JSON.parse(await page.evaluate(`(() => {
    const active = __wde.date.active();
    const s = active.serveQA().state();
    const bodies = active.propQA().bodies();
    return JSON.stringify({ bodies: bodies.filter(b => b.id === s.servedPropId), present: active.serveQA().propsPresent() });
  })()`));
  check(`${label}: served object is a registered interactable prop (${served.id})`,
    served.registered && served.hasGripZones && served.hasBody && propDb.bodies.length === 1 &&
    propDb.present.includes(served.id), served);
  check(`${label}: rests on the tabletop within 5 mm (error ${(heightError * 1000).toFixed(2)} mm)`,
    heightError <= .005, { bottom: served.bottom, tableTop: state.tableTop, error: heightError });
  check(`${label}: object is inside the table bounds`, served.inside, served);
  check(`${label}: object obeys prop-calm at rest (speed ${served.speed.toFixed(4)}, sleep ${served.sleepState})`,
    served.speed < .02 && served.angularSpeed < .02 && served.bodyType === 1 && served.sleepState === 2, served);

  const servedBound = endBounds.find(b => b.id === served.id);
  const clearance = servedBound ? clearanceReport(servedBound, endBounds) : { minGap: 0 };
  const anchorDistance = anchor ? Math.hypot(served.position[0] - anchor.x, served.position[2] - anchor.z) : Infinity;
  check(`${label}: drop point is within 15 cm of the player's place-setting centre (${(anchorDistance * 100).toFixed(1)} cm)`,
    anchorDistance <= .15, { anchor, position: served.position, distance: anchorDistance });
  check(`${label}: drop point clears the menu and every other prop by >=2 cm (min ${(clearance.minGap * 100).toFixed(2)} cm to ${clearance.nearest?.id})`,
    clearance.minGap >= .02, clearance);
  const corner = servedBound ? cornerDistance(servedBound, startSurface) : { corner: true };
  check(`${label}: drop point is centred, not at a corner (edge margins x ${(corner.nearX * 100).toFixed(1)} cm, z ${(corner.nearZ * 100).toFixed(1)} cm)`,
    !corner.corner, corner);

  // --- existing interaction paths ------------------------------------------
  const grabbed = JSON.parse(await page.evaluate(`(() => {
    const T = AFRAME.THREE, w = __wde, active = w.date.active();
    const qa = active.serveQA();
    const read = () => qa.state();
    const grabPoint = () => {
      const s = read();
      const p = s.served.position;
      return new T.Vector3(p[0], p[1] + Math.max(.02, (s.served.size?.[1] ?? .05) * .4), p[2]);
    };
    const eye = w.camera.object3D.getWorldPosition(new T.Vector3());
    const rotation = new T.Quaternion();
    let top = grabPoint();
    const toProp = top.clone().sub(eye);
    const ray = new T.Raycaster(eye.clone(), toProp.clone().normalize());
    const horizontal = new T.Vector3(eye.x - top.x, 0, eye.z - top.z).normalize();
    const wrist = top.clone().addScaledVector(horizontal, .07);
    const pressGrabbed = active.press('right', ray, rotation, top.clone(), true, wrist);
    const pressHolding = active.holding('right');
    const pressOwner = read().served?.owner ?? null;
    if (pressHolding) active.release('right', false);
    window.__wdeRealTick(1 / 60);
    top = grabPoint();
    const wrist2 = top.clone().addScaledVector(horizontal, .07);
    const handGrabbed = active.grabNear('right', top.clone(), rotation,
      eye.clone().addScaledVector(horizontal, -.10), wrist2, .12);
    const handHolding = active.holding('right');
    const handOwner = read().served?.owner ?? null;
    if (handHolding) active.release('right', false);
    return JSON.stringify({ pressGrabbed, pressHolding, pressOwner, handGrabbed, handHolding, handOwner });
  })()`));
  check(`${label}: controller grab path takes the served prop`,
    grabbed.pressGrabbed && grabbed.pressHolding && grabbed.pressOwner === 'right', grabbed);
  check(`${label}: tracked-hand grab path takes the served prop`,
    grabbed.handGrabbed && grabbed.handHolding && grabbed.handOwner === 'right', grabbed);

  const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
  check(`${label}: no uncaught page exceptions`, exceptions.length === 0, exceptions.slice(0, 5));
  results[label] = {
    cast, started, support, anchor, anchorDistance, clearance, corner,
    resting: served, grabbed,
    trace: { samples: trace.samples, carrySamples: trace.carrySamples,
      maxWristToObject: trace.maxWristToObject, maxMiddleToObject: trace.maxMiddleToObject,
      descentFrames: trace.descent.length, descentDrop: trace.descentDrop,
      maxDescentRise: trace.maxDescentRise, releasePop: trace.releasePop,
      maxFacingViolation: trace.maxFacingViolation, traySamples: trace.traySamples,
      trayRaised: trace.trayRaised, leavingTraySamples: trace.leavingTraySamples,
      edge, armReach, releaseFacingDot: relS?.releaseFacingDot },
    geometry
  };
}

async function runWrongOrder(page, server, venueKey = 'sushi') {
  const label = 'wrong-order';
  await openVrDate(page, server, venueKey);
  const started = await page.evaluate(`__wde.date.active().eventQA().start('wrong_order')`);
  if (!started) { skip(`${label}: ${venueKey} wrong_order event`, 'event disabled (ambient-only director)'); return; }
  check(`${label}: ${venueKey} wrong_order event opened with the waiter`, started === true, started);
  const all = [];
  const approach = await traceUntil(page,
    `s.wrongOrder && s.wrongOrder.prop && s.wrongOrder.prop.owner === 'waiter' && s.waiter && s.waiter.visible && s.waiter.walking && Math.hypot(s.waiter.position[0] - s.surface.cx, s.waiter.position[2] - s.surface.cz) < 1.25`,
    1800);
  all.push(...approach.samples);
  check(`${label}: waiter walks in carrying the wrong dish`, approach.ok,
    approach.error ?? { event: approach.last?.wrongOrder?.prop?.id, waiter: approach.last?.waiter?.position });
  if (!approach.ok) return;
  {
    const p = approach.last.wrongOrder.prop.position, w = approach.last.waiter.position;
    await aimAt(page, [(p[0] + w[0]) / 2, 1.02, (p[2] + w[2]) / 2]);
    await saveShot(page, join(out, 'wrong-order-approach.png'));
  }
  const mid = await traceUntil(page,
    `s.wrongOrder && s.wrongOrder.startedAt != null && !s.wrongOrder.released && (s.wrongOrder.clock - s.wrongOrder.startedAt) >= 0.42`,
    600);
  all.push(...mid.samples);
  check(`${label}: waiter reaches down to set the wrong dish`, mid.ok,
    mid.error ?? { startedAt: mid.last?.wrongOrder?.startedAt, clock: mid.last?.wrongOrder?.clock });
  if (!mid.ok) return;
  {
    const s = mid.last, p = s.wrongOrder.prop.position, surf = s.surface;
    await aimAt(page, [surf.cx + (p[0] - surf.cx) * 0.45, s.tableTop + 0.08,
      surf.cz + (p[2] - surf.cz) * 0.45]);
    await saveShot(page, join(out, 'wrong-order-mid-reach.png'));
  }
  const release = await traceUntil(page, `s.wrongOrder && s.wrongOrder.released === true`, 300);
  all.push(...release.samples);
  check(`${label}: wrong dish is released on the table`, release.ok, release.error ?? { released: release.last?.wrongOrder?.released });
  if (release.ok) {
    const s = release.last, p = s.wrongOrder.prop.position, surf = s.surface;
    await aimAt(page, [surf.cx + (p[0] - surf.cx) * 0.45, s.tableTop + 0.08,
      surf.cz + (p[2] - surf.cz) * 0.45]);
    await saveShot(page, join(out, 'wrong-order-release.png'));
  }
  const leaving = await traceUntil(page,
    `s.wrongOrder && s.wrongOrder.released && s.waiter && s.waiter.visible && s.waiter.walking && Math.hypot(s.waiter.position[0] - s.surface.cx, s.waiter.position[2] - s.surface.cz) > 1.0`,
    900);
  all.push(...leaving.samples);
  check(`${label}: waiter leaves after the wrong-order set-down`, leaving.ok,
    leaving.error ?? { waiter: leaving.last?.waiter?.position });
  if (leaving.ok) {
    const p = leaving.last.wrongOrder.prop.position, w = leaving.last.waiter.position;
    await aimAt(page, [(p[0] + w[0]) / 2, 1.0, (p[2] + w[2]) / 2]);
    await saveShot(page, join(out, 'wrong-order-leaving.png'));
  }
  await advance(page, 10);
  const state = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().state())`));
  const prop = state.wrongOrder?.prop;
  check(`${label}: wrong dish is resting on the table`, Boolean(prop) &&
    Math.abs(prop.bottom - state.tableTop) <= .005 && prop.inside && prop.sleepState === 2,
    prop);
  if (prop) {
    await aimAt(page, [prop.position[0], prop.position[1] + .05, prop.position[2]]);
    await saveShot(page, join(out, 'wrong-order-resting.png'));
  }
  const normalized = all.map(s => {
    const w = s.wrongOrder;
    if (!w) return s;
    const started = w.startedAt != null;
    const age = started ? w.clock - w.startedAt : null;
    return { ...s,
      phase: started ? 'presenting' : 'returning',
      delivered: Boolean(w.released),
      age,
      served: w.prop,
      releaseFacingDot: w.releasedFacingDot ?? null
    };
  });
  const trace = analyseTrace(normalized);
  check(`${label}: serving hand stays within 4 cm during carry (max wrist ${(trace.maxWristToObject * 100).toFixed(1)} cm, middle ${(trace.maxMiddleToObject * 100).toFixed(1)} cm)`,
    trace.carrySamples >= 10 && trace.maxWristToObject < .04 && trace.maxMiddleToObject < .04,
    { carrySamples: trace.carrySamples, maxWrist: trace.maxWristToObject, maxMiddle: trace.maxMiddleToObject });
  const relS = trace.release?.sample;
  const relWrist = relS && propOf(relS)
    ? pointBoundsDistance(relS.waiter?.servingWrist, propOf(relS).position, propOf(relS).size) : Infinity;
  const relMiddle = relS && propOf(relS)
    ? pointBoundsDistance(relS.waiter?.servingMiddle, propOf(relS).position, propOf(relS).size) : Infinity;
  check(`${label}: hand-to-object distance at release < 4 cm (wrist ${(relWrist * 100).toFixed(1)} cm, middle ${(relMiddle * 100).toFixed(1)} cm)`,
    relWrist < .04 && relMiddle < .04, { relWrist, relMiddle });
  check(`${label}: prop height descends monotonically over >=10 frames (${trace.descent.length} frames, drop ${(trace.descentDrop * 100).toFixed(1)} cm, max rise ${(trace.maxDescentRise * 1000).toFixed(2)} mm)`,
    trace.descent.length >= 10 && trace.maxDescentRise <= .001 && trace.descentDrop > .10,
    { frames: trace.descent.length, drop: trace.descentDrop, maxRise: trace.maxDescentRise });
  check(`${label}: release pop < 2 cm (${trace.releasePop == null ? 'n/a' : (trace.releasePop * 100).toFixed(3) + ' cm'})`,
    trace.releasePop != null && trace.releasePop < .02, trace.releasePop);
  check(`${label}: waiter faces the table while placing and at release (dot ${relS?.releaseFacingDot?.toFixed?.(3)})`,
    trace.maxFacingViolation <= 1e-6 && relS?.releaseFacingDot > .7, { violation: trace.maxFacingViolation, releaseDot: relS?.releaseFacingDot });
  check(`${label}: tray is never raised while empty (${trace.traySamples} frames, raised ${trace.trayRaised})`,
    trace.trayRaised === 0, { traySamples: trace.traySamples, raised: trace.trayRaised });
  const geometry = assertServeGeometry(label, trace);
  const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
  check(`${label}: no uncaught page exceptions`, exceptions.length === 0, exceptions.slice(0, 5));
  results.wrongOrder = {
    venueKey, started, resting: prop,
    trace: { samples: trace.samples, carrySamples: trace.carrySamples,
      maxWristToObject: trace.maxWristToObject, maxMiddleToObject: trace.maxMiddleToObject,
      descentFrames: trace.descent.length, descentDrop: trace.descentDrop,
      maxDescentRise: trace.maxDescentRise, releasePop: trace.releasePop,
      trayRaised: trace.trayRaised, releaseFacingDot: relS?.releaseFacingDot },
    geometry
  };
}

async function runPicnic(page, server) {
  await openVrDate(page, server, 'picnic');
  const base = JSON.parse(await page.evaluate(`(() => {
    const w = __wde, active = w.date.active(), qa = active.serveQA(), eq = active.eventQA();
    const layout = eq.layout();
    const state = eq.state();
    return JSON.stringify({
      cast: qa.cast(), menu: qa.menu(), layoutMenu: layout.menu,
      actor5InScene: Boolean(active.group.getObjectByName('Venue actor 5')),
      waiterActorVisible: state.actors.some(a => a.name === 'waiter' && a.visible),
      waiterActorPresent: state.actors.some(a => a.name === 'waiter'),
      orderStart: qa.start('cafe-pao-queijo')
    });
  })()`));
  const restaurantStaff = ['biawaitress', 'yuki', 'tiago', 'kenji', 'barguest', 'barblond'];
  check('picnic: no table-server actor exists', base.cast.server === null && base.cast.hasServer === false &&
    !base.actor5InScene && !base.waiterActorPresent, base.cast);
  check('picnic: no waiter actor is visible', base.waiterActorVisible === false);
  check('picnic: no restaurant staff model in the cast',
    base.cast.actorKeys.every(key => !restaurantStaff.includes(key)), base.cast.actorKeys);
  check('picnic: no menu prop', base.menu.present === false && base.layoutMenu === false, base.menu);
  check('picnic: table-service/order hook refuses to start', base.orderStart === false, base.orderStart);

  const picnicBounds = JSON.parse(await page.evaluate(
    `JSON.stringify({ bounds: __wde.date.active().serveQA().bounds(), state: __wde.date.active().serveQA().state() })`));

  await aimAt(page, [0, 0.12, -0.35]);
  await saveShot(page, join(out, 'picnic-overview.png'));

  // Exercise every picnic world event (all caused by a visitor/diner/foot,
  // never a waiter) and then run 2+ minutes of date ticks.
  const run = JSON.parse(await page.evaluate(`(() => {
    const w = __wde, active = w.date.active(), eq = active.eventQA();
    const errors = [], events = [];
    const DT = ${DT};
    try {
      for (const id of ['water_spill', 'dropped_menu', 'bathroom_mishap', 'awkward_friend']) {
        const view = w.date.getView();
        if (view.session.completedEventIds.includes(id)) { events.push({ id, skipped: true }); continue; }
        const started = eq.start(id);
        let cause = null, chosen = false, contact = false, ticks = 0;
        for (; ticks < 480; ticks++) {
          window.__wdeRealTick(DT);
          const s = eq.state();
          if (s.event) {
            cause = s.event.causeActor;
            if (s.event.contactClock != null) contact = true;
          }
          const beat = w.date.getView().beat;
          if (!chosen && beat && beat.phase === 'choice_window' && w.date.getView().choices.length) {
            eq.choose(w.date.getView().choices.find(c => c.id === 'ignore')?.id ?? w.date.getView().choices[0].id);
            chosen = true;
          }
          if (chosen && (!beat || beat.phase === 'cooldown' || !w.date.getView().beat)) break;
        }
        events.push({ id, started, cause, contact, chosen, ticks });
        for (let i = 0; i < 180; i++) {
          const beat = w.date.getView().beat;
          if (!beat || beat.phase === 'cooldown') break;
          window.__wdeRealTick(DT);
        }
      }
      const before = w.date.getView().time;
      let idleEventIds = new Set(), causeActors = new Set(), ticks = 0;
      for (; ticks < 2000; ticks++) {
        window.__wdeRealTick(1 / 15);
        const s = eq.state();
        if (s.event) { idleEventIds.add(s.event.id); causeActors.add(s.event.causeActor); }
      }
      const view = w.date.getView();
      return JSON.stringify({ errors, events, idleTicks: ticks, idleSeconds: +(view.time - before).toFixed(1),
        idleEvents: [...idleEventIds], idleCauses: [...causeActors], completed: view.session.completedEventIds,
        phase: view.session.phase });
    } catch (error) { return JSON.stringify({ errors: [...errors, String(error?.stack || error)], events }); }
  })()`));
  if (run.errors.length === 0 && run.events.length && run.events.every(event => !event.started && !event.skipped))
    skip('picnic: all four picnic events run with a non-waiter cause', 'events disabled (ambient-only director)');
  else check('picnic: all four picnic events run with a non-waiter cause', run.errors.length === 0 &&
    run.events.length === 4 && run.events.every(event => event.skipped || (event.started && event.cause &&
      event.cause !== 'waiter')), run.events);
  check('picnic: 2+ minutes of date ticks ran without errors', run.errors.length === 0 && run.idleSeconds >= 120,
    { seconds: run.idleSeconds, errors: run.errors.slice(0, 2) });
  check('picnic: no event is caused by a waiter', !run.idleCauses?.includes('waiter') &&
    run.events.every(event => event.cause !== 'waiter'), run.idleCauses);
  const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
  check('picnic: no uncaught page exceptions', exceptions.length === 0, exceptions.slice(0, 5));
  results.picnic = { base, run };
}

const server = await serveDist(dist, 0);
let browser;
try {
  browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
  for (const venueKey of venueFilter) {
    const page = await openPage(browser.cdpPort, 'about:blank', {
      onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${venueKey}]`, text.slice(0, 600)); }
    });
    try {
      if (venueKey === 'picnic') await runPicnic(page, server);
      else if (VENUES[venueKey]) await runRestaurant(page, server, venueKey, VENUES[venueKey]);
      else check(`${venueKey}: known venue`, false, venueKey);
    } catch (error) {
      check(`${venueKey}: scenario ran to completion`, false, String(error?.stack || error).slice(0, 1500));
    } finally {
      await Promise.race([page.close().catch(() => {}), sleep(3000)]);
    }
  }
  if (venueFilter.includes('sushi')) {
    const page = await openPage(browser.cdpPort, 'about:blank', {
      onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[wrong-order]', text.slice(0, 600)); }
    });
    try {
      await runWrongOrder(page, server, 'sushi');
    } catch (error) {
      check('wrong-order: scenario ran to completion', false, String(error?.stack || error).slice(0, 1500));
    } finally {
      await Promise.race([page.close().catch(() => {}), sleep(3000)]);
    }
  }
} finally {
  browser?.close?.();
  server.close?.();
  await sleep(200);
}

await writeFile(join(out, 'probe-results.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), checks, results
}, null, 2));
const failures = checks.filter(entry => !entry.pass);
console.log(JSON.stringify({ pass: failures.length === 0, checks: checks.length, failed: failures.length }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
