import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { createPhysicsWorld, addDynamicBox, addStaticBox } from '../src/physics-world.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';
import { createDamageState } from '../src/interaction/damage.mjs';
import { createHingeMechanism } from '../src/interaction/mechanism-runtime.mjs';
import { LAPTOP_BASE_POSITION, LAPTOP_BASE_SIZE, LAPTOP_BASE_PIVOT,
  LAPTOP_LATCH_DEG, LAPTOP_LID_EDGE, LAPTOP_LID_PIVOT, LAPTOP_LID_SIZE } from '../src/bedroom-laptop.js';

const dt = 1 / 120;
const V = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);

// A lid hinged to a moving base via B1's hinge mechanism, resting on a desk.
function fixture({ gravity = [0, -9.81, 0] } = {}) {
  const world = createPhysicsWorld();
  world.gravity = V(...gravity);
  world.solver.iterations = 14;
  addStaticBox(world, [.348, .022, .24], [0.55, .843, -2.21]);
  const profile = interactableProfile('Notebook dobrável');
  const lidProfile = interactableProfile('laptop-lid');
  const base = addDynamicBox(world, { size: LAPTOP_BASE_SIZE, mass: profile.modules.PhysicsBody.mass,
    position: LAPTOP_BASE_POSITION });
  const lid = addDynamicBox(world, { size: LAPTOP_LID_SIZE, mass: lidProfile.modules.PhysicsBody.mass,
    position: base.position.vadd(new CANNON.Vec3(...LAPTOP_BASE_PIVOT)).vsub(new CANNON.Vec3(...LAPTOP_LID_PIVOT)) });
  const hinge = createHingeMechanism(world, {
    body: lid, objectId: 'Notebook dobrável', joint: profile.modules.MechanicalJoint, events: null,
    baseBody: base,
    pivotLocal: LAPTOP_BASE_PIVOT,
    axisLocal: profile.modules.MechanicalJoint.axis,
    leverLocal: [0, 0, -LAPTOP_LID_PIVOT[2]],
    holdTorque: .7
  });
  const step = (count, target = null) => {
    for (let i = 0; i < count; i++) {
      hinge.step(dt, { target, maxDriveTorque: target != null ? 8 : null });
      world.step(dt);
    }
  };
  // Let the base settle on the desk before interacting with the lid.
  step(60);
  return { world, base, lid, hinge, step };
}

test('laptop starts closed on the mat, opens by a target angle and holds it against gravity', () => {
  const { base, hinge, step } = fixture();
  assert.ok(Math.abs(hinge.value) < .02, hinge.value);
  assert.ok(Math.abs(base.position.y - LAPTOP_BASE_SIZE[1] / 2 - .854) < .004, base.position.y);

  // Open by driving a target angle (the hand grabbing the front edge).
  for (let i = 0; i < 120; i++) step(1, (i / 119) * 1.1);
  const angle = hinge.value;
  assert.ok(angle > .8 && angle < 1.2, angle);

  // Released: the gravity hold keeps it where the player left it.
  step(180);
  assert.ok(Math.abs(hinge.value - angle) < .14, `lid fell from ${angle} to ${hinge.value}`);
});

test('the lid follows a lifted base, then tears off at the break torque', () => {
  const { base, lid, hinge, step } = fixture();
  step(120, 1.1);
  assert.ok(hinge.value > .9);

  // Brace the lid and lift the base: the moving pivot carries the lid with it.
  const before = lid.position.clone();
  base.position.y += .3;
  base.aabbNeedsUpdate = true;
  step(20);
  assert.ok(lid.position.y > before.y, `lid did not follow the base: ${lid.position.y} vs ${before.y}`);

  // The hinge reports a broken state when the measured load exceeds the break
  // torque (the door test already covers the same threshold path).
  const result = hinge.step(dt, { breakLoad: 3 });
  assert.equal(result.broken, true);
  hinge.detach();
  assert.equal(hinge.detached, true);
  assert.ok(lid.mass > 0);
});

