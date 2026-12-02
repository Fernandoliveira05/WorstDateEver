import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SEAT_SLIDE, createBedroomPhysics } from '../src/bedroom-physics.js';
import { approachPoint } from '../src/hand-grab.mjs';
import { gripSurface } from '../src/grip-pose.mjs';
import { bedroomGripZones } from '../src/bedroom-grips.mjs';

const scenePath = new URL('../public/assets/bedroom/scene.json', import.meta.url);
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
const byId = new Map(scene.props.map(def => [def.id, def]));

const shape = (size, extra = {}) => ({
  position: [0, 0, 0], rotation: [0, 0, 0, 1], size,
  sphere: false, friction: .56, bounce: .05, ...extra
});

const DIRECTIONS = {
  '+x': new THREE.Vector3(1, 0, 0),
  '-x': new THREE.Vector3(-1, 0, 0),
  '+z': new THREE.Vector3(0, 0, 1),
  '-z': new THREE.Vector3(0, 0, -1),
  top: new THREE.Vector3(0, 1, 0)
};
const DIRECTION_NAMES = Object.keys(DIRECTIONS);

function physicsFor(def, { pull = null, drawer = null, phoneId = '__phone' } = {}) {
  const root = new THREE.Group();
  const nodes = {};
  const object = new THREE.Group();
  object.name = def.id;
  object.position.set(0, 1, 0);
  if (def.id === 'wde_78') {
    // Match the real "Alça curva" mesh: x -0.080..-0.037, y -0.036..0.046.
    const handle = new THREE.Mesh(new THREE.BoxGeometry(.043, .081, .014));
    handle.name = 'Alça curva';
    handle.position.set(-.0585, .005, 0);
    object.add(handle);
  }
  object.updateMatrixWorld(true);
  nodes[def.id] = object;
  root.add(object);

  const door = new THREE.Group();
  door.position.set(-4, 0, 0);
  nodes.door = door;
  root.add(door);
  const phone = new THREE.Group();
  phone.position.set(2, 1, 0);
  nodes.__phone = phone;
  root.add(phone);

  const drawers = [];
  if (drawer) {
    const group = new THREE.Group();
    group.name = drawer.id;
    nodes[drawer.id] = group;
    root.add(group);
    drawers.push(drawer);
  }

  const data = {
    colliders: [], soft: [], garments: [],
    props: [def],
    pulls: pull ? [pull] : [],
    drawers,
    phone: { id: phoneId },
    door: { id: 'door', handle: 'wde_36', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([.1, .1, .1]) },
    monitor: '__monitor'
  };
  return createBedroomPhysics(THREE, root, data, id => nodes[id], () => {});
}

function surfacePoint(body, direction) {
  const center = new THREE.Vector3().copy(body.position);
  const surface = gripSurface(THREE, body);
  let high = .05;
  while (surface(center.clone().addScaledVector(direction, high)) < 0 && high < 2) high *= 2;
  let low = 0;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (surface(center.clone().addScaledVector(direction, middle)) > 0) high = middle;
    else low = middle;
  }
  return center.addScaledVector(direction, (low + high) / 2);
}

// Right hand: +X thumb, +Y palmar, +Z toward the wrist. The palm faces the
// surface (palmar = -direction); the wrist extends along a tangent.
function handBasis(direction) {
  const palm = direction.clone().negate();
  // A natural sideways reach keeps the forearm level along the surface; a
  // top-down reach extends the wrist horizontally across the object.
  const tangent = Math.abs(direction.x) > .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const wrist = tangent.sub(palm.clone().multiplyScalar(tangent.dot(palm))).normalize();
  const thumb = new THREE.Vector3().crossVectors(palm, wrist).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, palm, wrist));
}

const wrap = 'wrap', rim = 'rim', hook = 'hook', support = 'support', precision = 'precision';

function expected(id, direction, tracked) {
  if (id === 'wde_51') return rim;
  if (id === 'wde_53') return direction === 'top' ? hook : wrap;
  if (id === 'wde_55') return wrap;
  if (/^wde_(5[7-9]|6[0-9]|7[0-6])$/.test(id)) return wrap;
  if (id === 'wde_77') return support;
  if (id === 'wde_78') return direction === '-x' ? hook : wrap;
  if (id === 'wde_106') return direction === 'top' ? support : rim;
  if (id === 'wde_131' || id === 'wde_132' || id === 'wde_136') return rim;
  if (id === 'wde_133' || id === 'wde_134') return precision;
  if (id === 'wde_135' || id === 'wde_137' || id === 'wde_138' || id === 'wde_150') return wrap;
  throw new Error('no expected grip for ' + id);
}

const rows = [];
const mm = value => (value * 1000).toFixed(1);

