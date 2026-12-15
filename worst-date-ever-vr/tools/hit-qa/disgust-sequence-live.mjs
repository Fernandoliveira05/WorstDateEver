#!/usr/bin/env node
/**
 * Live capture of caio's dog-poop climax and the disgust face, at the
 * player's eye 1.38 m from the date (the REAL chain: venue, rig, controller,
 * director; every frame is a real `date.tick`).
 *
 *   A. Face stills through Roxo's modelled rig: neutral / angry / disgust / pain
 *      (params from the shipped emotion layers) + an angry|disgust pair.
 *   B. Pain onset, frame by frame (the armLead blend; VISUAL-QA §4 seq 02).
 *   C. The dog-poop sequence: dog squat -> throw the real poop prop at his head
 *      -> shock -> disgust + insult -> complaint -> "Eu vou embora." -> leaves.
 *
 *   npx vite --host 127.0.0.1 --port 5393
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage --use-angle=swiftshader \
 *     --enable-unsafe-swiftshader --remote-debugging-port=9393 --user-data-dir=<dir> about:blank
 *   node tools/hit-qa/disgust-sequence-live.mjs --url http://127.0.0.1:5393 --cdp http://127.0.0.1:9393 \
 *     --out docs/evidence/park-slice/disgust-fix
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { openParkDate, evaluate, closePage } from './live-page.mjs';
import { emotionLayer } from '../../src/face/jali.mjs';
import { neutralFace } from '../../src/face/face-params.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5393').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9393').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/disgust-fix');
const sections = option('sections', 'faces,pain,sequence').split(',');
const [width, height] = [1280, 720];
mkdirSync(out, { recursive: true });

const page = await openParkDate(baseUrl, cdp);
const setup = await evaluate(page, `(async () => {
  const { date, scene } = window.__wde;
  const THREE = AFRAME.THREE;
  for (let i = 0; i < 540; i++) date.tick(1 / 30);
  for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 300; i++) date.tick(1 / 30);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  window.__wde.menu?.close?.();
  const menu = scene.object3D.getObjectByName('Menu 3D');
  if (menu) menu.visible = false;
  const active = date.active();
  for (const name of ['Conversation and feedback', 'User avatar', 'Avatar do jogador']) {
    const node = active.group.getObjectByName(name);
    if (node) node.visible = false;
  }
  for (const cameraEntity of [window.__wde.camera.object3D, scene.camera])
    for (const child of cameraEntity.children) child.visible = false;
  const qa = active.reactionQA();
  const dogQA = active.dogEventQA();
  const physics = active.npcPhysics;
  const bones = qa.date.bones;
  scene.object3D.updateMatrixWorld(true);
  const headWorld = bones.Head.getWorldPosition(new THREE.Vector3());
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  const makeCam = () => new THREE.PerspectiveCamera(scene.camera.fov ?? 80, ${width} / ${height}, .02, 80);
  // Both cameras sit at the player's eye, 1.38 m in front of the date's head.
  const dateCam = makeCam();
  dateCam.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  dateCam.lookAt(headWorld.x, headWorld.y - .2, headWorld.z);
  const faceCam = makeCam();
  faceCam.position.copy(dateCam.position);
  faceCam.lookAt(headWorld);
  const target = new THREE.WebGLRenderTarget(${width}, ${height}, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const canvas = document.createElement('canvas');
  canvas.width = ${width}; canvas.height = ${height};
  const face = active.faces.get('roxo');
  const headForward = () => new THREE.Vector3(0, 0, 1).applyQuaternion(bones.Head.getWorldQuaternion(new THREE.Quaternion()));
  const restForward = headForward();
  window.__q = { THREE, scene, date, active, qa, dogQA, physics, bones, dateCam, faceCam, target, canvas, face,
    headWorld, playerEye, headForward, restForward,
    props: () => [...new Set(physics.world.bodies.map(b => b.userData?.prop).filter(p => p?.body && p.id))] };
  return { phase: date.getView().session.phase, persona: date.getView().session.matchId,
    disgustDetail: face.disgustDetail, head: headWorld.toArray().map(v => +v.toFixed(3)),
    eye: playerEye.toArray().map(v => +v.toFixed(3)),
    distance: +Math.hypot(dateCam.position.x - headWorld.x, dateCam.position.z - headWorld.z).toFixed(3) };
})()`);
console.log('setup', JSON.stringify(setup));

const run = expression => evaluate(page, `(() => { const q = window.__q; return ${expression}; })()`);
const state = () => run(`(() => {
  const view = q.date.getView();
  const c = q.qa.dateActions.current();
  const seq = view.reactionSequence;
  return { t: +view.time.toFixed(2), phase: view.session.phase, result: view.result ?? null,
    caption: view.caption, gesture: view.gesture, step: seq ? seq.index : null,
    seqAge: seq ? +(view.time - seq.startedAt).toFixed(2) : null,
    winner: c ? (c.clip ?? c.id) : null, face: q.qa.dateActions.face().map(l => l.name + ':' + l.weight.toFixed(2)),
    params: Object.fromEntries(Object.entries(q.face.params).filter(([, v]) => v > .01).map(([k, v]) => [k, +v.toFixed(2)])),
    headTurnDeg: +(q.headForward().angleTo(q.restForward) * 180 / Math.PI).toFixed(1),
    finalFeedback: view.finalFeedback || null, departureAt: view.departureAt };
})()`);

async function render(cam, name, crop = null) {
  const dataUrl = await evaluate(page, `(() => {
    const q = window.__q;
    const { scene, target, canvas } = q;
    const camera = q.${cam};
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
  const buffer = Buffer.from(dataUrl.split(',')[1], 'base64');
  const file = join(out, name + '.png');
  // The face crop is a nearest-neighbour 2x of the 1.38 m view, not a zoom.
  if (crop) await sharp(buffer).extract(crop).resize(crop.width * 2, crop.height * 2, { kernel: 'nearest' }).png().toFile(file);
  else writeFileSync(file, buffer);
  return file;
}
const FACE_CROP = { left: 440, top: 150, width: 400, height: 330 };

async function sheet(files, name, columns) {
  const tiles = await Promise.all(files.map(file => sharp(file).resize(480, null).toBuffer({ resolveWithObject: true })));
  const tileH = Math.max(...tiles.map(tile => tile.info.height));
  const rows = Math.ceil(tiles.length / columns);
  await sharp({ create: { width: columns * 488, height: rows * (tileH + 8), channels: 3, background: '#ffffff' } })
    .composite(tiles.map((tile, i) => ({ input: tile.data, left: (i % columns) * 488, top: Math.floor(i / columns) * (tileH + 8) })))
    .png().toFile(join(out, name + '.png'));
}

const report = { setup };

if (sections.includes('faces')) {
  report.faces = {};
  const files = [];
  for (const [label, layer] of [['neutral', null], ['angry', 'angry'], ['disgust', 'disgust'], ['pain', 'impact']]) {
    const params = layer ? emotionLayer(layer, 1, neutralFace()) : {};
    await run(`(() => { q.qa.dateActions.stop(); q.face.setIdleBlink(false); q.face.reset();
      q.face.set(${JSON.stringify(params)}); q.face.update(0); return true; })()`);
    files.push(await render('faceCam', 'face-' + label, FACE_CROP));
    report.faces[label] = params;
  }
  await sheet([files[1], files[2]], 'face-angry-vs-disgust', 2);
  await sheet(files, 'face-sheet', 4);
  await run(`(() => { q.face.reset(); q.face.setIdleBlink(true); q.face.update(0); return true; })()`);
}

if (sections.includes('pain')) {
  await run(`(() => { q.qa.dateActions.stop(); q.qa.dateActions.play('pain', { source: 'reaction' }); return true; })()`);
  report.pain = [];
  const files = [];
  let elapsed = 0;
  for (const age of [.033, .1, .183, .267, .4, .8]) {
    const steps = Math.max(1, Math.round((age - elapsed) * 60));
    await run(`(() => { for (let i = 0; i < ${steps}; i++) q.date.tick(1 / 60); return true; })()`);
    elapsed += steps / 60;
    files.push(await render('dateCam', `pain-onset-${String(Math.round(age * 1000)).padStart(4, '0')}ms`));
    report.pain.push({ age, ...(await state()) });
  }
  await sheet(files, 'pain-onset-sheet', 6);
  await run(`(() => { for (let i = 0; i < 120; i++) q.date.tick(1 / 30); return true; })()`);
}

if (sections.includes('sequence')) {
  // Dog squat + poop drop through the venue's own driver.
  report.dog = await run(`(() => {
    for (let age = 0; age <= 3.3; age += 1 / 60) { q.dogQA.force(age); q.date.tick(1 / 60); }
    return { poopVisible: q.dogQA.poop().mesh.visible };
  })()`);
  // Grab the real poop and swing it into his head (as dog-event-live.mjs).
  report.throw = await run(`(() => {
    const { THREE } = q;
    const p = q.dogQA.poop();
    const target = q.bones.Head.getWorldPosition(new THREE.Vector3());
    const eye = new THREE.Vector3(target.x, q.playerEye.y, target.z + 1.38);
    const dir = new THREE.Vector3(eye.x, target.y, eye.z).sub(target).normalize();
    const start = target.clone().addScaledVector(dir, .95);
    p.body.position.set(start.x, start.y, start.z);
    p.body.velocity.set(0, 0, 0);
    p.body.angularVelocity.set(0, 0, 0);
    p.body.wakeUp();
    const rotation = new THREE.Quaternion();
    if (!q.active.grabNear('right', start, rotation, start.clone().addScaledVector(dir, .1), null, .2))
      return { skipped: 'grab failed' };
    const point = start.clone();
    const before = q.physics.impacts.length;
    for (let i = 0; i < 120 && point.distanceTo(target) > .12; i++) {
      point.addScaledVector(dir, -5 / 60);
      q.active.move('right', null, rotation, point.clone());
      q.date.tick(1 / 60);
    }
    q.active.release('right', true);
    for (let i = 0; i < 90 && !q.date.getView().reactionSequence; i++) q.date.tick(1 / 60);
    const view = q.date.getView();
    return { reaction: view.reaction?.id, object: view.reaction?.object, sequence: !!view.reactionSequence,
      impacts: q.physics.impacts.slice(before).map(e => [e.actor, e.objectKind, e.region, +e.severity.toFixed(3)]),
      phase: view.session.phase, poopAt: p.body.position.toArray().map(v => +v.toFixed(2)) };
  })()`);
  console.log('throw', JSON.stringify(report.throw));
  report.sequence = [];
  const files = [], faceFiles = [];
  const ages = [.05, .5, 1.2, 2.0, 3.0, 4.5, 6.4, 8.5, 10.5, 11.3, 12.6, 13.4, 14.5, 16.5];
  for (const age of ages) {
    await run(`(() => {
      const seq = () => q.date.getView().reactionSequence;
      for (let i = 0; i < 2000 && seq() && q.date.getView().time - seq().startedAt < ${age}; i++) q.date.tick(1 / 60);
      return true;
    })()`);
    const label = 'seq-' + String(Math.round(age * 100)).padStart(4, '0');
    files.push(await render('dateCam', label));
    faceFiles.push(await render('faceCam', label + '-face', FACE_CROP));
    const entry = { age, ...(await state()) };
    report.sequence.push(entry);
    console.log(label, JSON.stringify(entry));
  }
  await sheet(files, 'sequence-sheet', 7);
  await sheet(faceFiles.slice(0, 10), 'sequence-face-sheet', 5);
  // Run on to the end screen.
  report.end = await run(`(() => {
    for (let i = 0; i < 1200 && q.date.getView().session.phase !== 'completed'; i++) q.date.tick(1 / 60);
    const view = q.date.getView();
    return { phase: view.session.phase, result: view.result, finalFeedback: view.finalFeedback };
  })()`);
  console.log('end', JSON.stringify(report.end));
  await run(`(() => { q.dogQA.force(null); return true; })()`);
}

writeFileSync(join(out, 'capture.json'), JSON.stringify(report, null, 1));
await closePage(cdp, page);
process.exit(0);
