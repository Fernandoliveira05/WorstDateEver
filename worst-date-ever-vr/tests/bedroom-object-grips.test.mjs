import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { approachPoint } from '../src/hand-grab.mjs';
import { gripSurface, palmSign } from '../src/grip-pose.mjs';
import { bedroomGripZones } from '../src/bedroom-grips.mjs';

const scenePath = new URL('../public/assets/bedroom/scene.json', import.meta.url);
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
const byId = new Map(scene.props.map(def => [def.id, def]));

const shape = (size, extra = {}) => ({
  position: [0, 0, 0], rotation: [0, 0, 0, 1], size,
  sphere: false, friction: .56, bounce: .05, ...extra
});

const unit = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const DIRECTIONS = {
  '+x': unit(1, 0, 0),
  '-x': unit(-1, 0, 0),
  '+z': unit(0, 0, 1),
  '-z': unit(0, 0, -1),
  top: unit(0, 1, 0),
  // Horizontal 45 degree diagonals.
  '+x+z': unit(1, 0, 1),
  '-x-z': unit(-1, 0, -1),
  '+x-z': unit(1, 0, -1),
  '-x+z': unit(-1, 0, 1),
  // Downward diagonals, from above at 45 degrees.
  '+x+y': unit(1, 1, 0),
  '-z+y': unit(0, 1, -1),
  // Straight up from below.
  '-y': unit(0, -1, 0)
};
const APPROACHES = [
  '+x', '-x', '+z', '-z', 'top',
  '+x+z', '-x-z', '+x-z', '-x+z', '+x+y', '-z+y', '-y'
];
const HANDS = ['right', 'left'];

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

// Hand basis: +X thumb, +Z toward the wrist. +Y is palmar on the right hand
// and dorsal on the left, so the palm-facing axis is -Y for the left hand.
// The palm always faces the surface (palmar = -direction); the wrist extends
// along a tangent.
function handBasis(direction, hand = 'right') {
  const palmar = direction.clone().negate();
  // A natural sideways reach keeps the forearm level along the surface; a
  // top-down reach extends the wrist horizontally across the object.
  const tangent = Math.abs(direction.x) > .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const wrist = tangent.sub(palmar.clone().multiplyScalar(tangent.dot(palmar))).normalize();
  const y = hand === 'left' ? palmar.clone().negate() : palmar.clone();
  const thumb = new THREE.Vector3().crossVectors(y, wrist).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, y, wrist));
}

const wrap = 'wrap', rim = 'rim', hook = 'hook', support = 'support', precision = 'precision';

const BALL_IDS = [];
for (let id = 57; id <= 76; id++) BALL_IDS.push('wde_' + id);
const BALLS = new Set(BALL_IDS);

// Props whose collider has an authored underside zone, so a reach from below
// is a real palm-support / flat-edge / power grip on the bottom face.
const BOTTOM_GRIPPABLE = new Set(['wde_55', 'wde_106', 'wde_135', 'wde_136', 'wde_150', ...BALL_IDS]);

// The rotated approaches are mapped onto the local face they actually reach:
// a 90 degree X rotation turns world top into local -Z, and a 37 degree Y
// rotation turns world +X into a local +X/+Z diagonal.
function localApproach(approach, pose = 'upright') {
  if (pose === 'rotateX90') return approach === 'top' ? '-z' : approach;
  if (pose === 'rotateY37') return approach === 'top' ? 'top' : '+x+z';
  return approach;
}