function exercise(def, directionName, tracked) {
  const direction = DIRECTIONS[directionName];
  const physics = physicsFor(def);
  const prop = physics.props.get(def.id);
  assert.ok(prop, `${def.id} was not built`);
  const initial = new THREE.Vector3().copy(prop.body.position);

  const surface = surfacePoint(prop.body, direction);
  const palm = surface.clone().addScaledVector(direction, .025);
  const basis = handBasis(direction);
  const wrist = palm.clone().addScaledVector(
    new THREE.Vector3(0, 0, 1).applyQuaternion(basis), .06);
  const mode = tracked ? 'tracked' : 'controller';

  const grabbed = tracked
    ? physics.grab('right', palm, basis, prop, { contact: palm, from: approachPoint(palm, basis, 'right'), wrist })
    : physics.grab('right', palm, basis, prop, { contact: surface, from: palm });
  assert.equal(grabbed, true, `${def.name} ${def.id} ${directionName} ${mode} did not grab`);

  const held = physics.hand.get('right');
  assert.ok(held, 'grab did not create a hold');
  const grip = held.grip;
  const wanted = expected(def.id, directionName, tracked);
  assert.equal(grip.profile, wanted,
    `${def.name} ${def.id} ${directionName} ${mode} chose ${grip.profile} (${grip.zone}) instead of ${wanted}`);

  let anchorGap = 0, seatError = 0, seatAngle = 0, jump = 0;
  if (tracked) {
    physics.updateGrab('right', palm, basis);
    for (let i = 0; i < 60; i++) physics.tick(1 / 120);
    const pose = physics.handOnObject('right', { position: wrist.clone(), orientation: basis, tracked: {} });
    assert.equal(pose.heldBody, prop.body, 'tracked hand lost the object');
    assert.equal(pose.preset, grip.profile, 'tracked hand preset does not match the grip');
    seatError = pose.position.distanceTo(wrist);
    seatAngle = pose.orientation.angleTo(basis) * 180 / Math.PI;
    jump = prop.body.position.distanceTo(initial);
    // The prop turns fully into the grip and slides at most SEAT_SLIDE; the
    // drawn hand snaps the rest (within the snap reach of handOnObject).
    assert.ok(seatAngle < 20, `seat rotation error ${seatAngle.toFixed(1)} deg`);
    assert.ok(jump <= SEAT_SLIDE + .006, `object slid ${mm(jump)} mm while seating`);
    assert.ok(seatError < .19, `drawn wrist ${mm(seatError)} mm from the real wrist`);
  }

  const rotation = new THREE.Quaternion().copy(prop.body.quaternion);
  const position = new THREE.Vector3().copy(prop.body.position);
  const anchor = grip.anchor.clone().applyQuaternion(rotation).add(position);
  anchorGap = gripSurface(THREE, prop.body)(anchor);
  // Keys and notebook zones follow the visible model, which differs from the
  // collider by up to 2.4 cm; everything else sits on the collider.
  const tolerance = def.id === 'wde_133' || def.id === 'wde_131' ? .026 : .015;
  assert.ok(Math.abs(anchorGap) <= tolerance,
    `${def.name} anchor is ${mm(anchorGap)} mm from the collider surface`);

  // Palmar normal of the grip and the direction from the wrist toward the
  // anchor. A real hold faces the edge it closes around.
  const orientation = rotation.clone().multiply(grip.orientation);
  const palmNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation).normalize();
  const gripWrist = grip.position.clone().applyQuaternion(rotation).add(position);
  const towardAnchor = anchor.clone().sub(gripWrist).normalize();
  const facing = palmNormal.dot(towardAnchor);
  assert.ok(facing > .15,
    `${def.name} ${directionName} ${mode} palm faces ${facing.toFixed(2)} of the anchor`);

  rows.push({ name: def.name, id: def.id, direction: directionName, mode, zone: grip.zone ?? '-',
    profile: grip.profile, anchorGap: Math.abs(anchorGap), seatError, seatAngle, jump, facing });
  physics.release('right', false);
}

function exerciseObject(def, { directions = DIRECTION_NAMES } = {}) {
  test(`${def.name} (${def.id}) holds from every approach with both hands`, () => {
    for (const direction of directions)
      for (const tracked of [false, true])
        exercise(def, direction, tracked);
  });
}

const ids = [
  'wde_51', 'wde_53', 'wde_55', 'wde_77', 'wde_78', 'wde_106', 'wde_131',
  'wde_132', 'wde_133', 'wde_134', 'wde_135', 'wde_136', 'wde_137', 'wde_138', 'wde_150'
];
for (let id = 57; id <= 76; id++) ids.push('wde_' + id);

for (const id of ids) exerciseObject(byId.get(id));

