import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadWeddingHead } from '../src/date/wedding-head.mjs';
import { rearWeddingHorse } from '../src/date/wedding-horse.mjs';

test('wedding heads use the authored date faces, colours and accessories', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const portraits = [
    ['caio', 'Roxo', ['P1_cabelo', 'P1_bigode', 'P1_oculos']],
    ['rafa', 'Topete', ['P2_cabelo', 'P2_escuro']],
    ['bia', 'Bia', ['NPCBody']],
    ['luiza', 'Cowgirl', ['P3_cabelo', 'P3_chapeu', 'P3_prata']]
  ];
  for (const [matchId, model, details] of portraits) {
    const head = await loadWeddingHead(THREE, async path => {
      assert.equal(path, 'Characters/' + model + '.glb');
      const file = await readFile(new URL('../public/assets/bedroom/' + path, import.meta.url));
      return loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    }, matchId);
    assert.equal(head.userData.modelName, model);
    for (const name of details) assert.ok(head.getObjectByName(name), model + ' is missing ' + name);
    assert.ok(!head.children.some(mesh => /camisa|calca|colete|jaqueta/.test(mesh.name)));
    if (matchId === 'bia') assert.ok(head.children.every(mesh => mesh.geometry.getAttribute('color')));
    const bounds = new THREE.Box3().setFromObject(head);
    assert.ok(bounds.max.y > .4 && bounds.max.x < .4, model + ' should contain the head only');
    for (const mesh of head.children) {
      assert.equal(mesh.material.isMeshPhysicalMaterial, true);
      assert.ok(mesh.material.clearcoat > .5);
      assert.equal(mesh.geometry.attributes.normal.count, mesh.geometry.attributes.position.count);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
});

test('Luiza rides into the aisle and rises with the horse while the hind hooves stay planted', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const file = await readFile(new URL('../public/assets/date/wedding/jorge.glb', import.meta.url));
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  const riding = rearWeddingHorse(THREE, scene);
  const hindLeg = scene.getObjectByName('Jorge_leg_back_left');
  const frontLeg = scene.getObjectByName('Jorge_leg_front_left');
  const at = object => object.getWorldPosition(new THREE.Vector3());
  const entry = at(riding.saddle);
  assert.ok(entry.z > 2.5);
  riding.update(1.6);
  assert.ok(scene.position.z < 2.5);
  assert.ok(Math.abs(frontLeg.rotation.x) > .05);
  riding.update(3.7);
  const planted = at(hindLeg);
  const saddleBeforeRear = at(riding.saddle).y;
  riding.update(6);
  assert.ok(at(frontLeg).y > 1.1);
  assert.ok(at(riding.saddle).y > saddleBeforeRear + .012);
  assert.deepEqual(at(hindLeg).toArray(), planted.toArray());
  riding.update(0, true);
  assert.ok(at(frontLeg).y > 1.1, 'the reduced-motion scene poses immediately');
});
