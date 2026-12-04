#!/usr/bin/env node
// Scenario 6 - the wardrobe.
//
// Grab the left door handle and swing it open, verify the wardrobe exposes
// grabbable clothing/items, then take a folded shirt out and throw it.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('6-wardrobe', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const result = { checks: {}, detail: {} };
    const leftMechanism = q.physics.wardrobeMechanisms.find(item => item.object.name === 'door-left');
    const handle = q.prop('wardrobe-door-left');
    if (!leftMechanism || !handle) {
      result.pass = false; result.error = 'wardrobe door/handle missing'; return result;
    }
    const itemProps = [...q.physics.props.values()].filter(prop =>
      prop.def.id.startsWith('wardrobe-') && prop.def.gripZones?.length);
    result.detail.items = itemProps.map(prop => prop.def.id);

    // --- Open the left door by grabbing its handle ---
    const grabbed = q.grabHand('right', handle, { zoneId: 'handle' });
    result.detail.grab = { ok: grabbed.ok, zone: grabbed.zone ?? null, error: grabbed.error ?? null };
    if (!grabbed.ok) { result.pass = false; result.error = grabbed.error; return result; }
    const hand = q.hands.right;
    const contact0 = hand.contact.clone();
    const orientation0 = hand.orientation.clone();
    let maxDoor = 0;
    for (let i = 1; i <= 90; i++) {
      const t = i / 90;
      // The handle is in front of the leaf; dragging it into the room swings
      // the door around its hinge.
      const contact = contact0.clone().add(new THREE.Vector3(-.24 * t, 0, .78 * t));
      q.moveHandContact('right', contact, orientation0);
      q.tick(1);
      maxDoor = Math.max(maxDoor, Math.abs(leftMechanism.mech.value));
    }
    result.detail.door = { openRad: +maxDoor.toFixed(3), openDeg: +(maxDoor * 180 / Math.PI).toFixed(1) };
    result.checks.doorOpensByGrab = maxDoor > .3;
    q.releaseHand('right', false, 'cancel');
    q.tick(10);

    // --- Take a garment out and throw it ---
    const candidates = [
      ['wardrobe-shirt-1', 'edge-2'], ['wardrobe-shirt-2', 'edge-2'],
      ['wardrobe-shirt-3', 'edge-2'], ['wardrobe-hat', 'side-2'],
      ['wardrobe-storage-box-1', 'side-2'], ['wardrobe-hanging-shirt-1', 'hanger']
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
      for (let i = 1; i <= 50; i++) {
        travelled += 1.4 / 72;
        q.moveHand('right', wrist.clone().add(new THREE.Vector3(0, .10 * (i / 50), Math.min(.85, travelled))), orientation);
        q.tick(1);
      }
      const speed = q.handVelocity('right')?.length() ?? 0;
      q.releaseHand('right', true);
      const throwSpeed = q.bodyPose(prop).v.length();
      for (let i = 0; i < 30; i++) q.tick(1);
      const moved = q.bodyPose(prop).p.distanceTo(start);
      taken = { id, zone: grab.zone, movedM: +moved.toFixed(2), handSpeed: +speed.toFixed(2),
        throwSpeed: +throwSpeed.toFixed(2), end: q.bodyPose(prop).p.toArray().map(v => +v.toFixed(2)) };
      break;
    }
    result.detail.taken = taken;
    if (!taken) { result.pass = false; result.error = 'no wardrobe item could be grabbed'; return result; }
    result.checks.containsGrabbableItems = itemProps.length >= 5;
    result.checks.itemTakenOut = taken.movedM > .35 || taken.end[2] > -1.55;
    result.checks.itemThrown = taken.throwSpeed > .5;

    q.view(new THREE.Vector3(2.4, 1.6, -.55), new THREE.Vector3(1.45, 1.1, -1.7));
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  await screenshot('06-wardrobe');
  return result;
});
