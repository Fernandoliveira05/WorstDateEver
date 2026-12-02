import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Box, Body, Vec3 } from 'cannon-es';
import { fitSourced } from '../src/date/sourced.js';
import { tabletopGripZones } from '../src/date/venue-grips.js';
import { authoredGrip } from '../src/grip-pose.mjs';

test('rotated source assets match the authored dimensions and centre', () => {
  const model = new THREE.Group();
  model.name = 'wall';
  const panel = new THREE.Mesh(new THREE.BoxGeometry(.16, 2, 4));
  panel.position.set(-.09, 1, .25);
  model.add(panel);
  const size = [2.8, 3.3, .18], at = [1, 1.65, -4];
  const fitted = fitSourced(THREE, model, size, at, [0, Math.PI / 2, 0]);
  const bounds = new THREE.Box3().setFromObject(fitted, true);
  assert.ok(bounds.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(...size)) < 1e-6);
  assert.ok(bounds.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(...at)) < 1e-6);
  assert.equal(fitted.userData.sourcedModel, 'wall');
  assert.ok(model.position.lengthSq() === 0);
});

test('new downloaded art matches its published CC0 provenance record', () => {
  const root = new URL('../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('content/shared/sourced-assets.json', root)));
  const newArt = manifest.items.filter(item => item.sha256);
  assert.ok(newArt.length > 0);
  for (const art of newArt) {
    assert.equal(art.license, 'CC0-1.0');
    assert.match(art.source, /^https:\/\/poly\.pizza\/m\//);
    const model = readFileSync(new URL('public/' + art.file, root));
    assert.equal(model.toString('ascii', 0, 4), 'glTF');
    assert.equal(createHash('sha256').update(model).digest('hex'), art.sha256);
  }
});

test('an overhead reach for the picnic crate finds the outside rim with either hand', () => {
  const size = [.28, .13, .23];
  const body = new Body({ shape: new Box(new Vec3(...size.map(value => value / 2))) });
  const zones = tabletopGripZones('picnic-produce', size);
  const contact = new THREE.Vector3(0, .07, 0);
  for (const [side, sign] of [['left', -1], ['right', 1]]) {
    const from = new THREE.Vector3(sign * .19, .22, .03);
    const grip = authoredGrip(THREE, body, zones, contact, from, new THREE.Quaternion(), side);
    assert.equal(grip.profile, 'wrap');
    assert.ok(grip.anchor.x * sign > .13);
    assert.ok(grip.position.x * sign > size[0] / 2);
  }
});
