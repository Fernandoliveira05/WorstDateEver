import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHORED_WALK_SPEED, DEFAULT_WALK_SPEED, authoredWalkSpeed, walkTimeScale
} from '../src/walk-speed.mjs';

test('each character model has its own measured authored walk speed', () => {
  for (const [name, speed] of Object.entries(AUTHORED_WALK_SPEED)) {
    assert.ok(speed > .8 && speed < 1.4, `${name} measured stride speed`);
  }
  assert.equal(authoredWalkSpeed('Cowgirl'), AUTHORED_WALK_SPEED.cowgirl);
  assert.equal(authoredWalkSpeed('Roxo.glb'), AUTHORED_WALK_SPEED.roxo);
  assert.equal(authoredWalkSpeed('Topete'), AUTHORED_WALK_SPEED.topete);
  assert.equal(authoredWalkSpeed('unknown-model'), DEFAULT_WALK_SPEED);
});

test('a 1 m/s venue walk plays at the authored rate instead of 0.78x', () => {
  const scale = walkTimeScale(1.0, 1.15);
  assert.ok(Math.abs(scale - .8696) < .001, `timeScale ${scale}`);
  assert.ok(Math.abs(walkTimeScale(1.0, AUTHORED_WALK_SPEED.roxo) - 1 / AUTHORED_WALK_SPEED.roxo) < .001);
});

test('NPC catch-up steps reach their real speed instead of clamping at 1.4x', () => {
  assert.ok(walkTimeScale(2.45, 1.143) > 2.1, 'a 2.45 m/s catch-up is not clamped to 1.4');
  assert.ok(Math.abs(walkTimeScale(2.45, 1.143) - 2.143) < .01);
  assert.equal(walkTimeScale(99, 1.15), 2.8, 'still bounded for pathological speed');
  assert.equal(walkTimeScale(0, 1.15), 1, 'zero movement keeps the clip at rest speed');
});
