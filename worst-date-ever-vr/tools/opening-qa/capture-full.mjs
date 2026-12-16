#!/usr/bin/env node
// Opening cinematic QA — the whole opening, played once in real time.
//
// Drives the real app in headless Chromium from the black begin gate (real
// click) through the bird flight, the window, the bed, both rings, COMEÇAR
// (real mouse on the phone screen), the wake-up and the phone pickup (Q).
// Saves the 21 spec checkpoints (section 14), one continuous video, per-state
// render stats, a cut/pop report and the camera clearance report.
//
//   npx vite --port 5184                       # in another terminal
//   node tools/opening-qa/capture-full.mjs [outDir]
//
// Env: OPENING_QA_BASE (default http://localhost:5184/), GPU=gl|swiftshader.
// Exit code 1 when a checkpoint is missed, the camera clips geometry, or the
// flow does not reach gameplay.
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';
import { checkCameraClearance, colliderBoxes } from '../../src/cinematic/opening-clearance.mjs';
import { cityBoundsToBedroom, cityWindowToBedroom, CITY_PLACEMENT } from '../../src/city/bedroom-window.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/opening-cinematic/evidence/full'));
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5184/';
mkdirSync(OUT, { recursive: true });
const O = 'window.__wde.opening';
const report = { base: BASE, startedAt: new Date().toISOString(), checkpoints: [], checks: {}, perf: {}, errors: [], console: [] };

const port = 9300 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const page = await openPage(port, BASE + '?openingQA', {
  onLog: text => {
    if (/^EXCEPTION/.test(text)) report.errors.push(text.slice(0, 400));
    if (/\[opening\]/.test(text)) report.console.push(text.slice(0, 400));
  }
});
const ev = expression => page.evaluate(expression);

// --- continuous screencast ----------------------------------------------------
const castDir = join(OUT, '.cast-full');
rmSync(castDir, { recursive: true, force: true });
mkdirSync(castDir, { recursive: true });
let castIndex = 0;
const castTimes = [];
let casting = false;
page.on(message => {
  if (message.method !== 'Page.screencastFrame') return;
  const { data, sessionId, metadata } = message.params;
  if (casting) {
    writeFileSync(join(castDir, String(castIndex++).padStart(5, '0') + '.jpg'), Buffer.from(data, 'base64'));
    castTimes.push(metadata.timestamp);
  }
  page.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

async function shot(name, note = '') {
  const file = join(OUT, name + '.png');
  const info = await ev(`JSON.stringify({ state: ${O}?.state, clock: +(${O}?.clock ?? 0).toFixed(2), bird: +(window.__wde.openingShots?.birdTime ?? 0).toFixed(2) })`);
  writeFileSync(file, await page.screenshot());
  report.checkpoints.push({ name, note, ...JSON.parse(info) });
  console.log('shot', name, info);
}
async function waitFor(state, at = 0, timeout = 120000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const s = JSON.parse(await ev(`JSON.stringify({ state: ${O}?.state ?? 'done', clock: ${O}?.clock ?? 0, active: ${O}?.active })`));
    if (s.state === state && s.clock >= at) return true;
    await sleep(25);
  }
  throw new Error(`timeout waiting for ${state} @ ${at}`);
}
async function buttonPoint(id) {
  return ev(`(() => { const T = AFRAME.THREE; const w = window.__wde; const s = w.phone.screen;
    const hit = ${O}.screen.buttons().find(h => h.id === '${id}');
    if (!hit) return null;
    const u = (hit.x + hit.w / 2) / 420 - .5, v = .5 - (hit.y + hit.h / 2) / 800;
    const p = s.localToWorld(new T.Vector3(u * s.geometry.parameters.width, v * s.geometry.parameters.height, 0)).project(w.scene.camera);
    const c = w.scene.canvas.getBoundingClientRect();
    return { x: c.left + (p.x + 1) / 2 * c.width, y: c.top + (1 - p.y) / 2 * c.height }; })()`);
}
const mouse = (type, { x, y }, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });

