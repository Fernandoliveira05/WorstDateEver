import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBedroomAnchors, BEDROOM_ANCHOR_NAMES } from '../src/cinematic/bedroom-anchors.mjs';
import { createAnchorRegistry } from '../src/cinematic/scene-anchor.js';
import { createCameraRail } from '../src/cinematic/cinematic-camera-rail.js';
import * as THREE from 'three';

// Measured from the current bedroom (window wall at +z, bed against -z).
const bedroom = {
  windowSill: { min: [.31, .94, 3.04], max: [2.17, 1.03, 3.4] },
  curtains: [{ min: [.225, .876, 3.054], max: [.636, 2.268, 3.174] }, { min: [1.834, .876, 3.054], max: [2.245, 2.268, 3.174] }],
  bed: { min: [-1.706, .48, -2.05], max: [-.174, .664, -.011] },
  phone: { position: [.2, .955, -1.7], normal: [0, 1, 0], up: [-1, 0, 0] },
  roomPoint: [-.04, 1.53, .66]
};

test('bedroom anchors are derived from the real furniture', () => {
  const anchors = computeBedroomAnchors(bedroom);
  for (const name of BEDROOM_ANCHOR_NAMES) assert.ok(anchors[name]?.position, name);
  const opening = anchors['opening.window_opening'];
  assert.deepEqual(opening.inward, [0, 0, -1]);
  assert.equal(opening.sillY, 1.03);
  // Exterior is outside the wall, interior inside, landing sits on the sill.
  assert.ok(anchors['opening.window_exterior'].position[2] > 3.4);
  assert.ok(anchors['opening.window_interior'].position[2] < 3.04);
  const landing = anchors['opening.window_landing'].position;
  assert.equal(landing[1], 1.03);
  assert.ok(landing[2] > 3.04 && landing[2] <= 3.4);
  assert.ok(landing[0] > .31 && landing[0] < 2.17);
  // The phone close-up looks down at the phone from above it.
  const close = anchors['opening.phone_closeup'];
  assert.ok(close.position[1] > .955 + .15);
  assert.deepEqual(close.target.map(v => Math.round(v * 100)), [20, 96, -170].map((v, i) => i === 0 ? 20 : v));
  // The wake spawn stands at eye height, beside the nightstand, facing the phone.
  const spawn = anchors['gameplay.wake_spawn'];
  assert.equal(spawn.position[1], 1.53);
  const d = Math.hypot(spawn.position[0] - .2, spawn.position[2] + 1.7);
  assert.ok(d > .7 && d < .95, 'spawn distance ' + d);
  // The bed shot stands on the room side of the bed, above the mattress.
  const bed = anchors['opening.bed_focus'];
  assert.ok(bed.position[0] > -.174 && bed.position[1] > .664);
});

test('anchor registry supports static, live and override anchors', () => {
  const registry = createAnchorRegistry(THREE);
  registry.setAll(computeBedroomAnchors(bedroom));
  const holder = new THREE.Object3D();
  holder.position.set(1, 2, 3);
  registry.track('opening.city_start', holder, { offset: [0, 1, 0] });
  assert.deepEqual(registry.get('opening.city_start').position, [1, 3, 3]);
  holder.position.x = 5;
  assert.deepEqual(registry.get('opening.city_start').position, [5, 3, 3]);
  registry.override({ 'opening.window_exterior': { position: [9, 9, 9] } });
  assert.deepEqual(registry.get('opening.window_exterior').position, [9, 9, 9]);
  assert.ok(registry.get('opening.window_exterior').target, 'override keeps measured fields');
  assert.ok(registry.missing().includes('opening.bird_pov_start'));
  registry.dispose();
});

test('camera rail samples from anchors, starts and ends on its keyframes', () => {
  const registry = createAnchorRegistry(THREE).setAll(computeBedroomAnchors(bedroom));
  const rail = createCameraRail(THREE, [
    { position: 'opening.window_interior', target: 'opening.window_interior#target', fov: 60 },
    { position: 'opening.bed_focus', target: 'opening.bed_focus#target' },
    { position: 'opening.phone_closeup', target: 'opening.phone_closeup#target', fov: 42 }
  ], { anchors: registry });
  const first = rail.sample(0);
  const start = { position: first.position.clone(), fov: first.fov };
  const end = { ...rail.sample(1) };
  assert.ok(start.position.distanceTo(registry.vector('opening.window_interior')) < 1e-6);
  assert.equal(start.fov, 60);
  assert.ok(rail.sample(1).position.distanceTo(registry.vector('opening.phone_closeup')) < 1e-6);
  assert.equal(end.fov, 42);
  // Continuous: no jump bigger than 5 cm per 1/200 step.
  let last = rail.sample(0).position.clone();
  for (let i = 1; i <= 200; i++) {
    const point = rail.sample(i / 200).position;
    assert.ok(point.distanceTo(last) < .05, 'jump at ' + i);
    last.copy(point);
  }
  registry.dispose();
});
