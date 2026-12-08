// Street-walker LOD: the walk-cycle cadence for the distant pedestrians seen
// through the bedroom window, and the merge that turns each walker's 10-15
// flat-colour skinned pieces into a single skinned draw call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { walkerAnimationInterval, walkerUpdateDue } from '../src/street-walker-lod.mjs';
import { mergeCharacterSkins } from '../src/date/character-merge.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the walker animation cadence drops with distance and recovers near the window', () => {
  assert.equal(walkerAnimationInterval(4), 0, 'a walker at the window animates every frame');
  assert.equal(walkerAnimationInterval(9), 1 / 20, 'mid street animates at ~20 Hz');
  assert.equal(walkerAnimationInterval(20), 1 / 12, 'the far end of the street animates at ~12 Hz');
  assert.equal(walkerAnimationInterval(-1), 0, 'a bogus distance never freezes the walker');
  assert.equal(walkerAnimationInterval(NaN), 0);
});

test('walkerUpdateDue quantises mixer setTime to the cadence', () => {
  assert.equal(walkerUpdateDue(0, undefined, 1 / 20), true, 'first update always fires');
  assert.equal(walkerUpdateDue(0.04, 0, 1 / 20), false, 'a 40 ms gap is too short for 20 Hz');
  assert.equal(walkerUpdateDue(0.06, 0, 1 / 20), true, 'a 60 ms gap fires');
  assert.equal(walkerUpdateDue(10, 9, 0), true, 'a zero interval means every frame');
});

test('the two street walker models merge to a single skinned mesh', async () => {
  const ROOT = new URL('../', import.meta.url);
  for (const name of ['BarGuest', 'Cowgirl']) {
    const buffer = readFileSync(new URL(`public/assets/bedroom/Characters/${name}.glb`, ROOT));
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    const gltf = await new Promise((resolve, reject) =>
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const before = (() => { let count = 0; root.traverse(object => { if (object.isSkinnedMesh && object.visible !== false) count++; }); return count; })();
    shareSkeletons(root);
    const { mesh } = mergeCharacterSkins(THREE, root, { name: `${name} merged` });
    const after = (() => { let count = 0; root.traverse(object => { if (object.isSkinnedMesh && object.visible !== false) count++; }); return count; })();
    assert.ok(before >= 2, `${name}: the walker GLB starts with more than one piece (${before})`);
    assert.equal(after, 1, `${name}: exactly one visible skinned mesh remains`);
    assert.equal(mesh.name, `${name} merged`);
    assert.ok(mesh.geometry.attributes.color, `${name}: flat colours are baked per vertex`);
    assert.equal(mesh.material.vertexColors, true);
  }
});

test('bedroom-scenery merges each walker after loading it', () => {
  const scenery = source('src/bedroom-scenery.js');
  const walker = scenery.slice(scenery.indexOf('const walkers = data.walkers'), scenery.indexOf('const birds = data.window.birds'));
  assert.match(walker, /shareSkeletons\(model\)/, 'the walker skeleton is shared before merging');
  assert.match(walker, /mergeCharacterSkins\(THREE, model/, 'the walker pieces are merged into one draw call');
  const tick = scenery.slice(scenery.indexOf('function tick(delta) {'), scenery.indexOf('export function createWindowVisibility'));
  assert.match(tick, /walkerAnimationInterval\(/, 'the walk-cycle cadence is distance based');
  assert.match(tick, /walkerUpdateDue\(/, 'the mixer setTime is quantised');
});
