// VISUAL-QA §7 / F7: at least one park jogger must run through the seated
// player's forward view on a short cadence, without crossing the picnic
// blanket or coming within 4 m of the player or the date.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import layout from '../content/shared/park-layout.json' with { type: 'json' };
import {
  closedRoutePose, parkJoggerCircuit, routeLength
} from '../src/date/npc-traffic.mjs';

const seat = layout.seats.player.position;
const date = layout.seats.date.position;
const blanket = layout.blanket;

function pointDistance(x, z, px, pz) {
  return Math.hypot(x - px, z - pz);
}

function segmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1,
    ((x - ax) * dx + (z - az) * dz) / length)) : 0;
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

function blanketDistance(x, z) {
  const [bx, , bz] = blanket.position;
  const [halfX, , halfZ] = [blanket.size[0] / 2, 0, blanket.size[2] / 2];
  return Math.hypot(Math.max(0, Math.abs(x - bx) - halfX),
    Math.max(0, Math.abs(z - bz) - halfZ));
}

const samples = [];
for (let index = 0; index < parkJoggerCircuit.length - 1; index++) {
  const from = parkJoggerCircuit[index];
  const to = parkJoggerCircuit[index + 1];
  const steps = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / .05);
  for (let step = 0; step < steps; step++) {
    const blend = step / steps;
    samples.push([
      from[0] + (to[0] - from[0]) * blend,
      from[2] + (to[2] - from[2]) * blend
    ]);
  }
}
samples.push([parkJoggerCircuit[0][0], parkJoggerCircuit[0][2]]);

function viewMetrics(x, z) {
  const dx = x - seat[0];
  const dz = z - seat[2];
  return {
    distance: Math.hypot(dx, dz),
    angleDeg: Math.atan2(dx, -dz) * 180 / Math.PI
  };
}

test('the foreground jogger circuit is a closed authored loop in front of the picnic', () => {
  assert.deepEqual(parkJoggerCircuit, layout.routes.joggerCircuit);
  assert.deepEqual(parkJoggerCircuit[0], parkJoggerCircuit.at(-1));
  assert.ok(routeLength(parkJoggerCircuit) > 25, 'real lap length');
  assert.ok(routeLength(parkJoggerCircuit) / 3 < 40, 'a lap fits inside 40 s at 3 m/s');
});

test('the circuit stays inside ±40°, 6–25 m and clear of the blanket, players and colliders', () => {
  let closestInView = null;
  for (const [x, z] of samples) {
    const { distance, angleDeg } = viewMetrics(x, z);
    assert.ok(Math.abs(angleDeg) <= 40, `angle ${angleDeg} at ${x}, ${z}`);
    assert.ok(distance >= 6 && distance <= 25, `distance ${distance} at ${x}, ${z}`);
    assert.ok(pointDistance(x, z, seat[0], seat[2]) > 4, 'clear of the player seat');
    assert.ok(pointDistance(x, z, date[0], date[2]) > 4, 'clear of the date');
    assert.ok(blanketDistance(x, z) > 1, 'does not approach the picnic blanket');
    if (!closestInView || distance < closestInView.distance)
      closestInView = { x, z, distance, angleDeg };
    for (const collider of layout.colliders) {
      const [cx, , cz] = collider.position;
      const radius = collider.shape === 'cylinder' ? collider.radius
        : Math.max(collider.size[0], collider.size[2]) / 2;
      const clearance = segmentDistance(cx, cz, x, z, x, z) - radius;
      assert.ok(clearance > .45,
        `clearance ${clearance.toFixed(2)} m to ${collider.id} at ${x}, ${z}`);
    }
  }
  assert.ok(closestInView, 'has an in-view point');
  assert.ok(Math.abs(closestInView.angleDeg) <= 40);
});

test('a jogger on the circuit is inside the seated view at every point of the loop', () => {
  const length = routeLength(parkJoggerCircuit);
  const speed = 3;
  let first = null, last = null, maxGap = 0, previousInView = null;
  for (let step = 0; step <= 120 * 30; step++) {
    const t = step / 30;
    const pose = closedRoutePose(parkJoggerCircuit, t * speed);
    const [x, , z] = pose.position;
    const { distance, angleDeg } = viewMetrics(x, z);
    const inView = Math.abs(angleDeg) <= 40 && distance >= 6 && distance <= 25;
    if (inView) {
      if (previousInView !== null) maxGap = Math.max(maxGap, t - previousInView);
      first ??= t;
      last = t;
      previousInView = t;
    }
  }
  assert.ok(first !== null, 'passes into view');
  assert.ok(maxGap <= 40, `max gap in view ${maxGap.toFixed(2)} s`);
  assert.ok(length / speed <= 40, 'full loop period under 40 s');
  assert.ok(last - first >= 30, 'visible through the sampled window');
});
