import test from 'node:test';
import assert from 'node:assert/strict';
import { approachPoint, navigateNpc, npcStep, parkWalkerRoutes, venueNpcRoutes } from '../src/date/npc-traffic.mjs';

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

test('restaurant service routes start at their counters and stop beside the date table', () => {
  const routes = venueNpcRoutes(false);
  assert.equal(routes.service[0], routes.serviceHome);
  assert.equal(routes.service.at(-1), routes.serviceEnd);
  assert.ok(routes.serviceEnd[0] >= .64 + .235);
  assert.notDeepEqual(routes.arrival.at(-1), routes.serviceEnd);
});

test('the picnic has no table-server route at all', () => {
  const routes = venueNpcRoutes(true);
  assert.equal(routes.service, undefined);
  assert.equal(routes.serviceHome, undefined);
  assert.equal(routes.serviceEnd, undefined);
  assert.ok(routes.arrival && routes.guest && routes.visitor && routes.restroom);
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

// A seat goal sits inside its own chair's clearance: the closest free stance
// is ~0.46 m short of it.
const chair = { size: [.45, .9, .45], position: [0, .45, 0] };
function walkToChair(frames, from = [-1.2, 0]) {
  const state = {};
  let point = from;
  const steps = [];
  for (let frame = 0; frame < frames; frame++) {
    const result = navigateNpc(state, ...point, 0, 0, 1 / 72, 2.45, [chair], [], [[from[0], 0, from[1]], [0, 0, 0]]);
    steps.push(Math.hypot(result.next[0] - point[0], result.next[1] - point[1]));
    point = result.next;
  }
  return { point, steps };
}

test('a walker stalled at a blocked goal settles instead of re-planning a loop', () => {
  const { point, steps } = walkToChair(72 * 8);
  // It used to replan every 0.8 s and walk an out-and-back detour (2.8 m of
  // travel after it had already stopped), on the far side of the chair.
  const late = steps.slice(72 * 3).reduce((sum, step) => sum + step, 0);
  assert.ok(late < .001, `still travelling ${late.toFixed(3)} m after arriving`);
  assert.ok(point[0] < 0, 'it stays on the side it approached from');
  assert.ok(Math.hypot(...point) < .5, 'and as close as the clearance allows');
});

test('no left/right side-step flicker next to a blocked goal', () => {
  // The bar date, 4.5 cm from its goal with another actor 0.42 m away: the
  // direct step closes on that actor, so the stepper side-stepped 3.4 cm one
  // way, re-aimed at the goal and side-stepped back, every frame.
  const other = [{ x: .3, z: .3 }];
  let point = [0, 0];
  const xs = [];
  for (let frame = 0; frame < 12; frame++) {
    point = npcStep(...point, 0, .045, 2.45 / 72, [], other);
    xs.push(point[0]);
  }
  assert.ok(Math.max(...xs) - Math.min(...xs) < .005, `wandered ${xs.map(x => x.toFixed(3))}`);
  // Far from the goal the side-steps still route around the obstacle.
  const around = npcStep(-.9, 0, 1.3, 0, .05, [{ size: [1.2, .8, 1], position: [0, .4, 0] }], []);
  assert.notDeepEqual(around, [-.9, 0]);
});

test('the final glide onto a seat is straight and speed-bounded', () => {
  const [x, z] = approachPoint(0, 0, .3, .4, .1);
  assert.ok(Math.abs(x - .06) < 1e-9 && Math.abs(z - .08) < 1e-9);
  assert.deepEqual(approachPoint(0, 0, .03, .04, .1), [.03, .04]);
});

test('a walker passing a standing actor keeps one side and never steps backwards', () => {
  // The park walker passing the park guest (0.55 m off its lane) re-chose its
  // side-step every frame and overshot its moving goal, walking 3.4 cm back
  // and forth: 18 direction reversals in one pass.
  const guest = [{ x: -5.10, z: -2.80 }];
  const state = {};
  let point = [-6.5, -3.08];
  let reversals = 0, previous = 0;
  for (let frame = 0; frame < 72 * 4; frame++) {
    const goalX = -6.5 + frame / 72;
    const { next } = navigateNpc(state, ...point, goalX, -3.08, 1 / 72, 2.45, [], guest,
      [[-11, 0, -3.08], [11, 0, -3.08]]);
    const dx = next[0] - point[0];
    if (previous && Math.abs(dx) > 1e-4 && Math.sign(dx) !== Math.sign(previous)) reversals++;
    if (Math.abs(dx) > 1e-4) previous = dx;
    assert.ok(Math.hypot(next[0] + 5.10, next[1] + 2.80) >= .54 - 1e-9);
    point = next;
  }
  assert.equal(reversals, 0);
  assert.ok(point[0] > -3, 'and it still gets past');
});
