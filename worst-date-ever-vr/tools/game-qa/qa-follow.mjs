#!/usr/bin/env node
// Scenario 6 - held-object follow.
//
// A physical right hand carries the mug along a 0.5 m horizontal arc at
// 1.0 m/s and 2.5 m/s. Positional lag is the deviation of the mug's offset
// from the tracked wrist compared with the settled offset (rotation held
// constant), sampled every 1/72 s step.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('6-follow', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const dt = 1 / 72;
    const mug = q.prop('wde_78');
    const physics = q.physics;
    const hands = physics.physicalHands;
    const rotation = new THREE.Quaternion();
    const result = { checks: {}, detail: {} };
    let clock = 0;

    function poseHand(wrist) { return hands.setPose('right', wrist, rotation, clock, wrist); }

    function follow(speed) {
      physics.release('right', false, 'input');
      hands.clear();
      q.place(mug, new THREE.Vector3(0, 1.25, -.60));
      mug.body.sleep();
      mug.body.wakeUp();
      const center = new THREE.Vector3(0, 1.25, -.60);
      const radius = .30;
      const wristAt = angle => center.clone().add(new THREE.Vector3(Math.sin(angle) * radius, 0, -Math.cos(angle) * radius));
      clock += dt;
      const half = (.5 / radius) / 2;
      const startWrist = wristAt(-half);
      poseHand(startWrist);
      const grabbed = physics.grab('right', startWrist, rotation, mug, { wrist: startWrist, from: startWrist });
      if (!grabbed) return { grabbed: false };
      for (let i = 0; i < 40; i++) {
        clock += dt;
        poseHand(startWrist);
        physics.updateGrab('right', startWrist, rotation);
        q.tick(1);
      }
      const reference = q.bodyPose(mug).p.clone().sub(startWrist);
      const duration = .5 / speed;
      const frames = Math.ceil(duration / dt);
      const lags = [];
      for (let i = 0; i <= frames; i++) {
        const angle = -half + 2 * half * (i / frames);
        const wrist = wristAt(angle);
        clock += dt;
        poseHand(wrist);
        physics.updateGrab('right', wrist, rotation);
        q.tick(1);
        const deviation = q.bodyPose(mug).p.clone().sub(wrist).sub(reference);
        lags.push(deviation.length());
      }
      // The first/last frames contain the start and stop of the arc; report
      // both the whole-arc peak and the steady middle 70%.
      const from = Math.max(1, Math.ceil(lags.length * .15));
      const to = Math.min(lags.length - 1, Math.floor(lags.length * .85));
      const steady = lags.slice(from, to);
      const max = Math.max(...steady);
      const mean = steady.reduce((a, b) => a + b, 0) / steady.length;
      const arcMax = Math.max(...lags);
      return { grabbed: true, speed, frames, maxLagCm: +(max * 100).toFixed(3),
        meanLagCm: +(mean * 100).toFixed(3), wholeArcMaxCm: +(arcMax * 100).toFixed(3),
        steadyFrames: steady.length };
    }

    result.detail.slow = follow(1.0);
    result.checks.slowFollow = result.detail.slow.grabbed && result.detail.slow.maxLagCm < 1.5;
    result.detail.fast = follow(2.5);
    result.checks.fastFollow = result.detail.fast.grabbed && result.detail.fast.maxLagCm < 3.5;
    q.physics.release('right', false, 'input');

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
