import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { Body, Box, Cylinder, Vec3, World } from 'cannon-es';
import { createSolidContact } from '../src/bedroom-solid-contact.js';

function box(world, x, y, z, half, type) {
  const body = new Body({ type, mass: type === Body.DYNAMIC ? 1 : 0,
    position: new Vec3(x, y, z), shape: new Box(new Vec3(...half)) });
  world.addBody(body);
  return body;
}

test('held shapes stop at solid surfaces and at other props over a fast move', () => {
  for (const kind of [Body.STATIC, Body.DYNAMIC]) {
    const world = new World();
    const tool = box(world, -.4, .8, 0, [.06, .055, .055], Body.KINEMATIC);
    box(world, 0, .8, 0, [.016, .23, .23], kind);
    const contact = createSolidContact(world);
    const hit = contact.motion(tool, new Vector3(.65, .8, 0), new Quaternion(), new Set([tool]));
    assert.ok(hit.next.x < -.076 && hit.next.x > -.09);
  }
});

test('a held object cannot rotate its long edge through a table', () => {
  const world = new World();
  const tool = box(world, 0, .61, 0, [.17, .035, .04], Body.KINEMATIC);
  box(world, 0, .45, 0, [.5, .048, .5], Body.STATIC);
  const contact = createSolidContact(world);
  const desired = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  const result = contact.motion(tool, new Vector3(0, .61, 0), desired, new Set([tool]));
  assert.ok(result.rotation.angleTo(desired) > .29);
  assert.ok(result.rotation.angleTo(new Quaternion()) > .2);
});

test('a cylinder mover sweeps against thin geometry instead of tunnelling', () => {
  const world = new World();
  // A rolling bottle (cylinder) moving fast toward a thin wall.
  const bottle = new Body({ type: Body.KINEMATIC, mass: 0,
    position: new Vec3(-.5, .4, 0), shape: new Cylinder(.05, .05, .2, 8) });
  world.addBody(bottle);
  box(world, 0, .4, 0, [.012, .3, .3], Body.STATIC);
  const contact = createSolidContact(world);
  const hit = contact.motion(bottle, new Vector3(.5, .4, 0), new Quaternion(), new Set([bottle]));
  // The inscribed-box proxy must stop the cylinder before the wall plane
  // (wall surface at x = -.012, cylinder inscribed half-extent ~.035 → center
  // stops near -.047), never letting it tunnel to the far side.
  assert.ok(hit.next.x < -.02, `cylinder swept through the wall to ${hit.next.x.toFixed(3)}`);
  assert.ok(hit.next.x > -.08, `cylinder was blocked too far out at ${hit.next.x.toFixed(3)}`);
});

test('a box mover sweeps against a cylinder occluder', () => {
  const world = new World();
  const boxMover = box(world, -.5, .4, 0, [.05, .05, .05], Body.KINEMATIC);
  // A lamp post / tree trunk: a cylinder obstacle the sweep must not ignore.
  const post = new Body({ type: Body.STATIC, mass: 0,
    position: new Vec3(0, .4, 0), shape: new Cylinder(.06, .06, .5, 8) });
  world.addBody(post);
  const contact = createSolidContact(world);
  const hit = contact.motion(boxMover, new Vector3(.5, .4, 0), new Quaternion(), new Set([boxMover]));
  assert.ok(hit.next.x < -.06, `box passed through the post to ${hit.next.x.toFixed(3)}`);
});
