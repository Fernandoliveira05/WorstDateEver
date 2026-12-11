import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Body, Box, Sphere, Vec3 } from 'cannon-es';
import { authoredGrip, heldGripPose, phoneGrip, phoneHold, phoneHandPose, phoneCaseDistance, phoneFingerCurl, phoneThumbDirections, PHONE_CASE, closestGripAnchor, objectGrip, gripSurface, conformJoint, twoHandPose, palmSign } from '../src/grip-pose.mjs';
import { assetMechanisms, blanketPull } from '../src/asset-registry.mjs';
import { benchmark } from '../tools/hand-qa/benchmark.mjs';
import { qaAssets } from '../tools/hand-qa/qa-assets.mjs';
import { handBasis } from '../src/avatar-hands.js';
import { createBedroomPhysics } from '../src/bedroom-physics.js';

const handAxes = q => [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]
  .map(axis => axis.applyQuaternion(q));

test('the phone hold is one fixed transform per hand, whatever the wrist pose', () => {
  const poses = [
    [new THREE.Vector3(.4, 1.4, .2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.1)],
    [new THREE.Vector3(-.3, .9, -.6), new THREE.Quaternion().setFromEuler(new THREE.Euler(.7, -.4, 2.1))],
    [new THREE.Vector3(1, 1.6, 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.2, 2.5, .3))]
  ];
  for (const side of ['left', 'right']) {
    const hold = phoneHold(THREE, side);
    for (const [wrist, basis] of poses) {
      const grip = phoneGrip(THREE, wrist, basis, side);
      const inverse = grip.orientation.clone().invert();
      const localWrist = wrist.clone().sub(grip.position).applyQuaternion(inverse);
      const localBasis = inverse.clone().multiply(basis);
      assert.ok(localWrist.distanceTo(hold.position) < 1e-9, side + ' wrist offset is constant');
      assert.ok(localBasis.angleTo(hold.quaternion) < 1e-6, side + ' hand rotation is constant');
      // The drawn hand is the exact inverse: same wrist, same basis.
      const drawn = phoneHandPose(THREE, { position: grip.position, quaternion: grip.orientation }, grip.hold);
      assert.ok(drawn.position.distanceTo(wrist) < 1e-9);
      assert.ok(drawn.orientation.angleTo(basis) < 1e-6);
    }
  }
});

test('left and right phone holds are mirror images across the phone', () => {
  for (const scale of [.8, 1, 1.24]) {
    const left = phoneHold(THREE, 'left', scale), right = phoneHold(THREE, 'right', scale);
    assert.ok(left.position.distanceTo(right.position.clone().setX(-right.position.x)) < 1e-12);
    const [lx, ly, lz] = handAxes(left.quaternion), [rx, ry, rz] = handAxes(right.quaternion);
    const mirror = v => v.clone().setX(-v.x);
    // +X (thumb) and +Z (wrist) mirror; +Y is palmar on the right hand and dorsal on the left.
    assert.ok(lx.distanceTo(mirror(rx)) < 1e-9);
    assert.ok(lz.distanceTo(mirror(rz)) < 1e-9);
    assert.ok(ly.distanceTo(mirror(ry).negate()) < 1e-9);
  }
});

test('the held phone is portrait, behind the palm, with the screen facing out of the palm', () => {
  for (const side of ['left', 'right']) {
    const sign = palmSign(side);
    const hold = phoneHold(THREE, side);
    const [thumb, y, wrist] = handAxes(hold.quaternion);
    const palmar = y.multiplyScalar(sign);
    // Screen on phone -Z faces the same way as the palm; the case top runs
    // toward the thumb, so the phone stands upright when the palm faces the eyes.
    assert.ok(palmar.dot(new THREE.Vector3(0, 0, -1)) > .999);
    assert.ok(thumb.y > .98);
    // The wrist is behind the case and beyond the thumb-side rail; the
    // fingers cross the back toward the opposite rail.
    assert.ok(hold.position.z > PHONE_CASE.back + .03);
    assert.ok(hold.position.x * sign < -PHONE_CASE.halfX);
    assert.ok(wrist.x * sign < -.95);
  }
});

test('the phone guard volume keeps everything off the screen', () => {
  const { front, back, halfX, screenHalfX } = PHONE_CASE;
  assert.ok(phoneCaseDistance(0, 0, (front + back) / 2) < 0);
  assert.ok(phoneCaseDistance(0, 0, front - .02) < 0, 'in front of the display counts as solid');
  assert.ok(phoneCaseDistance(screenHalfX + .012, 0, front - .01) > .009, 'beside the display is free');
  assert.ok(Math.abs(phoneCaseDistance(halfX + .01, 0, 0) - .01) < 1e-9);
  assert.ok(Math.abs(phoneCaseDistance(0, 0, back + .02) - .02) < 1e-9);
});

