import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { controllerFingerTargets } from '../src/controller-fingers.mjs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Body, Box, Vec3, World } from 'cannon-es';
import { createSolidContact } from '../src/bedroom-solid-contact.js';
import { createPhysicalHands } from '../src/interaction/physical-hands.mjs';
import { createXrHands } from '../src/xr-hands.mjs';
import { createAvatarHand, createStandaloneHand } from '../src/avatar-hands.js';
import { phoneCaseDistance, phoneGrip, phoneHandPose, PHONE_CASE } from '../src/grip-pose.mjs';

function makeHandModel(side = 'L') {
  const root = new THREE.Group();
  const bones = [];
  const named = new Map();

  function bone(name, parent, position) {
    const item = new THREE.Bone();
    item.name = name;
    item.position.copy(position);
    if (parent) parent.add(item);
    else root.add(item);
    bones.push(item);
    named.set(name, item);
    return item;
  }

  const wrist = bone('Wrist' + side, null, new THREE.Vector3(0, 1.5, 0));
  const digits = [
    ['Index', new THREE.Vector3(0, 1.5, -.08), -.08],
    ['Middle', new THREE.Vector3(.02, 1.5, -.085), -.085],
    ['Ring', new THREE.Vector3(.04, 1.5, -.075), -.075],
    ['Pinky', new THREE.Vector3(.06, 1.5, -.06), -.06],
    ['Thumb', new THREE.Vector3(-.04, 1.5, -.02), -.02]
  ];
  for (const [name, world, z] of digits) {
    const count = name === 'Thumb' ? 3 : 4;
    let parent = wrist;
    for (let i = 1; i <= count; i++) {
      const at = i === 1 ? world.clone().sub(wrist.getWorldPosition(new THREE.Vector3()))
        : new THREE.Vector3(0, 0, i === 2 ? z * .5 : -.03);
      parent = bone(name + i + side, parent, at);
    }
    const end = new THREE.Bone();
    end.name = name + count + side + '_end';
    end.position.set(0, 0, -.02);
    parent.add(end);
    bones.push(end);
  }

  const skeleton = new THREE.Skeleton(bones);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 1.5, 0, .01, 1.5, 0, 0, 1.5, -.01
  ], 3));
  const wristIndex = bones.indexOf(wrist);
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
    wristIndex, 0, 0, 0, wristIndex, 0, 0, 0, wristIndex, 0, 0, 0
  ], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0
  ], 4));
  geometry.setIndex([0, 1, 2]);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.bind(skeleton);
  root.add(mesh);
  root.updateMatrixWorld(true);

  const lookup = (name, side) => named.get(name + side) ?? named.get(name + '.' + side);
  return { root, wrist, bones, lookup, mesh, named };
}

const fingerRanges = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8, 9],
  middle: [10, 11, 12, 13, 14],
  ring: [15, 16, 17, 18, 19],
  pinky: [20, 21, 22, 23, 24]
};

function jointMatrices({ curl = false, finger = 'index' } = {}) {
  const values = [];
  const chain = fingerRanges[finger];
  for (let i = 0; i < 25; i++) {
    let x = 0, y = 1.5, z = -.08;
    if (i >= 5 && i <= 9) { x = 0; z = -.08 - (i - 5) * .03; }
    if (i >= 10 && i <= 14) { x = .02; z = -.085 - (i - 10) * .03; }
    if (i >= 15 && i <= 19) { x = .04; z = -.075 - (i - 15) * .03; }
    if (i >= 20 && i <= 24) { x = .06; z = -.06 - (i - 20) * .03; }
    if (i >= 1 && i <= 4) { x = -.04; z = -.02 - (i - 1) * .025; }
    if (curl && chain.slice(1).includes(i)) {
      const amount = chain.indexOf(i);
      y = 1.5 - amount * .035;
      z += .015;
    }
    const matrix = new THREE.Matrix4().makeTranslation(x, y, z);
    values.push(matrix);
  }
  return values;
}

