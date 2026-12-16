import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBedroomAnchors, BEDROOM_ANCHOR_NAMES } from '../src/cinematic/bedroom-anchors.mjs';
import { createAnchorRegistry } from '../src/cinematic/scene-anchor.js';
import { createCameraRail } from '../src/cinematic/cinematic-camera-rail.js';
import * as THREE from 'three';

// Measured from the Pietra bedroom (north wall window at z = -2.50, bed and
// nightstand against the south wall; docs/pietra-bedroom/MAPPING.md).
const bedroom = {
  windowSill: { min: [-1.95, .95, -2.499], max: [-.05, 1, -2.249] },
  windowOpening: { min: [-1.699, 1.002, -2.555], max: [-.301, 2.199, -2.545] },
  wall: { inner: -2.5, outer: -2.62 },
  curtains: [
    { min: [-1.99, .97, -2.44], max: [-1.48, 2.34, -2.31] },
    { min: [-.52, .97, -2.44], max: [-.01, 2.34, -2.31] }
  ],
  bed: { min: [.65, .35, .465], max: [1.65, .658, 2.37] },
  phone: { position: [.3, .686, 2.21], normal: [0, 1, 0], up: [0, 0, -1] },
  roomPoint: [-.15, 1.53, .8]
};

test('bedroom anchors are derived from the real Pietra room furniture', () => {
  const anchors = computeBedroomAnchors(bedroom);
  for (const name of BEDROOM_ANCHOR_NAMES) assert.ok(anchors[name]?.position, name);
  const opening = anchors['opening.window_opening'];
  assert.deepEqual(opening.inward, [0, 0, 1]);
  assert.equal(opening.sillY, 1);
  assert.equal(opening.faceIn, -2.5);
  assert.equal(opening.faceOut, -2.62);
  // The far pane (away from the bed) matches the bird's west landing pane.
  assert.ok(Math.abs(opening.position[0] + 1.349) < .002, 'pane x ' + opening.position[0]);
  // Exterior is outside the north wall, interior inside, landing sits on the sill.
  assert.ok(anchors['opening.window_exterior'].position[2] < -2.62);
  assert.ok(anchors['opening.window_interior'].position[2] > -2.5);
  const landing = anchors['opening.window_landing'].position;
  assert.equal(landing[1], 1);
  assert.ok(landing[2] >= -2.499 && landing[2] <= -2.249);
  assert.ok(landing[0] > -1.95 && landing[0] < -.05);
  // The phone close-up looks down at the phone, clear of the south wall.
  const close = anchors['opening.phone_closeup'];
  assert.ok(close.position[1] > .686 + .15);
  assert.ok(close.position[2] < 2.43, 'phone close-up stays clear of the south wall');
  assert.ok(Math.abs(close.target[0] - .3) < .01 && Math.abs(close.target[2] - 2.206) < .01);
  // The wake spawn stands at eye height, beside the nightstand, facing the phone.
  const spawn = anchors['gameplay.wake_spawn'];
  assert.equal(spawn.position[1], 1.53);
  const d = Math.hypot(spawn.position[0] - .3, spawn.position[2] - 2.21);
  assert.ok(d > .7 && d < .95, 'spawn distance ' + d);
  // The bed shot stands on the room side of the bed (west), above the mattress.
  const bed = anchors['opening.bed_focus'];
  assert.ok(bed.position[0] < .65 && bed.position[1] > .658);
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
