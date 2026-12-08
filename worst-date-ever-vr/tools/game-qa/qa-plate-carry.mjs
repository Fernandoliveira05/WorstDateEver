#!/usr/bin/env node
// Scenario 2 - plate with food.
//
// Phase A is the scenario as written: grab the resting dessert plate (three
// seeded biscuits) and lift it 0.55 m. Phase B only runs when the lift works:
// carry 3 m at ~1 m/s with a <15 deg yaw and measure how the biscuits hold on,
// then invert the plate. The lift phase also records the cargo weight versus
// the hold drive's upward acceleration budget, so a failure points at the
// cause instead of only the symptom.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('2-plate-carry', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const plate = q.prop('wde_106');
    const items = plate.profile.modules.Container.contents.map(id => ({ id, prop: q.prop(id) })).filter(item => item.prop);
    const result = { checks: {}, detail: { itemCount: items.length,
      contentMassKg: +items.reduce((sum, item) => sum + item.prop.body.mass, 0).toFixed(3) } };
    const start = q.bodyPose(plate);
    result.detail.grabbed = q.grabMouse('mouse', plate);
    q.tick(20);
    if (!result.detail.grabbed) { result.pass = false; result.error = 'plate grab failed'; return result; }

    // Phase A: lift 0.55 m from its resting pose.
    const y0 = q.bodyPose(plate).p.y;
    const liftTarget = q.bodyPose(plate).p.clone().add(new THREE.Vector3(0, .55, 0));
    const q0 = q.bodyPose(plate).q.clone();
    for (let i = 0; i < 90; i++) {
      q.aimMouse('mouse', liftTarget, q0);
      q.tick(1);
    }
    const y1 = q.bodyPose(plate).p.y;
    const liftRise = y1 - y0;
    const mass = plate.body.mass;
    result.detail.lift = {
      startY: +y0.toFixed(3), endY: +y1.toFixed(3), riseM: +liftRise.toFixed(3),
      // holdDriveOptions gives container cargo an upward acceleration budget of
      // 3.6 m/s^2 of the container's own mass; the content weight is extra.
      driveUpForceN: +(mass * 3.6).toFixed(3),
      contentWeightN: +(result.detail.contentMassKg * 9.82).toFixed(3),
      containerWeightN: +(mass * 9.82).toFixed(3)
    };
    result.checks.liftsFromRest = liftRise > .40;

    if (result.checks.liftsFromRest) {
      const localStart = new Map(items.map(({ id, prop }) => {
        const local = plate.body.pointToLocalFrame(q.cv(prop.body.position.x, prop.body.position.y, prop.body.position.z));
        return [id, new THREE.Vector3(local.x, local.y, local.z)];
      }));
      let maxDrift = 0, minLocalY = Infinity, maxItemSpeed = 0, maxTiltDeg = 0;
      const sample = () => {
        const pose = q.bodyPose(plate);
        maxTiltDeg = Math.max(maxTiltDeg, THREE.MathUtils.radToDeg(pose.q.angleTo(q0)));
        for (const { id, prop } of items) {
          const body = prop.body;
          const local = plate.body.pointToLocalFrame(q.cv(body.position.x, body.position.y, body.position.z));
          const s = localStart.get(id);
          maxDrift = Math.max(maxDrift, Math.hypot(local.x - s.x, local.y - s.y, local.z - s.z));
          minLocalY = Math.min(minLocalY, local.y);
          maxItemSpeed = Math.max(maxItemSpeed, Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z));
        }
      };
      const base = q.bodyPose(plate).p.clone();
      for (let i = 0; i <= 216; i++) {
        const t = i / 216;
        const eased = .5 - Math.cos(Math.PI * t) * .5;
        const yaw = THREE.MathUtils.degToRad(10 * Math.sin(Math.PI * t));
        const position = base.clone().add(new THREE.Vector3(0, 0, -3 * eased));
        const orientation = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
        q.aimMouse('mouse', position, orientation);
        q.tick(1);
        sample();
      }
      result.detail.carry = { maxDriftCm: +(maxDrift * 100).toFixed(2), minLocalY: +minLocalY.toFixed(4),
        maxItemSpeed: +maxItemSpeed.toFixed(3), maxTiltDeg: +maxTiltDeg.toFixed(2) };
      result.checks.itemsStayedOnPlate = maxDrift < .045;
      result.checks.noItemBelowPlate = minLocalY > -.01;
      result.checks.noItemSpeedSpike = maxItemSpeed < 3;
      result.checks.gentleRotation = maxTiltDeg <= 15.5;

      const held = q.bodyPose(plate).p.clone();
      const inverted = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
      for (let i = 0; i < 140; i++) { q.aimMouse('mouse', held, inverted); q.tick(1); }
      const plateY = q.bodyPose(plate).p.y;
      const dropped = items.filter(({ prop }) => q.bodyPose(prop).p.y < plateY - .12).map(({ id }) => id);
      result.detail.invert = { plateY: +plateY.toFixed(3), dropped };
      result.checks.itemsFallWhenInverted = dropped.length === items.length;
    }
    q.physics.release('mouse', false, 'input');

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