test('every tracked finger joint rotates its matching avatar finger bone on both hands', () => {
  for (const side of ['L', 'R']) {
    const model = makeHandModel(side);
    const hand = createAvatarHand(THREE, model.root, model.lookup, side, model.wrist);
    assert.ok(hand, `${side} avatar hand was created`);

    const pose = (curl, finger, extra = {}) => ({
      position: new THREE.Vector3(0, 1.5, 0),
      orientation: new THREE.Quaternion(),
      handBasis: new THREE.Quaternion(),
      tracked: { worldMatrices: jointMatrices({ curl, finger }), name: side === 'L' ? 'left' : 'right' },
      ...extra
    });

    const bones = { thumb: 'Thumb2', index: 'Index2', middle: 'Middle2', ring: 'Ring2', pinky: 'Pinky2' };
    for (const [finger, base] of Object.entries(bones)) {
      hand.update(pose(false, finger), true);
      const open = model.named.get(base + side).quaternion.clone();
      hand.update(pose(true, finger), true);
      const curled = model.named.get(base + side).quaternion.clone();
      const delta = open.angleTo(curled);
      assert.ok(delta > .05, `${side} ${finger} bone rotated by ${delta}`);
    }
    assert.equal(model.mesh.isSkinnedMesh, true);
    assert.equal(model.mesh.skeleton.bones.length, model.bones.length);
  }
});

test('native finger joints keep driving the hand while a prop grip profile is active', () => {
  const model = makeHandModel('L');
  const hand = createAvatarHand(THREE, model.root, model.lookup, 'L', model.wrist);
  const pose = (curl) => ({
    position: new THREE.Vector3(0, 1.5, 0),
    orientation: new THREE.Quaternion(),
    handBasis: new THREE.Quaternion(),
    preset: 'handle',
    tracked: { worldMatrices: jointMatrices({ curl, finger: 'index' }), name: 'left' }
  });
  hand.update(pose(false), true);
  const open = model.named.get('Index2L').quaternion.clone();
  hand.update(pose(true), true);
  assert.ok(open.angleTo(model.named.get('Index2L').quaternion) > .05);
});

test('a free controller hand follows the Alyx finger curls and thumb raise', () => {
  const model = makeHandModel('R');
  const hand = createAvatarHand(THREE, model.root, model.lookup, 'R', model.wrist);
  const pose = (fingerCurls, thumbRaise = 0) => ({
    position: new THREE.Vector3(0, 1.5, 0),
    orientation: new THREE.Quaternion(),
    fingerCurls: Float32Array.from(fingerCurls),
    thumbRaise
  });
  const bone = name => model.named.get(name + 'R').quaternion.clone();

  hand.update(pose([0, 0, 0, 0, 0]), true);
  const open = { thumb: bone('Thumb2'), index: bone('Index2'), middle: bone('Middle2'), pinky: bone('Pinky2') };
  hand.update(pose([0, 0, 1, 1, 1]), true);
  assert.ok(open.middle.angleTo(bone('Middle2')) > .05, 'grip curls the middle finger');
  assert.ok(open.pinky.angleTo(bone('Pinky2')) > .05, 'grip curls the pinky');
  assert.ok(open.index.angleTo(bone('Index2')) < 1e-6, 'grip leaves the index extended');

  hand.update(pose([0, 0, 1, 1, 1]), true);
  const pointed = bone('Index2');
  hand.update(pose([0, 1, 1, 1, 1]), true);
  assert.ok(pointed.angleTo(bone('Index2')) > .05, 'the trigger curls the index');

  hand.update(pose([.06, 0, 0, 0, 0], 0), true);
  const resting = bone('Thumb2');
  hand.update(pose([.06, 0, 0, 0, 0], 1), true);
  assert.ok(resting.angleTo(bone('Thumb2')) > .05, 'lifting the thumb abducts it away from the palm');
});

test('a free tracked hand renders the avatar and keeps the WebXR model disabled by default', async () => {
  const model = makeHandModel();
  const hand = createAvatarHand(THREE, model.root, model.lookup, 'L', model.wrist);
  const xr = createXrHands(THREE, { loadAsync: () => assert.fail('Debug model loaded') }, model.root, '');
  await xr.ready;
  const tracked = { active: true, worldMatrices: jointMatrices(), jointMatrices: jointMatrices() };
  hand.update({ tracked, position: new THREE.Vector3(0, 1.5, 0),
    handBasis: new THREE.Quaternion(), orientation: new THREE.Quaternion() },
  !xr.update('left', tracked));
  assert.ok(model.root.getObjectByName('First-person hand L').visible);
  assert.equal(xr.visible, false);
});

