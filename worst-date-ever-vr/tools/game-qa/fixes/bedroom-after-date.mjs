#!/usr/bin/env node
// Regression probe: bedroom locomotion works after leaving a date.
//
//   npm run build
//   node tools/game-qa/fixes/bedroom-after-date.mjs [--dist dist]
//     [--only controller|hand] [--out file.json]
//
// Drives the real phone flow into the date (Entrar -> preference -> Curtir ->
// match -> 40 s exploration timer accelerated), enters immersive VR, leaves
// the date through the game's exit path (`date.restart()`, the same function
// the result screen and pause-menu restart call), waits for the bedroom, then
// applies locomotion:
//   controller: left thumbstick moves the rig, right thumbstick turns it;
//   hand:       right-hand pinch teleports the rig to the floor target.
// Before the fix `io.reset(false)` reset the phone story to INTRO on the
// return, so `choosingMatch()` stayed true and both thumbstick movement and
// hand teleport were disabled. Prints PASS/FAIL lines.
import { existsSync } from 'node:fs';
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
const only = option('--only');

const CHECKS = [];
let failed = false;
function check(name, condition, detail = '') {
  CHECKS.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const report = { probe: 'bedroom-after-date', modes: {} };

async function clickPhone(page, x, y) {
  await page.evaluate(`(() => {
    const p = __wde.phone;
    p.touch('qa', { x: ${x}, y: ${y}, inside: true });
    return true;
  })()`);
  await sleep(250);
}

async function state(page) {
  return JSON.parse(await page.evaluate(`JSON.stringify((() => {
    const w = __wde, T = AFRAME.THREE;
    const head = w.camera.object3D.getWorldPosition(new T.Vector3());
    return {
      phase: w.phone.getState().phase,
      active: Boolean(w.date.active()), starting: w.date.starting(),
      rig: w.rig.object3D.position.toArray(), rotY: w.rig.object3D.rotation.y,
      head: head.toArray(), menu: w.menu.visible,
      debug: w.date.debugState()
    };
  })())`));
}

async function runMode(mode) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${mode}]`, text.slice(0, 500)); }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  try {
    const input = mode === 'hand' ? '&xrinput=hand' : '';
    await page.send('Page.navigate', { url: server.url + `?xremu=1${input}&opening=off&perf` });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    await page.waitFor('document.getElementById("loading")?.hidden === true', 240000, 'bedroom loaded');
    await gesture(`document.getElementById('enter-vr')?.click(); true`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    if (mode === 'hand') {
      await page.waitFor(`(() => { const p = __wde.handPose;
        return p.getHand('left').active && p.getHand('right').active; })()`, 60000, 'tracked hands');
    }
    await sleep(1200);
    await page.evaluate('__wde.menu.close(); true');
    await sleep(400);

    // Real phone flow: Entrar, choose TODOS, like the first match, continue.
    await clickPhone(page, 210, 577); // Entrar
    await clickPhone(page, 210, 555); // TODOS
    await clickPhone(page, 290, 659); // Curtir
    await clickPhone(page, 210, 677); // match -> explore bedroom
    const prep = await state(page);
    check(`${mode}: phone flow reaches the hub before the date`, prep.phase === 'prep',
      JSON.stringify({ phase: prep.phase, active: prep.active }));

    // Accelerate the 40 s exploration timer (same tickExploration path).
    await page.evaluate(`__wde.phone.tickExploration(45); true`);
    await page.waitFor('!!window.__wde.date.active() || window.__wde.date.starting()', 30000, 'date starting');
    await page.waitFor('!!window.__wde.date.active() && !window.__wde.date.starting()', 180000, 'date active');
    await sleep(1600);
    const during = await state(page);
    check(`${mode}: the date is running before we leave it`, during.active && !during.starting,
      JSON.stringify({ active: during.active, starting: during.starting, phase: during.phase }));

    // Same exit path used by the result screen / pause-menu restart.
    await page.evaluate('__wde.date.restart(); true');
    await page.waitFor('!window.__wde.date.active() && !window.__wde.date.starting()', 60000, 'bedroom after date');
    await sleep(900);
    const after = await state(page);
    check(`${mode}: the date has left the scene`, !after.active && !after.starting,
      JSON.stringify({ active: after.active, starting: after.starting, debug: after.debug }));
    check(`${mode}: returning from the date does not reset the story to intro`,
      after.phase !== 'intro' && after.phase === 'exit',
      JSON.stringify({ before: prep.phase, during: during.phase, after: after.phase }));

    if (mode === 'controller') {
      const beforeMove = await state(page);
      await page.evaluate(`__xrDevice.controllers.left.updateAxes('thumbstick', 0, -1); true`);
      await sleep(750);
      await page.evaluate(`__xrDevice.controllers.left.updateAxes('thumbstick', 0, 0); true`);
      await sleep(150);
      const moved = await state(page);
      const delta = Math.hypot(moved.rig[0] - beforeMove.rig[0], moved.rig[2] - beforeMove.rig[2]);
      const headDelta = Math.hypot(moved.head[0] - beforeMove.head[0], moved.head[2] - beforeMove.head[2]);
      check(`${mode}: left thumbstick moves the rig after the date`, delta > .08 && headDelta > .08,
        `rig ${delta.toFixed(3)} m, head ${headDelta.toFixed(3)} m`);

      const beforeTurn = await state(page);
      await page.evaluate(`__xrDevice.controllers.right.updateAxes('thumbstick', 1, 0); true`);
      await sleep(700);
      await page.evaluate(`__xrDevice.controllers.right.updateAxes('thumbstick', 0, 0); true`);
      await sleep(200);
      const turned = await state(page);
      let dTurn = Math.abs(turned.rotY - beforeTurn.rotY);
      if (dTurn > Math.PI) dTurn = 2 * Math.PI - dTurn;
      check(`${mode}: right thumbstick turns the rig after the date`, dTurn > .2,
        `Δyaw ${dTurn.toFixed(3)} rad`);
      report.modes[mode] = { prep, during, after, move: { delta, headDelta }, turn: { dTurn } };
    } else {
      // Tracked hands have no thumbstick: their locomotion is the pinch
      // teleport. Aim the right hand at a floor spot in front and pinch/release.
      const before = await state(page);
      const targetWorld = [before.rig[0] - .28, .03, before.rig[2] - .52];
      await page.evaluate(`(() => {
        const T = AFRAME.THREE, w = __wde, device = __xrDevice.hands.right;
        device.position.set(.18, 1.28, -.08);
        return true;
      })()`);
      await sleep(300);
      const aim = async (target) => {
        for (let i = 0; i < 4; i++) {
          await page.evaluate(`(() => {
            const T = AFRAME.THREE, w = __wde, device = __xrDevice.hands.right;
            const target = new T.Vector3(${target[0]}, ${target[1]}, ${target[2]});
            const localTarget = w.rig.object3D.worldToLocal(target.clone());
            const from = new T.Vector3(device.position.x, device.position.y, device.position.z);
            const m = new T.Matrix4().lookAt(from, localTarget, new T.Vector3(0, 1, 0));
            const q = new T.Quaternion().setFromRotationMatrix(m);
            device.quaternion.set(q.x, q.y, q.z, q.w);
            return true;
          })()`);
          await sleep(280);
        }
      };
      await aim(targetWorld);
      const aimState = JSON.parse(await page.evaluate(`JSON.stringify((() => {
        const c = __wde.controls.right;
        return { marker: c.marker.visible, line: c.line.visible, aiming: c.teleport.aiming };
      })())`));
      check(`${mode}: the right-hand ray finds a valid floor target`, aimState.marker || aimState.line,
        JSON.stringify(aimState));
      await page.evaluate(`__xrDevice.hands.right.updatePinchValue(1); true`);
      await sleep(160);
      await aim(targetWorld);
      await page.evaluate(`__xrDevice.hands.right.updatePinchValue(0); true`);
      await sleep(550);
      const teleported = await state(page);
      const moved = Math.hypot(teleported.rig[0] - before.rig[0], teleported.rig[2] - before.rig[2]);
      const toTarget = Math.hypot(teleported.rig[0] - targetWorld[0], teleported.rig[2] - targetWorld[2]);
      check(`${mode}: tracked-hand pinch teleport moves the rig after the date`, moved > .12,
        `rig moved ${moved.toFixed(3)} m (${toTarget.toFixed(3)} m from target)`);
      report.modes[mode] = { prep, during, after, teleport: { moved, toTarget, aimState } };
    }
  } finally {
    await page.close().catch(() => {});
  }
}

try {
  if (only !== 'hand') await runMode('controller');
  if (only !== 'controller') await runMode('hand');
  report.checks = CHECKS;
  report.pass = !failed;
  const out = option('--out');
  if (out) await import('node:fs').then(fs => fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n'));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
