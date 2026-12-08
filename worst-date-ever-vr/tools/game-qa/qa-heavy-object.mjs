#!/usr/bin/env node
// Scenario 4 - heavy object strength budget.
//
// Uses physical hand proxies (the only path that counts one-hand load) on the
// 4.5 kg desk monitor: one hand must drop it after ~2 s with 'strain' events,
// while two hands keep it held for 10 s. Wrist poses and the manual 1/72 s
// clock mirror how main.js feeds tracked hands.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('4-heavy-object', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const dt = 1 / 72;
    const monitor = q.prop('desk-monitor');
    const rotation = new THREE.Quaternion();
    const result = { checks: {}, detail: {} };
    let clock = 0;
    const hands = q.physics.physicalHands;

    function poseHand(id, wrist) { return hands.setPose(id, wrist, rotation, clock, wrist); }
    function stepHands(frames, wrists) {
      for (let i = 0; i < frames; i++) {
        clock += dt;
        for (const [id, wrist] of wrists) {
          poseHand(id, wrist);
          q.physics.updateGrab(id, wrist, rotation);
        }
        q.tick(1);
      }
    }

    const base = q.bodyPose(monitor).p.clone();
    const rightWrist = base.clone().add(new THREE.Vector3(.19, .07, -.21));
    const leftWrist = base.clone().add(new THREE.Vector3(-.19, .07, -.21));
    poseHand('right', rightWrist);
    q.tick(1);
    result.detail.grabbedOneHand = q.physics.grab('right', rightWrist, rotation, monitor,
      { wrist: rightWrist, from: rightWrist });
    if (!result.detail.grabbedOneHand) {
      // Fallback to the chair if the monitor grip is occluded by the desk.
      result.detail.monitorGrabFailed = true;
    }
    q.clearLog();
    const grabAt = q.time;
    stepHands(245, [['right', rightWrist]]);
    const drops = q.events('drop').filter(e => e.objectId === 'desk-monitor');
    const strains = q.events('strain').filter(e => e.objectId === 'desk-monitor');
    const drop = drops[0];
    result.detail.oneHand = {
      heldAtEnd: monitor.held,
      dropAtSeconds: drop ? +(drop.time - grabAt).toFixed(3) : null,
      dropReason: drop?.reason ?? null,
      strainCount: strains.length,
      firstStrainAt: strains.length ? +(strains[0].time - grabAt).toFixed(3) : null,
      maxStrain: strains.length ? +Math.max(...strains.map(e => e.amount || 0)).toFixed(3) : 0
    };
    result.checks.dropsFromOneHand = Boolean(drop) && drop.reason === 'overload';
    result.checks.dropTiming = result.detail.oneHand.dropAtSeconds !== null &&
      result.detail.oneHand.dropAtSeconds > 1.75 && result.detail.oneHand.dropAtSeconds < 2.25;
    result.checks.strainFired = strains.length > 0;

    // Reset the monitor, then hold with two hands for ten seconds.
    q.physics.release('right', false, 'input');
    q.physics.physicalHands.clear();
    q.physics.recover(monitor);
    q.tick(10);
    q.clearLog();
    const base2 = q.bodyPose(monitor).p.clone();
    const right2 = base2.clone().add(new THREE.Vector3(.19, .07, -.21));
    const left2 = base2.clone().add(new THREE.Vector3(-.19, .07, -.21));
    clock += dt;
    poseHand('right', right2);
    poseHand('left', left2);
    q.tick(1);
    const grabRight = q.physics.grab('right', right2, rotation, monitor, { wrist: right2, from: right2 });
    q.tick(4);
    const grabLeft = q.physics.grab('left', left2, rotation, monitor, { wrist: left2, from: left2 });
    result.detail.twoHandGrab = { right: grabRight, left: grabLeft, hands: monitor.held };
    const twoStart = q.time;
    stepHands(720, [['right', right2], ['left', left2]]);
    const twoReleases = q.events('release');
    result.detail.twoHand = {
      heldSeconds: +(q.time - twoStart).toFixed(2),
      stillHeld: monitor.held,
      releases: twoReleases.map(e => ({ hand: e.hand, hands: e.hands, reason: e.reason, at: +(e.time - twoStart).toFixed(2) }))
    };
    result.checks.twoHandsHold10s = monitor.held && (q.time - twoStart) >= 9.9;
    result.checks.noTwoHandDrop = !q.events('drop').some(e => e.objectId === 'desk-monitor');

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