test('a phone finger closes on the far rail without entering the case or covering the screen', () => {
  const radii = [.0105, .0095, .0085];
  const lengths = [.044, .025, .021];
  for (const side of ['left', 'right']) {
    const sign = palmSign(side);
    for (const y of [-.03, 0, .04]) {
      const knuckle = new THREE.Vector3(sign * .01, y, .041);
      const segments = lengths.map(length => new THREE.Vector3(sign * length, 0, 0));
      const axis = new THREE.Vector3(0, sign, 0);
      const angles = phoneFingerCurl(THREE, side, knuckle, segments, axis, radii);
      assert.deepEqual(phoneFingerCurl(THREE, side, knuckle, segments, axis, radii), angles, 'deterministic');
      const point = knuckle.clone();
      let total = 0;
      for (const [k, segment] of segments.entries()) {
        total += angles[k];
        const next = point.clone().add(segment.clone().applyAxisAngle(axis, total));
        for (const t of [.25, .5, .75, 1]) {
          const sample = point.clone().lerp(next, t);
          assert.ok(phoneCaseDistance(sample.x, sample.y, sample.z) - radii[k] > -.001,
            `${side} phalanx ${k} clears the case`);
        }
        point.copy(next);
      }
      assert.ok(point.x * sign > PHONE_CASE.halfX, `${side} pad is beyond the far rail`);
      assert.ok(point.z > PHONE_CASE.front && point.z < PHONE_CASE.back, `${side} pad is on the rail, not the glass`);
    }
  }
});

test('the phone thumb runs up the near rail beside the screen', () => {
  for (const side of ['left', 'right']) {
    const sign = palmSign(side);
    const root = new THREE.Vector3(-sign * .044, -.015, .036);
    const segments = [new THREE.Vector3(sign * .02, .018, -.015), new THREE.Vector3(sign * .022, .024, -.01),
      new THREE.Vector3(sign * .008, .011, -.004)];
    const directions = phoneThumbDirections(THREE, side, root, segments, .0095);
    const point = root.clone();
    for (const [k, direction] of directions.entries()) {
      assert.ok(Math.abs(direction.length() - segments[k].length()) < 1e-9);
      const next = point.clone().add(direction);
      for (const t of k === 0 ? [.5, .75, 1] : [.25, .5, .75, 1]) {
        const sample = point.clone().lerp(next, t);
        assert.ok(phoneCaseDistance(sample.x, sample.y, sample.z) > .008, `${side} thumb bone ${k} clears the case`);
      }
      point.copy(next);
    }
    assert.ok(point.x * sign < -PHONE_CASE.halfX, `${side} thumb pad on the near rail`);
    assert.ok(point.y > root.y, `${side} thumb points up the rail`);
  }
});

test('two hands steer a rigid object by opposing anchors and by their shared midpoint', () => {
  const one = { anchor: new THREE.Vector3(-.2, 0, 0), point: new THREE.Vector3(1, 2, 3) };
  const two = { anchor: new THREE.Vector3(.2, 0, 0), point: new THREE.Vector3(1, 2.4, 3) };
  const result = twoHandPose(THREE, one, two, new THREE.Quaternion());
  assert.ok(result.position.distanceTo(new THREE.Vector3(1, 2.2, 3)) < 1e-9);
  assert.ok(one.anchor.clone().applyQuaternion(result.orientation).add(result.position).distanceTo(one.point) < 1e-9);
  assert.ok(two.anchor.clone().applyQuaternion(result.orientation).add(result.position).distanceTo(two.point) < 1e-9);
  two.point.copy(one.point);
  assert.ok(twoHandPose(THREE, one, two, new THREE.Quaternion()).orientation.w > .999);
});