test('tracked avatar uses the collision wrist and clips its retargeted fingertip at a wall', () => {
  const model = makeHandModel();
  const hand = createAvatarHand(THREE, model.root, model.lookup, 'L', model.wrist);
  const world = new World();
  const wall = new Body({ mass: 0, position: new Vec3(0, 1.5, -.18) });
  wall.addShape(new Box(new Vec3(1, 1, .01)));
  world.addBody(wall);
  const position = new THREE.Vector3(0, 1.5, .01), orientation = new THREE.Quaternion();
  const physical = createPhysicalHands(world, createSolidContact(world))
    .setPose('left', position, orientation, 0, position);
  const tracked = { worldMatrices: jointMatrices() };
  tracked.worldMatrices[9].elements[14] = -.18;
  assert.equal(tracked.worldMatrices[9].elements[14], -.18, 'XR fingertip inside wall');
  const pose = { tracked, position, orientation, handBasis: orientation };
  assert.ok(hand.update(pose, true).z < -.17, 'retargeted finger would cross wall');
  hand.reset();
  const fingertip = hand.update({ ...pose, trackingCorrection: {
    fromPosition: new THREE.Vector3(0, 1.5, 0), fromRotation: orientation,
    position, rotation: orientation, clipProbes: physical.clipProbes
  } }, true);
  assert.ok(fingertip.z >= -.161, 'rendered finger stops before the wall');
  assert.ok(model.wrist.getWorldPosition(new THREE.Vector3()).distanceTo(position) < 1e-6);
  assert.equal(tracked.worldMatrices[9].elements[14], -.18, 'gesture data stays in tracking space');
});

