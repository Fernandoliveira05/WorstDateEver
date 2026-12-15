#!/usr/bin/env node
/**
 * Live get-up / flinch capture for the floor-seated park date (VISUAL-QA §1,
 * §8, §9). The real chain, every frame a real `date.tick(1/60)`:
 *
 *   --scenario back|front|side   a head knockout through the reaction machine
 *       plus rig impulses (see PUSH) lays him on his back / front / side; the machine holds
 *       him down to its fixed deadline (a re-hit while down must not move it),
 *       then he recovers to the cushion. Logged per tick: lowest bone and
 *       lowest skinned vertex, hips height, head-to-player distance (Head bone
 *       and nearest head vertex), root step, max bone step/turn, X eyes, and
 *       the glasses' offset from the Head bone.
 *   --scenario flinch            synthetic ImpactEvents (torso, armL, legR,
 *       severity .3) fed to the reaction machine; logs the per-region peak
 *       bone deviation and how far the head / hand / foot move.
 *
 * Eye frames from the player's seat (1.38 m, eye height of the rig) and a
 * side view are written to --out/<scenario>/NNN.png with metrics.json.
 *
 *   DATE_PORT=8813 QA_ORIGIN=http://127.0.0.1:5313 node tools/hit-qa/server.mjs
 *   DATE_SERVER_URL=http://127.0.0.1:8813 npx vite --host 127.0.0.1 --port 5313
 *   chromium --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader \
 *     --remote-debugging-port=9413 --user-data-dir=<dir> about:blank
 *   node tools/hit-qa/getup-live.mjs --url http://127.0.0.1:5313 --cdp http://127.0.0.1:9413 \
 *     --scenario back --out docs/evidence/park-slice/getup-fix/after
 */
import { openParkDate, evaluate, closePage } from './live-page.mjs';
import { mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5313').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9413').replace(/\/$/, '');
const scenario = option('scenario', 'back');
const out = option('out', 'docs/evidence/park-slice/getup-fix/after') + '/' + scenario;
mkdirSync(out, { recursive: true });
for (const file of readdirSync(out)) if (file.endsWith('.png')) rmSync(out + '/' + file);

const page = await openParkDate(baseUrl, cdp);
const run = expression => evaluate(page, `(() => { const v = window.__v; return ${expression}; })()`);

