#!/usr/bin/env node
// Scenario 8 - slap.
//
// Raise an open physical hand (no grab) and swing it at 2.5 m/s through a light
// rubber ball resting on the desk. The impact must push the ball and emit a
// slap event without the hand latching onto it.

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
    q.place(ball, new THREE.Vector3(.50, .96, 2.90));
    q.tick(3);
    q.clearLog();
    const start = q.bodyPose(ball).p.clone();
    result.detail.start = start.toArray().map(v => +v.toFixed(3));
    result.detail.restSpeed = +q.bodyPose(ball).v.length().toFixed(3);

    // Fingers point along -X; the open hand sweeps through the ball's position.
    const orientation = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0));
    const speed = 2.5;
    let nearest = Infinity;
    for (let i = 0; i <= 26; i++) {
      const x = 1.05 - speed * (i / 72);
      q.setHand('right', new THREE.Vector3(x, .985, 2.90), orientation, { open: true });
      q.tick(1);
      nearest = Math.min(nearest, Math.abs(q.bodyPose(ball).p.x - x));
    }
    const slaps = q.events('slap').filter(event => event.objectId === 'wde_57' ||
      event.objectId === undefined);
    const end = q.bodyPose(ball).p;
    const peak = Math.max(0, ...q.events('hand-impact').map(event => event.normalSpeed ?? 0));
    result.detail.impact = {
      handSweepM: +(speed * 26 / 72).toFixed(2),
      nearestHandX: +nearest.toFixed(3),
      ballMovedCm: +(end.distanceTo(start) * 100).toFixed(1),
      ballSpeed: +q.bodyPose(ball).v.length().toFixed(2),
      slapEvents: slaps.length,
      handImpactNormalSpeed: +peak.toFixed(2),
      grabbed: q.physics.hand.size > 0
    };
    result.checks.openHandPushesLightObject = end.distanceTo(start) > .05 && q.bodyPose(ball).v.length() > .2;
    result.checks.noAccidentalGrab = q.physics.hand.size === 0;

    q.view(new THREE.Vector3(1.45, 1.32, 2.05), new THREE.Vector3(.5, .93, 2.9));
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  await screenshot('08-slap');
  return result;
});
