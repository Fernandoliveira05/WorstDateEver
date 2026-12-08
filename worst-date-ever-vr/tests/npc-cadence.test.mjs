import test from 'node:test';
import assert from 'node:assert/strict';
import { animateNpc, shouldSampleAnimation } from '../src/date/npc-cadence.mjs';

// A seated extra as updateActor drives it: root re-placed at y = 0 every
// frame, then animateNpc; the seat IK lowers the root by 16 cm when sampled
// and a gesture overlay rotates a bone additively after the call.
function seatedExtra(interval) {
  const actor = { position: { y: 0 } };
  const bone = { angle: 0, saved: null };
  const calls = { mixer: 0, seat: 0 };
  return {
    bone, calls,
    character: {
      actor, animationInterval: interval,
      mixer: { update() { calls.mixer++; bone.angle = 0; } },
      seatPose: { reset() {}, apply(amount) { calls.seat++; actor.position.y -= .16 * amount; return .16 * amount; } },
      animation: {
        reset() { if (bone.saved != null) { bone.angle = bone.saved; bone.saved = null; } },
        nod() { bone.saved ??= bone.angle; bone.angle += .2; }
      }
    }
  };
}

test('a held animation frame keeps a seated NPC on its seat', () => {
  for (const dt of [1 / 72, 1 / 90, 1 / 60]) {
    const { character, calls } = seatedExtra(1 / 30);
    const heights = new Set();
    for (let frame = 0; frame < 90; frame++) {
      character.actor.position.y = 0;
      animateNpc(character, dt, { sitting: 1 });
      heights.add(+character.actor.position.y.toFixed(6));
    }
    assert.deepEqual([...heights], [-.16], `dt ${dt}`);
    assert.ok(calls.seat < 90 * .6, 'the seat IK still runs at the reduced cadence');
  }
});

test('gesture overlays do not stack on held frames', () => {
  const { character, bone } = seatedExtra(1 / 30);
  const angles = new Set();
  for (let frame = 0; frame < 60; frame++) {
    character.actor.position.y = 0;
    animateNpc(character, 1 / 72, { sitting: 1 });
    character.animation.nod();
    angles.add(+bone.angle.toFixed(6));
  }
  assert.deepEqual([...angles], [.2]);
});

test('walkers and seat transitions sample every frame; still extras keep the reduced cadence', () => {
  assert.equal(shouldSampleAnimation({ animationClock: 0, sampledSitting: 0 }, { interval: 1 / 30, moving: true }), true);
  assert.equal(shouldSampleAnimation({ animationClock: 0, sampledSitting: 1 }, { interval: 1 / 30, sitting: .5 }), true);
  assert.equal(shouldSampleAnimation({ animationClock: 1 / 72, sampledSitting: 1 }, { interval: 1 / 30, sitting: 1 }), false);
  assert.equal(shouldSampleAnimation({ animationClock: 2 / 60, sampledSitting: 1 }, { interval: 1 / 30, sitting: 1 }), true);
  assert.equal(shouldSampleAnimation({}, { interval: 0 }), true);
});
