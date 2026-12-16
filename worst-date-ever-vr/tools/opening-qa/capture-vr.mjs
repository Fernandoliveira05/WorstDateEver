#!/usr/bin/env node
// Opening cinematic QA in an immersive session — IWER (Meta Immersive Web
// Emulation Runtime, Quest 3 profile) in headless Chromium, through ?xremu=1.
//
// Run A (controllers, real time): the DOM gate → ENTRAR EM VR (real click,
//   user activation) → the whole film in the headset → the controller laser
//   hovering COMEÇAR → trigger press → second ring → eyelids → gameplay with
//   the same phone ringing. Every rendered frame records the rig pitch/roll
//   (must be 0: level horizon), the rig yaw rate while visible, and that the
//   rendered head is exactly rig × tracked pose (the headset is never
//   overridden). Free head: at a city-flight shot and at the menu the film
//   clock is frozen, the head is turned, and the rendered view must change by
//   exactly that head motion while the rig stays put.
// Run B (hands): enter VR through #enter-vr at the gate → in-headset gate
//   prompt → pinch to begin → jump to the menu → index-finger poke on COMEÇAR.
// Run C (skip): ?opening=BIRD_FOLLOW, enter VR mid-film → hold B for 1.5 s →
//   radial indicator → MAIN_MENU_IDLE.
//
//   npx vite --port 5195
//   node tools/opening-qa/capture-vr.mjs [outDir]
//
// Env: OPENING_QA_BASE (default http://localhost:5195/), GPU=gl|swiftshader, RUNS=ABC.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/opening-cinematic/evidence/vr'));
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5195/';
const RUNS = process.env.RUNS ?? 'ABC';
mkdirSync(OUT, { recursive: true });
const O = 'window.__wde.opening';
const report = { base: BASE, startedAt: new Date().toISOString(), runs: {}, errors: [] };

async function session(url, label) {
  const port = 9600 + Math.floor(Math.random() * 300);
  const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1600, height: 800 });
  const page = await openPage(port, url, {
    onLog: text => {
      if (/^EXCEPTION/.test(text)) report.errors.push(`[${label}] ` + text.slice(0, 500));
      if (/\[opening\]|\[xremu\]/.test(text)) console.log(`[${label}]`, text.slice(0, 200));
    }
  });
  const ev = expression => page.evaluate(expression);
  const gesture = expression => page.send('Runtime.evaluate', { expression, userGesture: true, awaitPromise: true, returnByValue: true });
  const run = { checkpoints: [], checks: {} };
  async function shot(name, note = '') {
    const info = JSON.parse(await ev(`JSON.stringify({ state: ${O}?.state ?? 'done', clock: +(${O}?.clock ?? 0).toFixed(2),
      immersive: !!window.__wde.scene.xrSession, fade: +(${O}?.xrFade ?? 0).toFixed(2) })`));
    writeFileSync(join(OUT, name + '.png'), await page.screenshot());
    run.checkpoints.push({ name, note, ...info });
    console.log(`[${label}] shot`, name, JSON.stringify(info));
  }
  async function waitFor(state, at = 0, timeout = 150000) {
    const end = Date.now() + timeout;
    let s = null;
    while (Date.now() < end) {
      s = JSON.parse(await ev(`JSON.stringify({ state: ${O}?.state ?? 'done', clock: ${O}?.clock ?? 0, xr: !!window.__wde.scene.xrSession })`));
      if (s.state === state && s.clock >= at) return true;
      await sleep(200);
    }
    throw new Error(`[${label}] timeout waiting for ${state} @ ${at} (last ${JSON.stringify(s)})`);
  }
  const ready = () => page.waitFor(`document.getElementById('loading')?.hidden === true && !!${O} && !!window.__xrDevice`, 240000, 'bedroom + opening + IWER');
  return { browser, page, ev, gesture, run, shot, waitFor, ready };
}

// World point of a phone-menu button centre (screen canvas is 420 × 800).
const BUTTON_WORLD = id => `(() => { const T = AFRAME.THREE; const w = window.__wde; const s = w.phone.screen;
  const hit = ${O}.screen.buttons().find(h => h.id === '${id}'); if (!hit) return null;
  const u = (hit.x + hit.w / 2) / 420 - .5, v = .5 - (hit.y + hit.h / 2) / 800;
  return s.localToWorld(new T.Vector3(u * s.geometry.parameters.width, v * s.geometry.parameters.height, 0)).toArray(); })()`;

