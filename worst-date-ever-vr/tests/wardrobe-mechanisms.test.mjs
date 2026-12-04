import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { interactableProfile } from '../src/interaction/profiles.mjs';

const shape = size => ({ position: [0, 0, 0], rotation: [0, 0, 0, 1], size, sphere: false, friction: .56, bounce: .05 });

function wardrobeBedroom() {
  const root = new THREE.Group();
  const doorLeaf = new THREE.Group();
  const doorLeft = new THREE.Group();
  const doorRight = new THREE.Group();
  const drawer = new THREE.Group();
  const shirt = new THREE.Group();
  const roomDoor = new THREE.Group();
  doorLeft.position.set(1.58, 1, -1.85);
  doorRight.position.set(2.2, 1, -1.85);
  drawer.position.set(1.58, .1, -1.55);
  shirt.position.set(1.58, .6, -1.85);
  roomDoor.position.set(-1, 0, 0);
  root.add(doorLeft, doorRight, drawer, shirt, roomDoor);

  const data = {
    colliders: [], soft: [], props: [], pulls: [], drawers: [],
    phone: { id: 'phone' },
    door: { id: 'wde_187', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([1, 1, 1]) }
  };
  const wardrobe = {
    physics: {
      contents: [
        { id: 'wardrobe-shirt-1', profileId: 'wardrobe-shirt-1', size: [.24, .07, .18], position: [0, 0, 0], rotation: [0, 0, 0, 1], object: shirt }
      ],
      doors: [
        { id: 'wardrobe-door-left', object: doorLeft, axis: [0, 1, 0], pivot: [1.58, 1, -1.85], baseQuaternion: [0, 0, 0, 1], limitsDeg: [-95, 0] },
        { id: 'wardrobe-door-right', object: doorRight, axis: [0, 1, 0], pivot: [2.2, 1, -1.85], baseQuaternion: [0, 0, 0, 1], limitsDeg: [0, 95] }
      ],
      drawer: { id: 'wardrobe-drawer', object: drawer, axis: [0, 0, 1], basePosition: [1.58, .1, -1.55], baseQuaternion: [0, 0, 0, 1], travel: .46 }
    }
  };
  const physics = createBedroomPhysics(THREE, root, data, id => (id === 'wde_187' ? roomDoor : null),
    () => {}, () => new THREE.Vector3(), { strict: true, wardrobe });
  return { physics, shirt, doorLeft, doorRight, drawer };
}

test('wardrobe contents become grabbable props and doors/drawer get mechanisms', () => {
  const { physics, shirt } = wardrobeBedroom();
  const prop = physics.props.get('wardrobe-shirt-1');
  assert.ok(prop, 'wardrobe content is a physics prop');
  assert.equal(prop.body.type, CANNON.Body.DYNAMIC);
  assert.equal(prop.body.userData.profileId, 'wardrobe-shirt-1');
  assert.ok(prop.profile.modules.GrabProfile, 'content is grabbable');

  const kinds = physics.wardrobeMechanisms.map(item => item.kind).sort();
  assert.deepEqual(kinds, ['hinge', 'hinge', 'slider']);

  // The content settles (no tunneling) over a second of simulation.
  for (let i = 0; i < 120; i++) physics.tick(1 / 120);
  assert.ok(prop.body.position.y > -1, `content fell to ${prop.body.position.y}`);
});

test('wardrobe content profiles resolve, validate and are soft cloth', () => {
  for (const id of ['wardrobe-shirt-1', 'wardrobe-hanging-shirt-2', 'wardrobe-shoe-box', 'wardrobe-hat', 'wardrobe-scarf', 'wardrobe-storage-box-1']) {
    const profile = interactableProfile(id);
    assert.equal(profile.scene, 'bedroom', id);
    assert.ok(profile.modules.GrabProfile.enabled, `${id} grabbable`);
  }
  assert.equal(interactableProfile('wardrobe-shirt-1').modules.PhysicsBody.material, 'cloth');
  assert.equal(interactableProfile('wardrobe-shoe-box').modules.PhysicsBody.material, 'paper');
  assert.equal(interactableProfile('wardrobe-storage-box-1').modules.Container.kind, 'box');
});

