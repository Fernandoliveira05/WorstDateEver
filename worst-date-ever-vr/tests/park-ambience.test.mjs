import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DOG_MODES, createDogState } from '../src/date/dog-state.mjs';
import {
  joggerPose, parkChatPair, parkDogWalkRoute, parkDogWalkStart, parkJoggerLanes,
  parkWalkerRoutes, routePointAt
} from '../src/date/npc-traffic.mjs';
import { BUDGETS } from '../tools/perf/budgets.mjs';

const layout = JSON.parse(readFileSync(new URL('../content/shared/park-layout.json', import.meta.url)));

test('walker lanes and the chatting pair come from the shared park layout', () => {
  assert.deepEqual(parkWalkerRoutes, [layout.routes.walkerLanes, layout.routes.walkerReturn]);
  assert.deepEqual(parkChatPair, layout.routes.chatPair);
  assert.deepEqual(parkJoggerLanes, layout.routes.joggerLanes);
});

test('the whole jogger loop stays between the authored track edges', () => {
  const { center, inner, outer } = layout.routes.track;
  const norm = (x, z, radius) =>
    Math.hypot((x - center[0]) / radius[0], (z - center[2]) / radius[1]);
  for (const lane of parkJoggerLanes) {
    for (let degree = 0; degree < 360; degree += 2) {
      const { position: [x, , z] } = joggerPose(lane, degree * Math.PI / 180);
      assert.ok(norm(x, z, inner) >= 1, `lane ${lane.radius} left the track at ${x}, ${z}`);
      assert.ok(norm(x, z, outer) <= 1, `lane ${lane.radius} left the track at ${x}, ${z}`);
    }
  }
});

test('the dog walker circuit is closed and follows both pedestrian lanes', () => {
  assert.deepEqual(parkDogWalkRoute[0], parkDogWalkRoute.at(-1));
  const lanes = new Set(layout.routes.walkerLanes.concat(layout.routes.walkerReturn)
    .map(([, , z]) => z.toFixed(2)));
  for (const [, , z] of parkDogWalkRoute) assert.ok(lanes.has(z.toFixed(2)));
  const start = routePointAt(parkDogWalkRoute, parkDogWalkStart);
  assert.ok(Math.abs(start[2] + 3.08) < .7, 'starts on a lane near the picnic');
});

test('dog state transitions through walkWithOwner, scripted and idle', () => {
  const dog = createDogState({ x: 0, z: 0 });
  assert.equal(dog.mode, DOG_MODES.idle);
  assert.equal(dog.clip, 'Idle');

  dog.attachOwner({ x: 0, z: 0, yaw: 0 });
  assert.equal(dog.mode, DOG_MODES.walkWithOwner);
  // Snapped one leash-length behind the walker, never on top of it.
  assert.ok(dog.state.z < -.5);
  assert.ok(dog.state.distanceToOwner <= 2.4);

  const pose = { x: 0, z: 3, yaw: 0 };
  for (let frame = 0; frame < 120; frame++) dog.update(1 / 60, pose);
  assert.ok(dog.state.distanceToOwner <= 2.4, 'leash length holds while following');

  dog.goTo([9, 0, -2]);
  assert.equal(dog.mode, DOG_MODES.scripted);
  for (let frame = 0; frame < 900 && dog.mode !== DOG_MODES.idle; frame++)
    dog.update(1 / 60, pose);
  assert.equal(dog.mode, DOG_MODES.idle, 'goTo falls back to idle at the point');
  assert.ok(Math.hypot(dog.state.x - 9, dog.state.z + 2) < .1);

  dog.play('Sit');
  assert.equal(dog.clip, 'Sit');
  dog.update(1 / 60, pose);
  assert.equal(dog.clip, 'Sit', 'forced clip survives updates');

  dog.resume();
  assert.equal(dog.mode, DOG_MODES.walkWithOwner);
  assert.notEqual(dog.clip, 'Sit');
});

test('the dog is reeled in when the walker jumps past the leash', () => {
  const dog = createDogState({ x: 0, z: 0 });
  dog.attachOwner({ x: 0, z: 0, yaw: 0 });
  dog.update(1 / 60, { x: 20, z: 20, yaw: 0 });
  assert.ok(dog.state.distanceToOwner <= 2.4);
});

test('park cast stays inside the Quest skinned-mesh and draw-call budgets', () => {
  // Date + four picnic actors (no table server), one hidden event visitor,
  // the dalmatian and two joggers, each merged to one skinned draw.
  const dateAndCast = 5;
  const visitor = 1;
  const dog = 1;
  const joggers = parkJoggerLanes.length;
  const skinned = dateAndCast + visitor + dog + joggers;
  assert.equal(skinned, 9);
  assert.ok(skinned <= BUDGETS['date-running'].skinnedMeshes);
  assert.ok(skinned <= BUDGETS['date-running'].drawCalls);
});

test('park ambience labels contain no children', () => {
  const visitor = layout.ambienceAnchors.find(anchor => anchor.id === 'park-anchor-visitors');
  assert.ok(visitor, 'the visitor audio anchor is kept');
  for (const anchor of layout.ambienceAnchors)
    assert.doesNotMatch(anchor.label, /crian|child|kid|menin|garot/i);
});
