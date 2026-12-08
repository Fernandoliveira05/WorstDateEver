#!/usr/bin/env node
// Scenario 1 - drinking and pouring from a held vessel in the running game.
//
// Method: stage the mug and the bottle in clear air, grab each with the
// 'mouse' hand, place the rim at the player's mouth (computed exactly like
// main.js) and tilt past the drink threshold. Record fill, swallow/liquid
// events and the liquid shader's world normal (must stay ~+Y / horizontal).

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('1-drinking', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const mouth = q.mouth();
    const deg = THREE.MathUtils.degToRad;
    const result = { mouth: mouth.toArray().map(v => +v.toFixed(3)), checks: {}, detail: {} };

    function rimOutlet(rim, normal) {
      const [height, radius] = rim;
      const radial = Math.hypot(normal.x, normal.z);
      return radial > 1e-8
        ? new THREE.Vector3(-radius * normal.x / radial, height, -radius * normal.z / radial)
        : new THREE.Vector3(0, height, 0);
    }
    function openingBodyTarget(prop, point, orientation) {
      const liquid = prop.profile.modules.LiquidContainer;
      const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation.clone().invert());
      const local = rimOutlet(liquid.interior.at(-1), normal).add(new THREE.Vector3(...liquid.center));
      return point.clone().sub(local.applyQuaternion(orientation));
    }

    // --- Mug: rim at the mouth, tilted 80 deg -> drink/sip ---
    const mug = q.prop('wde_78');
    q.place(mug, new THREE.Vector3(.45, 1.15, .55));
    q.tick(2);
    result.detail.mugGrab = q.grabMouse('mouse', mug);
    q.tick(20);
    const mugBefore = mug.liquid.fillL;
    q.clearLog();
    const mugTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(80));
    const mugTarget = openingBodyTarget(mug, mouth.clone(), mugTilt);
    let mugFailures = 0;
    for (let i = 0; i < 150; i++) {
      q.aimMouse('mouse', mugTarget, mugTilt);
      q.tick(1, mouth);
      if (q.bodyPose(mug).p.distanceTo(mugTarget) > .08) mugFailures++;
    }
    const mugAfter = mug.liquid.fillL;
    const mugEvents = q.events();
    const swallows = mugEvents.filter(e => e.name === 'swallow' && e.objectId === 'wde_78');
    const liquid = mugEvents.filter(e => e.name === 'liquid' && e.objectId === 'wde_78');
    const kinds = [...new Set(liquid.map(e => e.kind))];
    result.detail.mug = { before: +mugBefore.toFixed(4), after: +mugAfter.toFixed(4),
      swallowedMl: +(swallows.reduce((sum, e) => sum + (e.amount || 0), 0) * 1000).toFixed(1),
      swallowCount: swallows.length, liquidKinds: kinds, framesOver8cmFromTarget: mugFailures };
    result.checks.mugFillDecreased = mugAfter < mugBefore - .005;
    result.checks.mugSwallowed = swallows.length > 0;
    result.checks.mugDrinkKind = kinds.includes('drink');
    q.physics.release('mouse', false, 'input');
    q.tick(10);

    // --- Bottle: opening 0.7 m away from the mouth, tilted to 60 deg -> pour ---
    const bottle = q.prop('desk-water-bottle');
    q.place(bottle, new THREE.Vector3(.55, 1.15, .55));
    q.tick(2);
    result.detail.bottleGrab = q.grabMouse('mouse', bottle);
    q.tick(20);
    const bottleBefore = bottle.liquid.fillL;
    q.clearLog();
    const away = mouth.clone().add(new THREE.Vector3(.7, .15, 0));
    const bottleNormals = [];
    let bottleFailures = 0;
    // Ramp the tilt to 110 deg over 30 frames, then hold; sample only after the
    // slosh transient (frame 40) and while the bottle still holds liquid.
    for (let i = 0; i < 120; i++) {
      const tilt = deg(110 * Math.min(1, i / 30));
      const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt);
      const bodyTarget = openingBodyTarget(bottle, away, orientation);
      q.aimMouse('mouse', bodyTarget, orientation);
      q.tick(1, mouth);
      if (q.bodyPose(bottle).p.distanceTo(bodyTarget) > .08) bottleFailures++;
      if (i >= 40 && bottle.liquid.fillL > .01) {
        const surface = q.liquidSurface(bottle);
        if (surface) bottleNormals.push(+surface.normal.y.toFixed(4));
      }
    }
    const bottleAfter = bottle.liquid.fillL;
    const bottleEvents = q.events();
    const pours = bottleEvents.filter(e => e.name === 'liquid' && e.objectId === 'desk-water-bottle');
    const bottleKinds = [...new Set(pours.map(e => e.kind))];
    const normalMin = bottleNormals.length ? Math.min(...bottleNormals) : 0;
    const normalMean = bottleNormals.length ? bottleNormals.reduce((a, b) => a + b, 0) / bottleNormals.length : 0;
    result.detail.bottle = { before: +bottleBefore.toFixed(4), after: +bottleAfter.toFixed(4),
      kinds: bottleKinds, framesOver8cmFromTarget: bottleFailures,
      maxRate: +Math.max(0, ...pours.map(e => e.rate || 0)).toFixed(4),
      normalSamples: bottleNormals.length, normalMin, normalMean: +normalMean.toFixed(4) };
    result.checks.bottleFillDecreased = bottleAfter < bottleBefore - .005;
    result.checks.bottlePoursAway = bottleKinds.includes('pour') || bottleKinds.includes('spill');
    result.checks.bottleNotDrunk = !bottleEvents.some(e => e.name === 'swallow' && e.objectId === 'desk-water-bottle');
    result.checks.liquidSurfaceHorizontal = bottleNormals.length > 5 && normalMin > .95;
    q.physics.release('mouse', false, 'input');

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