async function shippedWardrobe() {
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const { createWardrobe } = await import('../src/bedroom-wardrobe.js');
  const bytes = await readFile(new URL('../public/assets/bedroom/wardrobe_2door.glb', import.meta.url));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(bytes).buffer, '');
  const root = new THREE.Group(), roomDoor = new THREE.Group();
  roomDoor.position.set(-5, 0, 0);
  root.add(roomDoor);
  const data = {
    colliders: [], soft: [], props: [], pulls: [], drawers: [],
    phone: { id: 'phone' }, door: { id: 'wde_187', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([1, 1, 1]) }
  };
  const wardrobe = createWardrobe(THREE, root, data, gltf);
  const physics = createBedroomPhysics(THREE, root, data, () => roomDoor, () => {}, undefined, { wardrobe });
  return { wardrobe, physics };
}

test('the shipped wardrobe starts quiet with clear contents and closed mechanisms', async () => {
  const { wardrobe, physics } = await shippedWardrobe();
  const bodies = wardrobe.physics.contents.map(({ id }) => physics.props.get(id).body);
  const starts = bodies.map(body => body.position.clone());
  for (let i = 0; i < 600; i++) {
    physics.tick(1 / 120);
    bodies.forEach((body, index) => assert.ok(body.position.distanceTo(starts[index]) <= .02,
      body.userData.interactionId + ' moved ' + body.position.distanceTo(starts[index])));
    for (const item of physics.wardrobeMechanisms) assert.ok(Math.abs(item.mech.value) < .003, item.id + ' ' + item.mech.value + ' at step ' + i);
  }
  assert.ok(bodies.every(body => body.sleepState === CANNON.Body.SLEEPING));
  assert.ok(physics.wardrobeMechanisms.filter(item => item.kind === 'hinge').every(item =>
    Math.abs(item.body.shapeOffsets[0].x) > .25));
  const drawer = physics.wardrobeMechanisms.find(item => item.kind === 'slider');
  assert.ok(drawer.body.shapeOffsets.some(offset => offset.z < -.2));
  for (const body of bodies) body.wakeUp();
  for (let i = 0; i < 60; i++) physics.tick(1 / 120);
  bodies.forEach((body, index) => assert.ok(body.position.distanceTo(starts[index]) <= .02,
    body.userData.interactionId + ' moved after waking ' + body.position.distanceTo(starts[index])));
});

test('the two mouse handles bind by authored ID and start at the current hinge angle', async () => {
  const { wardrobe, physics } = await shippedWardrobe();
  const { bindWardrobeControls } = await import('../src/bedroom-wardrobe.js');
  bindWardrobeControls(wardrobe, physics.wardrobeMechanisms);
  for (const { id, doorHandle } of wardrobe.doors.values()) {
    const entry = physics.wardrobeMechanisms.find(item => item.id === id);
    const direction = id.endsWith('left') ? -1 : 1;
    entry.mech.state.value = direction * .4;
    doorHandle.begin({ x: 0 });
    assert.ok(Math.abs(entry.target - direction * .4) < 1e-6);
    doorHandle.drag({ x: direction * .2 });
    assert.ok(direction * entry.target > .4);
    for (let i = 0; i < 90; i++) physics.tick(1 / 120);
    assert.ok(direction * entry.mech.value > .55, 'the drag moves the leaf');
    doorHandle.end();
    assert.equal(entry.target, null);
  }
});

test('the shipped wardrobe handle can be grabbed and driven around its hinge', async () => {
  const { physics } = await shippedWardrobe();
  const id = 'wardrobe-door-left';
  const prop = physics.props.get(id);
  const door = physics.wardrobeMechanisms.find(item => item.id === id);
  assert.ok(prop);
  const bodyRotation = new THREE.Quaternion().copy(prop.body.quaternion);
  const point = new THREE.Vector3(...prop.def.gripZones[0].local_position_m)
    .applyQuaternion(bodyRotation).add(prop.body.position);
  const from = point.clone().add(new THREE.Vector3(0, 0, .06).applyQuaternion(bodyRotation));
  assert.equal(physics.catchTarget('controller-left', point, from), prop);
  assert.ok(physics.grab('controller-left', point, bodyRotation, prop, { from }));
  assert.equal(physics.hand.get('controller-left').grip.zone, 'handle');
  const pivot = new THREE.Vector3().copy(door.body.position);
  const target = point.clone().sub(pivot).applyAxisAngle(new THREE.Vector3(0, 1, 0), -.85).add(pivot);
  for (let i = 0; i < 120; i++) {
    physics.updateGrab('controller-left', target, bodyRotation);
    physics.tick(1 / 120);
  }
  assert.ok(door.mech.value < -.65, 'moving the grip opens the leaf');
  assert.ok(new THREE.Vector3().copy(prop.body.position).distanceTo(prop.object.getWorldPosition(new THREE.Vector3())) < .001);
  physics.release('controller-left', false);
  assert.equal(door.target, null);
});
