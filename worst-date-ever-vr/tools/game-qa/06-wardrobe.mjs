#!/usr/bin/env node
// Scenario 6 - the wardrobe.
//
// Grab both door handles and swing them open, verify the wardrobe exposes
// grabbable clothing/items, then take a folded shirt out and throw it.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('6-wardrobe', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const result = { checks: {}, detail: {} };
    const doors = [...q.bedroom.wardrobe.doors.values()];
    if (doors.length !== 2) {
      result.pass = false; result.error = 'wardrobe doors missing'; return result;
    }
    const itemProps = [...q.physics.props.values()].filter(prop =>
      prop.def.id.startsWith('wardrobe-') && !prop.pull && prop.def.gripZones?.length);
    result.detail.items = itemProps.map(prop => prop.def.id);

    const eye = q.v3(1.43, 1.40, -.59);
    const wardrobeCenter = q.v3(1.50, 1.20, -1.52);
    const interior = q.bedroom.wardrobe.model.getObjectByName('Interior do armário');
    const hardware = doors.flatMap(entry => entry.handle.children);
    const visible = mesh => {
      for (let node = mesh; node; node = node.parent) if (!node.visible) return false;
      return true;
    };
    q.capture(eye, wardrobeCenter);
    const closedInteriorHidden = !interior.visible;
    const closedHardwareVisible = hardware.every(visible);

    // --- Open each door by grabbing its handle and following the hinge arc ---
    result.detail.doors = {};
    for (const { id, state } of doors) {
      const handle = q.prop(id);
      const mechanism = handle.pull.wardrobe;
      const side = state.side === 'door-left' ? 'left' : 'right';
      const grabbed = q.grabHand(side, handle, { zoneId: 'handle' });
      if (!grabbed.ok) { result.pass = false; result.error = id + ': ' + grabbed.error; return result; }
      const hand = q.hands[side];
      const pivot = mechanism.object.getWorldPosition(q.v3());
      const radius = hand.contact.clone().sub(pivot);
      const orientation = hand.orientation.clone();
      const direction = side === 'left' ? -1 : 1;
      let maxDoor = 0;
      for (let i = 1; i <= 90; i++) {
        const swing = new THREE.Quaternion().setFromAxisAngle(q.v3(0, 1, 0), direction * 1.20 * i / 90);
        q.moveHandContact(side, radius.clone().applyQuaternion(swing).add(pivot),
          swing.multiply(orientation));
        q.tick(1);
        maxDoor = Math.max(maxDoor, Math.abs(mechanism.mech.value));
      }
      result.detail.doors[side] = { zone: grabbed.zone, openDeg: +THREE.MathUtils.radToDeg(maxDoor).toFixed(1) };
      q.releaseHand(side, false, 'cancel');
      q.tick(10);
    }
    result.checks.doorsOpenByGrab = Object.values(result.detail.doors).every(door => door.openDeg > 35);

    // --- Take a garment out and throw it ---
    const candidates = [
      ['wardrobe-shirt-1', 'edge-2'], ['wardrobe-shirt-2', 'edge-2'],
      ['wardrobe-shirt-3', 'edge-2'], ['wardrobe-hanging-shirt-1', 'hanger']
    ];
    let taken = null;
    for (const [id, zoneId] of candidates) {
      const prop = q.prop(id);
      if (!prop) continue;
      if (q.hold('right')) q.releaseHand('right', false, 'cancel');
      q.physics.physicalHands.clear();
      const grab = q.grabHand('right', prop, { zoneId });
      if (!grab.ok) { result.detail.lastFailed = { id, zoneId, error: grab.error }; continue; }
      const hand = q.hands.right;
      const start = q.bodyPose(prop).p.clone();
      const wrist = hand.wrist.clone();
      const orientation = hand.orientation.clone();
      let travelled = 0;
      let pulledOutM = 0;
      for (let i = 1; i <= 50; i++) {
        travelled += 1.4 / 72;
        q.moveHand('right', wrist.clone().add(new THREE.Vector3(0, .10 * (i / 50), Math.min(.85, travelled))), orientation);
        q.tick(1);
        const shirt = q.bodyPose(prop).p;
        pulledOutM = Math.max(pulledOutM, shirt.z - start.z);
        if (i === 26) {
          q.capture(eye, wardrobeCenter.clone().lerp(shirt, .30), { hands: ['right'] });
        }
      }
      const speed = q.handVelocity('right')?.length() ?? 0;
      q.releaseHand('right', true);
      const throwSpeed = q.bodyPose(prop).v.length();
      for (let i = 0; i < 30; i++) q.tick(1);
      const moved = q.bodyPose(prop).p.distanceTo(start);
      taken = { id, zone: grab.zone, movedM: +moved.toFixed(2), pulledOutM: +pulledOutM.toFixed(2), handSpeed: +speed.toFixed(2),
        throwSpeed: +throwSpeed.toFixed(2), end: q.bodyPose(prop).p.toArray().map(v => +v.toFixed(2)) };
      break;
    }
    result.detail.taken = taken;
    result.detail.render = {
      batches: q.bedroom.propBatches?.batches ?? 0,
      streetLodMeshes: q.bedroom.streetLod?.meshes ?? 0,
      closedInteriorHidden,
      openInteriorVisible: interior.visible,
      hardwareVisibleInBothStates: closedHardwareVisible && hardware.every(visible)
    };
    result.checks.containerVisibilityFollowsDoor = closedInteriorHidden && interior.visible;
    result.checks.hardwareVisibleInBothStates = result.detail.render.hardwareVisibleInBothStates;
    if (!taken) { result.pass = false; result.error = 'no wardrobe item could be grabbed'; return result; }
    result.checks.containsGrabbableItems = itemProps.length >= 5;
    result.checks.itemTakenOut = taken.pulledOutM > .35;
    result.checks.itemThrown = taken.throwSpeed > .5;

    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  if (!result.error) await screenshot('06-wardrobe');
  return result;
});
