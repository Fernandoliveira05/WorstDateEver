import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { extractFurniture } from '../src/bedroom-furniture.js';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { bedroomGripZones } from '../src/bedroom-grips.mjs';

const dt = 1 / 120;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const shape = (size, position = [0, 0, 0]) => ({
  position, rotation: [0, 0, 0, 1], size, friction: .65, bounce: .035
});

function chairDef() {
  const root = new THREE.Group();
  const chair = new THREE.Group();
  chair.name = 'Cadeira_Escritorio';
  chair.position.set(0, 1, 0);
  root.add(chair);
  const [entry] = extractFurniture(THREE, root);
  assert.equal(entry.def.id, 'desk-chair');
  return entry.def;
}

function chairPhysics(def) {
  const root = new THREE.Group();
  const object = new THREE.Group();
  object.name = def.id;
  object.position.set(0, 1, 0);
  root.add(object);
  const door = new THREE.Group();
  door.position.set(-4, 0, 0);
  root.add(door);
  const phone = new THREE.Group();
  phone.position.set(2, 1, 0);
  root.add(phone);
  const nodes = { [def.id]: object, wde_187: door, wde_51: phone };
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [], soft: [], garments: [],
    props: [def], pulls: [], drawers: [],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', handle: 'wde_36', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([.1, .1, .1]) },
    monitor: '__monitor'
  }, id => nodes[id], () => {}, undefined, { strict: true });
  return { physics, prop: physics.props.get(def.id) };
}

test('desk chair two-hand zones stay on the backrest panel', () => {
  const def = chairDef();
  const backrest = def.shapes
    .filter(({ size }) => size[1] > .25 && size[2] < Math.min(size[0], size[1]) * .5)
    .sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0];
  assert.ok(backrest, 'chair has a tall, thin backrest collider');
  const zones = bedroomGripZones(def);
  assert.ok(zones, 'bedroomGripZones returns desk-chair zones');
  const left = zones.find(zone => zone.zone_id === 'back-left');
  const right = zones.find(zone => zone.zone_id === 'back-right');
  assert.ok(left && right, 'both two-hand backrest zones exist');
  assert.ok(['either', 'secondary'].includes(left.two_hand_role));
  assert.ok(['either', 'secondary'].includes(right.two_hand_role));
  const anchor = zone => vec(...zone.local_position_m);
  const top = backrest.position[1] + backrest.size[1] / 2;
  for (const zone of [left, right]) {
    const point = anchor(zone);
    assert.ok(Math.abs(point.y - top) < .02, `${zone.zone_id} y ${point.y} vs backrest top ${top}`);
    assert.ok(Math.abs(point.z - backrest.position[2]) < .02, `${zone.zone_id} z ${point.z}`);
  }
  assert.ok(Math.abs(anchor(left).x - backrest.position[0]) > backrest.size[0] * .35);
  assert.ok(Math.abs(anchor(right).x - backrest.position[0]) > backrest.size[0] * .35);
  assert.ok(anchor(right).x - anchor(left).x > .3, 'hands are on opposite sides of the backrest');
});

test('a second hand joins a held desk chair and both hands keep it while lifting', () => {
  const def = chairDef();
  const { physics, prop } = chairPhysics(def);
  const q = new THREE.Quaternion();
  const local = zoneId => {
    const zone = prop.def.gripZones.find(item => item.zone_id === zoneId);
    return vec(...zone.local_position_m).applyQuaternion(q).add(vec().copy(prop.body.position));
  };
  const right = local('back-right');
  const left = local('back-left');
  const events = [];
  physics.events.on('grab', event => events.push(['grab', event.hand, event.hands]));
  physics.events.on('release', event => events.push(['release', event.hand, event.hands, event.reason]));

  assert.equal(physics.grab('right', right, q, prop), true);
  assert.equal(physics.grab('left', left, q, prop), true);
  assert.deepEqual(events, [['grab', 'right', 1], ['grab', 'left', 2]]);
  assert.equal(prop.held, 'right');
  assert.equal(physics.hand.size, 2);
  assert.equal(physics.hand.get('right').partner, physics.hand.get('left'));
  assert.equal(physics.hand.get('left').partner, physics.hand.get('right'));

  const start = vec().copy(prop.body.position);
  const up = vec(0, .2, 0);
  for (let frame = 1; frame <= 120; frame++) {
    const offset = up.clone().multiplyScalar(frame / 120);
    physics.updateGrab('right', right.clone().add(offset), q);
    physics.updateGrab('left', left.clone().add(offset), q);
    physics.tick(dt);
  }
  assert.equal(physics.hand.size, 2, 'both hands remain attached while moving');
  assert.equal(prop.held, 'right');
  assert.ok(physics.hand.get('right').partner && physics.hand.get('left').partner);
  assert.ok(prop.body.position.y > start.y + .1, 'the chair follows both hands upward');

  // Releasing the driving hand keeps the other hand holding the chair.
  assert.equal(physics.release('right', false), true);
  assert.equal(prop.held, 'left');
  assert.equal(physics.hand.size, 1);
  assert.equal(physics.hand.get('left').partner, null);
});