// Points the right controller (rig-local, beside the head) at a world point.
const AIM = world => `(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, rig = w.rig.object3D;
  rig.updateMatrixWorld(true);
  const target = rig.worldToLocal(new T.Vector3(${world.join(',')}));
  const from = new T.Vector3(d.position.x + .14, d.position.y - .3, d.position.z).lerp(target, .15);
  const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(from, target, new T.Vector3(0, 1, 0)));
  const c = d.controllers.right; c.position.set(from.x, from.y, from.z); c.quaternion.set(q.x, q.y, q.z, q.w);
  return from.distanceTo(target); })()`;

// The game's laser leaves the avatar's index fingertip, not the grip axis:
// turn the controller until the drawn pointer ('XR pointer right') aims at
// the world point. Returns the remaining angle (rad).
const CALIBRATE_AIM = world => `(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice;
  const line = w.scene.object3D.getObjectByName('XR pointer right'); if (!line?.visible) return null;
  line.updateWorldMatrix(true, false);
  const o = new T.Vector3().setFromMatrixPosition(line.matrixWorld);
  const dir = new T.Vector3(0, 0, -1).transformDirection(line.matrixWorld);
  const want = new T.Vector3(${world.join(',')}).sub(o).normalize();
  const fix = new T.Quaternion().setFromUnitVectors(dir, want);
  const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
  const local = rigQ.clone().invert().multiply(fix).multiply(rigQ);
  const c = d.controllers.right; const q = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w);
  q.premultiply(local); c.quaternion.set(q.x, q.y, q.z, q.w); return dir.angleTo(want); })()`;

// Points the head (device) at a world point, keeping the head where it is.
const LOOK = world => `(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, rig = w.rig.object3D;
  rig.updateMatrixWorld(true);
  const target = rig.worldToLocal(new T.Vector3(${world.join(',')}));
  const eye = new T.Vector3(d.position.x, d.position.y, d.position.z);
  const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, target, new T.Vector3(0, 1, 0)));
  d.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`;

// Per-frame comfort recorder: rig pitch/roll/yaw and head-vs-tracked error.
const RECORDER = `(() => {
  const w = window.__wde, T = AFRAME.THREE, r = w.scene.renderer, rig = w.rig.object3D, d = window.__xrDevice;
  const rec = window.__vrRec = { frames: [] };
  const e = new T.Euler(), p = new T.Vector3(), expect = new T.Vector3();
  const original = r.render.bind(r);
  let last = performance.now();
  r.render = function (scene, camera) {
    original(scene, camera);
    if (!w.scene.xrSession) return;
    const now = performance.now(), o = w.opening;
    e.setFromQuaternion(rig.quaternion, 'YXZ');
    r.xr.getCamera().getWorldPosition(p);
    expect.set(d.position.x, d.position.y, d.position.z).applyMatrix4(rig.matrixWorld);
    rec.frames.push([o?.state ?? 'done', +(o?.clock ?? 0).toFixed(3), +(now - last).toFixed(1),
      +e.x.toFixed(5), +e.y.toFixed(5), +e.z.toFixed(5), +p.distanceTo(expect).toFixed(4), r.info.render.calls, +(o?.xrFade ?? 0).toFixed(3)]);
    last = now;
  };
  return true; })()`;

function comfort(frames) {
  let maxPitch = 0, maxRoll = 0, maxYawRate = 0, n = 0, maxAt = '';
  const errors = [];
  for (let i = 0; i < frames.length; i++) {
    const [state, , dt, pitch, yaw, roll, err, , fade] = frames[i];
    if (state === 'done' || state === 'FIRST_PERSON_GAMEPLAY') continue;
    n++;
    maxPitch = Math.max(maxPitch, Math.abs(pitch));
    maxRoll = Math.max(maxRoll, Math.abs(roll));
    errors.push(err);
    const prev = frames[i - 1];
    // Yaw may be re-aimed while the view is black (dips, blinks): not seen.
    // WAKE_UP turns the rig once to the gameplay spawn with the eyelids shut.
    if (prev && dt > 0 && prev[0] === state && state !== 'WAKE_UP' && fade < .9 && prev[8] < .9) {
      const dy = Math.atan2(Math.sin(yaw - prev[4]), Math.cos(yaw - prev[4]));
      // Rate per game second (the tick delta is capped, so wall time overstates it less reliably).
      const gameDt = frames[i][1] - prev[1];
      if (gameDt <= 1e-4) continue;
      const rate = Math.abs(dy) / gameDt;
      if (rate > maxYawRate) { maxYawRate = rate; maxAt = `${state}@${frames[i][1]}`; }
    }
  }
  errors.sort((a, b) => a - b);
  const pick = q => errors[Math.min(errors.length - 1, Math.floor(q * errors.length))] ?? 0;
  // The XR camera position is the eye-centre of the stereo pair: a constant
  // offset from the device pose. A head override would show as a varying error.
  return { frames: n, maxRigPitch: maxPitch, maxRigRoll: maxRoll, maxRigYawRateRadPerS: +maxYawRate.toFixed(3), maxYawRateAt: maxAt,
    headVsTrackedErrorM: { min: pick(0), median: pick(.5), max: pick(1) } };
}

