#!/usr/bin/env node
// Opening-title camera QA: renders the whole opening cutscene at fixed
// 0.25 s steps in headless Chromium (paused clock), measures the world-space
// "Worst Date Ever" title in every frame, asserts the hold/dolly framing and
// builds the before/after contact sheets.
//
//   npm run build
//   node tools/game-qa/fixes/opening-title.mjs               # after fix (asserts)
//   node tools/game-qa/fixes/opening-title.mjs --phase before # pre-fix sheet only
//   node tools/game-qa/fixes/opening-title.mjs --vr            # IWER Quest 3 VR sequence
//
// Outputs in docs/fixes/opening-title:
//   <phase>-sheet.png           every 0.25 s frame as a contact sheet
//   <phase>-report.json         projection/timing measurements for every frame
//   <phase>-title-far.png ...   matching key stills from the player's eye
//   after-vr-sequence.png       emulated-VR hold/dolly contact sheet (timestamps)
//   after-vr-report.json        VR per-frame measurements + checks
//
// Env: GPU=gl|swiftshader (default gl), OPENING_TITLE_STEP (default .25).
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { serveDist, launchChromium, openPage, sleep } from '../../perf/cdp-session.mjs';

const ROOT = resolve(new URL('../../../', import.meta.url).pathname);
const OUT = join(ROOT, 'docs/fixes/opening-title');
const args = process.argv.slice(2);
const phaseArg = args.find(a => a.startsWith('--phase='))?.split('=')[1] ?? (args.includes('--phase') ? args[args.indexOf('--phase') + 1] : null);
const PHASE = phaseArg ?? 'after';
const STEP = Number(process.env.OPENING_TITLE_STEP ?? .25);
const WIDTH = 1280, HEIGHT = 720;
const TIMED_ORDER = [
  'CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING',
  'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL', 'PHONE_FOCUS', 'FIRST_PHONE_RING'
];
// The begin state fades from black over 1.8 s; the controller draws it on
// #opening-black, which we read live in the page.
const KEY_STILLS = [
  { name: 'title-far', at: 1.0, caption: 'opening title: start of the cutscene' },
  { name: 'title-pass', at: 2.25, caption: 'as the old race camera reaches the title' },
  { name: 'title-lost', at: 3.0, caption: 'three seconds in: title must still be held' },
  { name: 'dolly', at: 6.5, caption: 'dolly-in toward the centred title' },
  { name: 'dolly-end', at: 9.0, caption: 'hand-off back into the bird flight' }
];
const STILL_FILE = {
  'title-far': 'title-far.png',
  'title-pass': 'title-pass.png',
  'title-lost': 'title-lost.png',
  'dolly': 'dolly.png',
  'dolly-end': 'dolly-end.png'
};

if (!['before', 'after'].includes(PHASE)) {
  console.error('--phase must be before or after');
  process.exit(2);
}
if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.log('dist/index.html missing; building…');
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
}
mkdirSync(OUT, { recursive: true });
// Frame scratch lives on the project disk, not the RAM-backed /tmp tmpfs.
const framesDir = join(ROOT, `.opening-title-frames-${PHASE}-${process.pid}`);
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

const VR_ONLY = args.includes('--vr') || args.includes('--vr-only');

