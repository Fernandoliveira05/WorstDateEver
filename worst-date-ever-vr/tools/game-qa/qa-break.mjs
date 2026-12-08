#!/usr/bin/env node
// Scenario 7 - breaking the mug on the floor.
//
// Drop the ceramic mug from 1.5 m onto the bedroom floor, with a breakable
// alcohol bottle and three rubber balls as canaries nearby. Verify the mug
// breaks, measure the impact speed, and check that the fragments neither give
// the neighbours significant speed nor start a second break.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('7-break', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const mug = q.prop('wde_78');
    const bottle = q.prop('wde_137');
    const balls = ['wde_57', 'wde_58', 'wde_59'].map(id => q.prop(id));
    const result = { checks: {}, detail: { neighbours: ['wde_137', 'wde_57', 'wde_58', 'wde_59'] } };

    // Place the canaries on the floor around the landing point.
    q.place(bottle, new THREE.Vector3(.09, .05, 0));
    balls.forEach((ball, i) => q.place(ball, new THREE.Vector3(-.08 + i * .08, .032, .04 + (i % 2) * .04)));
    q.tick(30);

    mug.liquid.fillL = mug.profile.modules.LiquidContainer.fillL;
    q.place(mug, new THREE.Vector3(0, 1.55, 0));
    mug.body.velocity.setZero();
    mug.body.angularVelocity.setZero();
    mug.body.wakeUp();
    q.clearLog();
    const startY = q.bodyPose(mug).p.y;

    let breakEvent = null;
    for (let i = 0; i < 150 && !breakEvent; i++) {
      q.tick(1);
      breakEvent = q.events('break').find(e => e.objectId === 'wde_78') ?? null;
    }
    const breakAt = breakEvent ? breakEvent.time : null;
    result.detail.break = breakEvent ? {
      atSeconds: +breakAt.toFixed(3),
      normalSpeed: breakEvent.normalSpeed ? +breakEvent.normalSpeed.toFixed(3) : null,
      fragments: q.fragmentCount()
    } : null;
    result.checks.mugBreaks = Boolean(breakEvent);
    result.checks.fragmentsSpawned = q.fragmentCount() >= 3;

    // Watch the neighbours for 1.2 s after the break.
    const neighbours = [bottle, ...balls];
    const speeds = new Map(neighbours.map(prop => [prop.def.id, 0]));
    const startPositions = new Map(neighbours.map(prop => [prop.def.id, q.bodyPose(prop).p.clone()]));
    let closestFragment = Infinity;
    if (breakEvent) {
      for (let i = 0; i < 90; i++) {
        q.tick(1);
        for (const prop of neighbours) {
          const speed = q.bodyPose(prop).v.length();
          speeds.set(prop.def.id, Math.max(speeds.get(prop.def.id), speed));
        }
        for (const part of q.physics.fragments) {
          for (const prop of neighbours) {
            const distance = Math.hypot(part.body.position.x - prop.body.position.x,
              part.body.position.y - prop.body.position.y, part.body.position.z - prop.body.position.z);
            closestFragment = Math.min(closestFragment, distance);
          }
        }
      }
    }
    const maxNeighbourSpeed = Math.max(...speeds.values());
    const displacement = neighbours.map(prop => ({
      id: prop.def.id,
      movedCm: +(q.bodyPose(prop).p.distanceTo(startPositions.get(prop.def.id)) * 100).toFixed(2),
      maxSpeed: +speeds.get(prop.def.id).toFixed(3)
    }));
    const otherBreaks = q.events('break').filter(e => e.objectId !== 'wde_78').map(e => e.objectId);
    const otherDamage = q.events('damage').filter(e => e.objectId !== 'wde_78').map(e => e.objectId);
    result.detail.neighbourMotion = displacement;
    result.detail.maxNeighbourSpeed = +maxNeighbourSpeed.toFixed(3);
    result.detail.closestFragmentCm = Number.isFinite(closestFragment) ? +(closestFragment * 100).toFixed(1) : null;
    result.detail.otherBreaks = otherBreaks;
    result.detail.otherDamage = otherDamage;
    result.checks.neighboursNotLaunched = maxNeighbourSpeed < 1.0;
    result.checks.noChainBreak = otherBreaks.length === 0 && otherDamage.length === 0;
    result.checks.mugInactiveAfterBreak = mug.active === false;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