function baseProfile(id, approach) {
  const above = approach === 'top' || approach === '+x+y' || approach === '-z+y';
  if (id === 'wde_51') return rim;
  // The stamp knob is only reachable from straight above; a diagonal from
  // above lands on the body edge and wraps the block instead.
  if (id === 'wde_53') return approach === 'top' ? hook : wrap;
  if (id === 'wde_55') return wrap;
  if (BALLS.has(id)) return wrap;
  if (id === 'wde_77') return support;
  if (id === 'wde_78') return approach === '-x' ? hook : wrap;
  // Plate: the palm supports the disc from above, from below, and on a
  // 45-degree downward diagonal; a level reach closes on the rim.
  if (id === 'wde_106') return approach === '-y' || above ? support : rim;
  if (id === 'wde_131' || id === 'wde_132' || id === 'wde_136') return rim;
  if (id === 'wde_133' || id === 'wde_134') return precision;
  if (id === 'wde_135' || id === 'wde_137' || id === 'wde_138' || id === 'wde_150') return wrap;
  throw new Error('no expected grip for ' + id);
}

function expectedProfile(id, approach, pose = 'upright') {
  return baseProfile(id, localApproach(approach, pose));
}

const ROTATIONS = [
  { pose: 'rotateX90', rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2) },
  { pose: 'rotateY37', rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(37)) }
];

const rows = [];
const mm = value => (value * 1000).toFixed(1);
const rotateBack = pose => pose === 'upright' ? '' : pose + ':';

function exercise(def, { approach, hand, mode, pose = 'upright', rotation = null }) {
  const direction = DIRECTIONS[approach];
  const label = `${def.name} ${def.id} ${rotateBack(pose)}${approach} ${hand} ${mode}`;
  const physics = physicsFor(def);
  const prop = physics.props.get(def.id);
  assert.ok(prop, `${def.id} was not built`);
  if (rotation) {
    prop.body.quaternion.copy(rotation);
    prop.body.updateAABB?.();
  }
  const initial = new THREE.Vector3().copy(prop.body.position);

  const surface = surfacePoint(prop.body, direction);
  const palm = surface.clone().addScaledVector(direction, .025);
  const basis = handBasis(direction, hand);
  const wrist = palm.clone().addScaledVector(
    new THREE.Vector3(0, 0, 1).applyQuaternion(basis), .06);
  const tracked = mode === 'tracked';

  // Both modes probe the same point on the collider; the tracked hand adds the
  // dorsal approach point and the real wrist so the prop can seat into it.
  const grabbed = tracked
    ? physics.grab(hand, palm, basis, prop, { contact: surface, from: approachPoint(palm, basis, hand), wrist })
    : physics.grab(hand, palm, basis, prop, { contact: surface, from: palm });
  assert.equal(grabbed, true, `${label} did not grab`);

  const held = physics.hand.get(hand);
  assert.ok(held, `${label} grab did not create a hold`);
  const grip = held.grip;
  const wanted = expectedProfile(def.id, approach, pose);
  assert.equal(grip.profile, wanted,
    `${label} chose ${grip.profile} (${grip.zone}) instead of ${wanted}`);

  if (approach === '-y') {
    if (BOTTOM_GRIPPABLE.has(def.id)) {
      assert.ok(/^(bottom|sphere-5)$/.test(grip.zone ?? ''),
        `${label} should use the authored underside zone, got ${grip.zone}`);
    } else {
      // These props have no underside zone. A reach from below still closes,
      // but on the nearest side face: it must never invent the mug handle or
      // a bottom grip the model does not have.
      assert.notEqual(grip.zone, 'handle', `${label} grabbed the mug handle from below`);
      assert.ok(!/^bottom$/.test(grip.zone ?? ''), `${label} used a bottom zone that is not authored`);
    }
  }

  let seatError = 0, seatAngle = 0, jump = 0;
  if (tracked) {
    physics.updateGrab(hand, palm, basis);
    for (let i = 0; i < 60; i++) physics.tick(1 / 120);
    const pose = physics.handOnObject(hand, { position: wrist.clone(), orientation: basis, tracked: {} });
    assert.equal(pose.heldBody, prop.body, `${label} tracked hand lost the object`);
    assert.equal(pose.preset, grip.profile, `${label} tracked hand preset does not match the grip`);
    seatError = pose.position.distanceTo(wrist);
    seatAngle = pose.orientation.angleTo(basis) * 180 / Math.PI;
    jump = prop.body.position.distanceTo(initial);
    // The prop turns and slides fully into the authored grip over the ease-in,
    // so its centre can travel further than the old slide cap; it must still
    // settle near the authored pose and never fly off the hand.
    assert.ok(seatAngle < 20, `${label} seat rotation error ${seatAngle.toFixed(1)} deg`);
    assert.ok(jump < .35, `${label} object slid ${mm(jump)} mm while seating`);
    assert.ok(seatError < .19, `${label} drawn wrist ${mm(seatError)} mm from the real wrist`);
  }

  const bodyRotation = new THREE.Quaternion().copy(prop.body.quaternion);
  const position = new THREE.Vector3().copy(prop.body.position);
  const anchor = grip.anchor.clone().applyQuaternion(bodyRotation).add(position);
  const anchorGap = gripSurface(THREE, prop.body)(anchor);
  // Keys and notebook zones follow the visible model, which differs from the
  // collider by up to 2.4 cm; everything else sits on the collider.
  const tolerance = def.id === 'wde_133' || def.id === 'wde_131' ? .026 : .015;
  assert.ok(Math.abs(anchorGap) <= tolerance,
    `${label} anchor is ${mm(anchorGap)} mm from the collider surface`);

  // Palmar normal of the grip and the direction from the wrist toward the
  // anchor. A real hold faces the edge it closes around. The grip's +Y is
  // palmar on the right hand and dorsal on the left.
  const orientation = bodyRotation.clone().multiply(grip.orientation);
  const palmNormal = new THREE.Vector3(0, palmSign(hand), 0).applyQuaternion(orientation).normalize();
  const gripWrist = grip.position.clone().applyQuaternion(bodyRotation).add(position);
  const towardAnchor = anchor.clone().sub(gripWrist).normalize();
  const facing = palmNormal.dot(towardAnchor);
  assert.ok(facing > .15, `${label} palm faces ${facing.toFixed(2)} of the anchor`);

  rows.push({ name: def.name, id: def.id, approach: rotateBack(pose) + approach, hand, mode,
    zone: grip.zone ?? '-', profile: grip.profile, anchorGap: Math.abs(anchorGap),
    seatError, seatAngle, jump, facing });
  physics.release(hand, false);
  return { zone: grip.zone, profile: grip.profile };
}