/** Mean absolute RGB difference (0..255) between two PNG screenshots. */
async function frameDiff(a, b) {
  const sharp = (await import('sharp')).default;
  const [x, y] = await Promise.all([a, b].map(buf => sharp(buf).removeAlpha().raw().toBuffer()));
  let sum = 0, big = 0;
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > 24) big++; }
  return { meanAbs: +(sum / x.length).toFixed(3), changedFraction: +(big / x.length).toFixed(5) };
}

/**
 * Freezes the film clock (each tick seeks back, so the rig still runs with the
 * real frame time and its turn-hold logic is exercised), takes two
 * frames with the head still (render noise baseline), turns and moves the
 * head, and takes a third. The head is free when the rendered camera turns by
 * the head's own rotation, the rig does not move or turn, and the frame
 * changes well beyond the baseline.
 */
async function headFreeCheck(s, name) {
  const { page, ev } = s;
  await ev(`(() => { const o = ${O}, at = o.clock; o.__tick = o.tick; o.tick = d => { o.seek(at); o.__tick(d); }; return true; })()`);
  await sleep(700);
  const sample = `JSON.stringify((() => { const T = AFRAME.THREE, c = window.__wde.scene.renderer.xr.getCamera(), rig = window.__wde.rig.object3D;
    return { p: c.getWorldPosition(new T.Vector3()).toArray(), q: c.getWorldQuaternion(new T.Quaternion()).toArray(),
      rigP: rig.position.toArray(), rigQ: rig.quaternion.toArray() }; })())`;
  const before = await page.screenshot();
  const a = JSON.parse(await ev(sample));
  await sleep(400);
  const still = await page.screenshot();
  const device = JSON.parse(await ev(`JSON.stringify({ p: [__xrDevice.position.x, __xrDevice.position.y, __xrDevice.position.z],
    q: [__xrDevice.quaternion.x, __xrDevice.quaternion.y, __xrDevice.quaternion.z, __xrDevice.quaternion.w] })`));
  const turn = { pitch: -.3, yaw: .6, dx: .15 };
  await ev(`(() => { const T = AFRAME.THREE, d = __xrDevice; const q = new T.Quaternion(${device.q.join(',')})
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(${turn.pitch}, ${turn.yaw}, 0, 'YXZ')));
    d.position.set(d.position.x + ${turn.dx}, d.position.y, d.position.z); d.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`);
  await sleep(700);
  const moved = await page.screenshot();
  const b = JSON.parse(await ev(sample));
  writeFileSync(join(OUT, name + '-a-head-still.png'), before);
  writeFileSync(join(OUT, name + '-b-head-turned.png'), moved);
  await ev(`(() => { __xrDevice.position.set(${device.p.join(',')}); __xrDevice.quaternion.set(${device.q.join(',')});
    const o = ${O}; o.tick = o.__tick; delete o.__tick; return true; })()`);
  const angle = (q1, q2) => 2 * Math.acos(Math.min(1, Math.abs(q1.reduce((sum, v, i) => sum + v * q2[i], 0))));
  const dist = (p1, p2) => Math.hypot(...p1.map((v, i) => v - p2[i]));
  const expectedTurn = 2 * Math.acos(Math.cos(turn.pitch / 2) * Math.cos(turn.yaw / 2));
  const result = {
    baseline: await frameDiff(before, still),
    headTurned: await frameDiff(before, moved),
    cameraTurnedRad: +angle(a.q, b.q).toFixed(4),
    expectedTurnRad: +expectedTurn.toFixed(4),
    cameraMovedM: +dist(a.p, b.p).toFixed(4),
    rigMovedM: +dist(a.rigP, b.rigP).toFixed(5),
    rigTurnedRad: +angle(a.rigQ, b.rigQ).toFixed(5)
  };
  result.headFree = Math.abs(result.cameraTurnedRad - result.expectedTurnRad) < .01 && result.rigTurnedRad < .002 &&
    result.headTurned.meanAbs > result.baseline.meanAbs + 3;
  console.log('[head]', name, JSON.stringify(result));
  return result;
}