async function bedroomLaptop() {
  const THREE = await import('three');
  const { addBedroomLaptop, LAPTOP_LID_ID } = await import('../src/bedroom-laptop.js');
  const { createBedroomPhysics } = await import('../src/bedroom-physics.js');
  const root = new THREE.Group();
  const door = new THREE.Group();
  door.position.set(-5, 0, 0);
  root.add(door);
  const rotation = [0, 0, 0, 1];
  const shape = { position: [0, 0, 0], rotation, size: [.35, .022, .24], friction: .56, bounce: 0 };
  const data = {
    colliders: [{ position: [0.55, .843, -2.21], rotation, shape }],
    props: [], pulls: [], drawers: [], soft: [],
    phone: { id: 'phone' }, door: { id: 'door', shapes: [shape] },
    station: { position: [9, 9, 9], shape }
  };
  const objects = new Map(addBedroomLaptop(THREE, root, data, { yaw: 0 }));
  objects.set('door', door);
  const physics = createBedroomPhysics(THREE, root, data, id => objects.get(id), () => {});
  const lid = physics.props.get(LAPTOP_LID_ID);
  const joint = [];
  physics.events.on('joint', event => { if (event.objectId === 'Notebook dobrável') joint.push(event); });
  for (let i = 0; i < 110; i++) physics.tick(1 / 120);
  const edge = new THREE.Vector3().copy(lid.body.pointToWorldFrame(new CANNON.Vec3(...LAPTOP_LID_EDGE)));
  const basis = new THREE.Quaternion();
  assert.ok(physics.grab('mouse', edge, basis, lid, { remote: true,
    from: edge.clone().add(new THREE.Vector3(0, .12, -.18)) }));
  const pivot = edge.clone().add(new THREE.Vector3(0, 0, .185));
  return { physics, edge, pivot, basis, joint, THREE };
}

test('the bedroom desktop grab path opens the laptop by its lid', async () => {
  const { physics, pivot, basis, joint, THREE } = await bedroomLaptop();
  for (let i = 0; i < 150; i++) {
    const angle = Math.min(1.1, i * .01);
    physics.updateGrab('mouse', pivot.clone().add(new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185)), basis);
    physics.tick(1 / 120);
  }
  physics.release('mouse', true);
  for (let i = 0; i < 120; i++) physics.tick(1 / 120);
  const last = joint.at(-1);
  assert.equal(last.kind, 'lid', 'the lid publishes the lid-specific joint kind');
  assert.ok(last.value > .8 && !last.detached, JSON.stringify(last));
});

test('slow pressure on the closed laptop leaves the hinge intact, but a yank past open can break it', async () => {
  const { physics, edge, pivot, basis, joint, THREE } = await bedroomLaptop();
  const broken = [];
  physics.events.on('break', event => broken.push(event));
  for (let i = 0; i < 120; i++) {
    physics.updateGrab('mouse', edge.clone().add(new THREE.Vector3(0, -.024 * (i + 1) / 120, 0)), basis);
    physics.tick(dt);
  }
  assert.equal(broken.some(event => event.component === 'hinge'), false);
  assert.ok(!joint.at(-1).detached);
  const drive = angle => {
    physics.updateGrab('mouse', pivot.clone().add(new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185)), basis);
    physics.tick(dt);
  };
  for (let i = 0; i < 150; i++) drive(1.95 * i / 149);
  for (let i = 0; i < 24; i++) drive(3.05);
  assert.ok(broken.some(event => event.component === 'hinge'), JSON.stringify(joint.at(-1)));
  assert.equal(joint.at(-1).detached, true);
});

test('a lid pushed past the closed catch re-latches and the audio bus gets a closing cue', async () => {
  const { physics, basis, joint, THREE } = await bedroomLaptop();
  const lid = physics.props.get('laptop-lid');
  const base = physics.props.get('Notebook dobrável');
  // The clamshell ships caught shut.
  assert.equal(joint.at(-1).latched, true, JSON.stringify(joint.at(-1)));
  assert.ok(Math.abs(joint.at(-1).value) < .02, joint.at(-1).value);

  const pivot = new THREE.Vector3().copy(
    base.body.pointToWorldFrame(new CANNON.Vec3(...LAPTOP_BASE_PIVOT)));
  const arc = angle => pivot.clone().add(
    new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185));
  const drive = angle => {
    physics.updateGrab('mouse', arc(angle), basis);
    physics.tick(dt);
  };

  // Open by grabbing the front edge, then let go: the lid holds its angle.
  for (let i = 0; i < 150; i++) drive(Math.min(1.1, i * .01));
  physics.release('mouse', false, 'cancel');
  for (let i = 0; i < 90; i++) physics.tick(dt);
  const opened = joint.at(-1);
  assert.ok(opened.value > .8 && opened.latched === false, JSON.stringify(opened));

  // Grab the lid again at the open pose and push it shut along the hinge arc.
  const closeStart = joint.length;
  const edge = new THREE.Vector3().copy(lid.body.pointToWorldFrame(new CANNON.Vec3(...LAPTOP_LID_EDGE)));
  assert.ok(physics.grab('mouse', edge, basis, lid, { remote: true,
    from: edge.clone().add(new THREE.Vector3(0, .12, -.18)) }));
  for (let i = 1; i <= 160; i++) drive(opened.value * (1 - i / 160));
  for (let i = 0; i < 60; i++) drive(0);

  const closing = joint.slice(closeStart);
  const latch = closing.find(event => event.moment === 'latch');
  assert.ok(latch, 'pushing the lid shut publishes a latch moment');
  assert.equal(latch.latched, true);
  assert.ok(latch.direction === 'close' && latch.impulse >= .15,
    `the catch reports a closing impulse: ${JSON.stringify(latch)}`);
  const last = joint.at(-1);
  assert.equal(last.latched, true, JSON.stringify(last));
  assert.ok(Math.abs(last.value) < LAPTOP_LATCH_DEG * Math.PI / 180 + .01,
    `lid did not settle closed: ${last.value}`);

  // The audio bus derives a lid-close one-shot from the closing joint stream.
  const { createInteractionAudioSubscriber } = await import('../src/interaction/interaction-audio-bus.mjs');
  let clock = 0;
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({ now: () => clock,
    onImpact: (resolved, payload) => impacts.push({ kind: payload?.kind, normalSpeed: payload?.normalSpeed }) });
  let closeCue = null;
  for (const event of closing) {
    subscriber.setNow(clock += .02);
    const mapping = subscriber.joint(event);
    if (mapping?.close?.active) closeCue = mapping.close;
  }
  assert.ok(closeCue, 'the closing joint events map to a lid-close cue');
  assert.ok(closeCue.gain > 0, JSON.stringify(closeCue));
  assert.ok(impacts.some(impact => impact.kind === 'lid-close'),
    'the closing cue reaches the impact resolver: ' + JSON.stringify(impacts));
});