await evaluate(page, `(() => {
  const { date, scene } = window.__wde;
  const THREE = AFRAME.THREE;
  for (let i = 0; i < 540; i++) date.tick(1 / 30);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  const active = date.active();
  for (const name of ['Conversation and feedback', 'User avatar', 'Avatar do jogador']) {
    const node = active.group.getObjectByName(name);
    if (node) node.visible = false;
  }
  for (const cameraEntity of [window.__wde.camera.object3D, scene.camera])
    for (const child of cameraEntity.children) child.visible = false;
  const qa = active.reactionQA();
  const bones = qa.date.bones;
  const physics = active.npcPhysics;
  scene.object3D.updateMatrixWorld(true);
  const headWorld = bones.Head.getWorldPosition(new THREE.Vector3());
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  const W = 960, H = 540;
  const eye = new THREE.PerspectiveCamera(scene.camera.fov ?? 80, W / H, .02, 80);
  eye.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  eye.lookAt(headWorld.x, headWorld.y - .27, headWorld.z);
  const side = new THREE.PerspectiveCamera(50, W / H, .02, 80);
  side.position.set(headWorld.x + 2.5, .95, headWorld.z + .45);
  side.lookAt(headWorld.x, .24, headWorld.z - .12);
  const cameras = { eye, side };
  const target = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const context = canvas.getContext('2d');
  const render = name => {
    const pixels = new Uint8Array(W * H * 4);
    scene.object3D.updateMatrixWorld(true);
    scene.renderer.setRenderTarget(target);
    scene.renderer.render(scene.object3D, cameras[name]);
    scene.renderer.setRenderTarget(null);
    scene.renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    const image = context.createImageData(W, H);
    for (let y = 0; y < H; y++) image.data.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  };
  let mesh = null;
  qa.date.actor.traverse(node => { if (node.isSkinnedMesh) mesh = node; });
  const g = mesh.geometry, sw = g.attributes.skinWeight, si = g.attributes.skinIndex;
  const col = g.attributes.color, pos = g.attributes.position;
  const headIdx = [], glassIdx = [], sampleIdx = [];
  for (let i = 0; i < pos.count; i++) {
    let headWeight = 0;
    for (let k = 0; k < 4; k++) if (mesh.skeleton.bones[si.getComponent(i, k)].name === 'Head') headWeight += sw.getComponent(i, k);
    if (headWeight > .5) headIdx.push(i);
    // Roxo's orange glasses sit on the crown of the hair (bind y > 1.6 m).
    if (col && col.getX(i) > .7 && col.getY(i) > .1 && col.getY(i) < .6 && col.getZ(i) < .15 && pos.getY(i) > 1.6) glassIdx.push(i);
    if (i % 2 === 0) sampleIdx.push(i);
  }
  const tmp = new THREE.Vector3(), centre = new THREE.Vector3(), head = new THREE.Vector3(), player = new THREE.Vector3();
  const prevRoot = new THREE.Vector3(), q = new THREE.Quaternion();
  let havePrev = false;
  const tracked = Object.keys(bones).filter(name => !/(Thumb|Middle|Index|Pinky|Root|Headend)/.test(name));
  const previous = new Map();
  const probe = () => {
    scene.object3D.updateMatrixWorld(true);
    window.__wde.camera.object3D.getWorldPosition(player);
    let minBoneY = Infinity, minBone = null, maxStep = 0, stepBone = null, maxTurn = 0, turnBone = null;
    for (const name of tracked) {
      const bone = bones[name];
      bone.getWorldPosition(tmp); bone.getWorldQuaternion(q);
      if (tmp.y < minBoneY) { minBoneY = tmp.y; minBone = name; }
      const last = previous.get(name);
      if (last) {
        const step = tmp.distanceTo(last.p);
        if (step > maxStep) { maxStep = step; stepBone = name; }
        const turn = q.angleTo(last.q) * 180 / Math.PI;
        if (turn > maxTurn) { maxTurn = turn; turnBone = name; }
        last.p.copy(tmp); last.q.copy(q);
      } else previous.set(name, { p: tmp.clone(), q: q.clone() });
    }
    let meshMinY = Infinity, bodyMinY = Infinity;
    const headSet = probe.headSet ??= new Set(headIdx);
    for (const i of sampleIdx) {
      mesh.getVertexPosition(i, tmp).applyMatrix4(mesh.matrixWorld);
      meshMinY = Math.min(meshMinY, tmp.y);
      if (!headSet.has(i)) bodyMinY = Math.min(bodyMinY, tmp.y);
    }
    let headMeshDist = Infinity;
    for (const i of headIdx) {
      mesh.getVertexPosition(i, tmp).applyMatrix4(mesh.matrixWorld);
      headMeshDist = Math.min(headMeshDist, tmp.distanceTo(player));
    }
    centre.set(0, 0, 0);
    for (const i of glassIdx) centre.add(mesh.getVertexPosition(i, tmp).applyMatrix4(mesh.matrixWorld));
    if (glassIdx.length) centre.multiplyScalar(1 / glassIdx.length);
    bones.Head.getWorldPosition(head);
    const root = qa.date.actor.getWorldPosition(new THREE.Vector3());
    const rootStep = havePrev ? root.distanceTo(prevRoot) : 0;
    prevRoot.copy(root); havePrev = true;
    const snap = qa.hitReactions.snapshot();
    const rig = physics.rigFor(qa.date);
    const rec = qa.seatedRecovery;
    const hips = bones.Hips.getWorldPosition(new THREE.Vector3());
    return {
      t: +date.getView().time.toFixed(3), phase: date.getView().session.phase,
      machine: snap.state, getUpAt: snap.getUpAt,
      rig: rig ? rig.state + (rig.downed ? '+downed' : '') : null,
      clip: qa.dateActions.current()?.clip ?? null,
      hipsY: +hips.y.toFixed(4), hipsXZ: [+hips.x.toFixed(3), +hips.z.toFixed(3)],
      headY: +head.y.toFixed(4), headXZ: [+head.x.toFixed(3), +head.z.toFixed(3)],
      minBoneY: +minBoneY.toFixed(4), minBone, meshMinY: +meshMinY.toFixed(4), bodyMinY: +bodyMinY.toFixed(4),
      headDist: +head.distanceTo(player).toFixed(3), headMeshDist: +headMeshDist.toFixed(3),
      glassToHead: glassIdx.length ? +centre.distanceTo(head).toFixed(4) : null,
      rootStep: +rootStep.toFixed(4), maxBoneStep: +maxStep.toFixed(4), stepBone,
      maxBoneTurn: +maxTurn.toFixed(2), turnBone,
      xEyes: qa.hitVfx.stats.xEyes,
      recovery: rec ? { active: rec.active, age: +rec.age.toFixed(3), stats: { ...rec.stats } } : null
    };
  };
  const log = [];
  const tick = label => { date.tick(1 / 60); const row = probe(); row.label = label; log.push(row); return row; };
  const strike = (hand, boneName, from) => {
    const at = bones[boneName].getWorldPosition(new THREE.Vector3());
    const offset = new THREE.Vector3(...from);
    for (const k of [1, .55, .1, -.25]) {
      physics.handContact(hand, at.clone().addScaledVector(offset, k), 1 / 60);
      tick('strike');
    }
    physics.handContact(hand, null);
  };
  window.__v = { THREE, date, qa, bones, physics, render, probe, tick, strike, log, cameras, mesh,
    glasses: glassIdx.length, heads: headIdx.length };
  return true;
})()`);