// An open tube skinned entirely to the wrist stands in for the cut the
// character GLB leaves at the wrist: one open ring (the cut) and one capped
// end (the fingertips). closeWristCut must cap the open ring so the extracted
// avatar hand is a closed surface instead of a jagged open edge.
function makeTubeHandModel(side = 'L') {
  const root = new THREE.Group();
  const bones = [];
  const named = new Map();
  function bone(name, parent, position) {
    const item = new THREE.Bone();
    item.name = name;
    item.position.copy(position);
    (parent ?? root).add(item);
    bones.push(item);
    named.set(name, item);
    return item;
  }
  const wrist = bone('Wrist' + side, null, new THREE.Vector3(0, 1.5, 0));
  const digits = [
    ['Index', new THREE.Vector3(0, 1.5, -.08), -.08],
    ['Middle', new THREE.Vector3(.02, 1.5, -.085), -.085],
    ['Ring', new THREE.Vector3(.04, 1.5, -.075), -.075],
    ['Pinky', new THREE.Vector3(.06, 1.5, -.06), -.06],
    ['Thumb', new THREE.Vector3(-.04, 1.5, -.02), -.02]
  ];
  for (const [name, world, z] of digits) {
    const count = name === 'Thumb' ? 3 : 4;
    let parent = wrist;
    for (let i = 1; i <= count; i++) {
      const at = i === 1 ? world.clone().sub(wrist.getWorldPosition(new THREE.Vector3()))
        : new THREE.Vector3(0, 0, i === 2 ? z * .5 : -.03);
      parent = bone(name + i + side, parent, at);
    }
    const end = new THREE.Bone();
    end.name = name + count + side + '_end';
    end.position.set(0, 0, -.02);
    parent.add(end);
    bones.push(end);
  }
  const skeleton = new THREE.Skeleton(bones);
  const segments = 8, radius = .03, height = .06;
  const positions = [];
  for (let i = 0; i < segments; i++) {
    const angle = i / segments * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
  }
  for (let i = 0; i < segments; i++) {
    const angle = i / segments * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
  }
  positions.push(0, height, 0); // cap centre
  const indices = [];
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    const b0 = i, b1 = next, t0 = segments + i, t1 = segments + next;
    indices.push(b0, b1, t1, b0, t1, t0);
    indices.push(segments * 2, segments + i, segments + next);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const wristIndex = bones.indexOf(wrist);
  const count = positions.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  for (let vertex = 0; vertex < count; vertex++) {
    skinIndex[vertex * 4] = wristIndex;
    skinWeight[vertex * 4] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.bind(skeleton);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const lookup = (name, side) => named.get(name + side) ?? named.get(name + '.' + side);
  return { root, wrist, bones, lookup, mesh, named };
}

test('closeWristCut caps the wrist cut so the avatar hand is a closed surface', () => {
  const model = makeTubeHandModel();
  const hand = createAvatarHand(THREE, model.root, model.lookup, 'L', model.wrist);
  assert.ok(hand, 'avatar hand created from the open tube');
  const mesh = model.root.getObjectByName('First-person hand L');
  assert.ok(mesh, 'first-person hand mesh extracted');
  const index = mesh.geometry.index;
  const edges = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u < v ? u + ':' + v : v + ':' + u;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  const boundary = [...edges.values()].filter(uses => uses === 1).length;
  assert.equal(boundary, 0, 'no open boundary edges remain at the wrist');
});

test('both standalone controller thumbs extend beside the index and oppose the closed fingers', async () => {
  const position = new THREE.Vector3(.2, 1.35, -.4);
  const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.25, -.81, .77));
  const inverse = orientation.clone().invert();
  for (const [side, dorsal] of [['L', 1], ['R', -1]]) {
    const asset = new URL(`../public/assets/hand/${side === 'L' ? 'left' : 'right'}.glb`, import.meta.url);
    const bytes = Uint8Array.from(readFileSync(asset));
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '');
    const avatar = createStandaloneHand(THREE, scene, side);
    const named = name => scene.getObjectByName(name + side);
    const local = bone => bone.getWorldPosition(new THREE.Vector3()).sub(position).applyQuaternion(inverse);
    const thumbTip = () => local(named('Thumb3').children[0]);
    const update = input => {
      const { curls, thumbRaise } = controllerFingerTargets(input);
      avatar.update({ position, orientation, fingerCurls: curls, thumbRaise }, true);
    };
    const mesh = scene.getObjectByName('First-person hand ' + side);
    assert.equal(mesh.visible, false);
    const closed = { grip: 1, trigger: 1 };
    for (const input of [{}, closed]) {
      update(input);
      assert.equal(mesh.visible, true);
      assert.ok(local(named('Wrist')).length() < 1e-6, `${side} wrist follows controller position`);
      const raised = thumbTip();
      const knuckle = local(named('Index2'));
      assert.ok(raised.x > knuckle.x && raised.y * dorsal > 0, `${side} extends radially and dorsally`);
      assert.ok(raised.z < knuckle.z * .92 && raised.y * dorsal < raised.x * .5,
        `${side} reaches alongside the knuckle without folding back toward the wrist`);
    }

    update({ ...closed, thumbTouch: true });
    const fist = thumbTip();
    const knuckle = local(named('Index2'));
    const middlePhalanx = finger => new THREE.Line3(local(named(finger + '3')), local(named(finger + '4')))
      .closestPointToPoint(fist, true, new THREE.Vector3()).distanceTo(fist);
    assert.ok(fist.y * dorsal < 0 && fist.z < knuckle.z * .92,
      `${side} wraps on the finger side of the palm plane, near the knuckles`);
    assert.ok(Math.min(middlePhalanx('Index'), middlePhalanx('Middle')) < knuckle.length() * .20,
      `${side} rests near the middle phalanges`);

    update({ ...closed, thumbPress: 1 });
    const pressed = thumbTip();
    assert.ok(pressed.x < fist.x && (pressed.y - fist.y) * dorsal < 0,
      `${side} flexes further toward the palm and other fingers when pressed`);
    avatar.update(null, false);
    assert.equal(mesh.visible, false);
  }
});

// --- Phone hold and finger laser on the shipped hand rigs ------------------
async function loadStandalone(side, scale = 1) {
  const asset = new URL(`../public/assets/hand/${side === 'L' ? 'left' : 'right'}.glb`, import.meta.url);
  const bytes = Uint8Array.from(readFileSync(asset));
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '');
  const hand = createStandaloneHand(THREE, scene, side);
  const holder = new THREE.Group();
  holder.scale.setScalar(scale);
  holder.add(scene);
  holder.updateMatrixWorld(true);
  return { hand, scene, named: name => scene.getObjectByName(name + side) };
}