// --- Run A: controllers, the whole film in the headset -------------------------
async function runA() {
  const s = await session(BASE + '?openingQA&xremu=1', 'A');
  const { page, ev, run, shot, waitFor } = s;
  report.runs.A = run;
  try {
    await s.ready();
    await sleep(1500);
    await shot('00-gate-choice', 'DOM gate: ENTRAR EM VR / ASSISTIR NO NAVEGADOR');
    run.checks.vrButtonOffered = await ev(`!document.getElementById('opening-begin-vr').hidden`);
    const button = await ev(`(() => { const r = document.getElementById('opening-begin-vr').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
    await waitFor('CITY_ESTABLISHING', 0, 60000);
    run.checks.immersiveFromGate = await ev(`!!window.__wde.scene.xrSession && ${O}.xrFilm`);
    await ev(RECORDER);
    await waitFor('CITY_ESTABLISHING', .9); await shot('01-fade-in-city', 'black fade-in on city ambience');
    await waitFor('BIRD_FOLLOW', 2.2); await shot('02-city-flight-behind-bird');
    run.checks.headFreeCityFlight = await headFreeCheck(s, '40-head-free-city-flight');
    await waitFor('BIRD_POV_TRANSITION', 4.5); await shot('03-into-bird-pov');
    await waitFor('CITY_DESCENT', 1.5); await shot('04-bird-pov-low-flight');
    // Full field of view in the fast bird POV: nothing head-locked darkens the view.
    run.checks.birdPovHeadLockedOverlays = JSON.parse(await ev(`JSON.stringify((() => { const names = [];
      window.__wde.scene.camera.traverseVisible(o => { if (o.isMesh && /Abertura · XR/.test(o.name + (o.parent?.name ?? ''))) names.push(o.name || o.parent.name); });
      return { visible: names, fade: ${O}.xrFade, shaderOverlays: (() => { let n = 0; window.__wde.scene.camera.traverse(o => { if (o.isMesh && o.material?.isShaderMaterial && /XR/.test(o.parent?.name ?? '')) n++; }); return n; })() }; })())`));
    await waitFor('HOUSE_APPROACH', 1.15); await shot('05-dip-to-black-pov-to-external', 'perspective change: dip');
    await waitFor('HOUSE_APPROACH', 1.9); await shot('06-external-three-quarter');
    await waitFor('WINDOW_LANDING', 1.2); await shot('07-landing-on-sill');
    await waitFor('LOOKING_INSIDE', 2.5); await shot('08-looking-inside');
    await waitFor('WINDOW_ENTRY', 3.5); await shot('09-bedroom-entry');
    await waitFor('BED_REVEAL', 3.5); await shot('10-bed-anonymous-sleeper');
    await waitFor('FIRST_PHONE_RING', 2.2); await shot('11-ring-1-lit-vibrating');
    await waitFor('MAIN_MENU_IDLE', .8);
    await shot('12-menu-in-vr');
    run.checks.menuWaitsInVr = true;
    run.checks.headFreeMenu = await headFreeCheck(s, '41-head-free-menu');
    const head = JSON.parse(await ev(`JSON.stringify((() => { const p = window.__wde.scene.renderer.xr.getCamera().getWorldPosition(new AFRAME.THREE.Vector3());
      const f = ${O}.anchors.get('opening.phone_focus').target; return { head: p.toArray(), phone: f, distance: p.distanceTo(new AFRAME.THREE.Vector3(...f)) }; })())`));
    run.checks.phoneViewDistanceM = +head.distance.toFixed(3);
    // Look down at the phone and aim the controller laser at COMEÇAR.
    const phoneWorld = head.phone;
    await ev(LOOK(phoneWorld));
    await sleep(500);
    const start = await ev(BUTTON_WORLD('start'));
    await ev(AIM(start));
    await sleep(400);
    for (let i = 0; i < 6; i++) { await ev(CALIBRATE_AIM(start)); await sleep(150); }
    await sleep(300);
    run.checks.hoverId = await ev(`window.__wde.opening.screen.hovered ?? null`);
    await shot('13-controller-ray-hover-comecar');
    await ev(`window.__xrDevice.controllers.right.updateButtonValue('trigger', 1); true`);
    await sleep(180);
    await shot('14-trigger-press');
    await ev(`window.__xrDevice.controllers.right.updateButtonValue('trigger', 0); true`);
    await waitFor('SECOND_PHONE_RING', .9); await shot('15-ring-2-incoming');
    run.checks.reachedSecondRing = true;
    await waitFor('WAKE_UP', .55); await shot('16-eyelids-closing');
    await waitFor('WAKE_UP', 2.3); await shot('17-eyelids-opening');
    await waitFor('FIRST_PERSON_GAMEPLAY', 1.2);
    const ringing = JSON.parse(await ev(`JSON.stringify({ active: ${O}.active, state: ${O}.state, phoneId: window.__wde.phone.screen.parent?.name ?? null,
      ownsRig: ${O}.ownsRig, immersive: !!window.__wde.scene.xrSession })`));
    run.checks.gameplay = ringing;
    await ev(LOOK(phoneWorld));
    await sleep(400);
    await shot('18-gameplay-phone-ringing', 'first person, normal locomotion, phone still ringing');
    const frames = JSON.parse(await ev(`JSON.stringify(window.__vrRec.frames)`));
    run.comfort = comfort(frames);
    const perState = {};
    for (const f of frames) { const k = f[0]; (perState[k] ??= { frames: 0, ms: 0, calls: 0 }); perState[k].frames++; perState[k].ms += f[2]; perState[k].calls = Math.max(perState[k].calls, f[7]); }
    for (const v of Object.values(perState)) { v.avgFrameMs = +(v.ms / v.frames).toFixed(1); delete v.ms; }
    run.perState = perState;
  } finally { s.browser.close(); }
}

// --- Run B: hands — in-headset gate, pinch to begin, finger poke on COMEÇAR ----
async function runB() {
  const s = await session(BASE + '?openingQA&xremu=1&xrinput=hand', 'B');
  const { ev, gesture, run, shot, waitFor } = s;
  report.runs.B = run;
  try {
    await s.ready();
    await sleep(1500);
    await gesture(`document.getElementById('enter-vr').click()`);
    const end = Date.now() + 30000;
    while (!(await ev(`!!window.__wde.scene.xrSession`)) && Date.now() < end) await sleep(100);
    // The opening ticks (and the rig takes the view) once the VR warm-up ends.
    await s.page.waitFor(`${O}.xrFade > .9 && ${O}.ownsRig`, 120000, 'XR gate (film rig ticking)');
    await sleep(600);
    run.checks.xrGatePrompt = await ev(`${O}.state === 'INITIALIZING' && ${O}.xrFilm && !!window.__wde.scene.object3D.getObjectByName('Abertura · XR prompt')?.visible`);
    await shot('20-xr-gate-prompt', 'entered VR through #enter-vr while the gate showed');
    // Pinch to begin.
    // Hold the pinch until the film starts (the emulated frame rate is low).
    await ev(`window.__xrDevice.hands.right.updatePinchValue(1); true`);
    await s.page.waitFor(`${O}.state !== 'INITIALIZING'`, 60000, 'pinch begins the film');
    await ev(`window.__xrDevice.hands.right.updatePinchValue(0); true`);
    await waitFor('CITY_ESTABLISHING', .3, 20000);
    run.checks.pinchBegins = true;
    // Straight to the menu (the film is covered by run A).
    await ev(`${O}.jump('MAIN_MENU_IDLE'); true`);
    await sleep(900);
    const phone = JSON.parse(await ev(`JSON.stringify(${O}.anchors.get('opening.phone_focus').target)`));
    await ev(LOOK(phone));
    await sleep(500);
    const start = await ev(BUTTON_WORLD('start'));
    // Point the index finger and move the hand until its tip rests 4 cm above COMEÇAR.
    await ev(`window.__xrDevice.hands.right.poseId = 'point'; true`);
    async function placeTip(height) {
      for (let i = 0; i < 6; i++) {
        await sleep(160);
        const err = JSON.parse(await ev(`JSON.stringify((() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, rig = w.rig.object3D;
          const tip = w.handPose.getHand('right').indexTipWorld; if (!w.handPose.getHand('right').active) return null;
          const s = w.phone.screen; const n = new T.Vector3(0, 0, 1).applyQuaternion(s.getWorldQuaternion(new T.Quaternion()));
          const goal = new T.Vector3(${start.join(',')}).addScaledVector(n, ${height});
          const deltaWorld = goal.clone().sub(tip);
          const q = rig.getWorldQuaternion(new T.Quaternion()).invert();
          const dl = deltaWorld.applyQuaternion(q);
          const h = d.hands.right; h.position.set(h.position.x + dl.x, h.position.y + dl.y, h.position.z + dl.z);
          return dl.length(); })())`));
        if (err !== null && err < .002) break;
      }
    }
    await placeTip(.04);
    await sleep(300);
    await shot('21-finger-hover-comecar', 'index finger 4 cm above COMEÇAR');
    run.checks.fingerHover = await ev(`${O}.screen.hovered ?? null`);
    await placeTip(-.004);
    await sleep(250);
    await shot('22-finger-poke-comecar');
    await placeTip(.05);
    await sleep(400);
    run.checks.pokeStarted = await ev(`['START_PRESSED', 'SECOND_PHONE_RING', 'WAKE_UP'].includes(${O}.state)`);
    run.checks.stateAfterPoke = await ev(`${O}.state`);
  } finally { s.browser.close(); }
}

// --- Run C: enter VR mid-film, hold B to skip ---------------------------------------
async function runC() {
  const s = await session(BASE + '?openingQA&xremu=1&opening=BIRD_FOLLOW', 'C');
  const { page, ev, gesture, run, shot, waitFor } = s;
  report.runs.C = run;
  try {
    await s.ready();
    await sleep(800);
    await gesture(`document.getElementById('enter-vr').click()`);
    const end = Date.now() + 30000;
    while (!(await ev(`!!window.__wde.scene.xrSession`)) && Date.now() < end) await sleep(100);
    run.checks.continuedState = await ev(`${O}.state`);
    run.checks.xrFilmMidSequence = await ev(`${O}.xrFilm`);
    await sleep(1400);
    await shot('30-entered-vr-mid-film', 'film continues in the headset from the current state');
    // Game time runs slower than wall time in headless (frame delta is capped
    // at 50 ms), so hold until the indicator is half full, shoot, keep holding.
    await ev(`window.__xrDevice.controllers.right.updateButtonValue('b-button', 1); true`);
    await page.waitFor(`${O}.skipProgress > .45`, 15000, 'skip indicator half full');
    await shot('31-hold-b-skip-indicator', 'radial skip indicator (B held)');
    await page.waitFor(`${O}.state === 'MAIN_MENU_IDLE'`, 15000, 'skip to menu');
    await ev(`window.__xrDevice.controllers.right.updateButtonValue('b-button', 0); true`);
    await waitFor('MAIN_MENU_IDLE', .3, 8000);
    run.checks.skipToMenu = true;
    await sleep(600);
    await shot('32-after-skip-menu');
  } finally { s.browser.close(); }
}

let failed = false;
// A partial run (RUNS=B) keeps the other runs' results from the last report.
if (RUNS !== 'ABC') {
  try { Object.assign(report.runs, JSON.parse(readFileSync(join(OUT, 'report.json'), 'utf8')).runs); } catch { /* first run */ }
}
for (const [key, fn] of [['A', runA], ['B', runB], ['C', runC]]) {
  if (!RUNS.includes(key)) continue;
  // The emulated session start (software GL) occasionally never confirms its
  // first frame; one retry in a fresh browser tells that apart from a real bug.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { await fn(); if (attempt > 1) report.runs[key].attempts = attempt; break; } catch (error) {
      console.error(error);
      if (attempt === 2 || !/XR gate|CITY_ESTABLISHING/.test(error.message)) { failed = true; report.errors.push(`[${key}] ${error.message}`); break; }
      report.retries = [...(report.retries ?? []), `[${key}] ${error.message}`];
    }
  }
}
report.finishedAt = new Date().toISOString();
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ comfort: report.runs.A?.comfort, checks: Object.fromEntries(Object.entries(report.runs).map(([k, v]) => [k, v.checks])), errors: report.errors }, null, 2));
process.exit(failed ? 1 : 0);
