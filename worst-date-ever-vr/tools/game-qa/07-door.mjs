#!/usr/bin/env node
// Scenario 7 - the bedroom door and hand/wall collision.
//
// Grab the knob, twist it past the latch angle, then swing the door by moving
// the grabbed knob along its hinge arc. Finally push an open hand into the
// room wall and verify the physical hand stays outside it.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('7-door', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const result = { checks: {}, detail: {} };
    // The room door is only unlocked at night in gameplay; make it available
    // so the knob/latch/swing path can be exercised.
    q.physics.setDoorAvailable(true);
    const knob = q.prop('wde_36');
    const grabbed = q.grabHand('right', knob, { zoneId: 'lever-front' });
    result.detail.grab = { ok: grabbed.ok, zone: grabbed.zone ?? null, error: grabbed.error ?? null };
    if (!grabbed.ok) { result.pass = false; result.error = grabbed.error; return result; }
    const hand = q.hands.right;
    const wrist0 = hand.wrist.clone();
    const orientation0 = hand.orientation.clone();
    q.clearLog();

    // --- Twist the knob about its Z axis past the 22 deg latch angle ---
    let maxKnob = 0;
    for (let i = 1; i <= 40; i++) {
      const angle = .62 * (i / 40);
      // Rotate the wrist in world space about the knob's Z axis.
      const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle)
        .multiply(orientation0);
      q.moveHand('right', wrist0.clone(), orientation);
      q.tick(1);
      for (const event of q.events('joint')) {
        if (event.kind === 'knob') maxKnob = Math.max(maxKnob, event.value ?? 0);
      }
    }
    const latchedAfterTwist = q.physics.doorMechanism.latched;
    result.detail.knob = { maxRad: +maxKnob.toFixed(3), maxDeg: +(maxKnob * 180 / Math.PI).toFixed(1),
      latchedAfterTwist };
    result.checks.knobTurns = maxKnob > .38;
    result.checks.knobUnlatches = !latchedAfterTwist;

    // --- Swing the door: move the knob along its hinge arc ---
    const pivot = new THREE.Vector3().copy(q.physics.doorObject.getWorldPosition(new THREE.Vector3()));
    const contact0 = q.hands.right.contact.clone();
    const radius = contact0.clone().sub(pivot);
    let maxOpen = 0;
    for (let i = 1; i <= 80; i++) {
      const angle = -.95 * (i / 80);
      const target = pivot.clone().add(radius.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
      const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle)
        .multiply(orientation0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .62));
      q.moveHandContact('right', target, orientation);
      q.tick(1);
      maxOpen = Math.max(maxOpen, q.physics.doorOpenFraction());
    }
    const door = q.physics.doorMechanism;
    const handlePosition = q.bodyPose(knob).p;
    q.capture(q.v3(-1.23, 1.45, 2.33), pivot.clone().lerp(handlePosition, .65).setY(1.19),
      { hands: ['right'] });
    result.detail.door = { openFraction: +maxOpen.toFixed(3),
      angleDeg: +THREE.MathUtils.radToDeg(Math.abs(door.value)).toFixed(1),
      holding: Boolean(q.hold('right')) };
    result.checks.doorSwingsOpen = maxOpen > .4;
    q.releaseHand('right', false, 'cancel');
    q.tick(10);

    // --- Open hand pushed into the room wall (inner face x = 2.225) ---
    q.physics.physicalHands.clear();
    const orientation = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
    let maxX = -Infinity;
    for (let i = 0; i <= 70; i++) {
      const x = 1.75 + 1.0 * (i / 70);
      q.setHand('right', new THREE.Vector3(x, 1.25, .55), orientation, { open: true });
      q.tick(1);
      const physical = q.physicalHand('right');
      if (physical) maxX = Math.max(maxX, physical.body.position.x);
    }
    const wall = q.walls().find(item => Math.abs(item.center.x - 2.3) < .01);
    const wallFace = wall ? wall.center.x - wall.extent.x : 2.225;
    result.detail.wall = {
      wallFace: +wallFace.toFixed(4),
      maxHandX: +maxX.toFixed(4),
      clearanceCm: +((wallFace - maxX) * 100).toFixed(2),
      handStillExists: Boolean(q.physicalHand('right'))
    };
    result.checks.handStaysOutsideWall = maxX < wallFace - .01;
    result.checks.handSurvivesPush = Boolean(q.physicalHand('right'));

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  if (!result.error) await screenshot('07-door');
  return result;
});
