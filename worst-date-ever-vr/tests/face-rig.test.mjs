import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createFaceRig, FACE_PARAMS, NEUTRAL_FACE_PARAMS } from '../src/face/face-rig.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Bia is Isa's Paty now, with an authored face (tests/authored-characters).
const CHARACTERS = ['Caio', 'Rafa', 'Luiza'];

async function loadCharacter(name) {
  const buffer = readFileSync(`${ROOT}/public/assets/bedroom/Characters/${name}.glb`);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
  return gltf.scene;
}

function partVertices(rig, name) {
  const part = rig.parts[name];
  const position = rig.mesh.geometry.attributes.position;
  const count = part.sides != null ? part.sides + 2 : (part.cols + 1) * (part.rows + 1);
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push([
      position.getX(part.start + i),
      position.getY(part.start + i),
      position.getZ(part.start + i)
    ]);
  }
  return out;
}

const span = (vertices, axis) => {
  let min = Infinity, max = -Infinity;
  for (const vertex of vertices) {
    min = Math.min(min, vertex[axis]);
    max = Math.max(max, vertex[axis]);
  }
  return { min, max, size: max - min };
};

const average = (vertices, axis) =>
  vertices.reduce((sum, vertex) => sum + vertex[axis], 0) / vertices.length;

function assertFinite(rig) {
  const position = rig.mesh.geometry.attributes.position.array;
  for (let i = 0; i < position.length; i++) {
    assert.ok(Number.isFinite(position[i]), `position ${i} is not finite`);
  }
}

test('face rig attaches one cheap mesh to the Head bone', async () => {
  for (const name of CHARACTERS) {
    const root = await loadCharacter(name);
    const rig = createFaceRig(THREE, root, { persona: name.toLowerCase() });
    assert.equal(rig.group.parent?.name, 'Head', `${name}: group must follow the Head bone`);
    assert.equal(rig.mesh.parent, rig.group);
    assert.equal(rig.mesh.isMesh, true);
    assert.equal(rig.group.visible, true);

    const metrics = rig.metrics();
    assert.ok(metrics.triangles <= 600, `${name}: ${metrics.triangles} triangles`);
    assert.ok(metrics.drawCalls <= 3, `${name}: ${metrics.drawCalls} draw calls`);
    assert.ok(metrics.vertices > 100 && metrics.vertices < 1000, `${name}: ${metrics.vertices} vertices`);
    assert.ok(Number.isFinite(metrics.headWidth) && metrics.headWidth > 0.1);

    // The face group's world scale is exactly 1: geometry is authored in metres.
    const scale = rig.group.getWorldScale(new THREE.Vector3());
    assert.ok(Math.abs(scale.x - 1) < 1e-6, `${name}: world scale ${scale.x}`);
    assert.ok(Math.abs(scale.y - 1) < 1e-6);
    assert.ok(Math.abs(scale.z - 1) < 1e-6);

    rig.dispose();
  }
});

test('calibration seats the face on the head, not the neck', async () => {
  const root = await loadCharacter('Caio');
  const rig = createFaceRig(THREE, root, { persona: 'caio' });
  const head = rig.head.getWorldPosition(new THREE.Vector3());
  const anchor = rig.group.getWorldPosition(new THREE.Vector3());
  const offset = anchor.clone().sub(head);
  // Eye line sits roughly 4-18 cm above the head joint and 2-14 cm forward.
  assert.ok(offset.y > 0.04 && offset.y < 0.18, `eye offset y ${offset.y}`);
  assert.ok(offset.z > 0.02 && offset.z < 0.16, `eye offset z ${offset.z}`);
  const metrics = rig.metrics();
  assert.ok(metrics.mouthGap < 0.004, 'mouth rests closed');
  rig.dispose();
});

