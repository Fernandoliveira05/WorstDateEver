#!/usr/bin/env node
// Regression probe: two hands holding the same bedroom prop (IWER Quest 3).
//
//   npm run build
//   node tools/game-qa/fixes/two-hand-hold.mjs [--dist dist]
//     [--shots docs/fixes/two-hand-hold] [--label after]
//     [--only hand|controller]
//
// Drives tracked hands (`?xrinput=hand`) and Touch controllers to grab the
// bedroom desk chair with the right hand and then the left. The chair's
// backrest carries the only authored `two_hand_role: 'either'` zones; when
// those zones were computed from the wrong collider shape they collapsed onto
// the stem and the second hand was rejected by the minimum-anchor-separation
// check. The probe asserts a `grab` event with `hands: 2`, both hands carrying
// a `partner`, and both staying attached while the chair is lifted.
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

async function runMode(mode) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${mode}]`, text.slice(0, 600)); }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  try {
    const input = mode === 'hand' ? '&xrinput=hand' : '';
    await page.send('Page.navigate', { url: server.url + `?xremu=1${input}&opening=off&perf` });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    await gesture(`document.getElementById('enter-vr')?.click()`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    if (mode === 'hand') await page.waitFor(`(() => {
      const p = __wde.handPose;
      return p.getHand('left').active && p.getHand('right').active && p.getHand('right').jointCount === 25;
    })()`, 60000, 'tracked hands');
    await sleep(1200);
    await page.evaluate('__wde.menu.close(); true');
    await sleep(800);
    await page.evaluate(`(() => {
      window.__gripEvents = [];
      for (const type of ['grab', 'release', 'drop']) __wde.scenePhysics.events.on(type,
        e => window.__gripEvents.push([type, e.hand, e.objectId, e.hands, e.reason ?? null]));
      // Stand in front of the desk chair, looking toward it.
      const w = __wde, p = w.scenePhysics.props.get('desk-chair');
      w.rig.object3D.position.x = p.body.position.x;
      w.rig.object3D.position.z = p.body.position.z + .72;
      w.scenePhysics.physicalHands.clear();
      return true;
    })()`);
    await sleep(500);
    await page.evaluate(`(() => {
      if (${JSON.stringify(mode)} === 'hand') {
        __xrDevice.hands.left.poseId = 'open';
        __xrDevice.hands.right.poseId = 'open';
      } else {
        __xrDevice.controllers.left.updateButtonValue('squeeze', 0);
        __xrDevice.controllers.right.updateButtonValue('squeeze', 0);
      }
      return true;
    })()`);
    await sleep(350);

    const zoneTarget = async side => JSON.parse(await page.evaluate(`(() => {
      const T = AFRAME.THREE, p = __wde.scenePhysics.props.get('desk-chair');
      const zone = p.def.gripZones.find(z => z.zone_id === ${JSON.stringify(side === 'right' ? 'back-right' : 'back-left')});
      const bodyPos = new T.Vector3().copy(p.body.position);
      const bodyQ = new T.Quaternion().copy(p.body.quaternion);
      const anchor = new T.Vector3(...zone.local_position_m).applyQuaternion(bodyQ).add(bodyPos);
      const normal = new T.Vector3(...zone.local_normal).applyQuaternion(bodyQ);
      return JSON.stringify(anchor.addScaledVector(normal, .03).toArray());
    })()`));

    const moveInput = async (side, target, steps = 18, delay = 30) => {
      const delta = JSON.parse(await page.evaluate(`(() => {
        const T = AFRAME.THREE, w = __wde, rig = w.rig.object3D;
        const target = new T.Vector3(...${JSON.stringify(target)});
        rig.updateMatrixWorld(true);
        if (${JSON.stringify(mode)} === 'hand') {
          const h = w.handPose.getHand(${JSON.stringify(side)});
          const middle = new T.Vector3().setFromMatrixPosition(h.worldMatrices[11]);
          const palm = h.wristPosition.clone().lerp(middle, .66);
          return JSON.stringify(rig.worldToLocal(target).sub(rig.worldToLocal(palm)).toArray());
        }
        const input = __xrDevice.controllers[${JSON.stringify(side)}];
        const offset = new T.Vector3(0.003979838453233242, -0.015857869759202003, 0.04964182525873184);
        const want = rig.worldToLocal(target).sub(offset);
        return JSON.stringify(want.sub(new T.Vector3(input.position.x, input.position.y, input.position.z)).toArray());
      })()`));
      for (let i = 0; i < steps; i++) {
        await page.evaluate(`(() => {
          const d = ${JSON.stringify(delta)};
          const input = ${JSON.stringify(mode)} === 'hand'
            ? __xrDevice.hands[${JSON.stringify(side)}] : __xrDevice.controllers[${JSON.stringify(side)}];
          input.position.set(input.position.x + d[0] / ${steps}, input.position.y + d[1] / ${steps},
            input.position.z + d[2] / ${steps});
          if (${JSON.stringify(mode)} === 'controller') input.quaternion.set(0, 0, 0, 1);
          return true;
        })()`);
        await sleep(delay);
      }
      await sleep(220);
    };

    // Both open hands around the backrest, then close right, then left.
    await moveInput('left', await zoneTarget('left'));
    await moveInput('right', await zoneTarget('right'));
    if (mode === 'hand') await page.evaluate(`__xrDevice.hands.right.poseId = 'fist'; true`);
    else await page.evaluate(`__xrDevice.controllers.right.updateButtonValue('squeeze', 1); true`);
    await sleep(320);
    const rightState = JSON.parse(await page.evaluate(`JSON.stringify((() => {
      const p = __wde.scenePhysics.props.get('desk-chair');
      return { held: p.held, events: window.__gripEvents.slice() };
    })())`));
    check(`${mode}: the first hand grabs the bedroom desk chair`,
      rightState.events.some(e => e[0] === 'grab' && e[3] === 1) && Boolean(rightState.held),
      JSON.stringify(rightState.events));

    // Re-aim the open second hand at the slightly moved chair backrest, then close it.
    await moveInput('left', await zoneTarget('left'), 8, 30);
    if (mode === 'hand') await page.evaluate(`__xrDevice.hands.left.poseId = 'fist'; true`);
    else await page.evaluate(`__xrDevice.controllers.left.updateButtonValue('squeeze', 1); true`);
    await sleep(550);
    const twoHand = JSON.parse(await page.evaluate(`JSON.stringify((() => {
      const p = __wde.scenePhysics.props.get('desk-chair');
      return {
        held: p.held,
        events: window.__gripEvents.slice(),
        hands: [...__wde.scenePhysics.hand.entries()].map(([id, item]) => [id, item.prop.def.id, Boolean(item.partner)])
      };
    })())`));
    check(`${mode}: the second hand joins the held chair with a hands: 2 grab`,
      twoHand.events.some(e => e[0] === 'grab' && e[3] === 2) &&
      twoHand.hands.length === 2 && twoHand.hands.every(h => h[2]),
      JSON.stringify(twoHand));

    // Both hands move together: the chair lifts and neither hand lets go.
    const startY = await page.evaluate(`__wde.scenePhysics.props.get('desk-chair').body.position.y`);
    for (let i = 0; i < 20; i++) {
      await page.evaluate(`(() => {
        for (const side of ['left', 'right']) {
          const input = ${JSON.stringify(mode)} === 'hand' ? __xrDevice.hands[side] : __xrDevice.controllers[side];
          // Lift straight up and slightly toward the player: pushing a
          // controller proxy toward the desk would pin the hand on the desk.
          input.position.set(input.position.x, input.position.y + .007, input.position.z + .003);
        }
        return true;
      })()`);
      await sleep(30);
    }
    await sleep(450);
    const moved = JSON.parse(await page.evaluate(`JSON.stringify((() => {
      const p = __wde.scenePhysics.props.get('desk-chair');
      return {
        held: p.held,
        y: p.body.position.y,
        hands: [...__wde.scenePhysics.hand.entries()].map(([id, item]) => [id, item.prop.def.id, Boolean(item.partner)]),
        events: window.__gripEvents.slice()
      };
    })())`));
    check(`${mode}: both hands stay on the chair while it is lifted`,
      Boolean(moved.held) && moved.hands.length === 2 && moved.hands.every(h => h[2]) &&
      moved.y - startY > .04 &&
      !moved.events.some(e => e[0] === 'drop' || e[0] === 'release'),
      JSON.stringify({ startY, y: moved.y, hands: moved.hands, events: moved.events }));

    if (shotsDir) {
      // Frame the lifted chair from the player's side so the stereo mirror
      // shows both hands on it.
      await page.evaluate(`(() => {
        const T = AFRAME.THREE, w = __wde, rig = w.rig.object3D;
        const chair = w.scenePhysics.props.get('desk-chair');
        const bodyQ = new T.Quaternion().copy(chair.body.quaternion);
        const bodyPos = new T.Vector3().copy(chair.body.position);
        const zone = id => chair.def.gripZones.find(z => z.zone_id === id);
        const left = new T.Vector3(...zone('back-left').local_position_m).applyQuaternion(bodyQ).add(bodyPos);
        const right = new T.Vector3(...zone('back-right').local_position_m).applyQuaternion(bodyQ).add(bodyPos);
        const normal = new T.Vector3(...zone('back-right').local_normal).applyQuaternion(bodyQ);
        const tangent = new T.Vector3(...zone('back-right').local_tangent).applyQuaternion(bodyQ);
        const target = left.clone().lerp(right, .5);
        // Look at the backrest from the hand side so both hands and the chair
        // are visible in the player's-eye stereo mirror.
        const eyeWorld = target.clone().addScaledVector(normal, .95)
          .add(new T.Vector3(0, .12, 0)).addScaledVector(tangent, .25);
        rig.updateMatrixWorld(true);
        const eye = rig.worldToLocal(eyeWorld.clone());
        const localTarget = rig.worldToLocal(target.clone());
        const m = new T.Matrix4().lookAt(eye, localTarget, new T.Vector3(0, 1, 0));
        const q = new T.Quaternion().setFromRotationMatrix(m);
        __xrDevice.position.set(eye.x, eye.y, eye.z);
        __xrDevice.quaternion.set(q.x, q.y, q.z, q.w);
        return true;
      })()`);
      await sleep(900);
      await save(page, `two-hand-${mode}`);
    }
  } finally {
    await page.close().catch(() => {});
  }
}

try {
  if (only !== 'controller') await runMode('hand');
  if (only !== 'hand') await runMode('controller');
  console.log(JSON.stringify({ probe: 'two-hand-hold', dist, label, checks: CHECKS, pass: !failed }, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  browser.close();
  server.close();
  await sleep(80);
}
if (failed) process.exitCode = 1;
