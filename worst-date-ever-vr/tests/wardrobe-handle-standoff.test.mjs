import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { BATCHED_SOURCE_LAYER, createPropBatches } from '../src/bedroom-prop-batching.mjs';
import { createWardrobe, WARDROBE_HANDLE } from '../src/bedroom-wardrobe.js';

const shape = size => ({ position: [0, 0, 0], rotation: [0, 0, 0, 1], size, sphere: false,
  friction: .56, bounce: .05 });

async function shippedWardrobe() {
  const bytes = await readFile(new URL('../public/assets/bedroom/wardrobe_2door.glb', import.meta.url));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(Uint8Array.from(bytes).buffer, '');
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
  return { wardrobe, physics, root };
}

// The visible bar must stand clear of the leaf and the collider must be the
// bar alone; a box spanning posts and leaf would put a wall behind the bar.
test('the wardrobe pull bar stands 25 mm off the leaf with an open finger gap', async () => {
  const { wardrobe } = await shippedWardrobe();
  for (const [side, entry] of wardrobe.doors) {
    const { door, handle, bar } = entry;
    assert.equal(handle.parent, door, side + ' hardware belongs to the hinged leaf');
    const posts = handle.children.filter(mesh => mesh.name.endsWith('-post'));
    const feet = handle.children.filter(mesh => mesh.name.endsWith('-foot'));
    assert.equal(posts.length, 2, side + ' has two posts');
    assert.equal(feet.length, 2, side + ' has two feet');
    assert.equal(handle.children.length, 5, side + ' all five hardware meshes share the door transform');
    door.updateWorldMatrix(true, true);
    handle.updateWorldMatrix(true, true);
    assert.equal(handle.position.z, 0, side + ' handle station is on the door face');

    // Measure the leaf's front face in its own frame, then the back of the bar.
    const carcass = door.children.find(child => child.isMesh && child.name.endsWith('carcass'));
    assert.ok(carcass, side + ' carcass');
    const toDoor = door.matrixWorld.clone().invert().multiply(carcass.matrixWorld);
    const leaf = new THREE.Box3();
    const vertices = carcass.geometry.attributes.position;
    const point = new THREE.Vector3();
    for (let i = 0; i < vertices.count; i++)
      leaf.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(toDoor));
    assert.ok(Math.abs(leaf.max.z) < 1e-4, side + ' leaf front is the local Z origin ' + leaf.max.z);

    const geometry = bar.geometry.boundingBox ?? (bar.geometry.computeBoundingBox(), bar.geometry.boundingBox);
    const back = bar.position.z + geometry.min.z - leaf.max.z;
    const front = bar.position.z + geometry.max.z - leaf.max.z;
    assert.ok(Math.abs(back - WARDROBE_HANDLE.gapM) < .002,
      side + ' bar back is ' + (back * 1000).toFixed(1) + ' mm from the leaf');
    assert.ok(back >= .025 && back <= .030, side + ' standoff stays in the 25-30 mm band');
    assert.ok(front - back >= .015 && front - back <= .017, side + ' bar diameter');
  }
});

test('the wardrobe grip anchor and collider sit on the standoff bar', async () => {
  const { wardrobe, physics } = await shippedWardrobe();
  for (const id of ['wardrobe-door-left', 'wardrobe-door-right']) {
    const prop = physics.props.get(id);
    assert.ok(prop, id + ' handle prop');
    const side = id.endsWith('left') ? 'door-left' : 'door-right';
    const { handle, bar } = wardrobe.doors.get(side);
    handle.updateWorldMatrix(true, true);
    bar.updateWorldMatrix(true, true);
    const doorFace = handle.getWorldPosition(new THREE.Vector3());
    const barCenter = bar.getWorldPosition(new THREE.Vector3());
    const zone = prop.def.gripZones[0];
    const grip = zone.contact_grip;
    const anchor = zone.local_position_m;
    const center = grip.center_m;
    const half = grip.bar_half_extents_m;

    // The anchor (the authored touch point) is the front face of the bar.
    assert.ok(Math.abs(anchor[0] - center[0]) <= half[0] + 1e-6, id + ' anchor X on the bar');
    assert.ok(Math.abs(anchor[1] - center[1]) <= half[1] + 1e-6, id + ' anchor Y on the bar');
    assert.ok(Math.abs(anchor[2] - (center[2] + half[2])) < 1e-6, id + ' anchor Z on the bar front');

    // The collision body is the bar itself, at the bar's world station.
    const solid = prop.body.shapes[0];
    const offset = prop.body.shapeOffsets[0];
    assert.equal(prop.body.shapes.length, 1, id + ' has a single bar collider');
    assert.ok(prop.body.position.distanceTo(barCenter) < 1e-6, id + ' collider follows the bar');
    assert.ok(offset.length() < 1e-6, id + ' collider centered on the bar');
    assert.ok(Math.abs(solid.halfExtents.z - half[2]) < 1e-6, id + ' collider depth matches the bar');
    assert.ok(barCenter.z - solid.halfExtents.z - doorFace.z >= .025 - 1e-6,
      id + ' collider leaves the finger gap open');
  }
  // The leaf itself still collides as a thin panel, not the old solid slab.
  for (const item of physics.wardrobeMechanisms.filter(step => step.kind === 'hinge'))
    assert.ok(item.body.shapes[0].halfExtents.z < .012, item.id + ' leaf collider stays thin');
});

test('the batched wardrobe hardware moves with the hinge before any draw', async () => {
  const { wardrobe, physics, root } = await shippedWardrobe();
  const { handle } = wardrobe.doors.get('door-left');
  const batches = createPropBatches(THREE, root);
  const hinge = physics.wardrobeMechanisms.find(item => item.id === 'wardrobe-door-left');
  const brass = batches.meshList.filter(batch => batch.material === handle.children[0].material);
  const actual = new THREE.Matrix4();
  const worldPosition = new THREE.Vector3();
  const closed = handle.children.map(mesh => mesh.getWorldPosition(new THREE.Vector3()));

  hinge.target = -.9;
  for (let i = 0; i < 120; i++) physics.tick(1 / 120);
  assert.ok(hinge.mech.value < -.8);
  root.updateMatrixWorld(true);
  batches.update();
  for (const [index, mesh] of handle.children.entries()) {
    assert.ok(mesh.layers.isEnabled(BATCHED_SOURCE_LAYER), mesh.name + ' is batched');
    assert.ok(mesh.getWorldPosition(worldPosition).distanceTo(closed[index]) > .25, mesh.name + ' swung');
    assert.ok(brass.some(batch => {
      for (let i = 0; i < batch.instanceCount; i++) {
        batch.getMatrixAt(i, actual);
        if (batch.getVisibleAt(i) && actual.elements.every((value, j) =>
          Math.abs(value - mesh.matrixWorld.elements[j]) < 1e-6)) return true;
      }
      return false;
    }), mesh.name + ' has a visible instance at the new transform');
  }
});
