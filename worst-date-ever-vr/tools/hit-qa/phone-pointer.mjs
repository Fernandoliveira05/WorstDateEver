#!/usr/bin/env node
/**
 * Live phone-pointer drive (IWER Quest 3, mono): bedroom, left controller holds
 * the phone facing the eye, the right controller's laser is steered onto a
 * phone button, then the controller sweeps sideways while every rendered frame
 * records the drawn fingertip/finger against the drawn laser. Captures a frame
 * mid-sweep and at rest, pulls the trigger, reports which button fired.
 *
 *   node tools/hit-qa/phone-pointer.mjs --url http://127.0.0.1:5199 --cdp http://127.0.0.1:9241 --out <dir> --tag after
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { open, evaluate, wait, closePage } from './live-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const baseUrl = option('url', 'http://127.0.0.1:5199').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9241').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/runtime-defects');
const tag = option('tag', 'after');
mkdirSync(out, { recursive: true });

const page = await open(cdp, `${baseUrl}/?opening=off&xremu=mono`);
await page.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
const run = expression => evaluate(page, expression);
const shot = async name => {
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `B-${tag}-${name}.png`), Buffer.from(r.data, 'base64'));
};
for (let i = 0; i < 240 && !(await run('!!window.__wde?.scene && !!window.__xrDevice')); i++) await wait(250);
await wait(4000);
await run(`(async () => { document.getElementById('enter-vr').click();
  for (let i = 0; i < 150 && !window.__wde.scene.xrSession; i++) await new Promise(r => setTimeout(r, 200)); return true; })()`);
await wait(6000);
// Grab the phone with the left controller, bring it up, face it to the eye.
const setup = await run(`(async () => {
  const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, rig = w.rig.object3D;
  const sl = ms => new Promise(r => setTimeout(r, ms));
  w.menu?.close?.();
  const p = w.scenePhysics.props.get('wde_51');
  rig.updateMatrixWorld(true);
  const loc = rig.worldToLocal(new T.Vector3(p.body.position.x, p.body.position.y, p.body.position.z));
  const c = d.controllers.left;
  c.position.set(loc.x - .02, loc.y + .06, loc.z + .02); await sl(1500);
  c.updateButtonValue('squeeze', 1); await sl(1500);
  c.position.set(-.02, 1.33, -.3);
  for (let i = 0; i < 40 && new T.Vector3(p.body.position.x, p.body.position.y, p.body.position.z).distanceTo(rig.localToWorld(new T.Vector3(-.02, 1.33, -.3))) > .15; i++) await sl(500);
  for (let k = 0; k < 3; k++) {
    const s = w.phone.screen;
    const n = new T.Vector3(0, 0, 1).applyQuaternion(s.getWorldQuaternion(new T.Quaternion()));
    const eye = w.scene.renderer.xr.getCamera().getWorldPosition(new T.Vector3());
    const v = eye.sub(s.getWorldPosition(new T.Vector3())).normalize();
    const q = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w).premultiply(new T.Quaternion().setFromUnitVectors(n, v));
    c.quaternion.set(q.x, q.y, q.z, q.w); await sl(2500);
  }
  // Head looks at the phone.
  const center = rig.worldToLocal(w.phone.screen.getWorldPosition(new T.Vector3()));
  const eye = new T.Vector3(d.position.x, d.position.y, d.position.z);
  const hq = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, center, new T.Vector3(0, 1, 0)));
  d.quaternion.set(hq.x, hq.y, hq.z, hq.w);
  await sl(1500);
  return { held: p.held, phase: w.phone.getState().phase };
})()`);
// Shared measuring helpers, installed once.
await run(`(() => {
  const T = AFRAME.THREE, w = window.__wde, s = w.phone.screen, W = 420, H = 800, size = s.geometry.parameters;
  const end = w.scene.object3D.getObjectByName('Index4R_end');
  let knuckle = end; while (knuckle.name !== 'Index2R') knuckle = knuckle.parent;
  const line = w.scene.object3D.getObjectByName('XR pointer right');
  const plane = () => new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(0, 0, 1).applyQuaternion(s.getWorldQuaternion(new T.Quaternion())), s.getWorldPosition(new T.Vector3()));
  const px = p => { if (!p) return null; const l = s.worldToLocal(p.clone()); return [+((l.x / size.width + .5) * W).toFixed(1), +((.5 - l.y / size.height) * H).toFixed(1)]; };
  const world = (x, y) => s.localToWorld(new T.Vector3((x / W - .5) * size.width, (.5 - y / H) * size.height, 0));
  const read = () => {
    w.scene.object3D.updateMatrixWorld(true);
    const tip = end.getWorldPosition(new T.Vector3()), fd = tip.clone().sub(knuckle.getWorldPosition(new T.Vector3())).normalize();
    const lo = line.getWorldPosition(new T.Vector3()), ld = new T.Vector3(0, 0, -1).applyQuaternion(line.getWorldQuaternion(new T.Quaternion()));
    const fh = new T.Ray(tip, fd).intersectPlane(plane(), new T.Vector3()), lh = new T.Ray(lo, ld).intersectPlane(plane(), new T.Vector3());
    return { tip, fd, lo, ld, fh, lh, fingerPx: px(fh), laserPx: px(lh),
      gapPx: fh && lh ? +(Math.hypot(...px(fh).map((v, i) => v - px(lh)[i]))).toFixed(1) : null,
      originMm: +(tip.distanceTo(lo) * 1000).toFixed(1), angleDeg: +(fd.angleTo(ld) * 180 / Math.PI).toFixed(2) };
  };
  window.__pp = { read, world, px };
  return true;
})()`);
// Steer the laser onto "Janela" (canvas 210, 607) from ~14 cm, below-right.
const aimed = await run(`(async () => {
  const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, rig = w.rig.object3D, c = d.controllers.right;
  const sl = ms => new Promise(r => setTimeout(r, ms));
  const target = window.__pp.world(210, 607);
  const eye = w.scene.renderer.xr.getCamera().getWorldPosition(new T.Vector3());
  const from = target.clone().add(eye.clone().sub(target).normalize().multiplyScalar(.16)).add(new T.Vector3(.08, -.07, 0));
  const fl = rig.worldToLocal(from.clone()), tl = rig.worldToLocal(target.clone());
  const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(fl, tl, new T.Vector3(0, 1, 0)));
  c.position.set(fl.x, fl.y, fl.z); c.quaternion.set(q.x, q.y, q.z, q.w); await sl(3000);
  for (let i = 0; i < 6; i++) {
    const r = window.__pp.read(); if (!r.lh) break;
    if (r.lh.distanceTo(target) < .0006) break;
    const turn = new T.Quaternion().setFromUnitVectors(r.ld, target.clone().sub(r.lo).normalize());
    const rq = rig.getWorldQuaternion(new T.Quaternion());
    const local = rq.clone().invert().multiply(turn).multiply(rq);
    const nq = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w).premultiply(local);
    c.quaternion.set(nq.x, nq.y, nq.z, nq.w); await sl(2000);
  }
  await sl(1500);
  const r = window.__pp.read();
  return { laserPx: r.laserPx, fingerPx: r.fingerPx, gapPx: r.gapPx, originMm: r.originMm, angleDeg: r.angleDeg };
})()`);
// Sweep: small yaw + lateral steps; record every second rendered frame.
const sweep = await run(`(async () => {
  const T = AFRAME.THREE, w = window.__wde, c = window.__xrDevice.controllers.right, r = w.scene.renderer;
  const samples = []; const orig = r.render.bind(r); let n = 0;
  r.render = function (a, b) { orig(a, b); if (n++ % 2 === 0) { const m = window.__pp.read(); samples.push([m.gapPx, m.originMm, m.angleDeg]); } };
  window.__ppSweep = { c, q0: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w], p0: [c.position.x, c.position.y, c.position.z], orig, samples };
  const step = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -.015);
  for (let i = 0; i < 8; i++) {
    const q = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w).multiply(step);
    c.quaternion.set(q.x, q.y, q.z, q.w); c.position.set(c.position.x - .003, c.position.y, c.position.z);
    await new Promise(res => setTimeout(res, 140));
  }
  return true;
})()`);
await shot('mid-sweep');
const midSweep = await run(`(() => { const m = window.__pp.read(); return { laserPx: m.laserPx, fingerPx: m.fingerPx, gapPx: m.gapPx, originMm: m.originMm, angleDeg: m.angleDeg }; })()`);
const settled = await run(`(async () => {
  const s = window.__ppSweep, w = window.__wde;
  s.c.quaternion.set(...s.q0); s.c.position.set(...s.p0);
  await new Promise(res => setTimeout(res, 4000));
  w.scene.renderer.render = s.orig;
  const m = window.__pp.read();
  const gaps = s.samples.map(x => x[0]).filter(v => v != null);
  return { samples: s.samples, maxGapPx: Math.max(...gaps), rest: { laserPx: m.laserPx, fingerPx: m.fingerPx, gapPx: m.gapPx, originMm: m.originMm, angleDeg: m.angleDeg } };
})()`);
await shot('rest');
const click = await run(`(async () => {
  const w = window.__wde, c = window.__xrDevice.controllers.right; const sl = ms => new Promise(r => setTimeout(r, ms));
  const before = w.phone.getState().windowTime;
  c.updateButtonValue('trigger', 1); await sl(1500); c.updateButtonValue('trigger', 0); await sl(1500);
  return { windowTimeBefore: before, windowTimeAfter: w.phone.getState().windowTime };
})()`);
const report = { tag, setup, aimed, midSweep, sweep: settled, click };
writeFileSync(join(out, `B-${tag}-pointer.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ...report, sweep: { maxGapPx: settled.maxGapPx, rest: settled.rest, n: settled.samples.length } }, null, 1));
await closePage(cdp, page);
process.exit(0);
