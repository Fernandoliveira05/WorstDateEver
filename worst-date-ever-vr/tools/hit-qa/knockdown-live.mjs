#!/usr/bin/env node
/**
 * Live knockdown capture for the park date: the REAL chain, no stubs.
 *
 * tools/hit-qa/capture.mjs drives a separate machine with a fake rig reader
 * (`clock.rig`) and a no-op onRagdoll, so it could not show that the live
 * knockdown never went down or got up (QA run 2, D1). This harness instead
 * sweeps a tracked-hand proxy through the date's head and lets the venue run:
 * sensor -> rig -> collision -> ImpactEvent -> hit-reactions -> knockDown ->
 * downed -> re-hit -> release -> GetUp clip -> seat. Every frame is a real
 * `date.tick`. It logs the machine/rig states and the hips height, and renders
 * a handful of frames from the player's eye at 1.38 m.
 *
 *   npx vite --host 127.0.0.1 --port 5199
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage --use-angle=swiftshader \
 *     --enable-unsafe-swiftshader --remote-debugging-port=9222 --user-data-dir=<dir> about:blank
 *   node tools/hit-qa/knockdown-live.mjs --url http://127.0.0.1:5199 --out <dir>
 */
import WebSocket from 'ws';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5199').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9222').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/knockdown-live');
const [width, height] = option('size', '960x540').split('x').map(Number);
const shots = option('shots', 'baseline,impact,downed,rehit,getup-start,getup-mid,getup-end,seated-after').split(',');
mkdirSync(out, { recursive: true });

async function open(url) {
  const response = await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const tab = await response.json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
  });
  return { socket, send, targetId: tab.id };
}

const evaluate = async (page, expression) => {
  const result = await page.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text + ' ' +
      JSON.stringify(result.exceptionDetails).slice(0, 1200));
  }
  return result.result?.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));


const page = await open(`${baseUrl}/?venue=picnic`);
for (let i = 0; i < 160; i++) {
  if (await evaluate(page, '!!window.__wde?.scene')) break;
  await wait(250);
}
// Same start as tools/npc-qa/browser.mjs: close the menu, click into the scene.
await evaluate(page, `(() => { window.__wde.menu?.close?.();
  const g = window.__wde.scene.object3D.getObjectByName('Menu 3D'); if (g) g.visible = false; return true; })()`);
for (let i = 0; i < 160; i++) {
  if (await evaluate(page, '!!window.__wde?.date?.active?.()')) break;
  if (i % 8 === 0) for (const type of ['mousePressed', 'mouseReleased'])
    await page.send('Input.dispatchMouseEvent', { type, x: 640, y: 420, button: 'left', clickCount: 1 });
  await wait(250);
}
await evaluate(page, `(async () => {
  const { date } = window.__wde;
  for (let i = 0; date.starting() && i < 240; i++) {
    date.tick(1 / 30);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!date.active() || date.starting()) throw new Error('date did not exit warm-up');
  return true;
})()`);
for (let i = 0; i < 80; i++) {
  if (await evaluate(page, 'window.__wde.scene.camera.layers.mask !== (1 << 31)')) break;
  await wait(500);
}

const setup = await evaluate(page, `(async () => {
  const { date, scene } = window.__wde;
  const THREE = AFRAME.THREE;
  for (let i = 0; i < 540; i++) date.tick(1 / 30);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  window.__wde.menu?.close?.();
  const menu = scene.object3D.getObjectByName('Menu 3D');
  if (menu) menu.visible = false;
  const active = date.active();
  const venue = active.group;
  for (const name of ['Conversation and feedback', 'User avatar', 'Avatar do jogador']) {
    const node = venue.getObjectByName(name);
    if (node) node.visible = false;
  }
  for (const cameraEntity of [window.__wde.camera.object3D, scene.camera]) {
    for (const child of cameraEntity.children) child.visible = false;
  }
  const qa = active.reactionQA();
  const actor = qa.date.actor;
  const bones = qa.date.bones;
  scene.object3D.updateMatrixWorld(true);
  const headWorld = bones.Head.getWorldPosition(new THREE.Vector3());
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(scene.camera.fov ?? 80, ${width} / ${height}, .02, 80);
  camera.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  camera.lookAt(headWorld.x, headWorld.y - .2, headWorld.z);
  camera.updateMatrixWorld(true);
  const target = new THREE.WebGLRenderTarget(${width}, ${height}, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const canvas = document.createElement('canvas');
  canvas.width = ${width}; canvas.height = ${height};
  const physics = active.npcPhysics;
  const log = [];
  const sample = label => {
    const rig = physics.rigFor(qa.date);
    const hips = bones.Hips.getWorldPosition(new THREE.Vector3());
    const head = bones.Head.getWorldPosition(new THREE.Vector3());
    const snap = qa.hitReactions.snapshot();
    const row = { t: +date.getView().time.toFixed(3), label, machine: snap.state, getUpAt: snap.getUpAt,
      rig: rig ? rig.state + (rig.downed ? '+downed' : '') + (rig.held ? '+held' : '') +
        (rig.diagnostic ? '+diag' : '') : null,
      hipsY: +hips.y.toFixed(4), headY: +head.y.toFixed(4),
      hipsXZ: [+hips.x.toFixed(3), +hips.z.toFixed(3)],
      winner: (c => c ? (c.clip ?? c.id) + (qa.dateActions.yielded ? '(yielded)' : '') : null)(qa.dateActions.current()) };
    log.push(row);
    return row;
  };
  const step = (seconds, label) => {
    const frames = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < frames; i++) { date.tick(1 / 60); sample(label); }
    return log.at(-1);
  };
  const strike = (boneName, from, label) => {
    const at = bones[boneName].getWorldPosition(new THREE.Vector3());
    const offset = new THREE.Vector3(...from);
    for (const k of [1, .55, .1, -.25]) {
      physics.handContact('right', at.clone().addScaledVector(offset, k), 1 / 60);
      date.tick(1 / 60);
      sample(label);
    }
    physics.handContact('right', null);
    return log.at(-1);
  };
  window.__kd = { THREE, scene, camera, target, canvas, qa, physics, log, sample, step, strike, date };
  return { phase: date.getView().session.phase, head: headWorld.toArray().map(v => +v.toFixed(3)),
    eye: playerEye.toArray().map(v => +v.toFixed(3)) };
})()`);
console.log('setup', JSON.stringify(setup));