test('every bedroom rigid prop has authored zones', () => {
  for (const id of ids) {
    const zones = bedroomGripZones(byId.get(id));
    assert.ok(zones?.length, `${id} has no authored zones`);
    for (const zone of zones) {
      assert.equal(zone.local_position_m.length, 3);
      assert.equal(zone.local_normal.length, 3);
      assert.equal(zone.local_tangent.length, 3);
      assert.ok(zone.approach_half_angle_deg >= (zone.zone_id === 'handle' ? 80 : 100), `${zone.zone_id} approach cone too narrow`);
      assert.ok(zone.left_hand_allowed && zone.right_hand_allowed);
    }
  }
});

test('the bedroom phone reuses the PROP-013 runtime rail zones', () => {
  const phone = byId.get('wde_51');
  const zones = bedroomGripZones(phone);
  assert.deepEqual(zones.map(zone => zone.zone_id), ['left-rail', 'right-rail']);
  assert.ok(zones.every(zone => zone.finger_pose === 'flat_edge'));
});

test('createBedroomPhysics fills the real phone prop with the registry rails', () => {
  const phone = JSON.parse(JSON.stringify(byId.get('wde_51')));
  const physics = physicsFor(phone, { phoneId: 'wde_51' });
  const prop = physics.props.get('wde_51');
  assert.deepEqual(prop.def.gripZones.map(zone => zone.zone_id), ['left-rail', 'right-rail']);
  assert.deepEqual(prop.def.gripZones, bedroomGripZones(phone));
});

function pullWorld(def, pull) {
  const drawer = pull.drawer ? scene.drawers.find(entry => entry.id === pull.drawer) : null;
  return physicsFor(def, { pull, drawer });
}

function pullCase(def, pull, directionName, tracked) {
  const direction = DIRECTIONS[directionName];
  const physics = pullWorld(def, pull);
  const prop = physics.props.get(def.id);
  assert.ok(prop, `${def.id} pull was not built`);
  const surface = surfacePoint(prop.body, direction);
  const palm = surface.clone().addScaledVector(direction, .025);
  const basis = handBasis(direction);
  const wrist = palm.clone().addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(basis), .06);
  const grabbed = tracked
    ? physics.grab('right', palm, basis, prop, { contact: palm, from: approachPoint(palm, basis, 'right'), wrist })
    : physics.grab('right', palm, basis, prop, { contact: surface, from: palm });
  assert.equal(grabbed, true, `${def.name} ${directionName} ${tracked ? 'tracked' : 'controller'} did not grab`);
  const grip = physics.hand.get('right').grip;
  assert.equal(grip.profile, pull.id === 'wde_36' ? 'handle' : 'pinch',
    `${def.name} expected a sensible pull profile, got ${grip.profile}`);
  const pose = physics.handOnObject('right', { position: wrist, orientation: basis, tracked: {} });
  assert.equal(pose.preset, grip.profile);
  physics.release('right', false);
}

const pulls = new Map(scene.pulls.map(pull => [pull.id, pull]));

test('the door lever keeps its closed handle profile from every reach', () => {
  const def = byId.get('wde_36');
  for (const direction of DIRECTION_NAMES)
    for (const tracked of [false, true])
      pullCase(def, pulls.get('wde_36'), direction, tracked);
});

test('the fan cord keeps its pinch profile from every reach', () => {
  const def = byId.get('wde_50');
  for (const direction of DIRECTION_NAMES)
    for (const tracked of [false, true])
      pullCase(def, pulls.get('wde_50'), direction, tracked);
});

test('drawer pulls keep the pinch profile along the drawer face', () => {
  for (const pull of scene.pulls.filter(entry => entry.drawer)) {
    const def = byId.get(pull.id);
    // A drawer can only be reached from the front of its own opening.
    for (const direction of ['top', '+x', '-x']) {
      pullCase(def, pull, direction, false);
      pullCase(def, pull, direction, true);
    }
  }
});

after(() => {
  const directory = new URL('../docs/evidence/hand-grips/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  const lines = [
    '# Bedroom authored grips',
    '',
    'Generated by `tests/bedroom-object-grips.test.mjs`. Each row is one grab:',
    'palm 2.5 cm off the collider, right hand, controller or tracked. Anchor gap is',
    'the signed distance of the grip anchor from the collider surface; seat error is',
    'the tracked wrist snap after 60 physics ticks.',
    '',
    '| Object | id | Approach | Hand | Zone | Profile | Anchor gap | Seat error | Seat angle | Jump | Palm·anchor |',
    '| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |'
  ];
  for (const row of rows)
    lines.push(`| ${row.name} | ${row.id} | ${row.direction} | ${row.mode} | ${row.zone} | ${row.profile} | ` +
      `${mm(row.anchorGap)} mm | ${mm(row.seatError)} mm | ${row.seatAngle.toFixed(1)}° | ` +
      `${mm(row.jump)} mm | ${row.facing.toFixed(2)} |`);
  lines.push('', `Rows: ${rows.length}`, '');
  writeFileSync(new URL('bedroom-grips.md', directory), lines.join('\n'));
});