function caseFor(def, { approach, hand, pose = 'upright', rotation = null }) {
  const where = `${def.name} ${def.id} ${rotateBack(pose)}${approach} ${hand}`;
  const controller = exercise(def, { approach, hand, mode: 'controller', pose, rotation });
  const tracked = exercise(def, { approach, hand, mode: 'tracked', pose, rotation });
  // Controller and tracked hands must agree on the zone: the tracked approach
  // point only extends the same reach, it does not change the chosen grip.
  assert.equal(tracked.zone, controller.zone,
    `${where}: tracked picked ${tracked.zone} but controller picked ${controller.zone}`);
  assert.equal(tracked.profile, controller.profile,
    `${where}: tracked picked ${tracked.profile} but controller picked ${controller.profile}`);
}

const ids = [
  'wde_51', 'wde_53', 'wde_55', 'wde_77', 'wde_78', 'wde_106', 'wde_131',
  'wde_132', 'wde_133', 'wde_134', 'wde_135', 'wde_136', 'wde_137', 'wde_138', 'wde_150',
  ...BALL_IDS
];

for (const id of ids) {
  const def = byId.get(id);
  for (const hand of HANDS) {
    test(`${def.name} (${def.id}) holds from every approach, ${hand} hand`, () => {
      for (const approach of APPROACHES)
        caseFor(def, { approach, hand });
      // A prop on its side (90 degrees about X) and a 37 degree yaw must keep
      // the same grip from a side reach and from above.
      for (const { pose, rotation } of ROTATIONS)
        for (const approach of ['+x', 'top'])
          caseFor(def, { approach, hand, pose, rotation });
    });
  }
}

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

