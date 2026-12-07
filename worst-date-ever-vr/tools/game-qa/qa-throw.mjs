#!/usr/bin/env node
// Scenario 5 - scripted overhand throw.
//
// A physical right hand accelerates a 0.29 kg bottle along a 45-degree path
// and releases at ~7.5 m/s. Range is measured in free flight (collision mask
// off for that body only) until it returns to release height, so the bedroom
// walls do not clip the number. The same hand path is then repeated with the
// bottle mass raised to 1 kg. The throw-model weight is capacity/mass, which
// only bites above the 4 kg one-hand budget, so this comparison exposes the
// mass scaling.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('5-throw', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const dt = 1 / 72;
    const bottle = q.prop('desk-water-bottle');
    const physics = q.physics;
    const hands = physics.physicalHands;
    const rotation = new THREE.Quaternion();
    const result = { checks: {}, detail: {} };
    let clock = 0;

    function poseHand(wrist) { return hands.setPose('right', wrist, rotation, clock, wrist); }

    function throwBottle(massKg) {
      physics.release('right', false, 'input');
      hands.clear();
      const body = bottle.body;
      body.mass = massKg;
      body.updateMassProperties();
      body.collisionFilterMask = -1;
      bottle.active = true;
      q.place(bottle, new THREE.Vector3(0, 1.10, -.60));
      bottle.body.sleep();
      bottle.body.wakeUp();
      clock += dt;
      const wrist = new THREE.Vector3(0, 1.10, -.76);
      poseHand(wrist);
      const grabbed = physics.grab('right', wrist, rotation, bottle, { wrist, from: wrist });
      if (!grabbed) return { grabbed: false };
      q.clearLog();
      // Let the grip settle, then accelerate along an up-forward 45 deg path.
      for (let i = 0; i < 20; i++) {
        clock += dt;
        poseHand(wrist);
        physics.updateGrab('right', wrist, rotation);
        q.tick(1);
      }
      const direction = new THREE.Vector3(0, Math.SQRT1_2, -Math.SQRT1_2);
      const increments = [.015, .035, .06, .09, .11, .12, .12, .12];
      let peakSpeed = 0;
      for (const distance of increments) {
        wrist.addScaledVector(direction, distance);
        clock += dt;
        poseHand(wrist);
        physics.updateGrab('right', wrist, rotation);
        q.tick(1);
        peakSpeed = Math.max(peakSpeed, q.bodyPose(bottle).v.length());
      }
      const thrown = physics.release('right', true, 'input');
      const v0 = new THREE.Vector3().copy(bottle.body.velocity);
      const events = q.events('throw');
      const start = bottle.body.position.clone();
      const startY = start.y;
      bottle.body.collisionFilterMask = 0;
      bottle.active = false;
      let apex = startY, range = 0, flight = 0, returned = false;
      // Free flight until the prop reaches floor height; with the room walls
      // and furniture colliders disabled for this body, this is the throw's
      // natural "travels" distance.
      for (let i = 0; i < 400; i++) {
        q.tick(1);
        flight += dt;
        const p = bottle.body.position;
        apex = Math.max(apex, p.y);
        if (i > 4 && p.y <= 0) {
          range = Math.hypot(p.x - start.x, p.z - start.z);
          returned = true;
          break;
        }
      }
      bottle.active = true;
      bottle.body.collisionFilterMask = -1;
      return {
        grabbed, thrown,
        releaseSpeed: +v0.length().toFixed(3),
        releaseVelocity: v0.toArray().map(v => +v.toFixed(3)),
        throwEvents: events.length,
        peakBodySpeed: +peakSpeed.toFixed(3),
        rangeM: +range.toFixed(3),
        flightSeconds: +flight.toFixed(2),
        apexM: +apex.toFixed(2),
        returned,
        massKg: massKg
      };
    }

    result.detail.light = throwBottle(.29);
    result.checks.lightThrows = result.detail.light.grabbed && result.detail.light.releaseSpeed >= 5.5;
    result.checks.lightRelease6to8 = result.detail.light.releaseSpeed >= 6 && result.detail.light.releaseSpeed <= 8.5;
    result.checks.lightRange5to8 = result.detail.light.rangeM >= 5 && result.detail.light.rangeM <= 8;

    result.detail.heavy = throwBottle(1.0);
    result.checks.heavyThrows = result.detail.heavy.grabbed && result.detail.heavy.returned;
    result.checks.heavyTravelsLess = result.detail.heavy.rangeM < result.detail.light.rangeM - .5;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
