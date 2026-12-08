import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { driveBody, holdDriveOptions } from '../src/interaction/body-drive.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';

const dt = 1 / 120;
const vec = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);

// A support container carries the weight of its loose contents through the
// contact solver. The hold drive must compensate that carried mass as well as
// its own, otherwise the plate sags (and a loaded plate cannot be carried).
test('a held support container compensates the mass of its contents', () => {
  const world = new CANNON.World({ gravity: vec(0, -9.81, 0) });
  world.solver.iterations = 12;
  const plate = new CANNON.Body({
    mass: .23, position: vec(0, 1, 0),
    shape: new CANNON.Box(vec(.101, .014, .101))
  });
  world.addBody(plate);
  const contents = [-.047, 0, .047].map((x, index) => {
    const body = new CANNON.Body({
      mass: .035, position: vec(x, 1.024, (index % 2 - .5) * .048),
      shape: new CANNON.Box(vec(.0175, .0085, .015))
    });
    world.addBody(body);
    return body;
  });
  const profile = interactableProfile('wde_106');
  const drive = holdDriveOptions(profile, plate.mass, world.gravity, 1, .8);
  const carriedMass = plate.mass + contents.reduce((sum, body) => sum + body.mass, 0);
  let sag = 0;
  for (let i = 0; i < 240; i++) {
    // Hold the plate at its starting height while the biscuits settle onto it.
    driveBody(plate, vec(0, 1, 0), new CANNON.Quaternion(), { ...drive, load: carriedMass - plate.mass });
    world.step(dt);
    if (i > 30) sag = Math.max(sag, Math.abs(plate.position.y - 1));
  }
  assert.ok(sag < .01, `loaded plate sagged ${(sag * 1000).toFixed(1)} mm`);
  for (const body of contents) assert.ok(body.position.y > .95, 'a biscuit fell off the plate');
});

// Contents fall asleep while a container rests. If the hand lifts the container
// without waking them, the solver treats the sleeping blocks as static and the
// container is pinned. bedroom-physics wakes them every step while carrying.
test('lifting a resting container wakes its sleeping contents', () => {
  const root = new THREE.Group();
  const door = new THREE.Group();
  const basket = new THREE.Group();
  door.position.set(5, 1, 5);
  basket.position.set(0, .19, 0);
  root.add(door, basket);
  const shape = (size, position = [0, 0, 0]) => ({ size, position, rotation: [0, 0, 0, 1] });
  const data = {
    colliders: [{
      profileId: 'room-structure', position: [0, -.05, 0], rotation: [0, 0, 0, 1],
      shape: { ...shape([4, .1, 4]), friction: .6, bounce: .03 }
    }],
    props: [{ id: 'laundry-basket', shapes: [shape([.364, .285, .325])] }],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: [], soft: [], garments: []
  };
  const nodes = { 'laundry-basket': basket };
  const physics = createBedroomPhysics(THREE, root, data,
    id => nodes[id] ?? door, () => {}, undefined, { strict: true, seedContents: true });
  const prop = physics.props.get('laundry-basket');
  assert.ok(prop, 'basket prop exists');
  const contents = prop.profile.modules.Container.contents.map(id => physics.props.get(id));

  // Let the basket settle on the floor and the blocks fall asleep.
  for (let i = 0; i < 180; i++) physics.tick(dt);
  assert.ok(contents.some(body => body.body.sleepState === CANNON.Body.SLEEPING),
    'at least one block should be asleep before the lift');

  const body = prop.body;
  const contact = new THREE.Vector3(body.position.x, body.position.y + .14, body.position.z);
  const wrist = contact.clone().add(new THREE.Vector3(0, .20, 0));
  const rotation = new THREE.Quaternion();
  assert.ok(physics.physicalHands.setPose('right', wrist, rotation, 0, wrist));
  assert.ok(physics.grab('right', contact, rotation, prop, { contact, from: wrist, wrist }));
  const startY = body.position.y;
  for (let i = 0; i < 90; i++) {
    physics.physicalHands.setPose('right', wrist.clone().add(new THREE.Vector3(0, .30 * i / 90, 0)),
      rotation, i * dt, wrist);
    physics.updateGrab('right', contact.clone().add(new THREE.Vector3(0, .30 * i / 90, 0)), rotation);
    physics.tick(dt);
  }
  assert.ok(body.position.y > startY + .15,
    `basket should lift with its contents (moved ${((body.position.y - startY) * 100).toFixed(1)} cm)`);
});
