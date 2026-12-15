#!/usr/bin/env node
/**
 * Live capture of the park date's departure (caio / Roxo, floor cushion):
 * the authored Stand_Up_From_Floor, the Stand_Disgust_Leave turn after the
 * dog-poop sequence, the hand-off to Walk and the exit, every ~0.1 s, from
 * the player's eye AND a side view, with per-frame metrics (lowest foot
 * vertex, cushion penetration, root step, hips/head height, distance to the
 * player, clip weights, end screen). Real chain: venue, rig, controller,
 * director; every frame is a real `date.tick`.
 *
 *   sections: disgust (dog-poop sequence -> disgust exit; default)
 *             timeout (the 7-minute limit -> plain exit, no turn)
 *
 *   node <scratch>/mock.cjs   # any server answering 503 on DATE_SERVER_URL
 *   DATE_SERVER_URL=http://127.0.0.1:18799 npx vite --host 127.0.0.1 --port 5393
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage --use-angle=swiftshader \
 *     --enable-unsafe-swiftshader --remote-debugging-port=9393 --user-data-dir=<dir> about:blank
 *   node tools/hit-qa/departure-live.mjs --url http://127.0.0.1:5393 --cdp http://127.0.0.1:9393 \
 *     --out docs/evidence/park-slice/departure-fix --sections disgust,timeout
 *
 * A 503 from the date server makes the park start fall back to the lazy
 * voice session (offline); a 403/404 aborts the date.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { openParkDate, evaluate, closePage } from './live-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5393').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9393').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/departure-fix');
const sections = option('sections', 'disgust').split(',');
const step = Number(option('step', '0.1'));
// Optional: also write every captured frame (JPEG) here, for close review.
const framesDir = option('frames', null);
if (framesDir) mkdirSync(framesDir, { recursive: true });
const [width, height] = [960, 540];
mkdirSync(out, { recursive: true });

const SETUP = `(async () => {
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
  const character = qa.date;
  const bones = character.bones;
  scene.object3D.updateMatrixWorld(true);
  const headWorld = bones.Head.getWorldPosition(new THREE.Vector3());
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  const seat = character.actor.position.clone();
  const makeCam = fov => new THREE.PerspectiveCamera(fov, ${width} / ${height}, .02, 80);
  // Player's eye: 1.38 m in front of the seated head, as in the game.
  const eyeCam = makeCam(scene.camera.fov ?? 80);
  eyeCam.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  eyeCam.lookAt(headWorld.x, .55, headWorld.z);
  // Side view from his left (+X), a little above the picnic props so the
  // cushion and both feet stay in view.
  const sideCam = makeCam(40);
  sideCam.position.set(seat.x + 2.2, 1.0, seat.z + .3);
  sideCam.lookAt(seat.x - .1, .42, seat.z + .3);
  // Close and low on his feet, the cushion's front edge and the blanket.
  const feetCam = makeCam(38);
  feetCam.position.set(seat.x + 1.15, .32, seat.z + .55);
  feetCam.lookAt(seat.x - .05, .06, seat.z + .35);
  const target = new THREE.WebGLRenderTarget(${width}, ${height}, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const canvas = document.createElement('canvas');
  canvas.width = ${width}; canvas.height = ${height};
  // Foot vertices of the merged skin (dominant bone Foot*/Toe*), for the
  // lowest point of the shoes.
  const feet = [];
  character.actor.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = node.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      let best = 0, bone = 0;
      for (let k = 0; k < 4; k++) if (skinWeight.getComponent(i, k) > best) {
        best = skinWeight.getComponent(i, k); bone = skinIndex.getComponent(i, k); }
      if (/^(Foot|Toe)/.test(node.skeleton.bones[bone].name)) feet.push([node, i]);
    }
  });
  // Almofada_Caio: flat top 0.159 m to 0.19 m from its centre, rounded to
  // the blanket at 0.29 m (park-scenery.glb).
  const profile = d => d <= .19 ? .159 : d <= .21 ? .145 : d <= .26 ? .112 : d <= .29 ? .084 : 0;
  const cushion = (x, z) => Math.min(profile(Math.abs(x - seat.x)), profile(Math.abs(z - seat.z)));
  window.__q = { THREE, scene, date, active, qa, dogQA, physics, bones, character, eyeCam, sideCam, feetCam, target,
    canvas, feet, cushion, seat, headWorld, playerEye, last: null };
  return { phase: date.getView().session.phase, persona: date.getView().session.matchId,
    seat: seat.toArray().map(v => +v.toFixed(3)), eye: playerEye.toArray().map(v => +v.toFixed(3)),
    footVertices: feet.length, departure: Boolean(qa.dateDeparture) };
})()`;

async function render(page, cam, file) {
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
    return canvas.toDataURL('image/jpeg', .85);
  })()`);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