test('every parameter visibly deforms the face', async () => {
  const root = await loadCharacter('Caio');
  const rig = createFaceRig(THREE, root, { persona: 'caio', idleBlink: false });

  const baseline = {
    lips: partVertices(rig, 'lipsUpper'),
    lower: partVertices(rig, 'lipsLower'),
    head: rig.metrics()
  };

  rig.set({ jaw: 1 });
  rig.update(0);
  const jawbed = rig.metrics();
  assert.ok(jawbed.lowerLipY < baseline.head.lowerLipY - 0.005, 'jaw drops the lower lip');
  assert.ok(jawbed.mouthGap > 0.01, 'jaw opens the mouth');

  rig.set({ jaw: 0, lipOpen: 1 });
  rig.update(0);
  assert.ok(rig.metrics().mouthGap > 0.008, 'lipOpen opens the mouth');

  rig.set({ lipOpen: 0, lipPress: 1 });
  rig.update(0);
  assert.ok(rig.metrics().mouthGap < 0.002, 'lipPress closes the gap below 2 mm');

  rig.set({ lipPress: 0, lipWidth: 1 });
  rig.update(0);
  const wide = span(partVertices(rig, 'lipsUpper'), 0);
  rig.set({ lipWidth: 0, lipRound: 1 });
  rig.update(0);
  const round = span(partVertices(rig, 'lipsUpper'), 0);
  assert.ok(wide.size > round.size + 0.002, 'lipWidth widens while lipRound purses');

  rig.set({ lipRound: 0, upperLipRaise: 1 });
  rig.update(0);
  const raised = span(partVertices(rig, 'lipsUpper'), 1);
  rig.set({ upperLipRaise: 0 });
  rig.update(0);
  const relaxed = span(partVertices(rig, 'lipsUpper'), 1);
  assert.ok(raised.max > relaxed.max + 0.002, 'upperLipRaise lifts the upper lip');

  rig.set({ upperLipRaise: 0, lowerLipTuck: 1 });
  rig.update(0);
  const tucked = span(partVertices(rig, 'lipsLower'), 2);
  rig.set({ lowerLipTuck: 0 });
  rig.update(0);
  const untucked = span(partVertices(rig, 'lipsLower'), 2);
  assert.ok(tucked.max < untucked.max - 0.001, 'lowerLipTuck pulls the lower lip back');
  assert.ok(tucked.max < untucked.max - 0.001);

  rig.set({ lowerLipTuck: 0, jaw: 0.5, lipOpen: 0.8, tongueUp: 0 });
  rig.update(0);
  const tongueDown = span(partVertices(rig, 'tongue'), 1);
  rig.set({ tongueUp: 1 });
  rig.update(0);
  const tongueUp = span(partVertices(rig, 'tongue'), 1);
  assert.ok(tongueUp.max > tongueDown.max + 0.002, 'tongueUp lifts the tongue');

  rig.set({ jaw: 0, lipOpen: 0, smile: 1 });
  rig.update(0);
  const smile = partVertices(rig, 'lipsUpper');
  rig.set({ smile: 0, frown: 1 });
  rig.update(0);
  const frown = partVertices(rig, 'lipsUpper');
  assert.ok(Math.min(...smile.map(v => v[1])) > Math.min(...frown.map(v => v[1])),
    'smile lifts the mouth corners above a frown');

  rig.set({ frown: 0, sneer: 1 });
  rig.update(0);
  const sneer = partVertices(rig, 'lipsUpper');
  const left = sneer.filter((_, index) => index % (13) < 7);
  const right = sneer.filter((_, index) => index % (13) >= 7);
  assert.ok(average(left, 1) > average(right, 1), 'sneer lifts one corner');

  rig.set({ sneer: 0, blinkL: 1, blinkR: 1 });
  rig.update(0);
  const blink = rig.metrics();
  assert.ok(blink.lidCoverageL >= 0.95 && blink.lidCoverageR >= 0.95, 'blink covers the eye');

  rig.set({ blinkL: 0, blinkR: 0, browRaise: 1 });
  rig.update(0);
  assert.ok(rig.metrics().browY > baseline.head.browY + 0.004, 'browRaise lifts the brows');

  const browNeutral = partVertices(rig, 'browL');
  rig.set({ browRaise: 0, browFurrow: 1 });
  rig.update(0);
  const furrow = partVertices(rig, 'browL');
  assert.ok(span(furrow, 1).size > span(browNeutral, 1).size, 'browFurrow tilts the brow');

  rig.set({ browFurrow: 0, browSad: 1 });
  rig.update(0);
  const sad = partVertices(rig, 'browL');
  assert.ok(span(sad, 1).size > span(browNeutral, 1).size, 'browSad tilts the other way');

  rig.set({ browSad: 0, cheekPuff: 1 });
  rig.update(0);
  const cheek = span(partVertices(rig, 'cheekL'), 0);
  rig.set({ cheekPuff: 0 });
  rig.update(0);
  const noCheek = span(partVertices(rig, 'cheekL'), 0);
  assert.ok(cheek.size > noCheek.size + 0.01, 'cheekPuff inflates the cheeks');

  assertFinite(rig);
  rig.dispose();
});

test('gaze aims the pupils at a world target within limits', async () => {
  const root = await loadCharacter('Caio');
  const rig = createFaceRig(THREE, root, { persona: 'caio', idleBlink: false });
  rig.update(0);
  const head = rig.head.getWorldPosition(new THREE.Vector3());
  const anchor = rig.group.getWorldPosition(new THREE.Vector3());
  const right = anchor.clone().add(new THREE.Vector3(1.5, 0, 1.5));
  const left = anchor.clone().add(new THREE.Vector3(-1.5, 0, 1.5));
  for (let i = 0; i < 20; i++) rig.update(1 / 60, { lookAt: right });
  const lookingRight = rig.metrics().pupilX;
  for (let i = 0; i < 20; i++) rig.update(1 / 60, { lookAt: left });
  const lookingLeft = rig.metrics().pupilX;
  assert.ok(lookingRight > 0.001, `right gaze ${lookingRight}`);
  assert.ok(lookingLeft < -0.001, `left gaze ${lookingLeft}`);
  assert.ok(Math.abs(lookingRight) <= 0.006 && Math.abs(lookingLeft) <= 0.006, 'gaze stays clamped');
  assert.ok(anchor.distanceTo(head) < 0.3);
  rig.dispose();
});

