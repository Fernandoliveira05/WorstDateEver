#!/usr/bin/env node
/**
 * Live dog-poop event capture for the park date (T14): the REAL chain, no stubs.
 *
 * The seeded scheduler makes the dog_poop beat non-deterministic, so this
 * harness drives the venue's own dog-poop sequence deterministically through
 * the `dogEventQA` hook (the same `driveDogEvent` the picnic branch runs each
 * frame) and then throws the real poop prop at the date: grab -> move -> release
 * -> ImpactEvent(objectKind 'poop') -> director.react('impact_poop') -> disgust
 * -> departure. Every frame is a real `date.tick`.
 *
 *   npx vite --host 127.0.0.1 --port 5199
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage --use-angle=swiftshader \
 *     --enable-unsafe-swiftshader --remote-debugging-port=9222 --user-data-dir=<dir> about:blank
 *   node tools/hit-qa/dog-event-live.mjs --url http://127.0.0.1:5199 --out <dir>
 */
import { openParkDate, evaluate, closePage } from './live-page.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5199').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9222').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/dog-event');
const [width, height] = option('size', '960x540').split('x').map(Number);
const shots = option('shots', 'squat,throw,disgust,departure').split(',');
mkdirSync(out, { recursive: true });

const page = await openParkDate(baseUrl, cdp);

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
  const dogQA = active.dogEventQA();
  const physics = active.npcPhysics;
  const actor = qa.date.actor;
  const bones = qa.date.bones;
  scene.object3D.updateMatrixWorld(true);
  const headWorld = bones.Head.getWorldPosition(new THREE.Vector3());
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  const makeCam = () => new THREE.PerspectiveCamera(scene.camera.fov ?? 80, ${width} / ${height}, .02, 80);
  // Date camera: the player's eye, 1.38 m from the date, on the head.
  const dateCam = makeCam();
  dateCam.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  dateCam.lookAt(headWorld.x, headWorld.y - .2, headWorld.z);
  dateCam.updateMatrixWorld(true);
  // Dog camera: the dog is the subject for the squat frame.
  const dogCam = makeCam();
  const target = new THREE.WebGLRenderTarget(${width}, ${height}, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const canvas = document.createElement('canvas');
  canvas.width = ${width}; canvas.height = ${height};
  const props = () => [...new Set(physics.world.bodies.map(b => b.userData?.prop).filter(p => p?.body && p.id))];
  const poop = () => dogQA.poop();
  const dog = () => dogQA.dog();
  window.__dog = { THREE, scene, dateCam, dogCam, target, canvas, qa, dogQA, physics, actor, bones, date, active,
    props, poop, dog, headWorld, playerEye };
  return { phase: date.getView().session.phase, head: headWorld.toArray().map(v => +v.toFixed(3)),
    eye: playerEye.toArray().map(v => +v.toFixed(3)) };
})()`);
console.log('setup', JSON.stringify(setup));

const run = async expression => evaluate(page, `(() => { const d = window.__dog; return ${expression}; })()`);

const render = async (camExpr, name) => {
  const dataUrl = await evaluate(page, `(() => {
    const d = window.__dog;
    const { scene, target, canvas } = d;
    const camera = ${camExpr};
    camera.updateMatrixWorld(true);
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
  if (!shots.includes(name)) return null;
  const file = join(out, name + '.png');
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(file);
  return file;
};

const report = {};

// 1. Drive the dog-poop sequence to completion (squat + poop drop).
report.dog = await run(`(() => {
  const d = window.__dog;
  for (let age = 0; age <= 3.3; age += 1 / 60) { d.dogQA.force(age); d.date.tick(1 / 60); }
  const dog = d.dog();
  const poop = d.poop();
  return { mode: dog.mode, clip: dog.clip, dogX: +dog.actor.position.x.toFixed(2),
    dogZ: +dog.actor.position.z.toFixed(2), poopVisible: poop.mesh.visible,
    poopAt: poop.body.position.toArray().map(v => +v.toFixed(2)) };
})()`);
console.log('dog', JSON.stringify(report.dog));

// Aim the dog camera at the squat and capture (close enough to read the poop).
await run(`(() => {
  const d = window.__dog;
  const dog = d.dog().actor.position;
  const poop = d.poop().body.position;
  const centre = new THREE.Vector3((dog.x + poop.x) / 2, .5, (dog.z + poop.z) / 2);
  d.dogCam.position.set(centre.x, 1.05, centre.z + 1.4);
  d.dogCam.lookAt(centre.x, .32, centre.z);
  return true;
})()`);
report.squat = await render('d.dogCam', 'squat');

// 2. Teleport the poop into the hand and throw it at the date's head.
report.throw = await run(`(() => {
  const d = window.__dog;
  const { THREE } = d;
  const p = d.poop();
  const target = d.bones.Head.getWorldPosition(new THREE.Vector3());
  const eye = new THREE.Vector3(target.x, d.playerEye.y, target.z + 1.38);
  const dir = new THREE.Vector3(eye.x, target.y, eye.z).sub(target).normalize();
  const start = target.clone().addScaledVector(dir, .95);
  p.body.position.set(start.x, start.y, start.z);
  p.body.velocity.set(0, 0, 0);
  p.body.angularVelocity.set(0, 0, 0);
  p.body.wakeUp();
  const rotation = new THREE.Quaternion();
  const grabbed = d.active.grabNear('right', start, rotation, start.clone().addScaledVector(dir, .1), null, .2);
  const heldId = d.props().find(p => p.owner === 'right')?.id ?? null;
  if (!grabbed) return { skipped: 'grab failed', heldId };
  const before = d.physics.impacts.length;
  const point = start.clone();
  const step = 5 / 60;
  for (let i = 0; i < 120 && point.distanceTo(target) > .12; i++) {
    point.addScaledVector(dir, -step);
    d.active.move('right', null, rotation, point.clone());
    d.date.tick(1 / 60);
  }
  d.active.release('right', true);
  d.date.tick(1 / 60);
  const impacts = d.physics.impacts.slice(before).filter(e => e.actor === 'date').map(e => ({
    objectKind: e.objectKind, region: e.region, source: e.source,
    severity: +(e.severity).toFixed(3) }));
  const view = d.date.getView();
  return { impacts, heldId, rig: (r => r ? r.state : null)(d.physics.rigFor(d.qa.date)),
    velocity: +(p.body.velocity.length()).toFixed(2), releasedAt: p.releasedAt,
    npcImpactUntil: p.npcImpactUntil, reactionId: view.reaction?.id, gesture: view.gesture,
    phase: view.session.phase, result: view.result };
})()`);
console.log('throw', JSON.stringify(report.throw));

// Capture the contact and the disgust reaction (the clip + face + recoil).
await render('d.dateCam', 'throw');
await run(`(() => { const d = window.__dog; for (let i = 0; i < 24; i++) d.date.tick(1 / 60); return true; })()`);
report.disgust = await run(`(() => {
  const d = window.__dog;
  const view = d.date.getView();
  return { reactionId: view.reaction?.id, gesture: view.gesture, phase: view.session.phase,
    departureAt: view.departureAt, winner: (c => c ? (c.clip ?? c.id) : null)(d.qa.dateActions.current()),
    face: d.qa.dateActions.face().map(l => l.name + ':' + l.weight.toFixed(2)) };
})()`);
await render('d.dateCam', 'disgust');
console.log('disgust', JSON.stringify(report.disgust));

// 3. Let the date stand and walk away, then capture the departure.
await run(`(() => { const d = window.__dog; for (let i = 0; i < 180; i++) d.date.tick(1 / 60); return true; })()`);
report.departure = await run(`(() => {
  const d = window.__dog;
  const view = d.date.getView();
  return { phase: view.session.phase, departureAt: view.departureAt,
    dateZ: +d.actor.position.z.toFixed(2), time: +view.time.toFixed(2) };
})()`);
await render('d.dateCam', 'departure');
console.log('departure', JSON.stringify(report.departure));

// Release the forced sequence so a real beat (or teardown) can drive it again.
await run(`(() => { window.__dog.dogQA.force(null); return true; })()`);

writeFileSync(join(out, 'dog-event.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await closePage(cdp, page);