test('the second hand can steer and take over a wide prop without dropping it', () => {
  const root = new THREE.Group();
  const keyboard = new THREE.Group(), phone = new THREE.Group(), door = new THREE.Group();
  keyboard.position.set(0, 1.25, 0);
  phone.position.set(2, 1.25, 0);
  door.position.set(-4, 0, 0);
  root.add(keyboard, phone, door);
  const shape = { size: [.35, .04, .15], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .6, bounce: 0 };
  const physics = createBedroomPhysics(THREE, root, {
    props: [{ id: 'keys', mass: .4, shapes: [shape] }, { id: 'phone', mass: .2, shapes: [{ ...shape, size: [.10, .19, .02] }] }],
    phone: { id: 'phone' }, door: { id: 'door', shapes: [shape] }, soft: [], colliders: [], pulls: [], drawers: [],
    station: { position: [5, 5, 5], shape }
  }, id => ({ keys: keyboard, phone, door })[id], () => {});
  const prop = physics.props.get('keys');
  const left = new THREE.Vector3(-.175, 1.25, 0), right = new THREE.Vector3(.175, 1.25, 0);
  const orientation = new THREE.Quaternion();
  const advance = () => { for (let i = 0; i < 8; i++) physics.tick(1 / 120); };
  assert.ok(physics.grab('controller-left', left, orientation, prop));
  const wrist = { position: left.clone().add(new THREE.Vector3(-.11, 0, 0)), orientation, anchored: true };
  const controllerPose = physics.handOnObject('controller-left', wrist);
  assert.equal(controllerPose.position, wrist.position);
  assert.equal(controllerPose.orientation, wrist.orientation);
  assert.equal(physics.grab('left', right, orientation, prop), false);
  assert.equal(physics.grab('right', right, orientation, prop, { remote: true }), false);
  assert.equal(physics.nearest(right, .08, right, 'right'), prop);
  assert.ok(physics.grab('right', right, orientation, prop));
  const initial = new THREE.Vector3().copy(prop.body.position);
  advance();
  assert.ok(initial.distanceTo(prop.body.position) < .01, prop.body.position.toString());
  physics.updateGrab('right', right.clone().add(new THREE.Vector3(0, .12, .08)), orientation);
  advance();
  assert.ok(prop.body.position.y > 1.28);
  assert.ok(orientation.angleTo(new THREE.Quaternion().copy(prop.body.quaternion)) > .2);
  const position = new THREE.Vector3().copy(prop.body.position);
  assert.ok(physics.release('controller-left', false));
  assert.equal(prop.held, 'right');
  advance();
  assert.ok(position.distanceTo(prop.body.position) < .01);
  assert.ok(physics.release('right', false));
  assert.equal(prop.held, false);

  const handset = physics.props.get('phone');
  assert.ok(physics.grab('left', phone.position, orientation, handset));
  assert.equal(physics.grab('right', phone.position.clone().add(new THREE.Vector3(0, .14, 0)), orientation, handset), false);
});

test('the palm faces each approached side while its wrist stays outside the prop', () => {
  const body = new Body({ position: new Vec3(.1, 1.2, .4) });
  body.addShape(new Box(new Vec3(.23, .12, .08)));
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(.24, .61, -.43));
  body.quaternion.copy(turn);
  const center = new THREE.Vector3().copy(body.position);
  const surface = gripSurface(THREE, body);
  for (const side of ['left', 'right']) {
    for (const axis of [0, 1, 2]) {
      for (const sign of [-1, 1]) {
        const normal = new THREE.Vector3().setComponent(axis, sign);
        const approach = normal.clone().multiplyScalar(.34).applyQuaternion(turn).add(center);
        const grip = objectGrip(THREE, body, 'power', approach, new THREE.Quaternion(), side);
        const palm = new THREE.Vector3(0, palmSign(side), 0).applyQuaternion(grip.orientation);
        assert.ok(palm.dot(normal) < -.96);
        assert.ok(surface(grip.position.clone().applyQuaternion(turn).add(center)) > .035);
        assert.ok(Math.abs(surface(grip.anchor.clone().applyQuaternion(turn).add(center))) < 1e-6);
      }
    }
  }
});

test('a fabric pinch selects the approached seam and follows it toward the corner', () => {
  const body = new Body();
  const zones = benchmark.picnic_blanket.grip_zones;
  for (const side of ['left', 'right']) {
    const contact = new THREE.Vector3(.37, .011, .74);
    const from = contact.clone().add(new THREE.Vector3(0,.06,.08));
    const grip = authoredGrip(THREE, body, zones, contact, from, new THREE.Quaternion(), side);
    assert.equal(grip.zone, 'Front');
    assert.ok(Math.abs(grip.anchor.x - contact.x) < 1e-8);
    assert.ok(grip.position.z > contact.z + .11);
    assert.equal(authoredGrip(THREE, body, zones, contact, from, new THREE.Quaternion(), side, true), undefined);
  }
});