function pullCase(def, pull, directionName, hand, tracked) {
  const direction = DIRECTIONS[directionName];
  const physics = pullWorld(def, pull);
  const prop = physics.props.get(def.id);
  assert.ok(prop, `${def.id} pull was not built`);
  const surface = surfacePoint(prop.body, direction);
  const palm = surface.clone().addScaledVector(direction, .025);
  const basis = handBasis(direction, hand);
  const wrist = palm.clone().addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(basis), .06);
  const mode = tracked ? 'tracked' : 'controller';
  const grabbed = tracked
    ? physics.grab(hand, palm, basis, prop, { contact: palm, from: approachPoint(palm, basis, hand), wrist })
    : physics.grab(hand, palm, basis, prop, { contact: surface, from: palm });
  assert.equal(grabbed, true, `${def.name} ${directionName} ${hand} ${mode} did not grab`);
  const grip = physics.hand.get(hand).grip;
  assert.equal(grip.profile, pull.id === 'wde_36' ? 'handle' : 'pinch',
    `${def.name} ${directionName} ${hand} ${mode} expected a sensible pull profile, got ${grip.profile}`);
  const pose = physics.handOnObject(hand, { position: wrist, orientation: basis, tracked: {} });
  assert.equal(pose.preset, grip.profile);
  physics.release(hand, false);
}

const pulls = new Map(scene.pulls.map(pull => [pull.id, pull]));

test('the door lever keeps its closed handle profile from every reach', () => {
  const def = byId.get('wde_36');
  for (const hand of HANDS)
    for (const direction of Object.keys(DIRECTIONS).filter(name => name !== '-y'))
      for (const tracked of [false, true])
        pullCase(def, pulls.get('wde_36'), direction, hand, tracked);
});

test('the fan cord keeps its pinch profile from every reach', () => {
  const def = byId.get('wde_50');
  for (const hand of HANDS)
    for (const direction of Object.keys(DIRECTIONS).filter(name => name !== '-y'))
      for (const tracked of [false, true])
        pullCase(def, pulls.get('wde_50'), direction, hand, tracked);
});

test('drawer pulls keep the pinch profile along the drawer face', () => {
  for (const pull of scene.pulls.filter(entry => entry.drawer)) {
    const def = byId.get(pull.id);
    // A drawer can only be reached from the front of its own opening.
    for (const hand of HANDS)
      for (const direction of ['top', '+x', '-x']) {
        pullCase(def, pull, direction, hand, false);
        pullCase(def, pull, direction, hand, true);
      }
  }
});

after(() => {
  const directory = new URL('../docs/evidence/hand-grips/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  const left = rows.filter(row => row.hand === 'left').length;
  const lines = [
    '# Bedroom authored grips',
    '',
    'Generated by `tests/bedroom-object-grips.test.mjs`. Each row is one grab:',
    'palm 2.5 cm off the collider, both hands, controller or tracked. Approaches',
    'name the reach; `rotateX90:` / `rotateY37:` prefix a prop rotated before the',
    'grab. Anchor gap is the signed distance of the grip anchor from the collider',
    'surface; seat error is the tracked wrist snap after 60 physics ticks. A `-y`',
    'row uses an authored underside zone where the prop has one; the other props',
    'fall back to the nearest side face and never to the mug handle.',
    '',
    '| Object | id | Approach | Hand | Mode | Zone | Profile | Anchor gap | Seat error | Seat angle | Jump | Palm·anchor |',
    '| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |'
  ];
  for (const row of rows)
    lines.push(`| ${row.name} | ${row.id} | ${row.approach} | ${row.hand} | ${row.mode} | ${row.zone} | ${row.profile} | ` +
      `${mm(row.anchorGap)} mm | ${mm(row.seatError)} mm | ${row.seatAngle.toFixed(1)}° | ` +
      `${mm(row.jump)} mm | ${row.facing.toFixed(2)} |`);
  lines.push('', `Rows: ${rows.length} (${left} left hand, ${rows.length - left} right hand)`, '');
  writeFileSync(new URL('bedroom-grips.md', directory), lines.join('\n'));
});