const METRICS = `(() => {
  const q = window.__q;
  const { THREE, character, bones, feet } = q;
  const view = q.date.getView();
  character.actor.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  let lowest = Infinity, sink = 0;
  for (const [mesh, i] of feet) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    lowest = Math.min(lowest, p.y);
    sink = Math.max(sink, q.cushion(p.x, p.z) - p.y);
  }
  const root = character.actor.position;
  const hips = bones.Hips.getWorldPosition(new THREE.Vector3());
  const head = bones.Head.getWorldPosition(new THREE.Vector3());
  const ankles = ['FootL', 'FootR'].map(name => bones[name].getWorldPosition(new THREE.Vector3()));
  const last = q.last;
  const rootStep = last ? Math.hypot(root.x - last.root[0], root.z - last.root[1]) : 0;
  const hipStep = last ? hips.distanceTo(new THREE.Vector3(...last.hips)) : 0;
  q.last = { root: [root.x, root.z], hips: hips.toArray() };
  const leave = view.departureAt == null ? null : view.time - view.departureAt;
  const actions = character.mixer._actions.filter(a => a.isRunning() && a.getEffectiveWeight() > .01)
    .map(a => a.getClip().name.split('|').at(-1) + ':' + a.getEffectiveWeight().toFixed(2));
  const r = v => +v.toFixed(3);
  return { leave: leave == null ? null : r(leave), phase: view.session.phase,
    stage: q.qa.dateDeparture?.stage ?? null, visible: character.actor.visible,
    lowestFoot: r(lowest), cushionSink: r(sink), rootStep: r(rootStep), hipStep: r(hipStep),
    root: [r(root.x), r(root.z)], yawDeg: +(character.actor.rotation.y * 180 / Math.PI).toFixed(1),
    hipsY: r(hips.y), headY: r(head.y), ankleY: ankles.map(a => r(a.y)),
    toPlayer: r(Math.hypot(head.x - q.playerEye.x, head.z - q.playerEye.z)),
    actions, endScreen: q.qa.endScreenVisible(), plan: view.departure };
})()`;

async function label(buffer, text) {
  const svg = `<svg width="${width}" height="44"><rect width="100%" height="100%" fill="#000" fill-opacity=".62"/>
    <text x="12" y="30" font-family="monospace" font-size="24" fill="#fff">${text}</text></svg>`;
  return sharp(buffer).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 80 }).toBuffer();
}

async function sheet(buffers, file, columns, tileWidth = 320) {
  const tiles = await Promise.all(buffers.map(buffer => sharp(buffer).resize(tileWidth, null).toBuffer({ resolveWithObject: true })));
  const tileH = Math.max(...tiles.map(tile => tile.info.height));
  const rows = Math.ceil(tiles.length / columns);
  await sharp({ create: { width: columns * (tileWidth + 4), height: rows * (tileH + 4), channels: 3, background: '#ffffff' } })
    .composite(tiles.map((tile, i) => ({ input: tile.data, left: (i % columns) * (tileWidth + 4), top: Math.floor(i / columns) * (tileH + 4) })))
    .jpeg({ quality: 72 }).toFile(join(out, file));
}

/** Capture from departureAt - 0.2 s to `until` s after it, every `step` s. */
async function captureDeparture(page, name, until) {
  await evaluate(page, `(() => {
    const q = window.__q;
    for (let i = 0; i < 4000 && (q.date.getView().departureAt == null || q.date.getView().time < q.date.getView().departureAt - .2); i++)
      q.date.tick(1 / 60);
    q.last = null;
    return true;
  })()`);
  const frames = [], eye = [], side = [], feet = [];
  let elapsed = -.2;
  for (let n = 0; elapsed <= until + 1e-6; n++) {
    const metrics = await evaluate(page, METRICS);
    frames.push(metrics);
    const tag = `${name} t=${(metrics.leave ?? 0).toFixed(2)}s ${metrics.stage ?? ''} foot ${metrics.lowestFoot.toFixed(3)}`;
    eye.push(await label(await render(page, 'eyeCam'), tag));
    side.push(await label(await render(page, 'sideCam'), tag));
    if (metrics.stage !== 'walk' || feet.length < 60) feet.push(await label(await render(page, 'feetCam'), tag));
    if (framesDir) {
      const id = `${name}-${String(n).padStart(3, '0')}`;
      writeFileSync(join(framesDir, id + '-eye.jpg'), eye.at(-1));
      writeFileSync(join(framesDir, id + '-side.jpg'), side.at(-1));
      if (feet.length === eye.length) writeFileSync(join(framesDir, id + '-feet.jpg'), feet.at(-1));
    }
    // Advance `step` seconds at 60 Hz (the root-step metric then spans 0.1 s).
    await evaluate(page, `(() => { for (let i = 0; i < ${Math.round(step * 60)}; i++) window.__q.date.tick(1 / 60); return true; })()`);
    elapsed += Math.round(step * 60) / 60;
  }
  return { frames, eye, side, feet };
}

