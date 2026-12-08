import test from 'node:test';
import assert from 'node:assert/strict';
import { navigateNpc, npcStep, parkWalkerRoutes, venueNpcRoutes } from '../src/date/npc-traffic.mjs';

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

test('a stalled walker detours around a table without crossing it', () => {
  const obstacle = { size: [1.2, .8, 1], position: [0, .4, 0] };
  const state = {};
  let point = [-.9, 0];
  let widest = 0;
  for (let frame = 0; frame < 200; frame++) {
    const result = navigateNpc(state, ...point, 1.3, 0, .05, 1.7, [obstacle], [], []);
    assert.equal(result.snapped, false);
    assert.ok(Math.hypot(result.next[0] - point[0], result.next[1] - point[1]) <= .08501);
    point = result.next;
    widest = Math.max(widest, Math.abs(point[1]));
    if (result.arrived) break;
  }
  assert.ok(widest >= .7);
  assert.ok(Math.hypot(point[0] - 1.3, point[1]) < .065);
});

test('an occupied route endpoint resolves to an unoccupied stance', () => {
  const state = {};
  let point = [0, 0];
  const goal = [1, 0];
  for (let frame = 0; frame < 160; frame++) {
    const result = navigateNpc(state, ...point, ...goal, .05, 1.67, [], [{ x: 1, z: 0 }], []);
    point = result.next;
    if (result.arrived) {
      assert.ok(Math.hypot(point[0] - 1, point[1]) >= .54);
      return;
    }
  }
  assert.fail('walker never arrived at a safe stance');
});

test('a disconnected route snaps to a safe node after the detour budget is exhausted', () => {
  const wall = { size: [.4, 2, 100], position: [0, 1, 0] };
  const state = {};
  let point = [-.45, 0];
  let snapped = false;
  for (let frame = 0; frame < 110; frame++) {
    const result = navigateNpc(state, ...point, 1, 0, .05, 1.67, [wall], [], [[-.45, 0, 0], [1, 0, 0]]);
    point = result.next;
    if (result.snapped) {
      assert.ok(frame >= 79);
      snapped = true;
      break;
    }
  }
  assert.ok(snapped);
  assert.deepEqual(point, [1, 0]);
});
