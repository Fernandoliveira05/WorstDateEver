import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Body, Box, Cylinder, Vec3 } from 'cannon-es';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createAvatarHand } from '../../src/avatar-hands.js';
import { bedroomGripZones, wardrobeHandleZone } from '../../src/bedroom-grips.mjs';
import { fitCharacter } from '../../src/bedroom-scenery.js';
import { authoredGrip, palmSign } from '../../src/grip-pose.mjs';

const avatars = ['PlayerMan', 'PlayerWoman', 'JacketMan', 'JacketWoman', 'FormalMan', 'FormalWoman'];

async function loadAvatar(name) {
  const bytes = await readFile(new URL(`../../public/assets/bedroom/Characters/${name}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  return scene;
}

for (const name of avatars) {
  test(`${name} has two closed first-person hand meshes`, async () => {
    const scene = await loadAvatar(name);
    const named = (bone, side) => scene.getObjectByName(bone + side);
    for (const side of ['L', 'R']) {
      assert.ok(createAvatarHand(THREE, scene, named, side, named('Wrist', side)));
      const mesh = scene.getObjectByName('First-person hand ' + side);
      assert.ok(mesh, 'the actual avatar skin was extracted');
      const { index, attributes: { position } } = mesh.geometry;
      const edgeUses = new Map();
      const key = vertex => [position.getX(vertex), position.getY(vertex), position.getZ(vertex)]
        .map(value => Math.round(value * 1e5)).join('/');
      for (let face = 0; face < index.count; face += 3) {
        for (let edge = 0; edge < 3; edge++) {
          const a = key(index.getX(face + edge));
          const b = key(index.getX(face + (edge + 1) % 3));
          const id = a < b ? a + ':' + b : b + ':' + a;
          edgeUses.set(id, (edgeUses.get(id) ?? 0) + 1);
        }
      }
      assert.ok(edgeUses.size > 0);
      assert.equal([...edgeUses.values()].filter(count => count === 1).length, 0, side + ' open edges');
    }
  });
}

// Measured body-local dimensions of the narrow part that the fingers wrap.
const bars = {
  mug: { center: [-.074, .005, 0], half: [.006, .04081, .007] },
  'wardrobe-handle': { center: [0, 0, .01389], half: [.00761, .080, .00761] }
};

function assertOpposition(thumbTip, fingerTips, { center, half }) {
  const feature = new THREE.Vector3(...center);
  const axis = new THREE.Vector3(0, 1, 0);
  const thumb = thumbTip.clone().sub(feature);
  const fingers = fingerTips.reduce((sum, tip) => sum.add(tip), new THREE.Vector3())
    .divideScalar(fingerTips.length).sub(feature).projectOnPlane(axis);
  assert.ok(thumb.clone().projectOnPlane(axis).dot(fingers) < 0, 'thumb and fingers straddle the bar');
  // The rig records bone centers. Subtract the modeled 8 mm pad when
  // interpreting the gap to the surface.
  const gap = Math.hypot(...thumb.toArray().map((value, i) => Math.max(0, Math.abs(value) - half[i])));
  assert.ok(gap >= .007 && gap <= .014, `thumb center is ${(gap * 1000).toFixed(1)} mm from the bar`);
}

const digits = ['Index', 'Middle', 'Ring'];

function createFixture(grip) {
  const body = new Body();
  const addBox = (half, offset) => body.addShape(new Box(new Vec3(...half)), new Vec3(...offset));
  if (grip === 'mug') {
    body.addShape(new Cylinder(.051, .051, .110, 16));
    addBox(bars.mug.half, bars.mug.center);
    addBox([.02153, .006, .007], [-.05847, .03981, 0]);
    addBox([.02153, .006, .007], [-.05847, -.02981, 0]);
    const zones = bedroomGripZones({ id: 'wde_78', shapes: [{ size: [.102, .11, .102], position: [0, 0, 0] }] });
    return { body, entry: zones.find(zone => zone.zone_id === 'handle'), obstacles: [] };
  }
  const bounds = { min: [-.00761, -.08, -.0215], max: [.00761, .08, .0215] };
  addBox(bounds.max, [0, 0, 0]);
  const door = new Body({ position: new Vec3(-.244, 0, -.0045) });
  door.addShape(new Box(new Vec3(.294, .9425, .00897)));
  return { body, entry: wardrobeHandleZone(bounds, [0, 0, 0]), obstacles: [door] };
}

for (const [grip, bar] of Object.entries(bars)) {
  test(`live avatar solver finds opposing bar contact for ${grip}`, async () => {
    const model = await loadAvatar('PlayerMan');
    fitCharacter(THREE, new THREE.Group(), model, 1.7);
    const { body, entry, obstacles } = createFixture(grip);
    for (const side of ['left', 'right']) {
      const suffix = side[0].toUpperCase();
      const named = (bone, suffix) => model.getObjectByName(bone + suffix);
      const hand = createAvatarHand(THREE, model, named, suffix, named('Wrist', suffix));
      assert.ok(hand);
      const anchor = new THREE.Vector3(...entry.local_position_m);
      const normal = new THREE.Vector3(...entry.local_normal);
      const back = new THREE.Vector3(.15 * palmSign(side), .13, -1).projectOnPlane(normal);
      if (back.lengthSq() < .05) back.set(0, 1, 0).projectOnPlane(normal);
      back.normalize();
      const y = normal.clone().multiplyScalar(-palmSign(side));
      const basis = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(y.clone().cross(back), y, back));
      const pose = authoredGrip(THREE, body, [entry], anchor, anchor.clone().addScaledVector(normal, .035), basis, side);
      pose.contactGrip.obstacles = obstacles;
      hand.update({ ...pose, heldBody: body }, true);
      const tip = (digit, bone) => named(digit + bone, suffix + '_end').getWorldPosition(new THREE.Vector3());
      assertOpposition(tip('Thumb', 3), digits.map(digit => tip(digit, 4)), bar);
      hand.update(null, false);
    }
  });
}

for (const [grip, bar] of Object.entries(bars)) {
  for (const input of ['controller', 'tracked']) {
    for (const side of ['left', 'right']) {
      test(`${grip} thumb opposes the fingers with ${input} ${side}`, async () => {
        const path = new URL(`../../docs/evidence/interaction-framework/grips/${grip}/round4/${input}_${side}_held_above.json`, import.meta.url);
        const evidence = JSON.parse(await readFile(path, 'utf8'));
        assert.equal(evidence.holds[side].zone, 'handle');
        const position = new THREE.Vector3(...evidence.object_pose.position);
        const inverse = new THREE.Quaternion(...evidence.object_pose.rotation).invert();
        const suffix = side[0].toUpperCase();
        const joint = (digit, bone) => new THREE.Vector3(
          ...evidence.hand_joints_world[digit + bone + suffix + '_end'].position
        ).sub(position).applyQuaternion(inverse);
        assertOpposition(joint('Thumb', 3), digits.map(digit => joint(digit, 4)), bar);
      });
    }
  }
}
