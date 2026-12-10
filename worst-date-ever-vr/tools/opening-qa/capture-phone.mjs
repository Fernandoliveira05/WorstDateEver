#!/usr/bin/env node
// Opening cinematic QA — bedroom + phone half (window entry → menu → wake-up).
// Drives the real app in headless Chromium, uses the real pointer path for the
// phone menu (CDP mouse events → canvas → raycast on the phone screen) and
// saves stills + short screencasts.
//
//   npx vite --port 5183            # in another terminal
//   node tools/opening-qa/capture-phone.mjs [outDir]
//
// Env: OPENING_QA_BASE (default http://localhost:5183/), GPU=gl|swiftshader.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/opening-cinematic/evidence/phone'));
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5183/';
mkdirSync(OUT, { recursive: true });
const O = 'window.__wde.opening';
const report = { base: BASE, startedAt: new Date().toISOString(), frames: [], checks: {}, errors: [] };

const port = 9500 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const page = await openPage(port, BASE + '?opening=window', {
  onLog: text => { if (/^EXCEPTION/.test(text)) report.errors.push(text.slice(0, 400)); }
});
const ev = expression => page.evaluate(expression);
const frames = async n => { for (let i = 0; i < n; i++) await ev('new Promise(r => requestAnimationFrame(() => r(1)))'); };
async function shot(name, note = '') {
  await frames(2);
  const file = join(OUT, name + '.png');
  writeFileSync(file, await page.screenshot());
  const state = await ev(`${O}?.state ?? 'gameplay'`);
  report.frames.push({ name, state, note });
  console.log('shot', name, state);
}
async function jump(state, at = 0) { await ev(`${O}.jump('${state}', ${at})`); await frames(3); }
async function waitState(state, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await ev(`${O}?.state`) === state) return true; await sleep(50); }
  throw new Error('timeout waiting for ' + state);
}
let cast = null;
page.on(message => {
  if (message.method !== 'Page.screencastFrame') return;
  const { data, sessionId, metadata } = message.params;
  if (cast) {
    writeFileSync(join(cast.dir, String(cast.index++).padStart(5, '0') + '.jpg'), Buffer.from(data, 'base64'));
    cast.times.push(metadata.timestamp);
  }
  page.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
async function screencast(name, seconds, during) {
  const dir = join(OUT, '.cast-' + name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cast = { dir, index: 0, times: [] };
  const { times } = cast;
  await page.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 });
  const work = during?.();
  await sleep(seconds * 1000);
  await work;
  await page.send('Page.stopScreencast');
  await sleep(200);
  const index = cast.index;
  cast = null;
  const fps = times.length > 1 ? Math.max(5, Math.min(30, Math.round((times.length - 1) / (times.at(-1) - times[0])))) : 10;
  const file = join(OUT, name + '.mp4');
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, '%05d.jpg'),
      '-vf', 'scale=960:-2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '26', file]);
    report.frames.push({ name: name + '.mp4', frames: index, fps });
    console.log('video', name, index, 'frames @', fps);
  } catch (error) { report.errors.push('ffmpeg ' + error.message); }
  rmSync(dir, { recursive: true, force: true });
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

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.opening`, 240000, 'bedroom');
  await sleep(1200);
  // The settled pose of the real phone on the table, before any buzz.
  const rest = await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; return JSON.stringify({ position: [b.position.x, b.position.y, b.position.z] }); })()`);
  report.anchors = await ev(`${O}.anchors.snapshot()`);

  // 10 — through the open window.
  await jump('LOOKING_INSIDE', 3.2); await shot('10-view-through-window', 'stub exterior hold until the bird shot lands');
  // 11/12 — entering the bedroom in real time (curtain airflow needs continuous frames).
  await jump('WINDOW_ENTRY', 0);
  await screencast('11-window-entry', 7.4);
  await jump('WINDOW_ENTRY', 0); await sleep(1300); await shot('11a-entry-approach');
  await sleep(700); await shot('12-curtains-react', 'camera crossing the far pane; right curtain pushed');
  await sleep(1300); await shot('11b-entry-inside');
  // 13 — anonymous relief.
  await jump('BED_REVEAL', 4.0); await shot('13a-bed-relief');
  await jump('BED_REVEAL', 7.8); await shot('13b-bed-relief-close');
  report.checks.reliefVisible = await ev(`window.__wde.scene.object3D.getObjectByName('Abertura · relevo de alguém dormindo')?.visible === true`);
  // 14 — toward the phone.
  for (const [t, n] of [[2.5, 'a'], [7, 'b'], [12.6, 'c']]) { await jump('PHONE_FOCUS', t); await shot('14' + n + '-toward-phone'); }
  // 15/16/17 — first ring → stop → menu, real time, with a screencast.
  await jump('FIRST_PHONE_RING', 0);
  const castRing = screencast('15-first-ring-to-menu', 6.6);
  await sleep(1600); await shot('15-first-ring-lit');
  const moved = await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; const p = ${rest}.position; return Math.hypot(b.position.x - p[0], b.position.z - p[2]); })()`);
  report.checks.firstRingDisplacementMm = +(moved * 1000).toFixed(2);
  await sleep(2000); await shot('16-ring-stopped');
  await castRing;
  await waitState('MAIN_MENU_IDLE');
  await sleep(900); await shot('17-main-menu');
  const restored = await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; const p = ${rest}.position; return Math.hypot(b.position.x - p[0], b.position.y - p[1], b.position.z - p[2]); })()`);
  report.checks.restAfterFirstRingMm = +(restored * 1000).toFixed(3);
  report.checks.waitsWithoutTimeout = await (async () => { await sleep(4000); return (await ev(`${O}.state`)) === 'MAIN_MENU_IDLE'; })();
  // Settings round trip.
  const settings = await buttonPoint('settings');
  await mouse('mouseMoved', settings); await mouse('mousePressed', settings); await mouse('mouseReleased', settings);
  await sleep(400); await shot('17b-settings');
  const back = await buttonPoint('back');
  await mouse('mouseMoved', back); await mouse('mousePressed', back); await mouse('mouseReleased', back);
  await sleep(500);
  // 18 — hover + press COMEÇAR through the real pointer path.
  const start = await buttonPoint('start');
  await mouse('mouseMoved', { x: start.x - 260, y: start.y }); await sleep(250);
  await mouse('mouseMoved', start); await sleep(350); await shot('18a-start-hover');
  report.checks.hoverId = await ev(`${O}.screen.hovered`);
  await mouse('mousePressed', start); await sleep(120); await shot('18b-start-pressed-down');
  const castWake = screencast('19-second-ring-wake-gameplay', 10.5);
  await mouse('mouseReleased', start, { buttons: 0 });
  await sleep(300); await shot('18c-start-released');
  await waitState('SECOND_PHONE_RING');
  await sleep(1200); await shot('19-second-ring');
  await waitState('WAKE_UP');
  await sleep(500); await shot('20a-wake-eyes-closing');
  await sleep(1300); await shot('20b-wake-eyelids');
  await sleep(1100); await shot('20c-wake-opening');
  await waitState('FIRST_PERSON_GAMEPLAY', 15000);
  await castWake;
  await sleep(600); await shot('21a-first-person-phone-ringing');
  report.checks.stillRinging = await ev(`${O}.active && ${O}.screen.mode === 'incoming'`);
  report.checks.samePhoneObject = await ev(`(() => { let n = 0; window.__wde.scene.object3D.traverse(o => { if (o.userData?.screen) n++; }); return n; })()`);
  report.checks.lookEnabled = await ev(`window.__wde.camera.getAttribute('look-controls').enabled`);
  // Pick it up (desktop: Q reads the phone).
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyQ', key: 'q' });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyQ', key: 'q' });
  await sleep(1200); await shot('21b-phone-picked-up');
  report.checks.openingFinished = await ev(`${O}.active === false`);
  report.checks.storyPhase = await ev(`window.__wde.phone.getState().phase`);
} catch (error) {
  report.errors.push(error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.checks, null, 2));
  if (report.errors.length) console.log('errors:', report.errors);
  await page.close();
  browser.close();
}
