// The first-person avatar body is also merged to one skinned draw call. The
// teammate models have a simplified hand (Wrist/Middle2) rather than the old
// Quaternius finger rig, so the body is merged and its hand-bound triangles
// survive, but createAvatarHand no longer animates fingers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeCharacterSkins } from '../src/date/character-merge.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';
import { handTriangles } from '../src/avatar-hands.js';

const ROOT = new URL('../', import.meta.url);

async function loadPlayer() {
  const buffer = readFileSync(new URL('public/assets/bedroom/Characters/ParkCap.glb', ROOT));
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
  return gltf.scene;
}

function skinCount(root) {
  let count = 0;
  root.traverse(object => { if (object.isSkinnedMesh && object.visible !== false) count++; });
  return count;
}

test('the avatar body merges to one skinned mesh and still yields hand triangles', async () => {
  const root = await loadPlayer();
  root.updateMatrixWorld(true);
  assert.ok(skinCount(root) >= 2, 'the avatar GLB starts with more than one piece');

  // Collect the wrist bones the way bedroom-avatar.js does.
  const bones = {};
  root.traverse(object => { if (object.isBone) bones[object.name.replace(/([LR])$/, '.$1').replace(/\.\./g, '.')] = object; });
  const wrist = bones['Wrist.L'] || bones['Wrist.R'];

  shareSkeletons(root);
  const { mesh } = mergeCharacterSkins(THREE, root, { name: 'ParkCap merged' });
  assert.equal(skinCount(root), 1, 'exactly one visible skinned mesh remains');
  assert.equal(mesh.name, 'ParkCap merged');
  assert.ok(mesh.geometry.attributes.color, 'flat colours are baked per vertex');
  assert.equal(mesh.material.vertexColors, true);

  // The hand geometry is bound to the wrist, so the merged skin still contains
  // hand triangles after the merge.
  assert.ok(wrist, 'a wrist bone is found by name');
  const triangles = handTriangles(mesh.geometry, mesh.skeleton.bones, wrist);
  assert.ok(triangles.length >= 3, `hand triangles remain after the merge (${triangles.length / 3} tris)`);
});

test('bedroom-avatar shares the skeleton and merges the body, keeping layer 26', () => {
  const source = readFileSync(new URL('src/bedroom-avatar.js', ROOT), 'utf8');
  const load = source.slice(source.indexOf('const pending = load('), source.indexOf('const named = (name, side)'));
  assert.match(load, /shareSkeletons\(model\)/, 'the avatar skeleton is shared before merging');
  assert.match(load, /mergeCharacterSkins\(THREE, model/, 'the avatar body is merged');
  assert.match(load, /mergedAvatar\?\.layers\.set\(26\)/, 'the merged mesh keeps the first-person layer');
});