// --- VR sequence (emulated Quest 3 via IWER): confirms the hold/dolly works
// when the headset owns rotation and the rig moves, not the head pose.
async function runVrProbe() {
  const vrReport = { phase: 'vr', startedAt: new Date().toISOString(), frames: [], checks: {}, errors: [], warnings: [] };
  const vrFrames = join(ROOT, `.opening-title-vr-${process.pid}`);
  rmSync(vrFrames, { recursive: true, force: true });
  mkdirSync(vrFrames, { recursive: true });
  let server = null, browser = null, page = null;
  const vrPort = 9500 + Math.floor(Math.random() * 300);
  try {
    server = await serveDist(join(ROOT, 'dist'), 0);
    browser = await launchChromium(vrPort, { gpu: process.env.GPU ?? 'gl', width: 1600, height: 800 });
    page = await openPage(vrPort, server.url + '?openingQA&xremu=1', {
      onLog: text => {
        if (/^EXCEPTION/.test(text)) vrReport.errors.push(text.slice(0, 400));
        if (/\[credits\]/.test(text)) vrReport.warnings.push(text.slice(0, 400));
      }
    });
    const ev = expression => page.evaluate(expression);
    await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots?.credits && !!window.__xrDevice`, 240000, 'vr ready');
    await page.waitFor(`window.__wde.openingShots.credits.ready === true`, 30000, 'vr credits');
    await sleep(800);
    const meta = JSON.parse(await ev(`JSON.stringify({
      durations: window.__wde.opening.timeline.durations,
      titleIntro: window.__wde.openingShots.plan.title ?? null
    })`));

    // Enter VR through the gate button (real user gesture), which starts the
    // film in the headset through the XR rig.
    const gate = JSON.parse(await ev(`(() => { const r = document.getElementById('opening-begin-vr').getBoundingClientRect();
      return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await page.send('Input.dispatchMouseEvent', { type, ...gate, button: 'left', clickCount: 1 });
    }
    await page.waitFor(`!!window.__wde.scene.xrSession && window.__wde.opening.xrFilm && window.__wde.opening.state === 'CITY_ESTABLISHING'`, 120000, 'vr film starting');
    await sleep(200);

    // Freeze the film at an exact sample time while still letting the XR rig
    // run with the tracked head pose (the head itself is never touched).
    await ev(`(() => {
      const o = window.__wde.opening;
      if (!window.__vrOrigTick) window.__vrOrigTick = o.tick.bind(o);
      window.__vrTarget = { state: 'CITY_ESTABLISHING', clock: 0 };
      o.tick = () => {
        const target = window.__vrTarget;
        if (!target) { window.__vrOrigTick(0); return; }
        if (o.state !== target.state) { o.jump(target.state, target.clock); return; }
        o.seek(target.clock);
        window.__vrOrigTick(1 / 60);
      };
      o.jump('CITY_ESTABLISHING', 0);
      return true;
    })()`);
    // Let the rig engage under the black fade and capture the head's forward.
    await sleep(1200);

    const times = [];
    for (let t = 2.0; t <= 9.01; t += .5) times.push(+t.toFixed(2));
    for (const t of times) {
      const { state, clock } = stateAt(meta.durations, t, TIMED_ORDER);
      await ev(`(() => { const o = window.__wde.opening;
        const target = window.__vrTarget = { state: ${JSON.stringify(state)}, clock: ${clock} };
        if (o.state !== target.state) o.jump(target.state, target.clock);
        return true; })()`);
      await sleep(750);
      const measured = JSON.parse(await ev(`(async () => {
        const w = window.__wde, s = w.openingShots, o = w.opening, T = AFRAME.THREE;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const xrCam = w.scene.renderer.xr.getCamera();
        const view = xrCam.cameras?.[0] ?? xrCam;
        // The renderer has just updated the XR camera for this frame; do not
        // call updateMatrixWorld() here (it resets the off-scene ArrayCamera
        // transform). Prefer the ArrayCamera world pose, fall back to the eye.
        const camPosXR = new T.Vector3().setFromMatrixPosition(xrCam.matrixWorld);
        const camPosEye = new T.Vector3().setFromMatrixPosition(view.matrixWorld);
        const world = camPosXR.lengthSq() > 1 ? xrCam.matrixWorld.clone() : view.matrixWorld.clone();
        const vp = new T.Matrix4().multiplyMatrices(view.projectionMatrix, new T.Matrix4().copy(world).invert());
        const projectPoint = p => p.clone().applyMatrix4(vp);
        const g = s.credits.group;
        const title = g.children.find(m => m.isMesh && m.renderOrder === 200) ?? null;
        let proj = null;
        if (title) {
          title.updateWorldMatrix(true, false);
          const wd = title.geometry.parameters.width, ht = title.geometry.parameters.height;
          const corners = [[-wd / 2, -ht / 2], [wd / 2, -ht / 2], [wd / 2, ht / 2], [-wd / 2, ht / 2]]
            .map(([x, y]) => projectPoint(title.localToWorld(new T.Vector3(x, y, 0))));
          const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
          const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
          const centre = title.localToWorld(new T.Vector3(0, 0, 0));
          const eye = new T.Vector3().setFromMatrixPosition(world);
          const toTitle = centre.clone().sub(eye);
          const dist = toTitle.length();
          const forward = new T.Vector3(0, 0, -1).transformDirection(world);
          const headYaw = Math.atan2(forward.x, forward.z);
          const titleYaw = Math.atan2(toTitle.x, toTitle.z);
          const yawError = Math.atan2(Math.sin(titleYaw - headYaw), Math.cos(titleYaw - headYaw));
          const rig = w.rig.object3D;
          const euler = new T.Euler().setFromQuaternion(rig.quaternion, 'YXZ');
          proj = {
            minX: +minX.toFixed(4), maxX: +maxX.toFixed(4), minY: +minY.toFixed(4), maxY: +maxY.toFixed(4),
            widthFrac: +((maxX - minX) / 2).toFixed(4), heightFrac: +((maxY - minY) / 2).toFixed(4),
            cx: +((minX + maxX) / 4).toFixed(4), cy: +((minY + maxY) / 4).toFixed(4),
            inFrame: minX >= -1 && maxX <= 1 && minY >= -1 && maxY <= 1,
            aheadDot: +(toTitle.clone().normalize().dot(forward)).toFixed(4),
            yawErrorRad: +yawError.toFixed(4), distance: +dist.toFixed(3),
            visible: title.visible, opacity: +title.material.opacity.toFixed(3),
            rigPitch: +euler.x.toFixed(5), rigRoll: +euler.z.toFixed(5), rigYaw: +euler.y.toFixed(4),
            eye: eye.toArray().map(v => +v.toFixed(3)),
            xrCamPos: camPosXR.toArray().map(v => +v.toFixed(3)),
            eyeCamPos: camPosEye.toArray().map(v => +v.toFixed(3))
          };
        }
        return JSON.stringify({
          t: ${t}, state: o.state, clock: +o.clock.toFixed(3), immersive: !!w.scene.xrSession,
          xrFade: +(o.xrFade ?? 0).toFixed(3), title: proj
        });
      })()`));
      const file = `vr-t${t.toFixed(2).padStart(5, '0')}s.png`;
      const shot = await page.screenshot();
      writeFileSync(join(vrFrames, file), shot);
      vrReport.frames.push({ ...measured, file });
      if (Math.abs(t - 3.0) < 1e-4) writeFileSync(join(OUT, 'after-vr-hold.png'), shot);
      if (Math.abs(t - 6.5) < 1e-4) writeFileSync(join(OUT, 'after-vr-dolly.png'), shot);
      console.log(`vr t=${t.toFixed(2)}s ${measured.state} op=${measured.title?.opacity} wf=${measured.title?.widthFrac} cx=${measured.title?.cx} cy=${measured.title?.cy} yawErr=${measured.title?.yawErrorRad} in=${measured.title?.inFrame}`);
    }
    const files = vrReport.frames.map(frame => join(vrFrames, frame.file));
    execFileSync('montage', [
      '-background', '#111418', '-fill', '#f7efdf', '-pointsize', '16',
      '-label', '%t', ...files,
      '-tile', '4x', '-geometry', '480x240+3+24', '-depth', '8', '-colors', '128',
      join(OUT, 'after-vr-sequence.png')
    ], { stdio: 'pipe' });

    const holdStart = Number(meta.durations.CITY_ESTABLISHING ?? 0);
    const dollyDuration = meta.titleIntro?.dolly ?? 0;
    const visibleFrames = vrReport.frames.filter(f => f.title && f.title.visible && f.title.opacity >= .15 && f.xrFade <= .05);
    const holdVisible = visibleFrames.filter(f => f.state === 'CITY_ESTABLISHING');
    const dollyVisible = visibleFrames.filter(f => f.state === 'BIRD_FOLLOW' && f.clock <= dollyDuration + 1e-4);
    const readable = f => f.title.inFrame && f.title.widthFrac >= .2 && Math.abs(f.title.cx) <= .1 &&
      Math.abs(f.title.cy) <= .1 && Math.abs(f.title.yawErrorRad) <= .08 && f.title.aheadDot > .85;
    const holdFrames = vrReport.frames.filter(f => f.state === 'CITY_ESTABLISHING' && f.clock >= 1.8 && f.clock <= holdStart);
    const holdOk = holdFrames.length > 0 && holdFrames.every(f => f.title && f.title.visible && f.title.opacity >= .9 && readable(f));
    const dollyOk = dollyVisible.length > 0 && dollyVisible.every(readable);
    const rigLevel = vrReport.frames.every(f => !f.title || (Math.abs(f.title.rigPitch) < 1e-4 && Math.abs(f.title.rigRoll) < 1e-4));
    vrReport.checks = {
      holdStart, dollyDuration,
      holdFrames: holdFrames.length,
      holdReadable: holdOk,
      dollyVisibleFrames: dollyVisible.length,
      dollyReadable: dollyOk,
      rigLevel,
      minHoldWidthFrac: holdFrames.length ? Math.min(...holdFrames.map(f => f.title.widthFrac)) : null,
      maxHoldYawErrorRad: holdFrames.length ? Math.max(...holdFrames.map(f => Math.abs(f.title.yawErrorRad))) : null,
      maxHoldCentreError: holdFrames.length ? Math.max(...holdFrames.map(f => Math.max(Math.abs(f.title.cx), Math.abs(f.title.cy)))) : null
    };
    if (!holdOk) vrReport.errors.push('VR title hold not readable/centred/straight ahead');
    if (!dollyOk) vrReport.errors.push('VR title dolly not readable/centred/straight ahead');
    if (!rigLevel) vrReport.errors.push('VR rig is not level');
    console.log('vr checks', JSON.stringify(vrReport.checks, null, 1));
  } catch (error) {
    vrReport.errors.push(error.stack ?? error.message);
    console.error(error);
  } finally {
    rmSync(vrFrames, { recursive: true, force: true });
    writeFileSync(join(OUT, 'after-vr-report.json'), JSON.stringify(vrReport, null, 2));
    if (page) await page.close().catch(() => {});
    if (browser) browser.close();
    if (server) server.close();
  }
  return vrReport.errors.length === 0;
}

if (VR_ONLY) {
  const ok = await runVrProbe();
  process.exit(ok ? 0 : 1);
}

const report = {
  phase: PHASE, step: STEP, startedAt: new Date().toISOString(),
  frames: [], checks: {}, errors: [], warnings: []
};
const server = await serveDist(join(ROOT, 'dist'), 0);
const port = 9500 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: WIDTH, height: HEIGHT });
const page = await openPage(port, server.url + '?openingQA', {
  onLog: text => {
    if (/^EXCEPTION/.test(text)) report.errors.push(text.slice(0, 400));
    if (/\[credits\]/.test(text)) report.warnings.push(text.slice(0, 400));
  }
});
const ev = expression => page.evaluate(expression);

