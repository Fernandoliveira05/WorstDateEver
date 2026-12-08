#!/usr/bin/env node
// Scenario 4 - throwing.
//
// Grab a prop with a physical hand, swing the hand along -Z at a constant
// 3 m/s and then 6 m/s and release. Measure the released body speed (roughly
// proportional to hand speed) and, at the same 6 m/s hand speed, compare the
// light rubber ball with the 8 kg chair: the heavy prop leaves slower and
// travels less far.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('4-throw', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const result = { checks: {}, detail: {} };

    function stage(prop, position) {
      if (q.hold('right')) q.releaseHand('right', false, 'cancel');
      q.physics.physicalHands.clear();
      q.place(prop, position);
      q.tick(1);
    }

    function throwProp(prop, zoneId, speed, { holdFrames = 0, captureFlight = false } = {}) {
      const grabbed = q.grabHand('right', prop, { zoneId });
      if (!grabbed.ok) return { error: grabbed.error };
      const hand = q.hands.right;
      const wrist0 = hand.wrist.clone();
      const orientation = hand.orientation.clone();
      for (let i = 0; i < 8 + holdFrames; i++) { q.moveHand('right', wrist0.clone(), orientation); q.tick(1); }
      // Ramp the hand to the requested speed over 8 frames, then hold it.
      let travelled = 0;
      for (let i = 1; i <= 8; i++) {
        travelled += speed * (i / 8) / 72;
        q.moveHand('right', wrist0.clone().add(new THREE.Vector3(0, 0, -travelled)), orientation);
        q.tick(1);
      }
      for (let i = 0; i < 6; i++) {
        travelled += speed / 72;
        q.moveHand('right', wrist0.clone().add(new THREE.Vector3(0, 0, -travelled)), orientation);
        q.tick(1);
      }
      const handSpeed = q.handVelocity('right')?.length() ?? 0;
      const releaseFrom = q.bodyPose(prop).p.clone();
      q.releaseHand('right', true);
      const released = q.bodyPose(prop).v.length();
      for (let i = 0; i < 32; i++) {
        q.tick(1);
        if (captureFlight && i === 7) {
          const airborne = q.bodyPose(prop).p;
          q.capture(releaseFrom.clone().add(q.v3(-.24,.25,.30)),
            airborne.clone().lerp(releaseFrom,.25), { hands: ['right'] });
        }
      }
      const end = q.bodyPose(prop).p;
      return {
        handSpeed: +handSpeed.toFixed(2),
        releaseSpeed: +released.toFixed(2),
        horizontalDistance: +Math.hypot(end.x - releaseFrom.x, end.z - releaseFrom.z).toFixed(2)
      };
    }

    const ball = q.prop('wde_57');
    stage(ball, new THREE.Vector3(.40, 1.30, .80));
    const slow = throwProp(ball, 'sphere-2', 3);
    result.detail.slow = slow;
    stage(ball, new THREE.Vector3(.40, 1.30, .80));
    const fast = throwProp(ball, 'sphere-2', 6, { captureFlight: true });
    result.detail.fast = fast;

    const chair = q.prop('desk-chair');
    stage(chair, new THREE.Vector3(-.10, 1.45, .80));
    const heavy = throwProp(chair, 'back-right', 6, { holdFrames: 2 });
    result.detail.heavy = heavy;

    result.checks.slowThrowReleases = slow.releaseSpeed > 1.5;
    result.checks.fastThrowReleases = fast.releaseSpeed > 3;
    result.checks.speedRoughlyProportional = fast.releaseSpeed > slow.releaseSpeed * 1.35 &&
      fast.releaseSpeed < slow.releaseSpeed * 2.2;
    result.checks.lightFliesFasterThanHeavy = fast.releaseSpeed > heavy.releaseSpeed * 1.2;
    result.checks.lightFliesFurtherThanHeavy = fast.horizontalDistance > heavy.horizontalDistance + .2;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  if (!result.error) await screenshot('04-throw');
  return result;
});
