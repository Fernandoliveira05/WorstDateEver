import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'cannon-es';
import { createPhysicsWorld, addDynamicBox, addStaticBox } from '../src/physics-world.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';
import { createDamageState } from '../src/interaction/damage.mjs';
import { createLaptopHinge, LAPTOP_BASE_POSITION, LAPTOP_BASE_SIZE, LAPTOP_LID_EDGE,
  LAPTOP_LID_SIZE, LAPTOP_BASE_PIVOT, LAPTOP_LID_PIVOT } from '../src/interaction/laptop-hinge.mjs';

function fixture() {
  const world = createPhysicsWorld();
  world.solver.iterations = 14;
  addStaticBox(world, [.348, .022, .24], [1.41, .917, 2.75]);
  const profile = interactableProfile('Notebook dobrável');
  const lidProfile = interactableProfile('laptop-lid');
  const base = addDynamicBox(world, { size: LAPTOP_BASE_SIZE, mass: profile.modules.PhysicsBody.mass,
    position: LAPTOP_BASE_POSITION });
  const lid = addDynamicBox(world, { size: LAPTOP_LID_SIZE, mass: lidProfile.modules.PhysicsBody.mass,
    position: base.position.vadd(new Vec3(...LAPTOP_BASE_PIVOT)).vsub(new Vec3(...LAPTOP_LID_PIVOT)) });
  const damage = createDamageState(profile.modules.DamageProfile);
  const hinge = createLaptopHinge(world, base, lid, profile.modules.MechanicalJoint, load => {
    const next = damage.apply('hinge', load);
    if (next?.stage === 1) hinge.loosen();
    if (next?.stage === 2) hinge.detach();
  });
  const anchor = new Vec3(...LAPTOP_LID_EDGE);
  const pivot = base.pointToWorldFrame(new Vec3(...LAPTOP_BASE_PIVOT));
  const radius = new Vec3(...LAPTOP_LID_PIVOT).vsub(anchor).z;
  function step(angle, distance = radius) {
    if (angle !== undefined) hinge.drive(anchor,
      pivot.vadd(new Vec3(0, Math.sin(angle) * distance, -Math.cos(angle) * distance)), 38);
    hinge.beforeStep(1 / 120);
    world.step(1 / 120);
    hinge.afterStep(1 / 120);
  }
  function open() {
    for (let i = 0; i < 120; i++) step(i / 119 * 1.15);
    for (let i = 0; i < 40; i++) step(1.15);
  }
  return { world, base, lid, hinge, step, open };
}

test('laptop starts closed on the mat and holds the angle after releasing its front edge', () => {
  const { base, hinge, step, open } = fixture();
  assert.equal(hinge.value, 0);
  for (let i = 0; i < 150; i++) step();
  assert.ok(Math.abs(hinge.value) < .02, hinge.value);
  assert.ok(Math.abs(base.position.y - LAPTOP_BASE_SIZE[1] / 2 - .928) < .003);
  open();
  const angle = hinge.value;
  assert.ok(angle > .8 && angle < 1.3, angle);
  for (let i = 0; i < 180; i++) step();
  assert.ok(Math.abs(hinge.value - angle) < .075, `${angle} -> ${hinge.value}`);
  for (let i = 0; i < 120; i++) step(angle * (1 - i / 119));
  assert.ok(Math.abs(hinge.value) < .08, hinge.value);
});

test('a hard pull at the end stop tears the lid away as a free dynamic body', () => {
  const { world, base, lid, hinge, step, open } = fixture();
  open();
  for (let i = 0; i < 120; i++) step(1.15 + i / 119 * 1.15);
  assert.ok(hinge.value < 2.25, hinge.value);
  for (let i = 0; i < 300 && !hinge.detached; i++) {
    // Brace the chassis, as the player's second hand can do.
    base.velocity.setZero();
    base.angularVelocity.setZero();
    base.position.set(...LAPTOP_BASE_POSITION);
    base.quaternion.set(0, 0, 0, 1);
    base.aabbNeedsUpdate = true;
    step(2.85, .48);
  }
  assert.ok(hinge.detached);
  assert.equal(world.constraints.length, 0);
  assert.ok(lid.mass > 0);
});

test('the bedroom desktop grab path drives the laptop by its lid', async () => {
  const THREE = await import('three');
  const { addBedroomLaptop } = await import('../src/bedroom-laptop.js');
  const { createBedroomPhysics } = await import('../src/bedroom-physics.js');
  const root = new THREE.Group();
  const door = new THREE.Group();
  door.position.set(-5, 0, 0);
  root.add(door);
  const rotation = [0, 0, 0, 1];
  const shape = { position: [0, 0, 0], rotation, size: [.35, .022, .24], friction: .56, bounce: 0 };
  const data = {
    colliders: [{ position: [1.41, .917, 2.75], rotation, shape }],
    props: [], pulls: [], drawers: [], soft: [],
    phone: { id: 'phone' }, door: { id: 'door', shapes: [shape] },
    station: { position: [9, 9, 9], shape }
  };
  const objects = new Map(addBedroomLaptop(THREE, root, data));
  objects.set('door', door);
  const physics = createBedroomPhysics(THREE, root, data, id => objects.get(id), () => {});
  const lid = physics.props.get('laptop-lid');
  const joint = [];
  physics.events.on('joint', event => { if (event.objectId === 'Notebook dobrável') joint.push(event); });
  for (let i = 0; i < 110; i++) physics.tick(1 / 120);
  const edge = new THREE.Vector3().copy(lid.body.pointToWorldFrame(new Vec3(...LAPTOP_LID_EDGE)));
  const basis = new THREE.Quaternion();
  assert.ok(physics.grab('mouse', edge, basis, lid, { remote: true,
    from: edge.clone().add(new THREE.Vector3(0, .12, -.18)) }));
  const pivot = edge.clone().add(new THREE.Vector3(0, 0, .185));
  for (let i = 0; i < 150; i++) {
    const angle = Math.min(1.1, i * .01);
    physics.updateGrab('mouse', pivot.clone().add(new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185)), basis);
    physics.tick(1 / 120);
  }
  physics.release('mouse', true);
  for (let i = 0; i < 120; i++) physics.tick(1 / 120);
  assert.ok(joint.at(-1).value > .8 && !joint.at(-1).detached, JSON.stringify(joint.at(-1)));
});
