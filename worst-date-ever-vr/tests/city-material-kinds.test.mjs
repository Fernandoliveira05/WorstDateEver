import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCityMaterials } from '../src/city/city-materials.js';

// three re-derives a program's parameters/cache key (getProgramCacheKey) every
// time two consecutive draws disagree on instancing; one city material shared by
// static chunks, instanced props and coloured instances did that ~35x a frame in
// the opening flight (docs/fixes/perf-opening). Each draw kind gets its own
// material; the programs stay identical.
test('city materials are split per draw kind but keep one program cache key', () => {
  const materials = createCityMaterials(THREE);
  const texture = new THREE.Texture();
  const source = new THREE.MeshStandardMaterial({ map: texture, name: 'paint' });
  const plain = materials.adopt(source);
  const instanced = materials.adopt(source, 'instanced');
  const coloured = materials.adopt(source, 'instancedColor');
  assert.equal(materials.adopt(source), plain, 'same kind is cached');
  assert.equal(materials.adopt(source, 'instanced'), instanced);
  assert.equal(new Set([plain, instanced, coloured]).size, 3);
  assert.equal(plain.customProgramCacheKey(), instanced.customProgramCacheKey());
  assert.equal(plain.customProgramCacheKey(), coloured.customProgramCacheKey());
  assert.equal(plain.name, instanced.name);
  assert.equal(plain.map, instanced.map);
  assert.equal(plain.vertexColors, coloured.vertexColors);
});
