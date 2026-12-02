import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTeleportPreview, teleportArcPoint } from '../src/bedroom-teleport.js';

test('the teleport arc starts at the hand, ends on the floor and bows upward', () => {
  const from = new THREE.Vector3(.2, 1.35, -.4);
  const to = new THREE.Vector3(1.1, 0, 1.4);
  const out = new THREE.Vector3();
  teleportArcPoint(out, from, to, 0);
  assert.ok(out.distanceTo(from) < 1e-6);
  teleportArcPoint(out, from, to, 1);
  assert.ok(out.distanceTo(to) < 1e-6);
  teleportArcPoint(out, from, to, .5);
  const straightMidpoint = (from.y + to.y) * .5;
  assert.ok(out.y > straightMidpoint + .1, `mid arc height ${out.y}`);
});

test('hand teleport preview shows a floor ring and a live arc', () => {
  const parent = new THREE.Group();
  const preview = createTeleportPreview(THREE, parent);
  assert.equal(preview.visible, false);
  assert.equal(parent.children.includes(preview.root), true);

  const spot = new THREE.Vector3(.8, 0, 1.2);
  preview.show(spot, new THREE.Vector3(0, 1.3, -.3));
  assert.equal(preview.visible, true);
  assert.ok(preview.target.position.distanceTo(spot) < 1e-6);
  assert.equal(preview.arcPositions.length, 90);

  preview.tick(.9);
  assert.ok(preview.ring.scale.x > .9 && preview.ring.scale.x < 1.1);

  preview.show(spot, new THREE.Vector3(0, 1.3, -.3), false);
  assert.equal(preview.valid, false);
  assert.equal(preview.ring.material.color.getHex(), 0xff5a5a);
  assert.equal(preview.arc.material.color.getHex(), 0xff5a5a);
  preview.show(spot, new THREE.Vector3(0, 1.3, -.3), true);
  assert.equal(preview.valid, true);
  assert.equal(preview.ring.material.color.getHex(), 0x56b8ff);

  preview.hide();
  assert.equal(preview.visible, false);
  preview.dispose();
  assert.equal(parent.children.includes(preview.root), false);
});