test('an off-center blanket pull lifts both the cloth and trim near the selected pinch', () => {
  const model = new THREE.Group();
  const fabric = new THREE.Group();
  fabric.name = benchmark.picnic_blanket.clothMesh;
  model.add(fabric);
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh();
    mesh.morphTargetDictionary = { PullRightLow: 0, PullRight: 1, PullRightHigh: 2 };
    mesh.morphTargetInfluences = [0, 0, 0];
    fabric.add(mesh);
  }
  const mechanism = assetMechanisms(model, benchmark.picnic_blanket);
  const body = new Body();
  const grip = {
    zone: 'Right',
    anchor: new THREE.Vector3(.741, .011, -.56),
    position: new THREE.Vector3(.89, .05, -.56)
  };
  assert.equal(blanketPull(THREE, body, grip, new THREE.Vector3(0, 0, .24)), 0);
  assert.equal(blanketPull(THREE, body, grip, new THREE.Vector3(-.05, -.24, 0)), 0);
  const amount = blanketPull(THREE, body, grip, new THREE.Vector3(.05, .24, 0));
  mechanism.setPull(grip.zone, amount, 1, grip.anchor);
  for (const part of fabric.children) assert.deepEqual(part.morphTargetInfluences, [1, 0, 0]);

  const moved = mechanism.displaceGrip(grip);
  assert.ok(moved.anchor.distanceTo(new THREE.Vector3(.791, .251, -.56)) < 1e-8);
  assert.ok(moved.position.clone().sub(moved.anchor).distanceTo(grip.position.clone().sub(grip.anchor)) < 1e-8);

  mechanism.setPull(grip.zone, 0, .5, grip.anchor);
  assert.equal(fabric.children[0].morphTargetInfluences[0], .5);
  assert.ok(Math.abs(mechanism.displaceGrip(grip).anchor.y - .131) < 1e-8);
});

test('each cushion shoulder keeps the same wrist orientation across approach elevations', () => {
  const body = new Body();
  const zones = qaAssets['floor-cushion'].grip_zones;
  for (const zone of zones) {
    const anchor = new THREE.Vector3(...zone.local_position_m);
    const radial = anchor.clone().setY(0).normalize();
    for (const side of ['left', 'right']) {
      let first;
      for (const pitch of [-30, 0, 30]) {
        const angle = THREE.MathUtils.degToRad(pitch);
        const approach = radial.clone().multiplyScalar(Math.cos(angle)).setY(Math.sin(angle));
        const basis = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), approach);
        const grip = authoredGrip(THREE, body, zones, anchor, anchor.clone().addScaledVector(approach, .1), basis, side);
        assert.equal(grip.zone, zone.zone_id);
        assert.ok(Math.hypot(grip.position.x, grip.position.z) > .2625);
        if (first) {
          assert.ok(grip.position.distanceTo(first.position) < 1e-8);
          assert.ok(1 - Math.abs(grip.orientation.dot(first.orientation)) < 1e-8);
        }
        first = grip;
      }
    }
  }
});

test('a mug handle approach places either wrist on the outer side and centers the fingers', () => {
  const body = new Body();
  const zones = qaAssets['beer-mug'].grip_zones;
  const point = new THREE.Vector3(.053, .043, .033);
  const gripFrom = point.clone().add(new THREE.Vector3(.16, 0, 0));

  for (const side of ['left', 'right']) {
    const grip = authoredGrip(THREE, body, zones, point, gripFrom, new THREE.Quaternion(), side);
    assert.equal(grip.zone, 'handle');
    assert.ok(grip.position.x > .09);
    const thumbAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(grip.orientation);
    assert.ok(Math.abs(grip.position.clone().sub(grip.anchor).dot(thumbAxis) + .032) < 1e-8);
  }

  const bodySide = new THREE.Vector3(-.058, .043, .016);
  const bodyGrip = authoredGrip(THREE, body, zones, bodySide,
    bodySide.clone().add(new THREE.Vector3(-.14, 0, 0)), new THREE.Quaternion(), 'right');
  assert.match(bodyGrip.zone, /^body-/);
});