const report = { step };
const runs = [];
for (const section of sections) {
  const page = await openParkDate(baseUrl, cdp);
  report[section] = { setup: await evaluate(page, SETUP) };
  console.log(section, 'setup', JSON.stringify(report[section].setup));
  let until;
  if (section === 'disgust') {
    // Dog squat, then the real poop prop swung into his head (as
    // disgust-sequence-live.mjs) -> the authored sequence -> departure.
    report[section].throw = await evaluate(page, `(() => {
      const q = window.__q, { THREE } = q;
      for (let age = 0; age <= 3.3; age += 1 / 60) { q.dogQA.force(age); q.date.tick(1 / 60); }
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
      for (let i = 0; i < 120 && point.distanceTo(target) > .12; i++) {
        point.addScaledVector(dir, -5 / 60);
        q.active.move('right', null, rotation, point.clone());
        q.date.tick(1 / 60);
      }
      q.active.release('right', true);
      for (let i = 0; i < 90 && !q.date.getView().reactionSequence; i++) q.date.tick(1 / 60);
      q.dogQA.force(null);
      const view = q.date.getView();
      return { reaction: view.reaction?.id, sequence: !!view.reactionSequence, phase: view.session.phase,
        departureIn: view.departureAt == null ? null : +(view.departureAt - view.time).toFixed(2) };
    })()`);
    console.log('throw', JSON.stringify(report[section].throw));
    until = 9.5;
  } else {
    // Run the clock to the 7-minute limit: finishDate -> a plain departure.
    report[section].finish = await evaluate(page, `(() => {
      const q = window.__q;
      for (let i = 0; i < 2000 && q.date.getView().departureAt == null; i++) q.date.tick(.25);
      const view = q.date.getView();
      return { result: view.result, phase: view.session.phase, departureIn: view.departureAt == null ? null :
        +(view.departureAt - view.time).toFixed(2) };
    })()`);
    console.log('finish', JSON.stringify(report[section].finish));
    until = 7.5;
  }
  const { frames, eye, side, feet } = await captureDeparture(page, section, until);
  report[section].frames = frames;
  // Contact sheets: the whole run, and the stand-up/turn densely.
  await sheet(eye, `${section}-eye-sheet.jpg`, 10, 240);
  await sheet(side, `${section}-side-sheet.jpg`, 10, 240);
  const standEnd = frames.findIndex(frame => frame.stage === 'walk');
  const dense = [0, Math.max(0, standEnd + 6)];
  await sheet(eye.slice(...dense), `${section}-standup-eye.jpg`, 6, 320);
  await sheet(side.slice(...dense), `${section}-standup-side.jpg`, 6, 320);
  await sheet(feet.slice(...dense), `${section}-standup-feet.jpg`, 6, 320);
  // When the end screen and `completed` came, and when he left the view.
  const ending = {
    endScreenAt: frames.find(frame => frame.endScreen)?.leave ?? null,
    hiddenAt: frames.find(frame => frame.leave > 0 && !frame.visible)?.leave ?? null,
    completedAt: frames.find(frame => frame.phase === 'completed')?.leave ?? null,
    walkStart: frames.find(frame => frame.plan)?.plan?.walkStart ?? null,
    planEndFadeStart: frames.find(frame => frame.plan)?.plan?.endFadeStart ?? null
  };
  report[section].ending = ending;
  console.log(section, 'ending', JSON.stringify(report[section].ending));
  runs.push(section);
  await closePage(cdp, page);
}

// Summary per run (the departure frames only).
for (const section of runs) {
  const frames = report[section].frames.filter(frame => frame.leave != null && frame.leave >= 0 && frame.visible);
  const stand = frames.filter(frame => frame.stage !== 'walk');
  report[section].summary = {
    frames: frames.length,
    lowestFootMin: Math.min(...frames.map(f => f.lowestFoot)),
    lowestFootMax: Math.max(...frames.map(f => f.lowestFoot)),
    cushionSinkMax: Math.max(...frames.map(f => f.cushionSink)),
    standUpRootStepMax: Math.max(...stand.slice(1).map(f => f.rootStep)),
    standUpHipStepMax: Math.max(...stand.slice(1).map(f => f.hipStep)),
    toPlayerMin: Math.min(...frames.map(f => f.toPlayer))
  };
  console.log(section, 'summary', JSON.stringify(report[section].summary));
}
writeFileSync(join(out, 'metrics.json'), JSON.stringify(report, null, 1));
process.exit(0);
