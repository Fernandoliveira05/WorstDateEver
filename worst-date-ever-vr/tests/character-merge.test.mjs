import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeCharacterSkins, findRegion, tintRegionColors } from '../src/date/character-merge.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';
import { createFaceRig } from '../src/face/face-rig.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function loadCharacter(name) {
  const buffer = readFileSync(`${ROOT}/public/assets/bedroom/Characters/${name}.glb`);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
  return gltf.scene;
}

function skinStats(root) {
  let visible = 0, triangles = 0;
  const names = [];
  root.traverse(object => {
    if (!object.isSkinnedMesh) return;
    names.push(object.name + ':' + (object.material?.name ?? ''));
    if (object.visible) visible++;
    const index = object.geometry.index;
    triangles += Math.round((index ? index.count : object.geometry.attributes.position.count) / 3);
  });
  return { visible, triangles, names };
}

test('every character merges its flat-colour pieces into one skinned mesh', async () => {
  for (const name of ['Caio', 'Rafa', 'Luiza', 'JacketWoman', 'JacketMan', 'FormalMan', 'Cowgirl']) {
    const root = await loadCharacter(name);
    root.updateMatrixWorld(true);
    const before = skinStats(root);
    shareSkeletons(root);
    const { mesh, regions } = mergeCharacterSkins(THREE, root, { name: `${name} merged` });
    const after = skinStats(root);

    assert.ok(before.visible > 3, `${name}: the GLB starts with several pieces (${before.visible})`);
    assert.equal(after.visible, 1, `${name}: exactly one visible skinned mesh`);
    assert.equal(mesh.name, `${name} merged`);
    assert.ok(mesh.isSkinnedMesh);
    assert.equal(regions.length, before.visible, `${name}: one region per source piece`);
    assert.equal(after.triangles, before.triangles, `${name}: triangle count is preserved`);
    assert.ok(mesh.geometry.attributes.color, `${name}: material colours are baked per vertex`);
    assert.equal(mesh.material.vertexColors, true);
    assert.equal(mesh.geometry.index.count, after.triangles * 3);

    // Region addressability replaces material-name lookups.
    const skin = findRegion(regions, (material, source) => /^skin$/i.test(material) && /head/i.test(source));
    if (regions.some(region => /^skin$/i.test(region.material))) {
      assert.ok(skin, `${name}: the skin region is addressable`);
      assert.match(skin.mesh, /head/i, `${name}: skin region still names its authored head mesh`);
    } else {
      assert.ok(regions.every(region => region.vertexCount > 0 && region.indexCount > 0),
        `${name}: every source piece is addressable by region`);
    }
  }
});

test('the face rig calibrates and animates a merged character by region', async () => {
  for (const name of ['Caio', 'Rafa', 'Luiza']) {
    const root = await loadCharacter(name);
    shareSkeletons(root);
    const { mesh, regions } = mergeCharacterSkins(THREE, root, { name: `${name} merged` });
    const trianglesBefore = mesh.geometry.index.count;

    const rig = createFaceRig(THREE, root, { persona: name.toLowerCase(), idleBlink: false });
    assert.equal(rig.mesh.name, 'Face rig mesh');
    assert.notEqual(rig.mesh.material, mesh.material, `${name}: the face is its own draw call`);
    assert.ok(rig.metrics().triangles > 100, `${name}: the procedural face was built`);
    assert.ok(rig.metrics().headWidth > 0.1, `${name}: the head region was measured`);
    assert.ok(rig.group.parent?.name === 'Head', `${name}: the face follows the Head bone`);

    const skin = findRegion(regions, (material, source) => /^skin$/i.test(material) && /head/i.test(source));
    assert.equal(rig.anchors.skinColor, skin.color, `${name}: the face uses the region colour`);

    // Eye/brow overlays are triangles now, not hidden meshes.
    const trianglesHidden = mesh.geometry.index.count < trianglesBefore;
    assert.ok(trianglesHidden, `${name}: the authored eye/brow triangles were removed`);
    rig.set({ jaw: .8, lipOpen: .6 });
    rig.update(1 / 60);
    assert.ok(rig.metrics().mouthGap > 0.01, `${name}: the mouth opens after merging`);
    rig.dispose();
    assert.equal(mesh.geometry.index.count, trianglesBefore, `${name}: dispose restores the merged index`);
  }
});

test('region colours can be desaturated without losing the palette', async () => {
  const root = await loadCharacter('Rafa');
  shareSkeletons(root);
  const { mesh, regions } = mergeCharacterSkins(THREE, root);
  const original = mesh.geometry.attributes.color.array.slice();
  const head = findRegion(regions, (material, source) => /^skin$/i.test(material) && /head/i.test(source));
  const sample = head.vertexStart * 3;
  const spread = array => Math.max(array[sample], array[sample + 1], array[sample + 2]) -
    Math.min(array[sample], array[sample + 1], array[sample + 2]);
  const before = spread(original);
  assert.equal(tintRegionColors(mesh, original, 1), true);
  const desaturated = mesh.geometry.attributes.color.array;
  assert.ok(spread(desaturated) < before * .05, 'a full tint flattens the skin hue');
  assert.ok(spread(original) === before, 'the snapshot is untouched');
  tintRegionColors(mesh, original, 0);
  assert.deepEqual([...mesh.geometry.attributes.color.array.slice(0, 9)], [...original.slice(0, 9)],
    'zero restores the authored palette');
});
