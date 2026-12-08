#!/usr/bin/env node
// Scenario 1 - drinking and pouring from a held vessel in the running game.
//
// Method: stage the mug and the bottle in clear air, grab each with the
// 'mouse' hold, place the rim at the player's mouth (computed exactly like
// main.js) and tilt past the drink threshold. Record fill, swallow/liquid
// events, the liquid shader's world normal (must stay ~+Y / horizontal) and
// that the installed audio bus receives the liquid event.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('1-drinking', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const mouth = q.mouth();
    const deg = THREE.MathUtils.degToRad;
    const result = { mouth: mouth.toArray().map(v => +v.toFixed(3)), checks: {}, detail: {} };

    // Unlock audio and install the interaction audio graph (it is lazy until
    // the AudioContext exists). Then count the commands the runtime is asked
    // to play while the vessel flows.
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    q.bedroom.tick(.016);
    const audio = window.__wdeInteractionAudio;
    let soundCalls = 0;
    if (audio?.runtime?.ready) {
      const play = audio.runtime.playContinuous;
      audio.runtime.playContinuous = function (...args) {
        soundCalls++;
        return play.apply(this, args);
      };
    }
    result.detail.audio = { installed: Boolean(audio), ready: Boolean(audio?.runtime?.ready) };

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
    function holdTilted(id, prop, point, orientation, frames, sample) {
      const bodyTarget = openingBodyTarget(prop, point, orientation);
      q.aimMouse(id, bodyTarget, orientation);
      let failures = 0;
      for (let i = 0; i < frames; i++) {
        q.aimMouse(id, bodyTarget, orientation);
        q.tick(1, mouth);
        const held = q.hold(id);
        if (held && q.bodyPose(prop).p.distanceTo(bodyTarget) > .08) failures++;
        if (sample) sample(i);
      }
      return failures;
    }

    // --- Mug: tilt 35 deg away from the mouth -> the settled surface stays
    // level with gravity (only the slosh transient may tip it). ---
    const mug = q.prop('wde_78');
    const mugTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(80));
    q.place(mug, new THREE.Vector3(.45, 1.15, .55));
    q.tick(2);
    result.detail.mugGrab = q.grabMouse('mouse', mug);
    q.tick(20);
    const normals = [];
    const awayFromMouth = mouth.clone().add(new THREE.Vector3(.5, .1, 0));
    const levelTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(35));
    holdTilted('mouse', mug, awayFromMouth, levelTilt, 100, i => {
      // Past the first half second the slosh transient has decayed and the
      // surface must be horizontal even though the mug is tilted.
      if (i >= 40 && i % 5 === 0 && mug.liquid.fillL > .01) {
        const surface = q.liquidSurface(mug);
        if (surface) normals.push(+surface.normal.y.toFixed(4));
      }
    });
    q.physics.release('mouse', false, 'input');
    q.tick(5);

    // --- Mug: rim at the mouth, tilted 80 deg -> drink/sip ---
    mug.liquid.fillL = .16;
    q.place(mug, new THREE.Vector3(.45, 1.15, .55));
    q.tick(2);
    result.detail.mugGrab = q.grabMouse('mouse', mug) && result.detail.mugGrab;
    q.tick(20);
    const mugBefore = mug.liquid.fillL;
    q.clearLog();
    const mugFailures = holdTilted('mouse', mug, mouth.clone(), mugTilt, 150, () => {
      if (result.detail.drinkingFrame || !q.events('swallow').length || !mug.liquid.fillL) return;
      const cup = q.bodyPose(mug).p;
      result.detail.drinkingFrame = { fillL: +mug.liquid.fillL.toFixed(4),
        swallowedSoFar: q.events('swallow').length };
      q.capture(cup.clone().add(q.v3(-.24, .10, -.18)), cup, { mouseProp: mug, mouseZone: 'handle' });
    });
    const mugAfter = mug.liquid.fillL;
    const mugEvents = q.events();
    const swallows = mugEvents.filter(e => e.name === 'swallow' && e.objectId === 'wde_78');
    const liquid = mugEvents.filter(e => e.name === 'liquid' && e.objectId === 'wde_78');
    const kinds = [...new Set(liquid.map(e => e.kind))];
    result.detail.mug = { before: +mugBefore.toFixed(4), after: +mugAfter.toFixed(4),
      swallowedMl: +(swallows.reduce((sum, e) => sum + (e.amount || 0), 0) * 1000).toFixed(1),
      swallowCount: swallows.length, liquidKinds: kinds,
      normalY: { min: Math.min(...normals), max: Math.max(...normals) },
      framesOver8cmFromTarget: mugFailures };
    result.checks.mugFillDecreased = mugAfter < mugBefore - .005;
    result.checks.mugSwallowed = swallows.length > 0 && Boolean(result.detail.drinkingFrame);
    result.checks.mugDrinkKind = kinds.includes('drink');
    result.checks.mugLiquidHorizontal = Math.min(...normals) > .95;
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
    for (let i = 0; i < 130; i++) {
      // A mid-bottle fill (60% of capacity) only reaches the rim past 60
      // degrees; keep pouring the same distance from the mouth.
      const tilt = deg(85 * Math.min(1, i / 45));
      const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt);
      const bodyTarget = openingBodyTarget(bottle, away, orientation);
      q.aimMouse('mouse', bodyTarget, orientation);
      q.tick(1, mouth);
      if (q.bodyPose(bottle).p.distanceTo(bodyTarget) > .08) bottleFailures++;
      if (i >= 65 && bottle.liquid.fillL > .01 && q.liquidSurface(bottle)) {
        bottleNormals.push(+q.liquidSurface(bottle).normal.y.toFixed(4));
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
    result.checks.pourLiquidHorizontal = bottleNormals.length > 5 && normalMin > .95;
    q.physics.release('mouse', false, 'input');

    // The interaction audio bus must have received the liquid while it flowed.
    result.detail.audio.soundCalls = soundCalls;
    result.checks.drinkSoundFired = !result.detail.audio.ready || soundCalls > 0;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
  if (!result.error) await screenshot('01-drinking');
  return result;
});
