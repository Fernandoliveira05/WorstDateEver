#!/usr/bin/env node
// Regression probe for two hand-tracking bugs (IWER Quest 3, hand input mode).
//
//  1. The pointing hand follows the real hand: at two different hand
//     positions the drawn fingertip / pointer ray follow the tracked hand, the
//     ray hits a pause-menu button, and a pinch clicks it.
//  2. Hands never skip the opening: right/left/both pinches held far longer
//     than the old hold-to-skip time, and the palm-up gesture, leave the film
//     playing (not skipped, menu closed).
//
//   npm run build
//   node tools/game-qa/fixes/hand-pointer-cutscene.mjs [--dist dist]
//     [--shots docs/fixes/hand-pointer-cutscene] [--label after]
//     [--only pointer|opening]
//
// `--label before --only opening --dist <old dist>` reproduces the skip on a
// pre-fix build (the opening part only needs window.__wde.opening/__xrDevice).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dist = resolve(option('--dist') ?? 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
const shotsDir = option('--shots');
const label = option('--label') ?? 'after';
const only = option('--only');
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const PALM_QUATERNION = { x: Math.SQRT1_2, y: 0, z: 0, w: -Math.SQRT1_2 };
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
let failed = false;
const CHECKS = [];
function check(name, condition, detail = '') {
  CHECKS.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const save = async (page, name) => {
  if (!shotsDir) return;
  const file = resolve(shotsDir, `${label}-${name}.png`);
  writeFileSync(file, await page.screenshot());
  console.log(`saved ${file}`);
};

async function openGame(query) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[page]', text.slice(0, 600)); }
  });
  await page.send('Page.navigate', { url: server.url + query });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  return page;
}
const gesture = (page, expression) => page.send('Runtime.evaluate', {
  expression, userGesture: true, awaitPromise: true, returnByValue: true
});
const handsReady = page => page.waitFor(`(() => { const p = __wde.handPose;
  return p.getHand('left').active && p.getHand('right').active; })()`, 60000, 'tracked hands');