let frameNo = 0;
const frames = [];
const shoot = async (camera, label) => {
  const dataUrl = await run(`v.render(${JSON.stringify(camera)})`);
  const name = String(++frameNo).padStart(3, '0') + '.png';
  writeFileSync(out + '/' + name, Buffer.from(dataUrl.split(',')[1], 'base64'));
  frames.push({ name, camera, label });
  return name;
};
const ticks = (n, label) => run(`(() => { let r; for (let i = 0; i < ${n}; i++) r = v.tick(${JSON.stringify(label)}); return r; })()`);
await ticks(30, 'idle');
await shoot('eye', 'seated'); await shoot('side', 'seated');

const pickRow = row => row && Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'recovery'));
const extreme = (rows, key, max = false) => rows.reduce((best, row) =>
  row[key] == null ? best : !best || (max ? row[key] > best[key] : row[key] < best[key]) ? row : best, null);

if (scenario === 'flinch') {
  const HITS = [
    { region: 'torso', bone: 'Chest', localVector: [0, 0, -1], watch: 'Head' },
    { region: 'armL', bone: 'LowerArmL', localVector: [-1, 0, -.2], watch: 'WristL' },
    { region: 'legR', bone: 'LowerLegR', localVector: [1, 0, -.3], watch: 'FootR' }
  ];
  const report = {};
  for (const hit of HITS) {
    await ticks(60, 'idle');
    // Reference run: the same 40 ticks with no hit, so idle motion is not
    // counted as flinch. The date's idle is deterministic from here on only
    // approximately, so compare against the pre-hit pose too.
    const result = await run(`(() => {
      const names = { torso: ['Abdomen', 'Torso', 'Chest'], armL: ['UpperArmL', 'LowerArmL'], legR: ['UpperLegR', 'LowerLegR'] }[${JSON.stringify(hit.region)}];
      const watch = v.bones[${JSON.stringify(hit.watch)}];
      const base = names.map(n => v.bones[n].quaternion.clone());
      const start = watch.getWorldPosition(new v.THREE.Vector3());
      const event = { region: ${JSON.stringify(hit.region)}, severity: .3, source: 'thrown', mass: .3,
        localVector: ${JSON.stringify(hit.localVector)}, bone: ${JSON.stringify(hit.bone)},
        point: v.bones[${JSON.stringify(hit.bone)}].getWorldPosition(new v.THREE.Vector3()).toArray() };
      v.qa.hitReactions.impact(event);
      let peakDeg = 0, peakAt = 0, peakMove = 0, rows = [];
      for (let i = 0; i < 40; i++) {
        const row = v.tick('flinch-' + event.region);
        const deg = Math.max(...names.map((n, k) => v.bones[n].quaternion.angleTo(base[k]) * 180 / Math.PI));
        const move = watch.getWorldPosition(new v.THREE.Vector3()).distanceTo(start);
        if (deg > peakDeg) { peakDeg = deg; peakAt = i; }
        peakMove = Math.max(peakMove, move);
        rows.push({ i, machine: row.machine, deg: +deg.toFixed(1), moveCm: +(move * 100).toFixed(1) });
      }
      return { peakDeg: +peakDeg.toFixed(1), peakTick: peakAt, peakMoveCm: +(peakMove * 100).toFixed(1), rows };
    })()`);
    // Frames: before, peak, settle (re-run the hit for the visual).
    await ticks(60, 'idle');
    await shoot('eye', hit.region + '-before');
    await run(`(() => { v.qa.hitReactions.impact({ region: ${JSON.stringify(hit.region)}, severity: .3, source: 'thrown', mass: .3,
      localVector: ${JSON.stringify(hit.localVector)}, bone: ${JSON.stringify(hit.bone)}, point: [0, 0, 0] }); return true; })()`);
    await ticks(Math.max(1, result.peakTick + 1), 'flinch');
    await shoot('eye', hit.region + '-peak');
    await ticks(40, 'flinch');
    await shoot('eye', hit.region + '-settled');
    report[hit.region] = result;
    console.log(hit.region, 'peak', result.peakDeg + '°', 'at tick', result.peakTick, hit.watch, 'moves', result.peakMoveCm, 'cm');
  }
  writeFileSync(out + '/metrics.json', JSON.stringify({ scenario, report, frames }, null, 1));
  await closePage(cdp, page);
  process.exit(0);
}