const shoot = async name => {
  if (!shots.includes(name)) return;
  const dataUrl = await evaluate(page, `(() => {
    const { scene, camera, target, canvas } = window.__kd;
    const w = canvas.width, h = canvas.height;
    const pixels = new Uint8Array(w * h * 4);
    scene.object3D.updateMatrixWorld(true);
    scene.renderer.setRenderTarget(target);
    scene.renderer.render(scene.object3D, camera);
    scene.renderer.setRenderTarget(null);
    scene.renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    const context = canvas.getContext('2d');
    const image = context.createImageData(w, h);
    for (let y = 0; y < h; y++) image.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  })()`);
  const file = join(out, name + '.png');
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(file);
};
const run = async expression => evaluate(page, `(() => { const kd = window.__kd; return ${expression}; })()`);
const until = async (predicate, maxSeconds, label) => run(`(() => {
  for (let i = 0; i < ${Math.round(maxSeconds * 60)}; i++) {
    kd.date.tick(1 / 60);
    const row = kd.sample(${JSON.stringify(label)});
    if (${predicate}) return row;
  }
  return Object.assign({ timeout: true }, kd.log.at(-1));
})()`);

const report = {};
report.idle = await run(`kd.step(2, 'idle')`);
const idle = await run(`kd.log.filter(r => r.label === 'idle').map(r => r.hipsY)`);
report.idleHips = { min: Math.min(...idle), max: Math.max(...idle) };
await shoot('baseline');
report.hit = await run(`kd.strike('Head', [.36, .02, .05], 'hit')`);
report.afterHit = await run(`kd.step(.3, 'fall')`);
await shoot('impact');
report.downed = await until(`row.machine === 'downed'`, 8, 'falling');
report.downedSettled = await run(`kd.step(.5, 'down')`);
await shoot('downed');
const deadline = report.downed.getUpAt;
report.rehit = await run(`kd.strike('Chest', [-.34, .05, .06], 'rehit')`);
report.afterRehit = await run(`kd.step(.3, 'rehit-fall')`);
await shoot('rehit');
report.deadlineUnchanged = report.afterRehit.getUpAt === deadline;
report.getUp = await until(`row.machine !== 'downed'`, 8, 'down');
report.getUpStart = await run(`kd.step(.1, 'getup')`);
await shoot('getup-start');
report.getUpMid = await run(`kd.step(1.1, 'getup')`);
await shoot('getup-mid');
report.getUpEnd = await run(`kd.step(1.1, 'getup')`);
await shoot('getup-end');
report.animated = await until(`row.machine === 'animated'`, 10, 'recover');
report.seatedAfter = await run(`kd.step(2, 'after')`);
const after = await run(`kd.log.filter(r => r.label === 'after').map(r => r.hipsY)`);
report.afterHips = { min: Math.min(...after), max: Math.max(...after) };
await shoot('seated-after');
const transitions = await run(`kd.log.filter((r, i, all) => !i || r.machine !== all[i - 1].machine ||
  r.rig !== all[i - 1].rig).map(r => [r.t, r.label, r.machine, r.rig, r.hipsY, r.winner])`);
report.transitions = transitions;
writeFileSync(join(out, 'knockdown-live.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await fetch(`${cdp}/json/close/${page.targetId}`).catch(() => {});
page.socket.close();