function heldPhonePose(side, wrist, basis, scale) {
  const name = side === 'L' ? 'left' : 'right';
  const grip = phoneGrip(THREE, wrist, basis, name, scale);
  const body = { position: grip.position, quaternion: grip.orientation };
  const drawn = phoneHandPose(THREE, body, grip.hold);
  return { grip, pose: { position: drawn.position, orientation: drawn.orientation, heldBody: body, preset: 'phone' } };
}

function phoneLocal(grip) {
  const inverse = grip.orientation.clone().invert();
  return point => point.clone().sub(grip.position).applyQuaternion(inverse);
}

for (const scale of [.8, 1, 1.2]) {
  test(`at hand scale ${scale} both phone holds stay off the screen and out of the case`, async () => {
    const tips = {};
    for (const side of ['L', 'R']) {
      const { hand, scene, named } = await loadStandalone(side, scale);
      const wrist = new THREE.Vector3(.3, 1.2, -.4);
      const basis = new THREE.Quaternion().setFromEuler(new THREE.Euler(.4, -.7, .9));
      const { grip, pose } = heldPhonePose(side, wrist, basis, scale);
      hand.update(pose, true);
      const local = phoneLocal(grip);
      const mesh = scene.getObjectByName('First-person hand ' + side);
      mesh.updateMatrixWorld(true);
      const vertex = new THREE.Vector3();
      let deepest = Infinity, overScreen = 0;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        const point = local(mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld));
        deepest = Math.min(deepest, phoneCaseDistance(point.x, point.y, point.z));
        if (point.z < PHONE_CASE.front && Math.abs(point.x) < PHONE_CASE.screenHalfX &&
          Math.abs(point.y) < PHONE_CASE.screenHalfY) overScreen++;
      }
      assert.ok(deepest > -.0015, `${side} skin enters the case by ${(-deepest * 1000).toFixed(1)} mm`);
      assert.equal(overScreen, 0, `${side} no skin over the screen`);
      const sign = side === 'L' ? -1 : 1;
      tips[side] = {};
      for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const tip = local(named(finger + '4').children[0].getWorldPosition(new THREE.Vector3()));
        tips[side][finger] = tip;
        assert.ok(tip.z > PHONE_CASE.front, `${side} ${finger} stays behind the glass`);
        if (scale >= 1) assert.ok(tip.x * sign > PHONE_CASE.halfX, `${side} ${finger} closes on the far rail`);
      }
      const thumb = local(named('Thumb3').children[0].getWorldPosition(new THREE.Vector3()));
      assert.ok(thumb.x * sign < -PHONE_CASE.halfX, `${side} thumb on the near rail`);
      assert.ok(thumb.z > PHONE_CASE.front - .005, `${side} thumb is not on the glass`);
    }
    // The two holds mirror each other around the phone (the rigs differ by a few mm).
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const left = tips.L[finger], right = tips.R[finger];
      assert.ok(Math.abs(left.x + right.x) < .006 && Math.abs(left.z - right.z) < .006,
        `${finger} tips mirror (${left.toArray().map(v => v.toFixed(3))} / ${right.toArray().map(v => v.toFixed(3))})`);
    }
  });
}

test('the phone hold is the same pose relative to the phone every frame and anywhere in the room', async () => {
  for (const side of ['L', 'R']) {
    const { hand, scene, named } = await loadStandalone(side);
    const bones = ['Thumb3', 'Index4', 'Middle4', 'Ring4', 'Pinky4', 'Index2', 'Thumb1'];
    let reference;
    for (const [wrist, euler] of [[[.3, 1.2, -.4], [.4, -.7, .9]], [[-1, .8, 2], [-1.1, 2.4, -.3]], [[.3, 1.2, -.4], [.4, -.7, .9]]]) {
      const { grip, pose } = heldPhonePose(side, new THREE.Vector3(...wrist), new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)), 1);
      hand.update(pose, true);
      const local = phoneLocal(grip);
      const points = bones.map(bone => local(named(bone).getWorldPosition(new THREE.Vector3())));
      if (!reference) reference = points;
      else points.forEach((point, i) => assert.ok(point.distanceTo(reference[i]) < 1e-6, `${side} ${bones[i]} drifted`));
      // A free hand in between must not disturb the cached hold.
      hand.update({ position: new THREE.Vector3(), orientation: new THREE.Quaternion(), fingerCurls: [1, 1, 1, 1, 1] }, true);
    }
    assert.ok(scene);
  }
});