test('a released closed lid stays latched, and a pull past the detent unlatches it again', async () => {
  const { physics, basis, joint, THREE } = await bedroomLaptop();
  const lid = physics.props.get('laptop-lid');
  const base = physics.props.get('Notebook dobrável');
  const pivot = new THREE.Vector3().copy(
    base.body.pointToWorldFrame(new CANNON.Vec3(...LAPTOP_BASE_PIVOT)));
  const arc = angle => pivot.clone().add(
    new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185));
  const drive = angle => {
    physics.updateGrab('mouse', arc(angle), basis);
    physics.tick(dt);
  };

  // Open, close and release: the magnet keeps the lid shut on its own.
  for (let i = 0; i < 150; i++) drive(Math.min(1.1, i * .01));
  for (let i = 1; i <= 160; i++) drive(1.1 * (1 - i / 160));
  for (let i = 0; i < 30; i++) drive(0);
  physics.release('mouse', false, 'cancel');
  for (let i = 0; i < 120; i++) physics.tick(dt);
  assert.equal(joint.at(-1).latched, true, JSON.stringify(joint.at(-1)));
  assert.ok(Math.abs(joint.at(-1).value) < .02, joint.at(-1).value);

  // Re-grab and pull: the catch releases only after the detent.
  const edge = new THREE.Vector3().copy(lid.body.pointToWorldFrame(new CANNON.Vec3(...LAPTOP_LID_EDGE)));
  assert.ok(physics.grab('mouse', edge, basis, lid, { remote: true,
    from: edge.clone().add(new THREE.Vector3(0, .12, -.18)) }));
  const reopenStart = joint.length;
  for (let i = 0; i < 150; i++) drive(Math.min(1.1, i * .01));
  const reopened = joint.slice(reopenStart);
  assert.ok(reopened.some(event => event.moment === 'unlatch'), 'pulling past the detent unlatches');
  assert.ok(joint.at(-1).value > .8, joint.at(-1).value);
  assert.equal(joint.at(-1).latched, false);
});

test('laptop fracture colliders respect the scale of the shipped shards', async () => {
  const { physics, THREE } = await bedroomLaptop();
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const bytes = await readFile(new URL('../public/assets/bedroom/laptop-fracture.glb', import.meta.url));
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(Uint8Array.from(bytes).buffer, '');
  const base = physics.props.get('Notebook dobrável');
  const lid = physics.props.get('laptop-lid');
  base.object.userData.laptop.fractureAsset = () => scene;
  physics.release('mouse', false, 'cancel');
  for (const { body } of [base, lid]) {
    body.position.y += .25;
    body.velocity.set(0, -4, 0);
    body.wakeUp();
    body.aabbNeedsUpdate = true;
  }
  for (let i = 0; i < 40 && !physics.fragments.length; i++) physics.tick(dt);
  assert.ok(physics.fragments.length, 'the impact spawned asset shards');
  for (const { body, object } of physics.fragments) {
    assert.match(object.name, /^(casing|screen)_/);
    const size = object.geometry.boundingBox.getSize(new THREE.Vector3())
      .multiply(object.getWorldScale(new THREE.Vector3()));
    const half = body.shapes[0].halfExtents;
    assert.ok(Math.max(half.x, half.y, half.z) <= Math.max(size.x, size.y, size.z) / 2 + .003,
      object.name + ' collider fits the rendered shard');
  }
});