function stateAt(durations, t, order) {
  let rem = t;
  for (const state of order) {
    const duration = durations[state] ?? 0;
    if (rem < duration - 1e-9) return { state, clock: Math.max(0, rem) };
    rem -= duration;
  }
  return { state: 'MAIN_MENU_IDLE', clock: 0 };
}

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots?.credits`, 240000, 'bedroom + opening');
  await page.waitFor(`window.__wde.openingShots.credits.ready === true`, 30000, 'credit planes');
  await sleep(800);

  const meta = JSON.parse(await ev(`JSON.stringify({
    durations: window.__wde.opening.timeline.durations,
    titleIntro: window.__wde.openingShots.plan.title ?? null,
    placements: window.__wde.openingShots.credits.placements
  })`));
  report.timeline = meta.durations;
  report.titleIntro = meta.titleIntro;
  report.titlePlacement = meta.placements.find(item => item.kind === 'title') ?? null;

  // Pause the opening clock, enter CITY_ESTABLISHING, then pose each sample
  // deterministically by jumping the state + local clock and ticking once.
  await ev(`(() => {
    const o = window.__wde.opening;
    window.__origTick = o.tick.bind(o);
    o.tick = () => {};
    if (o.state === 'INITIALIZING') o.begin();
    return o.state;
  })()`);
  await sleep(150);

  const cutsceneEnd = TIMED_ORDER.reduce((sum, state) => sum + (Number(meta.durations[state]) || 0), 0);
  const times = [];
  for (let t = 0; t < cutsceneEnd - 1e-6; t += STEP) times.push(+Math.min(cutsceneEnd, t).toFixed(4));
  if (!times.length || Math.abs(times.at(-1) - cutsceneEnd) > 1e-4) times.push(+cutsceneEnd.toFixed(4));

  const stillTimes = KEY_STILLS.map(still => still.at);
  for (const t of times) {
    const { state, clock } = stateAt(meta.durations, t, TIMED_ORDER);
    const measured = JSON.parse(await ev(`(async () => {
      const o = window.__wde.opening, s = window.__wde.openingShots, T = AFRAME.THREE;
      o.jump(${JSON.stringify(state)}, ${clock});
      window.__origTick(0);
      s.tick(0);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const cam = window.__wde.scene.camera;
      cam.updateMatrixWorld(true);
      const g = s.credits.group;
      const title = g.children.find(m => m.isMesh && m.renderOrder === 200) ?? g.children.find(m => m.isMesh && Math.abs(m.geometry.parameters.width - 5) < .2) ?? null;
      let proj = null;
      if (title) {
        title.updateWorldMatrix(true, false);
        const w = title.geometry.parameters.width, h = title.geometry.parameters.height;
        const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
          .map(([x, y]) => title.localToWorld(new T.Vector3(x, y, 0)).project(cam));
        const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const centre = title.localToWorld(new T.Vector3(0, 0, 0));
        const camPos = cam.getWorldPosition(new T.Vector3());
        const toTitle = centre.clone().sub(camPos);
        const dist = toTitle.length();
        const forward = cam.getWorldDirection(new T.Vector3());
        proj = {
          minX: +minX.toFixed(4), maxX: +maxX.toFixed(4), minY: +minY.toFixed(4), maxY: +maxY.toFixed(4),
          widthFrac: +((maxX - minX) / 2).toFixed(4), heightFrac: +((maxY - minY) / 2).toFixed(4),
          cx: +((minX + maxX) / 4).toFixed(4), cy: +((minY + maxY) / 4).toFixed(4),
          inFrame: minX >= -1 && maxX <= 1 && minY >= -1 && maxY <= 1,
          aheadDot: +(toTitle.normalize().dot(forward)).toFixed(4),
          distance: +dist.toFixed(3),
          visible: title.visible,
          opacity: +title.material.opacity.toFixed(3)
        };
      }
      const black = document.getElementById('opening-black');
      const blackOpacity = black ? +(Number(black.style.opacity || 0)).toFixed(3) : 0;
      const camPos = cam.getWorldPosition(new T.Vector3());
      return JSON.stringify({
        t: ${t}, state: o.state, clock: +o.clock.toFixed(3), blackOpacity,
        camera: camPos.toArray().map(v => +v.toFixed(3)),
        fov: +cam.fov.toFixed(2), title: proj,
        credits: s.credits.visibility
      });
    })()`));
    const still = stillTimes.some(at => Math.abs(at - t) < 1e-4)
      ? KEY_STILLS.find(item => Math.abs(item.at - t) < 1e-4) : null;
    const format = still ? 'png' : 'jpeg';
    const shot = Buffer.from((await page.send('Page.captureScreenshot', {
      format, ...(format === 'jpeg' ? { quality: 88 } : {})
    })).data, 'base64');
    const frameFile = `t${t.toFixed(2).padStart(6, '0')}s.${still ? 'png' : 'jpg'}`;
    writeFileSync(join(framesDir, frameFile), shot);
    const entry = { ...measured, file: frameFile };
    report.frames.push(entry);
    if (still) {
      const stillPath = join(OUT, `${PHASE}-${STILL_FILE[still.name]}`);
      writeFileSync(stillPath, shot);
      report.frames.at(-1).still = stillPath;
    }
    if (report.frames.length % 20 === 0 || t < 10) {
      const p = measured.title;
      console.log(`${PHASE} t=${t.toFixed(2)}s ${measured.state} title=${p ? `${p.widthFrac} cx=${p.cx} cy=${p.cy} op=${p.opacity} in=${p.inFrame}` : 'none'}`);
    }
  }

  // --- contact sheet (ImageMagick montage): every 0.25 s frame ---------------
  const files = report.frames.map(frame => join(framesDir, frame.file));
  const sheet = join(OUT, `${PHASE}-sheet.png`);
  execFileSync('montage', [
    '-background', '#111418', '-fill', '#f7efdf', '-pointsize', '11',
    '-label', '%t', ...files,
    '-tile', '12x', '-geometry', '216x122+2+18', '-depth', '8', '-colors', '128',
    sheet
  ], { stdio: 'pipe' });

  // --- assertions (after fix only; before records the problem) ---------------
  const frames = report.frames;
  const titleVisible = frame => Boolean(frame.title && frame.title.visible && frame.title.opacity >= .9 && frame.blackOpacity <= .05);
  const titleFramed = frame => Boolean(frame.title && frame.title.inFrame && frame.title.widthFrac >= .25 &&
    Math.abs(frame.title.cx) <= .05 && Math.abs(frame.title.cy) <= .05 && frame.title.aheadDot > .8);
  const holdStart = Number(meta.durations.CITY_ESTABLISHING ?? 0);
  const dollyDuration = meta.titleIntro?.dolly ?? 0;
  const dollyEnd = holdStart + dollyDuration;

  const holdFrames = frames.filter(frame => frame.state === 'CITY_ESTABLISHING');
  const firstHold = holdFrames.find(titleVisible);
  const holdQual = holdFrames.filter(frame => titleVisible(frame) && titleFramed(frame));
  const firstQual = holdQual[0];
  const preDollyDuration = firstQual ? Math.max(0, holdStart - firstQual.t) : 0;
  const preDollyAllQualified = firstQual
    ? holdFrames.filter(frame => frame.t >= firstQual.t).every(frame => titleVisible(frame) && titleFramed(frame))
    : false;
  const dollyFrames = frames.filter(frame => frame.state === 'BIRD_FOLLOW' && frame.clock <= dollyDuration + 1e-4);
  const dollyVisible = dollyFrames.filter(frame => frame.title && frame.title.visible && frame.title.opacity >= .12);
  const dollyCentred = dollyVisible.every(frame => frame.title.inFrame && Math.abs(frame.title.cx) <= .08 &&
    Math.abs(frame.title.cy) <= .08 && frame.title.aheadDot > .5);
  const dollyTitleFrames = dollyFrames.filter(frame => frame.title && frame.title.visible && frame.title.opacity >= .5);
  const dollyWidths = dollyTitleFrames.map(frame => frame.title.widthFrac);

  // Smooth dolly + hand-off: camera deltas over the title intro and the first
  // BIRD_POV_TRANSITION samples, plus monotonic dolly progress toward the title.
  const introFrames = frames.filter(frame => frame.state === 'CITY_ESTABLISHING' || frame.state === 'BIRD_FOLLOW' ||
    (frame.state === 'BIRD_POV_TRANSITION' && frame.clock <= STEP + 1e-6));
  let maxStep = 0, maxSpeed = 0, dollyBacktracks = 0;
  let prevTitleDist = null;
  for (let i = 1; i < introFrames.length; i++) {
    const a = introFrames[i - 1], b = introFrames[i];
    const d = Math.hypot(b.camera[0] - a.camera[0], b.camera[1] - a.camera[1], b.camera[2] - a.camera[2]);
    maxStep = Math.max(maxStep, d);
    maxSpeed = Math.max(maxSpeed, d / Math.max(1e-3, b.t - a.t));
  }
  for (let i = 1; i < dollyFrames.length; i++) {
    const a = dollyFrames[i - 1], b = dollyFrames[i];
    if (!a.title || !b.title) continue;
    // Only while the title is still on screen; after it fades out the camera
    // passes through its plane and the distance naturally grows again.
    if (Math.min(a.title.opacity, b.title.opacity) < .05) continue;
    if (b.title.distance > a.title.distance + .02) dollyBacktracks++;
  }
  const titleLostDuringDolly = dollyVisible.length === 0;
  const preDollyPass = Boolean(firstQual) && preDollyDuration >= 3 - 1e-6 && preDollyAllQualified;
  const dollyPass = dollyCentred && !titleLostDuringDolly && dollyTitleFrames.length >= 4 &&
    Math.max(...dollyWidths) > Math.min(...dollyWidths) + .05;
  const smoothPass = maxSpeed <= 8 && maxStep <= 2.2 && dollyBacktracks === 0;

  report.checks = {
    holdDurationTarget: 3,
    firstVisibleFrame: firstHold?.t ?? null,
    firstQualifiedHoldFrame: firstQual?.t ?? null,
    preDollyQualifiedDuration: +preDollyDuration.toFixed(3),
    preDollyAllFramesQualified: preDollyAllQualified,
    preDollyHoldWidthFrac: firstQual?.title?.widthFrac ?? null,
    preDollyMaxCentreError: firstQual ? Math.max(...holdQual.map(f => Math.max(Math.abs(f.title.cx), Math.abs(f.title.cy)))) : null,
    dollyStart: holdStart,
    dollyDuration,
    dollyEnd,
    dollyVisibleFrames: dollyVisible.length,
    dollyCentred,
    dollyBacktracks,
    dollyWidthRange: dollyWidths.length ? [+Math.min(...dollyWidths).toFixed(3), +Math.max(...dollyWidths).toFixed(3)] : null,
    maxIntroSpeed: +maxSpeed.toFixed(2),
    maxIntroStepMetres: +maxStep.toFixed(3),
    preDollyPass,
    dollyPass,
    smoothPass
  };

  if (PHASE === 'after') {
    if (!preDollyPass) report.errors.push(`title hold failed: qualified ${preDollyDuration.toFixed(2)} s (need >= 3 s, all framed/centred)`);
    if (report.checks.preDollyHoldWidthFrac != null && report.checks.preDollyHoldWidthFrac < .25)
      report.errors.push(`title width ${report.checks.preDollyHoldWidthFrac} < .25`);
    if (!dollyPass) report.errors.push('title dolly failed: title not kept framed/centred/ahead while visible');
    if (!smoothPass) report.errors.push(`dolly/camera smoothness failed (max speed ${maxSpeed.toFixed(2)} m/s, max step ${maxStep.toFixed(3)} m, backtracks ${dollyBacktracks})`);
  }
  console.log(`${PHASE} checks`, JSON.stringify(report.checks, null, 1));
} catch (error) {
  report.errors.push(error.stack ?? error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  rmSync(framesDir, { recursive: true, force: true });
  writeFileSync(join(OUT, `${PHASE}-report.json`), JSON.stringify(report, null, 2));
  await page.close();
  browser.close();
  server.close();
  if (report.errors.length) {
    console.error(`${PHASE} FAILED:`, report.errors.slice(0, 5).join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`${PHASE} OK → ${join(OUT, `${PHASE}-sheet.png`)}`);
  }
}