test('a rotated compound prop offers distinct, stable grips from either side', () => {
  const body = new Body({ position: new Vec3(1, 1, 1) });
  body.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), Math.PI / 2);
  body.addShape(new Box(new Vec3(.05, .06, .05)));
  body.addShape(new Box(new Vec3(.016, .03, .008)), new Vec3(.072, 0, 0));
  const world = (x, y, z) => new THREE.Vector3().copy(body.pointToWorldFrame(new Vec3(x, y, z)));
  const handle = closestGripAnchor(THREE, body, world(.09, .004, .002));
  const opposite = closestGripAnchor(THREE, body, world(-.055, -.004, .002));
  assert.ok(handle.distanceTo(world(.088, 0, 0)) < 1e-9);
  assert.ok(opposite.distanceTo(world(-.05, 0, 0)) < 1e-9);
  assert.ok(closestGripAnchor(THREE, body, world(.092, .003, .001)).distanceTo(handle) < 1e-9);
});

test('ceramics choose a stable rim, underhand, handle or body pose', () => {
  const basis = new THREE.Quaternion();
  const plate = new Body();
  plate.addShape(new Box(new Vec3(.101, .014, .101)));
  const rim = side => objectGrip(THREE, plate, 'plate',
    new THREE.Vector3(side === 'left' ? -.1 : .1, .004, 0), basis, side);
  assert.equal(rim('left').profile, 'rim');
  assert.equal(rim('right').profile, 'rim');
  assert.ok(rim('left').anchor.distanceTo(rim('right').anchor) > .19);
  assert.equal(objectGrip(THREE, plate, 'plate', new THREE.Vector3(.02, -.018, 0),
    basis, 'right').profile, 'support');

  const mug = new Body();
  mug.addShape(new Box(new Vec3(.051, .055, .051)));
  mug.addShape(new Box(new Vec3(.016, .04, .008)), new Vec3(.069, 0, 0));
  assert.equal(objectGrip(THREE, mug, 'mug', new THREE.Vector3(.09, 0, 0),
    basis, 'left').profile, 'handle');
  assert.equal(objectGrip(THREE, mug, 'mug', new THREE.Vector3(-.06, 0, 0),
    basis, 'right').profile, 'wrap');
});

test('fingers stop at the surface of the held shape and keep their length', () => {
  const body = new Body();
  body.addShape(new Box(new Vec3(.04, .06, .03)), new Vec3(.04, 0, 0));
  body.addShape(new Sphere(.02), new Vec3(-.06, 0, 0));
  const surface = gripSurface(THREE, body);
  assert.ok(surface(new THREE.Vector3(.04, 0, 0)) < 0);
  assert.ok(surface(new THREE.Vector3(-.06, 0, 0)) < 0);
  const origin = new THREE.Vector3(.07, 0, .06);
  const segment = new THREE.Vector3(.0, 0, -.06);
  const joint = conformJoint(THREE, origin, origin.clone().add(segment), new THREE.Vector3(0, 1, 0),
    new THREE.Quaternion(), surface, .007);
  const next = segment.clone().applyQuaternion(joint);
  assert.ok(surface(next.clone().add(origin)) > 0);
  assert.ok(Math.abs(next.length() - segment.length()) < 1e-8);
});


test('a collider behind the knuckle cannot pull a closing finger backwards', () => {
  const origin = new THREE.Vector3();
  const next = new THREE.Vector3(0, 0, -.05);
  const obstacle = new THREE.Vector3(0, -.035, -.035);
  const distance = point => point.distanceTo(obstacle) - .012;
  const bend = conformJoint(THREE, origin, next, new THREE.Vector3(1,0,0), new THREE.Quaternion(),
    distance, .007, -.14);
  assert.ok(next.clone().applyQuaternion(bend).y >= -1e-8);
});

test('a nearby controller keeps the authored wrist anchored when a held prop tilts', () => {
  const body = new Body();
  const grip = { position: new THREE.Vector3(.08, .04, -.02), orientation: new THREE.Quaternion(), profile: 'hook' };
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1);
  body.position.set(.25, 1.2, -.32);
  body.quaternion.copy(turn);
  const target = grip.position.clone().applyQuaternion(turn).add(body.position);
  const neutral = new THREE.Quaternion();
  const pose = { position: target.clone().addScalar(.02), orientation: neutral };
  const controller = heldGripPose(THREE, body, grip, pose);
  assert.ok(controller.position.distanceTo(target) < 1e-8);
  assert.ok(controller.orientation.angleTo(turn) < 1e-8);
  assert.equal(controller.preset, 'hook');

  const optical = heldGripPose(THREE, body, grip, { ...pose, tracked: {} });
  assert.equal(optical.position, pose.position);
  assert.equal(optical.orientation, neutral);
  const remote = { position: new THREE.Vector3(), orientation: neutral };
  assert.equal(heldGripPose(THREE, body, grip, remote), remote);
});