const STRIKES = {
  back: [0, .05, .36],      // from the player's side: travels -Z, he falls back
  front: [0, .10, -.36],    // from behind: travels +Z, he falls forward toward the player
  side: [.36, .05, .02]     // from his left (+X): he falls to his right
};
// Impulses (N·s, actor frame, +Z toward the player) that send the limp body
// back / forward / sideways: [frames, [[part, vector], ...]]. A single forward
// shove only rocks the cross-legged body back onto its seat; a forward fall
// takes a sustained push on the head and chest while the pelvis is held back.
const PUSH = {
  back: [1, [['chest', [0, 0, -9]]]],
  front: [30, [['head', [0, -3, 6]], ['chest', [0, -2, 4]], ['pelvis', [0, 0, -3]]]],
  side: [1, [['chest', [9, 1, 0]]]]
};
let downed = null;
// Knockout through the real machine (head, severity .95: onRagdoll ->
// npcPhysics.knockDown), then a chest impulse on the rig pushes the limp body
// the chosen way. A hand strike alone does not reliably topple the seated rig.
await run(`(() => {
  v.qa.hitReactions.impact({ region: 'head', severity: .95, source: 'hand', mass: 0,
    localVector: ${JSON.stringify(STRIKES[scenario].map(value => -Math.sign(value)))},
    point: v.bones.Head.getWorldPosition(new v.THREE.Vector3()).toArray() });
  // Push the limp body the chosen way, in the actor's frame (+Z = toward the player).
  const [frames, parts] = ${option('push', null) ?? JSON.stringify(PUSH[scenario])};
  for (let i = 0; i < frames; i++) {
    for (const [part, vector] of parts) {
      const push = new v.THREE.Vector3(...vector).applyQuaternion(v.qa.date.actor.quaternion);
      v.physics.rigFor(v.qa.date)?.applyImpulse(part, { x: push.x, y: push.y, z: push.z });
    }
    v.tick('knockout');
  }
  return true; })()`);
