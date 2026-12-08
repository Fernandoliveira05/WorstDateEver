#!/usr/bin/env node
// Scenario 8 - slap.
//
// Raise an open physical hand (no grab) and swing it at 2.5 m/s through a light
// rubber ball resting on the desk. The impact must push the ball without
// the hand latching onto it.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('8-slap', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const result = { checks: {}, detail: {} };
    const ball = q.prop('wde_57');

    // Rest the ball on the desk in front of the monitor.
    q.place(ball, q.v3(.86, .95, 2.66));
    q.tick(40);
    q.clearLog();
    const start = q.bodyPose(ball).p.clone();
    result.detail.start = start.toArray().map(v => +v.toFixed(3));
    result.detail.restSpeed = +q.bodyPose(ball).v.length().toFixed(3);
    result.detail.support = q.supportTop(ball);

    // Fingers point toward the window. The vertical palm sweeps along -X.
    const orientation = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(q.v3(0, 1, 0), q.v3(1, 0, 0), q.v3(0, 0, -1)));
    const speed = 2.5;
    let nearest = Infinity;
    let captured = false;
    for (let i = 0; i <= 17; i++) {
      const x = 1.17 - speed * (i / 72);
      q.setHand('right', q.v3(x, start.y + .015, start.z - .10), orientation, { open: true });
      q.tick(1);
      const current = q.bodyPose(ball).p;
      nearest = Math.min(nearest, Math.abs(current.x - x));
      if (!captured && start.x - current.x > .09) {
        const wrist = q.v3().copy(q.physicalHand('right').body.position);
        q.capture(q.v3(1.11, 1.40, 2.35), current.clone().lerp(wrist, .25), { hands: ['right'] });
        captured = true;
      }
    }
    const slaps = q.events('slap').filter(event => event.objectId === 'wde_57');
    const end = q.bodyPose(ball).p;
    const peak = Math.max(0, ...q.events('hand-impact').map(event => event.normalSpeed ?? 0));
    result.detail.impact = {
      handSweepM: +(speed * 17 / 72).toFixed(2),
      nearestHandX: +nearest.toFixed(3),
      ballMovedCm: +(end.distanceTo(start) * 100).toFixed(1),
      alongStrokeCm: +((start.x - end.x) * 100).toFixed(1),
      ballSpeed: +q.bodyPose(ball).v.length().toFixed(2),
      slapEvents: slaps.length,
      handImpactNormalSpeed: +peak.toFixed(2),
      grabbed: q.physics.hand.size > 0
    };
    result.checks.ballStartedOnDesk = result.detail.support > .8 && result.detail.restSpeed < .05;
    result.checks.openHandPushesLightObject = start.x - end.x > .05 && slaps.length > 0;
    result.checks.capturedContact = captured;
    result.checks.noAccidentalGrab = q.physics.hand.size === 0;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  if (result.checks.capturedContact) await screenshot('08-slap');
  return result;
});
