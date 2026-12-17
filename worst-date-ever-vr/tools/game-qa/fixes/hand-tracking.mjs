#!/usr/bin/env node
// Regression probe for Quest hand tracking (IWER Quest 3, ?xremu=1&xrinput=hand).
//
// Asserts:
//  1. the avatar hand meshes are visible when hands are tracked at session
//     start, while the pause menu is open and after switching controller <->
//     hand mid-session;
//  2. the left palm-up pinch gesture shows the wrist affordance and toggles the
//     pause menu in the bedroom and the objectives panel in the venue.
//
//   npm run build
//   node tools/game-qa/fixes/hand-tracking.mjs [dist]
//     [--shots docs/fixes/hand-tracking] [--label after]
//
// With --shots the player's-eye stereo mirror is captured as
// `<label>-hands-visible.png` and `<label>-objectives-open.png`.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const positional = args.filter((arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--'));
const dist = resolve(option('--dist') ?? positional[0] ?? 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
const shotsDir = option('--shots');
const label = option('--label') ?? 'after';
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const PALM_QUATERNION = { x: Math.SQRT1_2, y: 0, z: 0, w: -Math.SQRT1_2 };
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const results = {};
let failed = false;

const CHECKS = [];
function check(name, condition, detail = '') {
  CHECKS.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function withGame(query, beforeVr, run) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => {
      if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[page]', text.slice(0, 700));
    }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  try {
    await page.send('Page.navigate', { url: server.url + query });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    if (beforeVr) await beforeVr({ page, gesture });
    await gesture(`document.getElementById('enter-vr')?.click()`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    await page.waitFor(`(() => {
      const pose = __wde.handPose;
      return pose.getHand('left').active && pose.getHand('right').active &&
        pose.getHand('left').jointCount === 25 && pose.getHand('right').jointCount === 25;
    })()`, 60000, 'tracked hands');
    await run({ page, gesture });
  } finally {
    await page.close().catch(() => {});
  }
}

const snapshot = page => page.evaluate(`(() => {
  const w = __wde;
  const left = w.handPose.getHand('left'), right = w.handPose.getHand('right');
  const hands = [];
  w.scene.object3D.traverse(object => {
    if (object.isMesh && object.name === 'First-person hand L') hands.left = object.visible;
    if (object.isMesh && object.name === 'First-person hand R') hands.right = object.visible;
  });
  let objectiveHud = false;
  w.scene.object3D.traverse(object => { if (object.name === 'Objectives HUD') objectiveHud = object.visible; });
  return JSON.stringify({
    left: { active: left.active, joined: left.jointCount, pinched: left.pinched },
    right: { active: right.active, joined: right.jointCount },
    hands: { left: Boolean(hands.left), right: Boolean(hands.right) },
    menu: w.menu.visible,
    objectiveHud,
    affordance: Boolean(w.scene.object3D.getObjectByName('Palm menu gesture affordance')?.visible)
  });
})()`).then(JSON.parse);

const setPalmFacing = page => page.evaluate(`(() => {
  const q = ${JSON.stringify(PALM_QUATERNION)};
  __xrDevice.hands.left.quaternion.set(q.x, q.y, q.z, q.w);
  return true;
})()`);

const OBJECTIVE_HUD_VISIBLE = `(() => {
  let visible = false;
  __wde.scene.object3D.traverse(object => { if (object.name === 'Objectives HUD') visible = object.visible; });
  return visible;
})()`;

const pinch = async (page, value) => {
  await page.evaluate(`__xrDevice.hands.left.updatePinchValue(${value}); true`);
  await page.waitFor(`__wde.handPose.getHand('left').pinched === ${value === 1}`, 15000,
    `left pinch ${value}`);
  await sleep(120);
};

try {
  results.bedroom = await withGame('?xremu=1&xrinput=hand&opening=off&perf', null, async ({ page, gesture }) => {
    await sleep(1200);
    let state = await snapshot(page);
    check('hands visible immediately in VR with the pause menu open',
      state.hands.left && state.hands.right, JSON.stringify(state.hands));
    await page.evaluate('__wde.menu.close(); true');
    await sleep(900);
    state = await snapshot(page);
    check('hand meshes visible at gameplay start', state.hands.left && state.hands.right &&
      state.left.active && state.right.active, JSON.stringify(state));
    if (shotsDir) {
      const file = resolve(shotsDir, `${label}-hands-visible.png`);
      writeFileSync(file, await page.screenshot());
      console.log(`saved ${file}`);
    }

    // Switch controllers -> hands mid-session and back, checking the drawn
    // avatar hands stay visible in every mode.
    await page.evaluate(`__xrDevice.primaryInputMode = 'controller'; true`);
    await page.waitFor(`!__wde.handPose.getHand('left').active && !__wde.handPose.getHand('right').active`,
      10000, 'controller input mode');
    await sleep(500);
    state = await snapshot(page);
    check('controller hand meshes drawn after switching to controllers',
      state.hands.left && state.hands.right, JSON.stringify(state.hands));
    await page.evaluate(`__xrDevice.primaryInputMode = 'hand'; true`);
    await page.waitFor(`__wde.handPose.getHand('left').active && __wde.handPose.getHand('right').active`,
      10000, 'hand input mode');
    await sleep(500);
    state = await snapshot(page);
    check('hand meshes return after switching back to hands',
      state.hands.left && state.hands.right && state.left.joined === 25, JSON.stringify(state));

    // Palm-up pinch toggles the pause menu.
    await setPalmFacing(page);
    await sleep(600);
    state = await snapshot(page);
    check('wrist affordance visible while the left palm faces the viewer',
      state.affordance, JSON.stringify({ affordance: state.affordance }));
    await pinch(page, 1);
    await page.waitFor('__wde.menu.visible === true', 10000, 'menu opened by palm gesture');
    state = await snapshot(page);
    check('palm-up pinch opens the pause menu', state.menu === true, JSON.stringify({ menu: state.menu }));
    await pinch(page, 0);
    await pinch(page, 1);
    await page.waitFor('__wde.menu.visible === false', 10000, 'menu closed by palm gesture');
    state = await snapshot(page);
    check('palm-up pinch closes the pause menu', state.menu === false, JSON.stringify({ menu: state.menu }));
    await pinch(page, 0);
    return state;
  });

  results.venue = await withGame('?xremu=1&xrinput=hand&opening=off&venue=bar&perf',
    ({ page }) => page.waitFor('Boolean(__wde.date.active())', 240000, 'venue active'), async ({ page }) => {
    await sleep(1200);
    await page.evaluate('__wde.menu.close(); true');
    await page.waitFor('(__wde.date.getView()?.time ?? 0) > 0.1', 30000, 'venue tick running');
    await sleep(500);
    await setPalmFacing(page);
    await sleep(600);
    let state = await snapshot(page);
    check('wrist affordance visible in the venue while the left palm faces the viewer',
      state.affordance, JSON.stringify({ affordance: state.affordance }));
    check('objectives panel starts closed', state.objectiveHud === false);
    await pinch(page, 1);
    await page.waitFor(OBJECTIVE_HUD_VISIBLE, 15000, 'objectives opened by palm gesture');
    state = await snapshot(page);
    check('palm-up pinch opens the objectives panel', state.objectiveHud === true,
      JSON.stringify({ objectiveHud: state.objectiveHud, hands: state.hands }));
    await pinch(page, 0);
    await sleep(700);
    if (shotsDir) {
      const file = resolve(shotsDir, `${label}-objectives-open.png`);
      writeFileSync(file, await page.screenshot());
      console.log(`saved ${file}`);
    }
    await pinch(page, 1);
    await page.waitFor(`(${OBJECTIVE_HUD_VISIBLE}) === false`, 15000, 'objectives closed by palm gesture');
    state = await snapshot(page);
    check('palm-up pinch closes the objectives panel', state.objectiveHud === false,
      JSON.stringify({ objectiveHud: state.objectiveHud }));
    await pinch(page, 0);
    return state;
  });

  console.log(JSON.stringify({ probe: 'hand-tracking', dist, results,
    checks: CHECKS, pass: !failed }, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  browser.close();
  server.close();
  await sleep(80);
}
if (failed) process.exitCode = 1;