await shoot('eye', 'impact');
downed = await run(`(() => { for (let i = 0; i < 420; i++) { const r = v.tick('fall'); if (r.machine === 'downed') return r; } return null; })()`);
if (!downed) {
  console.error('no knockdown');
  await closePage(cdp, page);
  process.exit(1);
}
if (process.argv.includes('--probe-fall')) {
  // Tuning aid: report where the knockdown left him and stop.
  console.log(JSON.stringify(pickRow(downed)));
  await closePage(cdp, page);
  process.exit(0);
}
await shoot('eye', 'downed'); await shoot('side', 'downed');
// Re-hit while down: feedback only, the deadline must not move.
// A chest knockdown has no X eyes; a head knock while down turns them on
// (feedback only), so every run also proves they clear when he is back up.
await run(`(() => { v.strike('left', 'Chest', [.2, .25, .1]);
  v.qa.hitReactions.impact({ region: 'head', severity: .9, source: 'hand', mass: 0, localVector: [0, 0, -1],
    point: v.bones.Head.getWorldPosition(new v.THREE.Vector3()).toArray() });
  return true; })()`);
await ticks(20, 'down');
await shoot('eye', 'rehit');
await run(`(() => { for (let i = 0; i < 600; i++) { const r = v.tick('down'); if (r.machine === 'getUp') return r; } return null; })()`);
await shoot('eye', 'getup-start'); await shoot('side', 'getup-start');
for (let k = 0; k < 40; k++) {
  await ticks(6, 'getup');
  await shoot('eye', 'getup');
  if (k % 3 === 2) await shoot('side', 'getup');
}
await run(`(() => { for (let i = 0; i < 420; i++) { const r = v.tick('post'); if (r.machine === 'animated' && !r.recovery?.active) break; } for (let i = 0; i < 30; i++) v.tick('after'); return true; })()`);
await shoot('eye', 'seated-after'); await shoot('side', 'seated-after');

const log = await run('v.log');
const startIndex = log.findIndex(row => row.machine === 'getUp');
const recovery = log.slice(startIndex).filter(row => row.machine === 'getUp' || row.recovery?.active);
const moving = recovery.slice(1);
const transitions = log.filter((row, i) => !i || row.machine !== log[i - 1].machine || row.rig !== log[i - 1].rig)
  .map(row => [row.t, row.label, row.machine, row.rig, row.hipsY, row.clip, row.phase]);
const summary = {
  scenario, glassesVertices: await run('v.glasses'),
  deadlines: [...new Set(log.filter(row => row.getUpAt != null).map(row => row.getUpAt))],
  phases: [...new Set(log.map(row => row.phase))],
  downed: pickRow(downed),
  recoveryTicks: recovery.length,
  lowestBone: pickRow(extreme(recovery, 'minBoneY')),
  lowestBodyVertex: pickRow(extreme(recovery, 'bodyMinY')),
  lowestAnyVertex: pickRow(extreme(recovery, 'meshMinY')),
  lowestHips: pickRow(extreme(recovery, 'hipsY')),
  highestHips: pickRow(extreme(recovery, 'hipsY', true)),
  idleBodyMinY: Math.min(...log.filter(row => row.label === 'idle').map(row => row.bodyMinY)),
  downedMeshMinY: Math.min(...log.filter(row => row.machine === 'downed').map(row => row.meshMinY)),
  nearestHeadBone: pickRow(extreme(recovery, 'headDist')),
  nearestHeadVertex: pickRow(extreme(recovery, 'headMeshDist')),
  maxRootStep: pickRow(extreme(moving, 'rootStep', true)),
  maxBoneStep: pickRow(extreme(moving, 'maxBoneStep', true)),
  maxBoneTurn: pickRow(extreme(moving, 'maxBoneTurn', true)),
  glassToHead: [Math.min(...log.map(row => row.glassToHead)), Math.max(...log.map(row => row.glassToHead))],
  xEyesWhileDown: log.filter(row => row.machine === 'downed').some(row => row.xEyes),
  xEyesAtEnd: log.at(-1).xEyes,
  recoveryEnd: log.at(-1).recovery,
  transitions
};
writeFileSync(out + '/metrics.json', JSON.stringify({ summary, frames, log }, null, 1));
console.log(JSON.stringify(summary, (key, value) => key === 'transitions' ? undefined : value, 1));
await closePage(cdp, page);
