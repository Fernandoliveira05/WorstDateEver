#!/usr/bin/env node
// Scenario 5 - the laptop.
//
// Verify it rests on the main desk (support gap < 1 cm), starts closed, opens
// its lid when the top/front edge is grabbed and lifted, and breaks on a hard
// desk impact with visible fragments and no secondary breaks.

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
    const desktop = q.bodyPose(base).p;
    const eye = desktop.clone().add(q.v3(-.27, .39, -.46));
    q.capture(eye, desktop.clone().add(q.v3(0, .11, 0)), { hands: ['right'] });
    q.releaseHand('right', false, 'cancel');
    q.tick(10);

    // --- Hard impact: drive the laptop down onto the same desk ---
    q.clearLog();
    const from = new THREE.Vector3(base.body.position.x, base.body.position.y, base.body.position.z);
    // Clear the landing patch at the left end of the desk. The monitor
    // and the other desk props remain in place.
    const clear = ['wde_106', 'wde_131', 'plate-biscuit-1', 'plate-biscuit-2', 'plate-biscuit-3'];
    for (const [index, id] of clear.entries()) q.place(q.prop(id), q.v3(1.8, .15, 1.8 - index * .2));
    const landing = q.v3(1.81, .92, 2.79);
    const target = landing.clone().add(q.v3(0, .18, 0));
    const tip = new THREE.Quaternion().setFromAxisAngle(q.v3(1, 0, 0), 2.1);
    const lidPose = q.bodyPose(lid);
    q.place(base, target, tip.clone().multiply(q.bodyPose(base).q));
    q.place(lid, lidPose.p.sub(from).applyQuaternion(tip).add(target), tip.clone().multiply(lidPose.q));
    for (const body of [base.body, lid.body]) { body.velocity.set(0, -2.75, 0); body.angularVelocity.setZero(); body.wakeUp(); }
    const laptopIds = new Set([base.def.id, lid.def.id]);
    const debris = () => q.physics.fragments.filter(part => /^(glass-shard|keyboard-(case|key)-fragment)$/.test(part.body.userData.profileId));
    let fragmentFrame = null, captured = false, debrisPeakSpeed = 0;
    for (let i = 0; i < 160; i++) {
      q.tick(1);
      const pieces = debris();
      debrisPeakSpeed = Math.max(debrisPeakSpeed, ...pieces.map(part => part.body.velocity.length()));
      if (fragmentFrame === null && pieces.length) fragmentFrame = i;
      if (fragmentFrame !== null && i === fragmentFrame + 6) {
        const broken = q.bodyPose(base).p;
        q.capture(landing.clone().add(q.v3(-.16, .34, -.38)), broken.clone().lerp(landing, .42));
        captured = true;
      }
      if (i > 60 && captured) break;
    }
    const breaks = q.events('break');
    const broke = breaks.find(event => laptopIds.has(event.objectId));
    const collateral = breaks.filter(event => !laptopIds.has(event.objectId));
    const otherSpeed = q.maxSpeed(laptopIds);
    result.detail.impact = {
      brokenComponents: [...new Set(breaks.filter(event => laptopIds.has(event.objectId)).map(event => event.component))],
      fragments: debris().length,
      fragmentPeakSpeed: +debrisPeakSpeed.toFixed(2),
      collateralBreaks: collateral.map(event => event.objectId),
      otherResidualSpeed: +otherSpeed.speed.toFixed(3),
      otherBody: otherSpeed.id
    };
    result.checks.breaksOnHardImpact = Boolean(broke);
    result.checks.fragmentsSpawn = debris().length > 0;
    result.checks.capturedFracture = captured;
    result.checks.noChainReaction = collateral.length === 0 && otherSpeed.speed < 1;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  if (result.checks.capturedFracture) await screenshot('05-laptop');
  return result;
});