// In-page recorder: camera pose and render stats every rendered frame.
const RECORDER = `(() => {
  const w = window.__wde, T = AFRAME.THREE, r = w.scene.renderer, cam = w.scene.camera;
  const rec = window.__openingRec = { frames: [], cars: [] };
  const original = r.render.bind(r);
  let last = performance.now();
  const p = new T.Vector3();
  r.render = function (scene, camera) {
    original(scene, camera);
    if (camera !== cam) return;
    const now = performance.now();
    const o = w.opening;
    cam.getWorldPosition(p);
    rec.frames.push([o?.state ?? 'done', +(o?.clock ?? 0).toFixed(3), +(now - last).toFixed(2), r.info.render.calls, r.info.render.triangles,
      +p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]);
    last = now;
  };
  return true;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots`, 240000, 'bedroom + opening');
  await sleep(1500);
  await ev(RECORDER);
  const rest = await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; return JSON.stringify([b.position.x, b.position.y, b.position.z]); })()`);
  report.durations = JSON.parse(await ev(`JSON.stringify(${O}.timeline.durations)`));
  report.anchors = JSON.parse(await ev(`JSON.stringify({ landing: ${O}.anchors.get('opening.window_landing'), opening: ${O}.anchors.get('opening.window_opening') })`));

  await page.send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 });
  casting = true;
  await shot('00-begin-gate');
  // The real begin gate (first gesture unlocks audio).
  const gate = await ev(`(() => { const r = document.getElementById('opening-begin').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await mouse('mouseMoved', gate); await mouse('mousePressed', gate); await mouse('mouseReleased', gate);
  // The gate may offer VR first (headless has no XR): fall back to the
  // controller's own begin() and say so in the report.
  await sleep(3000);
  if (await ev(`${O}.state === 'INITIALIZING'`)) { report.gateFallback = true; await ev(`${O}.begin()`); }

  await waitFor('BIRD_FOLLOW', .6); await shot('01-behind-the-bird');
  await waitFor('BIRD_FOLLOW', 2.6); await shot('02-wide-open-wings');
  await waitFor('BIRD_POV_TRANSITION', 3.6); await shot('03-into-bird-pov');
  await waitFor('CITY_DESCENT', 1.5); await shot('04-low-flight-over-city');
  // 05: wait for a car right under the low pass (camera within 7 m of a car, horizontally).
  {
    const end = Date.now() + 9000;
    let found = false;
    while (Date.now() < end && !found) {
      found = await ev(`(() => { const w = window.__wde; const o = w.opening; if (o.state !== 'CITY_DESCENT' || o.clock < 4) return false;
        const sim = w.openingShots?.city?.traffic?.sim; if (!sim) return false;
        const T = AFRAME.THREE; const city = w.scene.object3D.getObjectByName('City');
        const c = w.scene.camera.getWorldPosition(new T.Vector3());
        const p = new T.Vector3();
        for (let i = 0; i < sim.vehicles.length; i++) {
          // City traffic poses are in the city's rotated local frame.
          city.localToWorld(p.set(sim.poses[i * 4], 0, sim.poses[i * 4 + 1]));
          if (Math.hypot(p.x - c.x, p.z - c.z) < 7) return true;
        } return false; })()`);
      if (!found) await sleep(30);
    }
    report.checks.carUnderLowPass = found;
    await shot('05-cars-passing-underneath', found ? 'car within 7 m below the bird' : 'no car found close below in the window');
  }
  await waitFor('HOUSE_APPROACH', 1.1); await shot('06-approaching-the-house');
  await waitFor('BRAKING', .2); await shot('07-braking-spread-wings');
  const contactLocal = await ev(`(() => { const s = window.__wde.openingShots; const m = s.plan.marks(); return m.contact - (m.routeEnd); })()`);
  await waitFor('WINDOW_LANDING', contactLocal + .12); await shot('08-feet-contact-sill');
  await waitFor('WINDOW_LANDING', 3.2); await shot('09-perched-stable');
  await waitFor('LOOKING_INSIDE', 3.6); await shot('10-view-through-open-window');
  await waitFor('WINDOW_ENTRY', 2.3); await shot('12-curtains-react', 'camera crossing the clear pane; curtain airflow');
  await waitFor('WINDOW_ENTRY', 4.0); await shot('11-entering-bedroom');
  await waitFor('BED_REVEAL', 6.5); await shot('13-anonymous-sleeper');
  report.checks.reliefVisible = await ev(`window.__wde.scene.object3D.getObjectByName('Abertura · relevo de alguém dormindo')?.visible === true`);
  await waitFor('PHONE_FOCUS', 9); await shot('14-toward-the-phone');
  await waitFor('FIRST_PHONE_RING', 1.6); await shot('15-first-ring-vibration');
  report.checks.firstRingDisplacementMm = await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; const p = ${rest}; return +(Math.hypot(b.position.x - p[0], b.position.z - p[2]) * 1000).toFixed(2); })()`);
  await waitFor('FIRST_PHONE_RING', 3.7); await shot('16-ring-stopped');
  await waitFor('MAIN_MENU_IDLE', 1.0); await shot('17-main-menu');
  await sleep(3000);
  report.checks.menuWaits = (await ev(`${O}.state`)) === 'MAIN_MENU_IDLE';
  const start = await buttonPoint('start');
  await mouse('mouseMoved', { x: start.x - 240, y: start.y }); await sleep(250);
  await mouse('mouseMoved', start); await sleep(400); await shot('18a-start-hover');
  report.checks.hoverId = await ev(`${O}.screen.hovered`);
  await mouse('mousePressed', start); await sleep(120); await shot('18b-start-press');
  await mouse('mouseReleased', start, { buttons: 0 });
  await waitFor('SECOND_PHONE_RING', 1.0); await shot('19-second-ring');
  await waitFor('WAKE_UP', 2.0); await shot('20-wake-up-eyelids');
  await waitFor('FIRST_PERSON_GAMEPLAY', 1.4); await shot('21-first-person-phone-ringing');
  report.checks.stillRinging = await ev(`${O}.active && ${O}.screen.mode === 'incoming'`);
  report.checks.birdHidden = await ev(`window.__wde.scene.object3D.getObjectByName('Opening bird')?.visible === false`);
  report.checks.farRestored = await ev(`window.__wde.scene.camera.far`);
  report.checks.cityDetail = await ev(`window.__wde.openingShots.city?.detail ?? null`);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyQ', key: 'q' });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyQ', key: 'q' });
  await sleep(1400); await shot('21b-phone-picked-up');
  report.checks.openingFinished = await ev(`${O}.active === false`);
  report.checks.storyPhase = await ev(`window.__wde.phone.getState().phase`);
  report.music = JSON.parse(await ev(`JSON.stringify(window.__openingMusicDebug ? {
    config: window.__openingMusicDebug.config,
    schedule: window.__openingMusicDebug.schedule,
    measuredAtContact: window.__openingMusicDebug.measuredAtContact
  } : null)`));
} catch (error) {
  report.errors.push(error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  casting = false;
  await page.send('Page.stopScreencast').catch(() => {});
  await sleep(300);
  // Video.
  const fps = castTimes.length > 1 ? Math.max(5, Math.min(30, Math.round((castTimes.length - 1) / (castTimes.at(-1) - castTimes[0])))) : 10;
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(castDir, '%05d.jpg'),
      '-vf', 'scale=960:-2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '27', join(OUT, 'opening-full.mp4')]);
    report.video = { file: 'opening-full.mp4', frames: castIndex, fps, seconds: castTimes.length > 1 ? +(castTimes.at(-1) - castTimes[0]).toFixed(1) : 0 };
  } catch (error) { report.errors.push('ffmpeg ' + error.message); }
  rmSync(castDir, { recursive: true, force: true });

  // Per-state render stats, cuts and clearance from the recorded frames.
  try {
    const frames = JSON.parse(await ev('JSON.stringify(window.__openingRec?.frames ?? [])'));
    const byState = {};
    for (const [state, , dt, calls, tris] of frames) {
      const s = byState[state] ??= { frames: 0, dt: [], calls: [], tris: [] };
      s.frames++; s.dt.push(dt); s.calls.push(calls); s.tris.push(tris);
    }
    const pct = (a, q) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
    for (const [state, s] of Object.entries(byState)) {
      report.perf[state] = { frames: s.frames, drawCallsMax: Math.max(...s.calls), drawCallsMedian: pct(s.calls, .5),
        trianglesMax: Math.max(...s.tris), trianglesMedian: pct(s.tris, .5), frameMsMedian: pct(s.dt, .5), frameMsP95: pct(s.dt, .95) };
    }
    // Cuts/pops: per-frame camera jumps inside the cinematic states (velocity spikes).
    const jumps = [];
    for (let i = 1; i < frames.length; i++) {
      const [state, clock, dt] = frames[i], prev = frames[i - 1];
      if (state !== prev[0] && !['CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING', 'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL', 'PHONE_FOCUS'].includes(state)) continue;
      if (['INITIALIZING', 'WAKE_UP', 'FIRST_PERSON_GAMEPLAY', 'done'].includes(state)) continue;
      if (state === 'CITY_ESTABLISHING' && clock < .15) continue;   // the cut from the begin gate happens under full black
      // Audio-clock sync advances the whole opening by wall time; CDP
      // screenshots/screencast pauses show up as a single large clock step.
      // Do not report those capture stalls as camera cuts.
      if (state === prev[0] && clock - prev[1] > .2) continue;
      const d = Math.hypot(frames[i][5] - prev[5], frames[i][6] - prev[6], frames[i][7] - prev[7]);
      const dtSec = state === prev[0] ? Math.max(clock - prev[1], 1e-4) : Math.max(dt, 1) / 1000;
      const speed = d / dtSec;
      if ((speed > 20 && d > .12) || (state !== prev[0] && d > .6 && speed > 20)) {
        jumps.push({ state, clock, metres: +d.toFixed(3), speed: +speed.toFixed(1) });
      }
    }
    report.checks.cameraJumps = jumps;
    const samples = frames.filter(f => !['INITIALIZING', 'done', 'FIRST_PERSON_GAMEPLAY', 'WAKE_UP', 'MAIN_MENU_IDLE', 'START_PRESSED', 'SECOND_PHONE_RING', 'FIRST_PHONE_RING'].includes(f[0]))
      .map(f => ({ state: f[0], t: f[1], position: [f[5], f[6], f[7]] }));
    const scene = JSON.parse(readFileSync(join(ROOT, 'public/assets/bedroom/scene.json'), 'utf8'));
    const cityBounds = cityBoundsToBedroom(JSON.parse(readFileSync(join(ROOT, 'public/assets/city/city-bounds.json'), 'utf8')), CITY_PLACEMENT);
    const windowInfo = cityWindowToBedroom(JSON.parse(readFileSync(join(ROOT, 'public/assets/city/bedroom-window.json'), 'utf8')), CITY_PLACEMENT);
    const clearance = checkCameraClearance(samples, { cityBounds, colliders: colliderBoxes(scene), opening: windowInfo.opening });
    report.clearance = { ok: clearance.ok, samples: clearance.samples, worst: clearance.worst, violations: clearance.violations.slice(0, 20), violationCount: clearance.violations.length };
    if (!clearance.ok) { console.error('CAMERA CLEARANCE FAILED', JSON.stringify(clearance.violations.slice(0, 5))); process.exitCode = 1; }
    writeFileSync(join(OUT, 'camera-path.json'), JSON.stringify(frames.map(f => [f[0], f[1], f[5], f[6], f[7]])));
  } catch (error) { report.errors.push('analysis ' + error.message); process.exitCode = 1; }

  if (report.checkpoints.length < 22) process.exitCode = 1;
  if (report.errors.length) process.exitCode = 1;
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ checks: report.checks, perf: report.perf, clearance: report.clearance && { ok: report.clearance.ok, worst: report.clearance.worst, n: report.clearance.violationCount }, video: report.video, errors: report.errors, console: report.console.slice(0, 10) }, null, 1));
  await page.close();
  browser.close();
}
