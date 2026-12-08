#!/usr/bin/env node
// Scenario 2 - carrying a plate with loose food.
//
// Stage the dessert plate and its three biscuits in clear air, grab the plate
// (desktop/mouse hold), carry it 1 m at walking speed (1.15 m/s) with a 20 deg
// turn, and measure the contents before/after: how many stay on the plate,
// whether any tunnels below it, and their peak speed.

import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

await runScenario('2-plate-carry', async ({ evaluate, screenshot }) => {
  await evaluate(installPageApi);
  const result = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const plate = q.prop('wde_106');
    const items = plate.profile.modules.Container.contents.map(id => ({ id, prop: q.prop(id) })).filter(item => item.prop);
    const result = { checks: {}, detail: { itemCount: items.length } };

    // Stage the plate and biscuits in clear air, then grab within a frame so
    // gravity has not moved them apart.
    const start = new THREE.Vector3(1.20, 1.40, .50);
    q.place(plate, start);
    q.tick(1);
    items.forEach(({ prop }, index) => {
      const local = new THREE.Vector3(((index % 3) - 1) * .047, .024, (index % 2 - .5) * .048);
      q.place(prop, start.clone().add(local));
    });
    q.tick(1);
    const pose0 = q.bodyPose(plate);
    const q0 = pose0.q.clone();
    const localStart = new Map(items.map(({ id, prop }) => {
      const local = plate.body.pointToLocalFrame(q.cv(prop.body.position.x, prop.body.position.y, prop.body.position.z));
      return [id, new THREE.Vector3(local.x, local.y, local.z)];
    }));
    const inside = prop => {
      const local = plate.body.pointToLocalFrame(q.cv(prop.body.position.x, prop.body.position.y, prop.body.position.z));
      return local.y > -.03 && local.y < .25 && Math.hypot(local.x, local.z) < .14;
    };
    const before = items.filter(({ prop }) => inside(prop)).map(({ id }) => id);
    result.detail.before = before;
    result.detail.start = pose0.p.toArray().map(v => +v.toFixed(3));

    const grabbed = q.grabMouse('mouse', plate);
    result.detail.grab = grabbed;
    if (!grabbed) { result.pass = false; result.error = 'plate grab failed'; return result; }
    q.tick(20);
    const held = q.hold('mouse');
    if (!held) { result.pass = false; result.error = 'grab was lost before carry'; return result; }

    let maxDrift = 0, minLocalY = Infinity, maxItemSpeed = 0, maxPlateSpeed = 0, maxTiltDeg = 0;
    function sample() {
      const pose = q.bodyPose(plate);
      maxPlateSpeed = Math.max(maxPlateSpeed, pose.v.length());
      maxTiltDeg = Math.max(maxTiltDeg, THREE.MathUtils.radToDeg(pose.q.angleTo(q0)));
      for (const { id, prop } of items) {
        const body = prop.body;
        const local = plate.body.pointToLocalFrame(q.cv(body.position.x, body.position.y, body.position.z));
        const from = localStart.get(id);
        maxDrift = Math.max(maxDrift, Math.hypot(local.x - from.x, local.y - from.y, local.z - from.z));
        minLocalY = Math.min(minLocalY, local.y);
        maxItemSpeed = Math.max(maxItemSpeed, Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z));
      }
    }

    // Lift 0.35 m slowly.
    const base = pose0.p.clone();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const eased = .5 - Math.cos(Math.PI * t) * .5;
      q.aimMouse('mouse', base.clone().add(new THREE.Vector3(0, .35 * eased, 0)), q0);
      q.tick(1);
      sample();
    }
    for (let i = 0; i < 20; i++) {
      q.aimMouse('mouse', base.clone().add(new THREE.Vector3(0, .35, 0)), q0);
      q.tick(1);
    }
    const carriedFrom = q.bodyPose(plate).p.clone();
    maxPlateSpeed = 0; maxItemSpeed = 0; maxTiltDeg = 0;

    // Walking speed: 1.15 m/s (the authored player walk), short ramps.
    const speed = 1.15;
    const frames = 71;
    const ramp = 8;
    let travelled = 0;
    for (let i = 0; i <= frames; i++) {
      const factor = i < ramp ? i / ramp : i > frames - ramp ? (frames - i) / ramp : 1;
      travelled += speed * factor / 72;
      const t = i / frames;
      const yaw = THREE.MathUtils.degToRad(20 * Math.sin(Math.PI * t));
      const orientation = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
      q.aimMouse('mouse', base.clone().add(new THREE.Vector3(0, .35, -Math.min(1, travelled))), orientation);
      q.tick(1);
      sample();
    }
    const carriedDistance = q.bodyPose(plate).p.distanceTo(carriedFrom);

    const after = items.filter(({ prop }) => inside(prop)).map(({ id }) => id);
    const below = items.filter(({ prop }) => {
      const local = plate.body.pointToLocalFrame(q.cv(prop.body.position.x, prop.body.position.y, prop.body.position.z));
      return local.y < -.05;
    }).map(({ id }) => id);
    result.detail.after = after;
    result.detail.belowPlate = below;
    result.detail.carry = {
      seconds: +(frames / 72).toFixed(2),
      distanceM: +carriedDistance.toFixed(3),
      maxDriftCm: +(maxDrift * 100).toFixed(2),
      minLocalY: +minLocalY.toFixed(4),
      maxItemSpeed: +maxItemSpeed.toFixed(3),
      maxPlateSpeed: +maxPlateSpeed.toFixed(3),
      maxTiltDeg: +maxTiltDeg.toFixed(2),
      endPosition: q.bodyPose(plate).p.toArray().map(v => +v.toFixed(3))
    };
    result.checks.contentsStayedInside = after.length === before.length && after.length === items.length;
    result.checks.noTunnelling = below.length === 0;
    result.checks.noItemSpeedSpike = maxItemSpeed < 3;
    result.checks.carrySpeedWalking = maxPlateSpeed > .6 && maxPlateSpeed < 1.6;
    result.checks.carriedAboutOneMetre = carriedDistance > .8 && carriedDistance < 1.2;
    result.checks.gentleRotation = maxTiltDeg <= 25;

    const dish = q.bodyPose(plate).p;
    q.capture(dish.clone().add(q.v3(-.15, .23, .26)), dish, { mouseProp: plate, mouseZone: 'side-0' });
    q.physics.release('mouse', false, 'cancel');
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
  if (!result.error) await screenshot('02-plate-carry');
  return result;
});
