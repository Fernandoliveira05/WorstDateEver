#!/usr/bin/env node
// Scenario 3 - a heavy prop (4.5 kg monitor, above the 4 kg one-hand budget).
//
// One physical hand can lift it only for the ~2 s grace period, then it must
// drop (without the hand still claiming the hold). Two hands hold it
// indefinitely. Both runs keep the tracked hand poses alive every frame.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('3-heavy-object', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const monitor = q.prop('desk-monitor');
    const chair = q.prop('desk-chair');
    const result = { checks: {}, detail: {} };
    const start = new THREE.Vector3(.90, 1.35, 1.00);

    const stage = () => {
      if (q.hold('right')) q.releaseHand('right', false, 'cancel');
      if (q.hold('left')) q.releaseHand('left', false, 'cancel');
      q.physics.physicalHands.clear();
      q.place(monitor, start);
      q.tick(1);
    };
    const keep = () => {
      for (const side of ['right', 'left']) {
        const hand = q.hands[side];
        if (hand) q.moveHand(side, hand.wrist, hand.orientation);
      }
    };

    // --- One hand: drops after the 2 s grace period ---
    stage();
    const one = q.grabHand('right', monitor, { zoneId: 'top' });
    result.detail.oneGrab = { ok: one.ok, zone: one.zone ?? null, error: one.error ?? null };
    if (!one.ok) { result.pass = false; result.error = one.error; return result; }
    q.clearLog();
    const startY = q.bodyPose(monitor).p.y;
    const strainTimes = [];
    let droppedAt = null;
    for (let i = 0; i < 200; i++) {
      keep();
      q.tick(1);
      if (!q.hold('right') && droppedAt === null) droppedAt = +(i / 72).toFixed(2);
      for (const event of q.events('strain')) {
        if (!strainTimes.includes(event.seconds)) strainTimes.push(event.seconds);
      }
      if (droppedAt !== null) break;
    }
    const dropEvents = q.events('drop');
    const fallY = q.bodyPose(monitor).p.y;
    result.detail.oneHand = {
      heldSeconds: droppedAt,
      secondStrain: +(Math.max(0, ...strainTimes, 0)).toFixed(2),
      strainCount: strainTimes.length,
      dropEvents: dropEvents.length,
      dropReasons: [...new Set(dropEvents.map(event => event.reason))],
      stillHeld: Boolean(q.hold('right')),
      startY: +startY.toFixed(3), endY: +fallY.toFixed(3)
    };
    result.checks.oneHandDropsNearTwoSeconds = droppedAt !== null && Math.abs(droppedAt - 2) < .35;
    result.checks.oneHandStrainEvents = strainTimes.length >= 3;
    result.checks.oneHandNotHeldAfterDrop = !q.hold('right');
    result.checks.oneHandFalls = fallY < startY - .05;

    // --- Two hands: the chair has explicit two-hand rim zones; it stays held
    // for well past the 2 s one-hand budget. ---
    if (q.hold('right')) q.releaseHand('right', false, 'cancel');
    q.physics.physicalHands.clear();
    q.place(chair, new THREE.Vector3(-.20, .55, .60));
    q.tick(20);
    const right = q.grabHand('right', chair, { zoneId: 'back-right' });
    if (!right.ok) { result.pass = false; result.error = right.error; return result; }
    for (let i = 0; i < 8; i++) { keep(); q.tick(1); }
    const left = q.grabHand('left', chair, { zoneId: 'back-left', secondary: true });
    result.detail.twoGrab = { right: { ok: right.ok, zone: right.zone ?? null },
      left: { ok: left.ok, zone: left.zone ?? null, error: left.error ?? null } };
    if (!left.ok) { result.pass = false; result.error = left.error; return result; }
    q.clearLog();
    let lostAt = null;
    for (let i = 0; i < 260; i++) {
      keep();
      q.tick(1);
      if (lostAt === null && (!q.hold('right') || !q.hold('left'))) lostAt = +(i / 72).toFixed(2);
    }
    const twoDrops = q.events('drop');
    result.detail.twoHands = {
      lostAt,
      stillHeld: Boolean(q.hold('right') && q.hold('left')),
      dropEvents: twoDrops.length,
      seconds: +(260 / 72).toFixed(2),
      endY: +q.bodyPose(chair).p.y.toFixed(3)
    };
    result.checks.twoHandsHoldIndefinitely = lostAt === null && Boolean(q.hold('right') && q.hold('left'));
    result.checks.twoHandsNoDropEvents = twoDrops.length === 0;

    if (q.hold('right')) q.releaseHand('right', false, 'cancel');
    if (q.hold('left')) q.releaseHand('left', false, 'cancel');
    q.view(new THREE.Vector3(1.9, 1.85, 1.95), new THREE.Vector3(.8, .8, 1.1));
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return JSON.parse(JSON.stringify(result));
  })()`);
  await screenshot('03-heavy-object');
  return result;
});
