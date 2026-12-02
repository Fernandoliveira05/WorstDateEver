import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from 'cannon-es';
import { driveHeldBody } from '../src/physics-world.mjs';

test('a held cup strikes a tabletop and can be lifted away', () => {
  const world = new C.World();
  const table = new C.Body({ shape: new C.Box(new C.Vec3(.5,.02,.5)) });
  const cup = new C.Body({ mass: .25, shape: new C.Sphere(.055), position: new C.Vec3(0,.45,0) });
  world.addBody(table);
  world.addBody(cup);
  let impact = 0;
  cup.addEventListener('collide', ({contact}) => { impact = Math.max(impact, contact.getImpactVelocityAlongNormal()); });
  const target = new C.Vec3(0,-.4,0);
  const rotation = new C.Quaternion();
  for (let i = 0; i < 90; i++) {
    driveHeldBody(cup,target,rotation,world.contacts);
    world.step(1/72);
    assert.ok(cup.position.y > 0);
  }
  assert.ok(impact > 3);
  target.y = .4;
  for (let i = 0; i < 30; i++) {
    driveHeldBody(cup,target,rotation,world.contacts);
    world.step(1/72);
  }
  assert.ok(cup.position.y > .39);
});
