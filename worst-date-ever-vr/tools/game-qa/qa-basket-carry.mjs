#!/usr/bin/env node
// Scenario 3 - laundry basket with six items.
//
// Same method as scenario 2: grab the basket with its seeded blocks, lift it
// 0.9 m off the floor, carry 3 m at ~1 m/s with a gentle yaw, then invert.
// The lift phase also reports the cargo weight versus the cargo drive budget.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('3-basket-carry', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const basket = q.prop('laundry-basket');
    const items = basket.profile.modules.Container.contents.map(id => ({ id, prop: q.prop(id) })).filter(item => item.prop);
    const result = { checks: {}, detail: { itemCount: items.length,
      contentMassKg: +items.reduce((sum, item) => sum + item.prop.body.mass, 0).toFixed(3) } };
    result.detail.grabbed = q.grabMouse('mouse', basket);
    q.tick(20);
    if (!result.detail.grabbed) { result.pass = false; result.error = 'basket grab failed'; return result; }

    const y0 = q.bodyPose(basket).p.y;
    const liftTarget = q.bodyPose(basket).p.clone().add(new THREE.Vector3(0, .9, 0));
    const q0 = q.bodyPose(basket).q.clone();
    for (let i = 0; i < 90; i++) { q.aimMouse('mouse', liftTarget, q0); q.tick(1); }
    const y1 = q.bodyPose(basket).p.y;
    const liftRise = y1 - y0;
    const mass = basket.body.mass;
    result.detail.lift = {
      startY: +y0.toFixed(3), endY: +y1.toFixed(3), riseM: +liftRise.toFixed(3),
      driveUpForceN: +(mass * 3.6).toFixed(3),
      contentWeightN: +(result.detail.contentMassKg * 9.82).toFixed(3),
      containerWeightN: +(mass * 9.82).toFixed(3)
    };
    result.checks.liftsFromRest = liftRise > .70;

    if (result.checks.liftsFromRest) {
      const localStart = new Map(items.map(({ id, prop }) => {
        const local = basket.body.pointToLocalFrame(q.cv(prop.body.position.x, prop.body.position.y, prop.body.position.z));
        return [id, new THREE.Vector3(local.x, local.y, local.z)];
      }));
      let maxDrift = 0, minLocalY = Infinity, maxItemSpeed = 0, maxTiltDeg = 0;
      const sample = () => {
        maxTiltDeg = Math.max(maxTiltDeg, THREE.MathUtils.radToDeg(q.bodyPose(basket).q.angleTo(q0)));
        for (const { id, prop } of items) {
          const body = prop.body;
          const local = basket.body.pointToLocalFrame(q.cv(body.position.x, body.position.y, body.position.z));
          const s = localStart.get(id);
          maxDrift = Math.max(maxDrift, Math.hypot(local.x - s.x, local.y - s.y, local.z - s.z));
          minLocalY = Math.min(minLocalY, local.y);
          maxItemSpeed = Math.max(maxItemSpeed, Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z));
        }
      };
      const base = q.bodyPose(basket).p.clone();
      for (let i = 0; i <= 216; i++) {
        const t = i / 216;
        const eased = .5 - Math.cos(Math.PI * t) * .5;
        const yaw = THREE.MathUtils.degToRad(8 * Math.sin(Math.PI * t));
        const position = base.clone().add(new THREE.Vector3(0, 0, 3 * eased));
        const orientation = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
        q.aimMouse('mouse', position, orientation);
        q.tick(1);
        sample();
      }
      result.detail.carry = { maxDriftCm: +(maxDrift * 100).toFixed(2), minLocalY: +minLocalY.toFixed(4),
        maxItemSpeed: +maxItemSpeed.toFixed(3), maxTiltDeg: +maxTiltDeg.toFixed(2) };
      result.checks.itemsStayedInBasket = maxDrift < .06;
      result.checks.noItemBelowBasketFloor = minLocalY > -.03;
      result.checks.noItemSpeedSpike = maxItemSpeed < 3;
      result.checks.gentleRotation = maxTiltDeg <= 15.5;

      const held = q.bodyPose(basket).p.clone();
      const inverted = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 170 / 180));
      for (let i = 0; i < 100; i++) { q.aimMouse('mouse', held, inverted); q.tick(1); }
      const basketY = q.bodyPose(basket).p.y;
      const dropped = items.filter(({ prop }) => q.bodyPose(prop).p.y < basketY - .15).map(({ id }) => id);
      result.detail.invert = { basketY: +basketY.toFixed(3), dropped };
      result.checks.itemsFallWhenInverted = dropped.length >= items.length - 1;
    }
    q.physics.release('mouse', false, 'input');

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
