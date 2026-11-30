import test from 'node:test';
import assert from 'node:assert/strict';
import { npcStep, parkWalkerRoutes, venueNpcRoutes } from '../src/date/npc-traffic.mjs';

test('opposing park pedestrians use separate lanes', () => {
  assert.ok(parkWalkerRoutes[0][0][0] < parkWalkerRoutes[0][1][0]);
  assert.ok(parkWalkerRoutes[1][0][0] > parkWalkerRoutes[1][1][0]);
  for (const [a, b] of [[0, 1], [1, 0]])
    assert.ok(Math.abs(parkWalkerRoutes[0][a][2] - parkWalkerRoutes[1][b][2]) >= .54);
});

test('actor steps stop at furniture and yield to nearby actors', () => {
  const table = [{ size: [1.28, .785, 1.02], position: [0, .39, -.27] }];
  assert.deepEqual(npcStep(.875, -.27, 0, -.27, .03, table, []), [.875, -.27]);
  assert.deepEqual(npcStep(.54, 0, 0, 0, .03, [], [{ x: 0, z: 0 }]), [.54, 0]);
  const [x, z] = npcStep(.55, 0, 0, 1, .03, [], [{ x: 0, z: 0 }]);
  assert.ok(x > .55 && z > 0 && Math.hypot(x, z) >= .54);
  assert.deepEqual(npcStep(.85, -.27, 1.5, -.27, .05, table, []), [.9, -.27]);
});

test('service routes start at their counters and stop beside the date table', () => {
  for (const picnic of [true, false]) {
    const routes = venueNpcRoutes(picnic);
    assert.equal(routes.service[0], routes.serviceHome);
    assert.equal(routes.service.at(-1), routes.serviceEnd);
    assert.ok(routes.serviceEnd[0] >= .64 + .235);
    assert.notDeepEqual(routes.arrival.at(-1), routes.serviceEnd);
  }
});
