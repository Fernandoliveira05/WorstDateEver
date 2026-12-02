import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EAT, EDIBLE_PROPS, createCrumbBurst, createMouthTimer, medianColor, mouthPoint } from '../src/food-eating.js';

function part(color) {
  return new THREE.Mesh(new THREE.BoxGeometry(.01, .01, .01), new THREE.MeshStandardMaterial({ color }));
}

test('the median colour ignores a minority part instead of averaging it in', () => {
  const sandwich = new THREE.Group();
  sandwich.add(part(0xc8913f), part(0xc8913f), part(0xc8913f), part(0x1030ff));
  const color = medianColor(THREE, sandwich);
  const expected = new THREE.Color(0xc8913f);
  assert.ok(Math.abs(color.r - expected.r) < 1e-3 && Math.abs(color.b - expected.b) < 1e-3,
    `median ${color.getHexString()}`);
});

test('vertex colours count as samples and empty objects fall back', () => {
  const geometry = new THREE.BoxGeometry(.01, .01, .01);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set(i < count * .75 ? [0, 1, 0] : [1, 0, 0], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  const color = medianColor(THREE, mesh);
  assert.ok(color.g > .9 && color.r < .1, `vertex median ${color.getHexString()}`);
  assert.equal(medianColor(THREE, new THREE.Group(), 0x123456).getHex(), 0x123456);
});

test('food must stay at the mouth for the dwell time', () => {
  const timer = createMouthTimer(.3);
  assert.equal(timer.update(true, .2), false);
  assert.equal(timer.update(false, .016), false, 'leaving the mouth resets');
  assert.equal(timer.update(true, .2), false);
  assert.equal(timer.update(true, .11), true, 'eaten after .3 s at the mouth');
});

test('the mouth is below and in front of the eyes, even looking down', () => {
  const eye = new THREE.Vector3(0, 1.6, 0);
  const mouth = mouthPoint(THREE, eye, new THREE.Vector3(0, -.7, -.7).normalize());
  assert.ok(Math.abs(mouth.y - (1.6 - EAT.mouthDown)) < 1e-9);
  assert.ok(Math.abs(mouth.z + EAT.mouthForward) < 1e-9);
});

test('a bite throws crumbs in the food colour that fall and disappear', () => {
  const parent = new THREE.Group();
  parent.position.set(2, 0, 1);
  const crumbs = createCrumbBurst(THREE, parent);
  const color = new THREE.Color(0xc8913f);
  crumbs.burst(new THREE.Vector3(2, 1.5, 0), color, new THREE.Vector3(0, 0, -1), () => .5);
  assert.ok(crumbs.alive >= 14, `alive ${crumbs.alive}`);
  const tint = new THREE.Color();
  crumbs.mesh.getColorAt(0, tint);
  assert.ok(Math.abs(tint.r - color.r) < .02 && Math.abs(tint.g - color.g) < .02, `crumb ${tint.getHexString()}`);
  const matrix = new THREE.Matrix4();
  crumbs.mesh.getMatrixAt(0, matrix);
  const start = new THREE.Vector3().setFromMatrixPosition(matrix);
  assert.ok(start.distanceTo(new THREE.Vector3(0, 1.5, -1)) < .1, 'spawned at the mouth in parent space');
  for (let i = 0; i < 30; i++) crumbs.tick(1 / 60);
  crumbs.mesh.getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).z < start.z, 'crumbs fly forward');
  for (let i = 0; i < 120; i++) crumbs.tick(1 / 60);
  assert.equal(crumbs.alive, 0, 'all crumbs are gone');
});

test('the edible set names real date foods', () => {
  for (const id of ['picnic_sandwich', 'sushi-nigiri', 'sushi-onigiri', 'cake-slice']) assert.ok(EDIBLE_PROPS.has(id));
  assert.ok(!EDIBLE_PROPS.has('cup') && !EDIBLE_PROPS.has('plate'));
});
