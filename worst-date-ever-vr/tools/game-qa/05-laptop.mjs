#!/usr/bin/env node
// Scenario 5 - the laptop.
//
// Verify it rests on the main desk (support gap < 1 cm), starts closed, opens
// its lid when the top/front edge is grabbed and lifted, and breaks on a hard
// impact with fragments while neighbouring props stay calm (no chain reaction).

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('5-laptop', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const base = q.prop('Notebook dobrável');
    const lid = q.prop('laptop-lid');
    const result = { checks: {}, detail: {} };

    // --- Resting on the desk, closed ---
    base.body.aabbNeedsUpdate = true;
    base.body.updateAABB();
    const bottom = base.body.aabb.lowerBound.y;
    const support = q.supportTop(base);
    const gap = support === null ? null : bottom - support;
    const closedAngle = THREE.MathUtils.radToDeg(
      new THREE.Quaternion(lid.body.quaternion.x, lid.body.quaternion.y, lid.body.quaternion.z, lid.body.quaternion.w)
        .angleTo(new THREE.Quaternion(base.body.quaternion.x, base.body.quaternion.y, base.body.quaternion.z, base.body.quaternion.w)));
    result.detail.rest = {
      baseY: +base.body.position.y.toFixed(3), bottom: +bottom.toFixed(4),
      supportTop: support === null ? null : +support.toFixed(4),
      gapCm: gap === null ? null : +(gap * 100).toFixed(2),
      closedAngleDeg: +closedAngle.toFixed(2)
    };
    result.checks.restsOnDesk = gap !== null && Math.abs(gap) < .01;
    result.checks.startsClosed = closedAngle < 2;

    // --- Open the lid by grabbing its front edge and lifting it on the hinge arc ---
    const grabbed = q.grabHand('right', lid, { zoneId: 'front-edge' });
    result.detail.lidGrab = { ok: grabbed.ok, zone: grabbed.zone ?? null, error: grabbed.error ?? null };
    if (!grabbed.ok) { result.pass = false; result.error = grabbed.error; return result; }
    const hand = q.hands.right;
    const hinge = new THREE.Vector3(base.body.position.x, base.body.position.y + .032, base.body.position.z + .094);
    const contact0 = hand.contact.clone();
    const radius = contact0.clone().sub(hinge);
    const orientation0 = hand.orientation.clone();
    let maxAngle = 0;
    for (let i = 1; i <= 60; i++) {
      const angle = 1.15 * (i / 60);
      const target = hinge.clone().add(radius.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), angle));
      const orientation = orientation0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle));
      q.moveHandContact('right', target, orientation);
      q.tick(1);
      const lidQ = new THREE.Quaternion(lid.body.quaternion.x, lid.body.quaternion.y, lid.body.quaternion.z, lid.body.quaternion.w);
      const baseQ = new THREE.Quaternion(base.body.quaternion.x, base.body.quaternion.y, base.body.quaternion.z, base.body.quaternion.w);
      maxAngle = Math.max(maxAngle, THREE.MathUtils.radToDeg(lidQ.angleTo(baseQ)));
    }
    result.detail.lid = { openedDeg: +maxAngle.toFixed(1), stillHeld: Boolean(q.hold('right')) };
    result.checks.lidOpensByGrab = maxAngle > 45;
    q.releaseHand('right', false, 'cancel');
    q.tick(10);

    // --- Hard impact: drop the whole laptop on the open floor ---
    q.clearLog();
    const from = new THREE.Vector3(base.body.position.x, base.body.position.y, base.body.position.z);
    const target = new THREE.Vector3(-.20, 1.55, .40);
    const delta = target.clone().sub(from);
    q.place(base, target);
    q.place(lid, new THREE.Vector3(lid.body.position.x, lid.body.position.y, lid.body.position.z).add(delta));
    for (const body of [base.body, lid.body]) { body.velocity.set(0, -4, 0); body.angularVelocity.setZero(); body.wakeUp(); }
    let broke = null;
    for (let i = 0; i < 160; i++) {
      q.tick(1);
      const breakEvent = q.events('break')[0];
      if (breakEvent && broke === null) broke = breakEvent;
      if (q.fragmentCount() > 0 && i > 60) break;
    }
    const others = new Set(['Notebook dobrável', 'laptop-lid']);
    const otherSpeed = q.maxSpeed(others);
    result.detail.impact = {
      breakEvent: broke ? { objectId: broke.objectId, impact: broke.impact } : null,
      fragments: q.fragmentCount(),
      fragmentMaxSpeed: +q.fragmentMaxSpeed().toFixed(2),
      otherMaxSpeed: +otherSpeed.speed.toFixed(3),
      otherBody: otherSpeed.id
    };
    result.checks.breaksOnHardImpact = Boolean(broke) || q.fragmentCount() > 0;
    result.checks.fragmentsSpawn = q.fragmentCount() > 0;
    result.checks.noChainReaction = otherSpeed.speed < 1;

    q.view(new THREE.Vector3(1.8, 1.55, 1.45), new THREE.Vector3(-.2, .65, .4));
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  await screenshot('05-laptop');
  return result;
});
