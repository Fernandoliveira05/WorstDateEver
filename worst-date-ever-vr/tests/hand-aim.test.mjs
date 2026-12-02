import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import {
  HAND_AIM_LIMITS,
  ballisticLanding,
  clampToReachable,
  createAimFilter,
  createTeleportGesture,
  resolveTeleportLanding,
  shoulderAim
} from '../src/hand-aim.mjs';

test('the landing is where the ray meets the floor, capped at the reach', () => {
  const origin = new Vector3(0, 1.35, 0);
  // 45 degrees down from 1.35 m lands 1.35 m ahead: exactly where it points.
  const down = ballisticLanding(origin, new Vector3(0, -1, -1).normalize());
  assert.equal(down.y, 0);
  assert.ok(Math.abs(down.z + 1.35) < 1e-6, `45 degree landing ${down.z}`);

  // A shallower aim lands farther, and a level or raised aim lands at the reach.
  const shallow = ballisticLanding(origin, new Vector3(0, -.5, -1).normalize());
  assert.ok(Math.abs(shallow.z + 2.7) < 1e-6, `shallow landing ${shallow.z}`);
  const level = ballisticLanding(origin, new Vector3(0, 0, -1));
  const raised = ballisticLanding(origin, new Vector3(.6, .25, -.8).normalize());
  assert.ok(Math.abs(level.z + HAND_AIM_LIMITS.reach) < 1e-6);
  assert.ok(Math.abs(Math.hypot(raised.x, raised.z) - HAND_AIM_LIMITS.reach) < 1e-6);

  // Distance grows continuously as the aim rises toward level.
  let last = 0;
  for (let y = -2; y <= 0; y += .05) {
    const spot = ballisticLanding(origin, new Vector3(0, y, -1).normalize());
    const distance = -spot.z;
    assert.ok(distance >= last - 1e-9, `monotonic at y=${y}`);
    last = distance;
  }

  // Straight down lands under the hand; straight up has no landing.
  const under = ballisticLanding(origin, new Vector3(0, -1, 0));
  assert.ok(under.distanceTo(new Vector3(0, 0, 0)) < 1e-6);
  assert.equal(ballisticLanding(origin, new Vector3(0, 1, 0)), null, 'vertical aim has no floor landing');
});

test('landings are clamped to the nearest reachable point along the arc', () => {
  const origin = new Vector3(0, 1.3, 0);
  const landing = new Vector3(0, 0, -3);
  const reachable = point => point.z >= -1.5 ? new Vector3(point.x, 1.3, point.z) : null;
  const safe = clampToReachable(landing, origin, reachable);
  assert.ok(safe, 'a reachable point is found');
  assert.ok(safe.z >= -1.5, `clamped spot ${safe.z}`);
  assert.ok(safe.z < -1.4, `clamped spot stays near the arc end ${safe.z}`);

  const resolved = resolveTeleportLanding(origin, new Vector3(0, -.02, -1).normalize(), () => null);
  assert.equal(resolved, null, 'unreachable arcs fail cleanly');
});

test('the aim filter smooths turns and holds through a pinch transition', () => {
  const filter = createAimFilter({ directionHalfLife: .05, positionHalfLife: .02, freezeSeconds: .1 });
  const first = filter.update(new Vector3(0, 1, 0), new Vector3(0, 0, -1), .016, 0);
  assert.ok(first.direction.distanceTo(new Vector3(0, 0, -1)) < 1e-9, 'first sample snaps to the target');
  const turned = filter.update(new Vector3(0, 1, 0), new Vector3(1, 0, 0), .016, .016);
  const turnedDir = turned.direction.clone();
  assert.ok(turned.direction.x > 0 && turned.direction.x < .5, `smoothed x ${turned.direction.x}`);

  filter.freeze(.032);
  const held = filter.update(new Vector3(0, 1, 0), new Vector3(0, 0, 1), .016, .05);
  assert.ok(held.direction.distanceTo(turnedDir) < 1e-9, 'direction is frozen during the transition');
  const heldDir = held.direction.clone();
  const resumed = filter.update(new Vector3(0, 1, 0), new Vector3(0, 0, 1), .016, .14);
  assert.ok(resumed.direction.distanceTo(heldDir) > 1e-4, 'aim resumes after the freeze window');
});

test('the shoulder fallback aims from the palm toward the head side', () => {
  const head = new Vector3(0, 1.6, 0);
  const right = shoulderAim(head, new Vector3(.35, 1.15, -.45), 'right');
  assert.ok(right.position.distanceTo(new Vector3(.35, 1.15, -.45)) < 1e-9, 'ray starts at the palm');
  assert.ok(right.direction.x > .2, `right aim x ${right.direction.x}`);
  assert.ok(right.direction.y < 0 && right.direction.z < 0, 'aim points down and forward');

  const left = shoulderAim(head, new Vector3(-.35, 1.15, -.45), 'left');
  assert.ok(left.direction.x < -.2, `left aim x ${left.direction.x}`);
  assert.ok(Math.abs(left.direction.x + right.direction.x) < 1e-9, 'fallback is mirrored by hand');
});

test('pinch teleport starts without a spot, keeps the last one and debounces release', () => {
  const gesture = createTeleportGesture({ releaseSeconds: .08 });
  gesture.begin(1);
  assert.equal(gesture.aiming, true, 'aim mode starts even while the spot is invalid');
  assert.equal(gesture.update(1), null, 'nothing commits without a release');
  gesture.target(new Vector3(1, 0, 2));
  gesture.target(null);
  assert.ok(gesture.spot, 'invalid frames do not erase the last valid spot');

  gesture.release(1.2);
  assert.equal(gesture.update(1.24), null, 'release debounce has not elapsed');
  assert.equal(gesture.update(1.279), null, 'release debounce still pending');
  const result = gesture.update(1.28);
  assert.equal(result.fire, true, 'release fires after the debounce');
  assert.ok(result.spot.distanceTo(new Vector3(1, 0, 2)) < 1e-9);
  assert.equal(gesture.aiming, false, 'gesture resets after firing');

  gesture.begin(2);
  gesture.target(new Vector3(-1, 0, 1));
  gesture.release(2.1);
  assert.equal(gesture.update(2.15), null);
  gesture.press(2.16);
  assert.equal(gesture.aiming, true, 're-pinching inside the debounce resumes aiming');
  assert.equal(gesture.pendingRelease, false);
  assert.equal(gesture.update(2.3), null, 'resumed pinch does not fire');
  gesture.release(2.3);
  const second = gesture.update(2.39);
  assert.equal(second.fire, true);
  assert.ok(second.spot.distanceTo(new Vector3(-1, 0, 1)) < 1e-9);
});

test('release without any valid landing ends the gesture without teleporting', () => {
  const gesture = createTeleportGesture({ releaseSeconds: .08 });
  gesture.begin(0);
  gesture.release(0);
  const result = gesture.update(.1);
  assert.equal(result.fire, false);
  assert.equal(result.spot, null);
  assert.equal(gesture.aiming, false);
});