async function pointerPart() {
  const page = await openGame('?xremu=1&xrinput=hand&opening=off&perf');
  try {
    await gesture(page, `document.getElementById('enter-vr')?.click()`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    await handsReady(page);
    await sleep(1500);
    await page.evaluate('__wde.menu.close(); true');
    await sleep(600);
    await page.evaluate('__wde.menu.show(); true');
    await sleep(900);

    const measure = async () => {
      await sleep(500);
      return JSON.parse(await page.evaluate(`(() => {
        const T = AFRAME.THREE, w = __wde, c = w.controls.right, h = w.handPose.getHand('right');
        const buttons = []; w.scene.object3D.traverse(o => { if (o.userData?.menuIndex !== undefined && o.isMesh) buttons[o.userData.menuIndex] = o; });
        const origin = c.line.getWorldPosition(new T.Vector3());
        const dir = new T.Vector3(0, 0, -1).applyQuaternion(c.line.quaternion).normalize();
        const ray = new T.Raycaster(origin, dir, 0, 6);
        const hit = ray.intersectObjects(buttons.filter(Boolean), false)[0];
        return JSON.stringify({
          device: [__xrDevice.hands.right.position.x, __xrDevice.hands.right.position.y, __xrDevice.hands.right.position.z],
          tip: h.indexTipWorld.toArray(), line: origin.toArray(), lineVisible: c.line.visible,
          menuPoint: c.menuPoint ? c.menuPoint.toArray() : null,
          hitIndex: hit ? hit.object.userData.menuIndex : null, menu: w.menu.visible });
      })()`));
    };
    // Aim the emulated right hand (at a chosen position) so its pointer ray hits
    // menu button `index`; returns what the game drew/tracked.
    const aim = async (index, position) => {
      const set = `(() => {
        const T = AFRAME.THREE, w = __wde, device = __xrDevice.hands.right;
        const buttons = []; w.scene.object3D.traverse(o => { if (o.userData?.menuIndex !== undefined && o.isMesh) buttons[o.userData.menuIndex] = o; });
        const target = buttons[${index}].getWorldPosition(new T.Vector3());
        w.rig.object3D.updateWorldMatrix(true, false);
        const local = w.rig.object3D.worldToLocal(target.clone());
        const from = new T.Vector3(${position.join(',')});
        device.position.set(${position.join(',')});
        const m = new T.Matrix4().lookAt(from, local, new T.Vector3(0, 1, 0));
        const q = new T.Quaternion().setFromRotationMatrix(m); device.quaternion.set(q.x, q.y, q.z, q.w);
        return true; })()`;
      await page.evaluate(set);
      for (let i = 0; i < 4; i++) {
        await sleep(450);
        // Correct the residual between the drawn beam and the button.
        await page.evaluate(`(() => {
          const T = AFRAME.THREE, w = __wde, c = w.controls.right, device = __xrDevice.hands.right;
          const buttons = []; w.scene.object3D.traverse(o => { if (o.userData?.menuIndex !== undefined && o.isMesh) buttons[o.userData.menuIndex] = o; });
          const target = buttons[${index}].getWorldPosition(new T.Vector3());
          const origin = c.line.getWorldPosition(new T.Vector3());
          const current = new T.Vector3(0, 0, -1).applyQuaternion(c.line.quaternion).normalize();
          const want = target.clone().sub(origin).normalize();
          const fix = new T.Quaternion().setFromUnitVectors(current, want);
          const dq = device.quaternion, cur = new T.Quaternion(dq.x, dq.y, dq.z, dq.w).premultiply(fix); dq.set(cur.x, cur.y, cur.z, cur.w);
          return true; })()`);
      }
      return measure();
    };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    const one = await aim(3, [.28, 1.30, -.45]);
    check('pointer ray starts at the tracked fingertip (position 1)', one.lineVisible && dist(one.tip, one.line) < .06,
      `tip→line ${dist(one.tip, one.line).toFixed(3)} m`);
    check('ray hits menu button 3 from position 1', one.hitIndex === 3 && Boolean(one.menuPoint), JSON.stringify({ hit: one.hitIndex }));
    await save(page, 'pointer-pos1-hover');

    const two = await aim(1, [-.12, 1.12, -.40]);
    check('pointer ray starts at the tracked fingertip (position 2)', two.lineVisible && dist(two.tip, two.line) < .06,
      `tip→line ${dist(two.tip, two.line).toFixed(3)} m`);
    check('ray hits menu button 1 from position 2', two.hitIndex === 1 && Boolean(two.menuPoint), JSON.stringify({ hit: two.hitIndex }));
    check('the hand really moved between the two positions', dist(one.tip, two.tip) > .3 && dist(one.line, two.line) > .3,
      `fingertip moved ${dist(one.tip, two.tip).toFixed(3)} m, drawn ray origin ${dist(one.line, two.line).toFixed(3)} m`);
    await save(page, 'pointer-pos2-hover');

    // The emulated pinch shifts the fingertip (the thumb closes on it), which
    // moves the ray a few degrees at the instant of the click. Calibrate the
    // aim with the pinch held over empty space first, so the pinched ray and
    // the idle ray both rest on "Continuar".
    const clickPosition = [.05, 1.22, -.42];
    await page.evaluate(`(() => { const d = __xrDevice.hands.right; d.position.set(${clickPosition.join(',')});
      d.quaternion.set(${Math.SQRT1_2}, 0, 0, ${Math.SQRT1_2}); return true; })()`);
    await sleep(500);
    await page.evaluate(`__xrDevice.hands.right.updatePinchValue(1); true`);
    await sleep(600);
    const calibrated = await aim(0, clickPosition);
    check('ray hits "Continuar" while pinched (calibration, no click yet)', calibrated.hitIndex === 0 && calibrated.menu,
      JSON.stringify({ hit: calibrated.hitIndex, menu: calibrated.menu }));
    await page.evaluate(`__xrDevice.hands.right.updatePinchValue(0); true`);
    await sleep(700);
    await save(page, 'pointer-pos3-before-click');
    await page.evaluate(`__xrDevice.hands.right.updatePinchValue(1); true`);
    await page.waitFor('__wde.menu.visible === false', 8000, 'menu closed by the pinch click').catch(() => {});
    const clicked = await page.evaluate('__wde.menu.visible');
    check('a pinch on the pointed button clicks it (menu closes)', clicked === false);
    await sleep(500);
    await save(page, 'pointer-pinch-click-continue');
    await page.evaluate(`__xrDevice.hands.right.updatePinchValue(0); true`);

    // Free hand in gameplay again.
    await sleep(600);
    const before = JSON.parse(await page.evaluate(`JSON.stringify(__wde.handPose.getHand('right').indexTipWorld.toArray())`));
    await page.evaluate(`__xrDevice.hands.right.position.set(.30, 1.55, -.55); true`);
    await sleep(900);
    const gameplay = JSON.parse(await page.evaluate(`(() => { const c = __wde.controls.right, h = __wde.handPose.getHand('right');
      return JSON.stringify({ tip: h.indexTipWorld.toArray(), line: c.line.getWorldPosition(new (AFRAME.THREE.Vector3)()).toArray() }); })()`));
    check('after the menu the drawn hand/ray still follows the hand',
      dist(before, gameplay.tip) > .1 && dist(gameplay.tip, gameplay.line) < .06,
      `moved ${dist(before, gameplay.tip).toFixed(3)} m, tip→line ${dist(gameplay.tip, gameplay.line).toFixed(3)} m`);
  } finally { await page.close().catch(() => {}); }
}

async function openingPart() {
  const page = await openGame('?openingQA&xremu=1&xrinput=hand');
  const OPENING_STATES = ['INITIALIZING', 'CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT',
    'HOUSE_APPROACH', 'BRAKING', 'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL', 'PHONE_FOCUS',
    'FIRST_PHONE_RING', 'MAIN_MENU_IDLE'];
  try {
    await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.opening`, 240000, 'opening ready');
    await sleep(800);
    const gate = JSON.parse(await page.evaluate(`(() => { const r = document.getElementById('opening-begin-vr').getBoundingClientRect();
      return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
      await page.send('Input.dispatchMouseEvent', { type, ...gate, button: 'left', clickCount: 1 });
    await page.waitFor(`!!__wde.scene.xrSession && __wde.opening.xrFilm && __wde.opening.state !== 'INITIALIZING'`, 120000, 'film in the headset');
    await handsReady(page);
    await sleep(1500);
    const read = () => page.evaluate(`JSON.stringify({ state: __wde.opening.state, skipped: __wde.opening.snapshot.skipped,
      skipProgress: __wde.opening.skipProgress, menu: __wde.menu.visible,
      objectives: false, history: __wde.opening.snapshot.history })`).then(JSON.parse);
    const start = await read();
    console.log('film running at', start.state);
    await save(page, 'opening-before-pinches');

    const pinch = (side, value) => page.evaluate(`__xrDevice.hands.${side}.updatePinchValue(${value}); true`);
    // Hold each pinch several times longer than the old 1.5 s hold-to-skip.
    await pinch('right', 1); await sleep(3600); await pinch('right', 0); await sleep(400);
    await pinch('left', 1); await sleep(3600); await pinch('left', 0); await sleep(400);
    await pinch('right', 1); await pinch('left', 1); await sleep(3600); await pinch('right', 0); await pinch('left', 0);
    // Palm-up left hand + pinch: the menu/objectives gesture must be ignored.
    await page.evaluate(`__xrDevice.hands.left.quaternion.set(${PALM_QUATERNION.x}, 0, 0, ${PALM_QUATERNION.w}); true`);
    await sleep(600);
    await pinch('left', 1); await sleep(900); await pinch('left', 0); await sleep(500);
    await pinch('left', 1); await sleep(900); await pinch('left', 0);
    await sleep(800);
    const end = await read();
    console.log('after pinches/palm gesture:', end.state, JSON.stringify(end.history));
    check(`${label}: hand pinches (held 3.6 s, both hands) and palm-up gestures do not skip the opening`,
      !end.skipped && end.state !== 'MAIN_MENU_IDLE' && OPENING_STATES.indexOf(end.state) < OPENING_STATES.indexOf('MAIN_MENU_IDLE') &&
      !end.history.includes('MAIN_MENU_IDLE'), JSON.stringify({ start: start.state, end: end.state, skipped: end.skipped }));
    check(`${label}: the palm-up gesture opened no menu during the opening`, end.menu === false);
    check(`${label}: the film state advanced normally (still the timed flow)`,
      OPENING_STATES.indexOf(end.state) >= OPENING_STATES.indexOf(start.state));
    await save(page, 'opening-after-pinches');
  } finally { await page.close().catch(() => {}); }
}

try {
  if (only !== 'opening') await pointerPart();
  if (only !== 'pointer') await openingPart();
  console.log(JSON.stringify({ probe: 'hand-pointer-cutscene', dist, label, checks: CHECKS, pass: !failed }, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  browser.close();
  server.close();
  await sleep(80);
}
if (failed) process.exitCode = 1;