test('the laser ray starts at the drawn index fingertip and runs along the extended index', async () => {
  for (const side of ['L', 'R']) {
    const { hand, named } = await loadStandalone(side, 1.1);
    const position = new THREE.Vector3(.2, 1.3, -.3);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.3, -.8, .5));
    const poses = [
      // A Touch controller hand pointing at UI, with the index resting on the trigger.
      { position, orientation, anchored: true, pointing: true, squeeze: 0, fingerCurls: [.5, .9, .4, .4, .4] },
      // A free hand aiming at the phone: the hand turns so the finger lies on the ray.
      { position, orientation, phonePoint: true, pointDirection: new THREE.Vector3(.2, -.3, -1).normalize() }
    ];
    for (const pose of poses) {
      const ray = hand.pointerRay(pose);
      const tip = hand.update(pose, true);
      const knuckle = named('Index2').getWorldPosition(new THREE.Vector3());
      assert.ok(ray.origin.distanceTo(tip) < 1e-6, `${side} origin is the index tip (${ray.origin.distanceTo(tip)})`);
      assert.ok(ray.direction.angleTo(tip.clone().sub(knuckle)) < 1e-5, `${side} direction is the index finger`);
      const distal = tip.clone().sub(named('Index4').getWorldPosition(new THREE.Vector3()));
      assert.ok(ray.direction.angleTo(distal) < .25, `${side} the distal phalanx points along the ray`);
      if (pose.pointDirection) assert.ok(ray.direction.angleTo(pose.pointDirection) < 1e-5);
    }
    // Squeezing into a fist ends the pointing pose (the index curls again).
    const fist = { position, orientation, anchored: true, pointing: true, squeeze: 1, fingerCurls: [1, 1, 1, 1, 1] };
    const ray = hand.pointerRay(fist);
    assert.ok(ray.origin.distanceTo(hand.update(fist, true)) > .02);
  }
});

test('a pressed face button folds the drawn thumb further, but never off the held phone edge', async () => {
  for (const side of ['L', 'R']) {
    const { hand, named } = await loadStandalone(side);
    const position = new THREE.Vector3(.1, 1.2, -.3);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.2, .5, -.3));
    const inverse = orientation.clone().invert();
    const thumbTip = () => named('Thumb3').children[0].getWorldPosition(new THREE.Vector3()).sub(position).applyQuaternion(inverse);
    const drawn = input => {
      const { curls, thumbRaise } = controllerFingerTargets(input);
      for (const pointing of [false, true]) {
        hand.update({ position, orientation, anchored: true, pointing, fingerCurls: curls, thumbRaise, squeeze: input.grip ?? 0 }, true);
        if (!pointing) var free = thumbTip();
      }
      return { free, pointing: thumbTip() };
    };
    const touched = drawn({ thumbTouch: true });
    const pressed = drawn({ thumbTouch: true, thumbPress: 1 });
    for (const mode of ['free', 'pointing']) {
      const moved = touched[mode].distanceTo(pressed[mode]);
      assert.ok(moved > .008, `${side} ${mode} thumb folds ${(moved * 1000).toFixed(1)} mm on press`);
      const palmar = side === 'L' ? -1 : 1;
      assert.ok((pressed[mode].y - touched[mode].y) * palmar > .005, `${side} ${mode} folds toward the palm`);
      assert.ok(pressed[mode].x < touched[mode].x, `${side} ${mode} folds across toward the fingers`);
    }
    // The hand holding the phone keeps its thumb on the rail whatever is pressed.
    const { grip, pose } = heldPhonePose(side, new THREE.Vector3(.3, 1.2, -.4), new THREE.Quaternion(), 1);
    const local = phoneLocal(grip);
    const tips = [];
    for (const thumbPress of [0, 1]) {
      const { curls } = controllerFingerTargets({ thumbTouch: true, thumbPress });
      hand.update({ ...pose, fingerCurls: curls, thumbPress }, true);
      tips.push(local(named('Thumb3').children[0].getWorldPosition(new THREE.Vector3())));
    }
    assert.ok(tips[0].distanceTo(tips[1]) < 1e-6);
    assert.ok(phoneCaseDistance(tips[1].x, tips[1].y, tips[1].z) > .005);
  }
});
