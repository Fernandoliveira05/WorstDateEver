#!/usr/bin/env node
// Scenario 5 - the laptop.
//
// Verify it rests on the main desk (support gap < 1 cm, the desk top rather
// than a drawer), starts closed and latched, opens its lid when the front edge
// is grabbed and lifted, holds that angle after release, re-latches shut when
// grabbed and pushed closed (with a closing cue from the audio bus), and
// breaks on a hard desk impact with visible fragments and no secondary breaks.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('5-laptop', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    // Unlock the AudioContext and install the interaction audio graph; it is
    // lazy until a gesture exists. The close regression checks that the real
    // subscriber turns the lid's joint stream into a closing one-shot.
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    q.bedroom.tick(.016);
    const base = q.prop('Notebook dobrável');
    const lid = q.prop('laptop-lid');
    const result = { checks: {}, detail: {} };

    // Static support surfaces under the laptop, with their footprint and top.
    const staticBoxes = () => {
      const boxes = [];
      for (const body of q.physics.world.bodies) {
        if (body.type !== 2) continue;
        for (let i = 0; i < body.shapes.length; i++) {
          const half = body.shapes[i].halfExtents;
          if (!half) continue;
          const offset = body.quaternion.vmult(body.shapeOffsets[i]);
          const center = body.position.vadd(offset);
          const orient = body.quaternion.mult(body.shapeOrientations[i]);
          const ax = orient.vmult(q.cv(half.x, 0, 0));
          const ay = orient.vmult(q.cv(0, half.y, 0));
          const az = orient.vmult(q.cv(0, 0, half.z));
          boxes.push({
            profileId: body.userData?.profileId ?? null,
            center: new THREE.Vector3(center.x, center.y, center.z),
            top: center.y + Math.abs(ax.y) + Math.abs(ay.y) + Math.abs(az.y),
            extent: new THREE.Vector3(
              Math.abs(ax.x) + Math.abs(ay.x) + Math.abs(az.x),
              Math.abs(ax.y) + Math.abs(ay.y) + Math.abs(az.y),
              Math.abs(ax.z) + Math.abs(ay.z) + Math.abs(az.z))
          });
        }
      }
      return boxes;
    };

    // --- Resting on the desk, closed ---
    base.body.aabbNeedsUpdate = true;
    base.body.updateAABB();
    const baseAabb = base.body.aabb;
    const bottom = baseAabb.lowerBound.y;
    const support = q.supportTop(base);
    const gap = support === null ? null : bottom - support;
    const closedAngle = THREE.MathUtils.radToDeg(
      new THREE.Quaternion(lid.body.quaternion.x, lid.body.quaternion.y, lid.body.quaternion.z, lid.body.quaternion.w)
        .angleTo(new THREE.Quaternion(base.body.quaternion.x, base.body.quaternion.y, base.body.quaternion.z, base.body.quaternion.w)));
    // The panel under the laptop must be the desk top itself: same height as
    // the desk mat (not a drawer below it) and wide enough to carry the whole
    // base footprint.
    const center = base.body.position;
    const supportBox = staticBoxes().filter(box =>
      Math.abs(center.x - box.center.x) <= box.extent.x + .01 &&
      Math.abs(center.z - box.center.z) <= box.extent.z + .01 &&
      box.top >= bottom - .08 && box.top <= bottom + .02)
      .sort((a, b) => b.top - a.top)[0] ?? null;
    const overDesk = Boolean(supportBox) && supportBox.top >= .92 &&
      baseAabb.lowerBound.x >= supportBox.center.x - supportBox.extent.x - .02 &&
      baseAabb.upperBound.x <= supportBox.center.x + supportBox.extent.x + .02 &&
      baseAabb.lowerBound.z >= supportBox.center.z - supportBox.extent.z - .02 &&
      baseAabb.upperBound.z <= supportBox.center.z + supportBox.extent.z + .02;
    result.detail.rest = {
      baseY: +base.body.position.y.toFixed(3), bottom: +bottom.toFixed(4),
      supportTop: support === null ? null : +support.toFixed(4),
      gapCm: gap === null ? null : +(gap * 100).toFixed(2),
      closedAngleDeg: +closedAngle.toFixed(2),
      support: supportBox ? {
        profileId: supportBox.profileId, top: +supportBox.top.toFixed(4),
        extent: supportBox.extent.toArray().map(value => +value.toFixed(3))
      } : null
    };
    result.checks.restsOnDesk = gap !== null && Math.abs(gap) < .01;
    result.checks.restsOnDeskTop = overDesk;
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
    const angleAt = (prop, other) => THREE.MathUtils.radToDeg(
      new THREE.Quaternion(prop.body.quaternion.x, prop.body.quaternion.y, prop.body.quaternion.z, prop.body.quaternion.w)
        .angleTo(new THREE.Quaternion(other.body.quaternion.x, other.body.quaternion.y, other.body.quaternion.z, other.body.quaternion.w)));
    const heldDeg = angleAt(lid, base);
    result.detail.lid.heldDeg = +heldDeg.toFixed(1);
    result.checks.lidHoldsAfterRelease = Math.abs(heldDeg - maxAngle) < 5;

    // --- Close it again: grab the lid and push it down the hinge arc ---
    // Count the one-shots the installed audio runtime is actually asked to play
    // during the close; the patch is removed again below.
    const audioRuntime = window.__wdeInteractionAudio?.runtime;
    const playImpact = audioRuntime?.playImpact;
    let impactCalls = 0;
    if (playImpact) audioRuntime.playImpact = function (...args) { impactCalls++; return playImpact.apply(this, args); };
    const closeJoints = [];
    const stopJointLog = q.physics.events.on('joint', event => {
      if (event.objectId !== base.def.id) return;
      closeJoints.push({
        objectId: event.objectId, kind: event.kind, value: event.value,
        velocity: event.velocity, latched: event.latched, moment: event.moment ?? null,
        limitHit: event.limitHit, detached: event.detached, direction: event.direction,
        impulse: event.impulse,
        point: event.point ? { x: event.point.x, y: event.point.y, z: event.point.z } : null,
        material: event.material
      });
    });
    const grabbedClose = q.grabHand('right', lid, { zoneId: 'front-edge' });
    const close = { grab: { ok: grabbedClose.ok, zone: grabbedClose.zone ?? null, error: grabbedClose.error ?? null } };
    result.detail.close = close;
    if (!grabbedClose.ok) { result.pass = false; result.error = grabbedClose.error; return result; }
    const closeRadius = q.hands.right.contact.clone().sub(hinge);
    const closeOrientation0 = q.hands.right.orientation.clone();
    const xAxis = new THREE.Vector3(1, 0, 0);
    const closeStartDeg = angleAt(lid, base);
    const pushTo = degrees => {
      const radians = THREE.MathUtils.degToRad(degrees);
      const target = hinge.clone().add(closeRadius.clone().applyAxisAngle(xAxis, radians - THREE.MathUtils.degToRad(closeStartDeg)));
      // The lid (and the hand rigidly attached to it) turns about the world
      // hinge axis, so rotate the hand orientation in world space.
      const orientation = new THREE.Quaternion()
        .setFromAxisAngle(xAxis, radians - THREE.MathUtils.degToRad(closeStartDeg))
        .multiply(closeOrientation0);
      q.moveHandContact('right', target, orientation);
      q.tick(1);
    };
    for (let i = 1; i <= 160; i++) pushTo(closeStartDeg * (1 - i / 160));
    for (let i = 0; i < 90; i++) pushTo(0);
    const closedDeg = angleAt(lid, base);
    q.releaseHand('right', false, 'cancel');
    q.tick(20);
    stopJointLog();
    if (playImpact) audioRuntime.playImpact = playImpact;
    const settledDeg = angleAt(lid, base);
    const lastJoint = closeJoints.at(-1) ?? null;
    const latchEvent = closeJoints.find(event => event.moment === 'latch') ?? null;
    // The installed interaction audio bus derives the one-shot from the same
    // joint stream; replay the close events so the check exercises the real
    // bus mapping (lid-close cue) rather than a duplicated rule.
    let closeCue = null;
    close.audioInstalled = Boolean(window.__wdeInteractionAudio?.subscriber);
    for (const event of closeJoints) {
      const mapping = window.__wdeInteractionAudio?.subscriber?.joint?.(event);
      if (mapping?.close?.active) {
        closeCue = { gain: mapping.close.gain, normalSpeed: mapping.close.normalSpeed };
      }
    }
    const degrees = value => +(THREE.MathUtils.radToDeg(value)).toFixed(2);
    close.closedDeg = +closedDeg.toFixed(2);
    close.settledDeg = +settledDeg.toFixed(2);
    close.latched = Boolean(lastJoint?.latched);
    close.lastVelocity = lastJoint ? +lastJoint.velocity.toFixed(4) : null;
    close.jointEvents = closeJoints.length;
    close.impactsPlayed = impactCalls;
    close.latchMoment = latchEvent ? { valueDeg: degrees(latchEvent.value), latched: latchEvent.latched } : null;
    close.lastJoint = lastJoint ? { valueDeg: degrees(lastJoint.value), velocity: +lastJoint.velocity.toFixed(4),
      latched: lastJoint.latched, limitHit: Boolean(lastJoint.limitHit) } : null;
    close.catchImpulse = +Math.max(0, ...closeJoints.map(event => event.impulse ?? 0)).toFixed(3);
    close.sound = closeCue;
    result.checks.lidClosesByGrab = closedDeg < 2;
    result.checks.lidRelatchesClosed = Boolean(lastJoint?.latched) && settledDeg < 2;
    result.checks.closingSoundEvent = Boolean(closeCue) && impactCalls > 0;

    // Reopen for the fracture phase so the original screen + casing impact
    // coverage stays the same as before the close regression was added.
    const reopened = q.grabHand('right', lid, { zoneId: 'front-edge' });
    result.detail.reopen = { ok: reopened.ok, error: reopened.error ?? null };
    if (reopened.ok) {
      const radius = q.hands.right.contact.clone().sub(hinge);
      const orientation0 = q.hands.right.orientation.clone();
      for (let i = 1; i <= 80; i++) {
        const radians = 1.35 * (i / 80);
        const target = hinge.clone().add(radius.clone().applyAxisAngle(xAxis, radians));
        const orientation = new THREE.Quaternion().setFromAxisAngle(xAxis, radians).multiply(orientation0);
        q.moveHandContact('right', target, orientation);
        q.tick(1);
      }
      for (let i = 0; i < 30; i++) {
        const target = hinge.clone().add(radius.clone().applyAxisAngle(xAxis, 1.35));
        const orientation = new THREE.Quaternion().setFromAxisAngle(xAxis, 1.35).multiply(orientation0);
        q.moveHandContact('right', target, orientation);
        q.tick(1);
      }
      q.releaseHand('right', false, 'cancel');
      q.tick(10);
      result.detail.reopen.deg = +angleAt(lid, base).toFixed(1);
    }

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