test('all parameters at extremes stay finite and inside budget', async () => {
  const root = await loadCharacter('Rafa');
  const rig = createFaceRig(THREE, root, { persona: 'rafa', idleBlink: false });
  for (const name of FACE_PARAMS) rig.set({ [name]: 1 });
  rig.update(1 / 60, { lookAt: new THREE.Vector3(0, 1.6, 1) });
  assertFinite(rig);
  const metrics = rig.metrics();
  assert.ok(metrics.triangles <= 600);
  for (const name of FACE_PARAMS) rig.set({ [name]: 0 });
  rig.update(1 / 60);
  assertFinite(rig);
  rig.reset();
  assert.deepEqual(Array.from(rig.params), FACE_PARAMS.map(() => 0));
  assert.deepEqual(Object.keys(NEUTRAL_FACE_PARAMS).sort(), [...FACE_PARAMS].sort());
  rig.dispose();
});

test('idle blink is a local fallback and external blink wins', async () => {
  const root = await loadCharacter('Luiza');
  const rig = createFaceRig(THREE, root, { persona: 'luiza', idleBlink: true });
  let sawBlink = false;
  for (let i = 0; i < 60 * 12; i++) {
    rig.update(1 / 60);
    if (rig.metrics().lidCoverageL > 0.4) { sawBlink = true; break; }
  }
  assert.ok(sawBlink, 'idle blink closed the eyes at least once in 12 s');

  rig.setIdleBlink(false);
  let blinkedAfterDisable = false;
  for (let i = 0; i < 60 * 12; i++) {
    rig.update(1 / 60);
    if (rig.metrics().lidCoverageL > 0.1) { blinkedAfterDisable = true; break; }
  }
  assert.equal(blinkedAfterDisable, false, 'setIdleBlink(false) stops the fallback blink');

  const rootB = await loadCharacter('Caio');
  const rigB = createFaceRig(THREE, rootB, { persona: 'caio', idleBlink: false });
  rigB.set({ blinkL: 1, blinkR: 1 });
  rigB.update(1 / 60);
  assert.ok(rigB.metrics().lidCoverageL > 0.95, 'external blink is applied');
  rigB.dispose();
  rig.dispose();
});

test('dispose detaches and restores the character overlays', async () => {
  const root = await loadCharacter('Caio');
  const hiddenBefore = [];
  root.traverse(object => { if (object.isSkinnedMesh) hiddenBefore.push([object, object.visible]); });
  const rig = createFaceRig(THREE, root, { persona: 'caio' });
  assert.ok(hiddenBefore.some(([mesh]) => mesh.visible === false), 'original eye/brow overlays hidden');
  rig.setVisible(false);
  assert.equal(rig.group.visible, false);
  rig.dispose();
  assert.equal(rig.group.parent, null);
  for (const [mesh, visible] of hiddenBefore) assert.equal(mesh.visible, visible, 'overlay visibility restored');
});

// Regression: the mouth once sat on the nose tip (~19 mm in front of the
// lips) on every female head, and brows floated over the nose bridge.
// Raycast the real skin in face space and require each part to sit just in
// front of it on every character model.
test('lips and brows sit on the skin of every character', async () => {
  const names = ['Caio', 'Rafa', 'Luiza', 'PlayerWoman', 'PlayerMan',
    'JacketWoman', 'JacketMan', 'FormalWoman', 'FormalMan'];
  for (const name of names) {
    const root = await loadCharacter(name);
    const rig = createFaceRig(THREE, root, { persona: name.toLowerCase(), idleBlink: false });
    root.updateMatrixWorld(true);
    const skins = [];
    root.traverse(object => { if (object.isSkinnedMesh) skins.push(object); });
    const back = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(rig.group.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const ray = new THREE.Raycaster();
    const skinZ = (x, y) => {
      ray.set(new THREE.Vector3(x, y, .5).applyMatrix4(rig.group.matrixWorld), back);
      for (const skin of skins) {
        const hits = ray.intersectObject(skin, false);
        if (hits.length) return .5 - hits[0].distance;
      }
      return NaN;
    };
    const a = rig.anchors;
    const mouthGap = a.mouthZ - skinZ(0, a.mouthY);
    const browGap = a.browZ - (skinZ(-a.eyeSpan, a.browY) + skinZ(a.eyeSpan, a.browY)) / 2;
    assert.ok(mouthGap > 0 && mouthGap < .006, `${name} mouth gap ${(mouthGap * 1000).toFixed(1)} mm`);
    assert.ok(browGap > 0 && browGap < .005, `${name} brow gap ${(browGap * 1000).toFixed(1)} mm`);
    rig.dispose();
  }
});
