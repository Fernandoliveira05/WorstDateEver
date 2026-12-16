// Opening geometry against the Pietra bedroom replacement: the bird's landing
// point must sit on the new north-window exterior sill, and every opening
// camera anchor / window-entry sample must stay out of solid room geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeBedroomAnchors } from '../src/cinematic/bedroom-anchors.mjs';
import { checkCameraClearance, colliderBoxes } from '../src/cinematic/opening-clearance.mjs';
import { OPENING_SHOTS } from '../src/cinematic/opening-shots.config.mjs';
import {
  CITY_PLACEMENT, cityAnchorToBedroom, cityBoundsToBedroom, cityWindowToBedroom, findBedroomWindow
} from '../src/city/bedroom-window.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = path => JSON.parse(readFileSync(root + path, 'utf8'));
const scene = json('public/assets/bedroom/scene.json');
const rawAnchors = json('public/assets/city/city-anchors.json');
const rawWindow = json('public/assets/city/bedroom-window.json');
const rawBounds = json('public/assets/city/city-bounds.json');
const cityAnchors = Object.fromEntries(rawAnchors.anchors.map(anchor => [anchor.id, cityAnchorToBedroom(anchor, CITY_PLACEMENT)]));
const cityWindow = cityWindowToBedroom(rawWindow, CITY_PLACEMENT);
const cityBounds = cityBoundsToBedroom(rawBounds, CITY_PLACEMENT);
const measured = findBedroomWindow(scene);

// Live measured room fixtures (same values the runtime measures from scene.json).
const bedroom = {
  windowSill: measured.sill,
  windowOpening: measured.opening,
  wall: measured.wall,
  curtains: [
    { min: [-1.99, .97, -2.44], max: [-1.48, 2.34, -2.31] },
    { min: [-.52, .97, -2.44], max: [-.01, 2.34, -2.31] }
  ],
  bed: { min: [.65, .35, .465], max: [1.65, .658, 2.37] },
  phone: { position: [.3, .686, 2.21], normal: [0, 1, 0], up: [0, 0, -1] },
  roomPoint: scene.start
};

test('the bird landing point sits on the new north-window exterior sill', () => {
  assert.deepEqual(measured.wall, { inner: -2.5, outer: -2.62 });
  assert.ok(measured.sill.max[1] === 1 && Math.abs(measured.sill.min[2] + 2.499) < .002);
  const landing = cityAnchors['opening.window_landing'];
  const p = landing.position;
  // On the sill board's horizontal span and the west pane of the new window.
  assert.ok(p[0] > measured.opening.xMin && p[0] < measured.opening.xMax, `landing x ${p[0]}`);
  assert.ok(p[0] < -1 && p[0] > measured.opening.xMin, 'bird uses the west pane');
  assert.ok(Math.abs(p[1] - measured.sill.max[1]) < .02, `landing y ${p[1]} vs sill top ${measured.sill.max[1]}`);
  // Outside the new north wall, on the generated exterior sill.
  assert.ok(p[2] < measured.wall.outer, `landing z ${p[2]} outside wall ${measured.wall.outer}`);
  assert.ok(p[2] > cityWindow.sill.min[2] && p[2] < cityWindow.sill.max[2]);
  assert.ok(p[0] > cityWindow.sill.min[0] && p[0] < cityWindow.sill.max[0]);
  assert.deepEqual(landing.normal, [0, 0, -1]);
  assert.deepEqual(landing.facing, [0, 0, 1]);
  // The route ends exactly on that point and stays out of the room volume.
  const route = cityAnchors['opening.flight_route'];
  assert.deepEqual(route.samples.at(-1), p);
  const room = cityWindow.room;
  for (const sample of route.samples) {
    const inside = sample[0] > room.min[0] && sample[0] < room.max[0] &&
      sample[1] > room.min[1] && sample[1] < room.max[1] &&
      sample[2] > room.min[2] && sample[2] < room.max[2];
    assert.equal(inside, false, 'flight route sample inside the bedroom volume');
  }
});

test('opening camera anchors and the window-entry path never enter solid room geometry', () => {
  const anchors = computeBedroomAnchors(bedroom);
  const colliders = colliderBoxes(scene);
  // Transparent glass panes must not count as solid walls.
  assert.equal(scene.colliders.some(c => c.profileId === 'room-glass'), true);
  assert.equal(colliders.length, scene.colliders.filter(c => c.profileId !== 'room-glass' && !c.shape.sphere).length);

  const op = anchors['opening.window_opening'];
  const interior = anchors['opening.window_interior'];
  const landing = cityAnchors['opening.window_landing'].position;
  const inside = interior.position;
  const outside = [landing[0], op.sillY + OPENING_SHOTS.camera.entry.passHeight, op.faceOut - OPENING_SHOTS.camera.entry.outside];
  const through = [landing[0], op.sillY + OPENING_SHOTS.camera.entry.passHeight + .03, op.faceOut - .08];
  const entrySamples = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const a = outside, b = through, c = inside;
    const p = t <= .5
      ? a.map((v, k) => v + (b[k] - v) * (t / .5))
      : b.map((v, k) => v + (c[k] - v) * ((t - .5) / .5));
    entrySamples.push(p);
  }
  const landingCam = [landing[0] + .48, landing[1] + .16, landing[2] - .5];
  const looking = [landing[0] - OPENING_SHOTS.camera.looking.offset[0] * 0 - .25,
    landing[1] + OPENING_SHOTS.camera.looking.offset[1], landing[2] - OPENING_SHOTS.camera.looking.offset[2]];
  const points = [
    ['window_interior', interior.position],
    ['bed_focus', anchors['opening.bed_focus'].position],
    ['phone_focus', anchors['opening.phone_focus'].position],
    ['phone_closeup', anchors['opening.phone_closeup'].position],
    ['wake_spawn', anchors['gameplay.wake_spawn'].position],
    ['wake_low', anchors['gameplay.wake_spawn'].low],
    ['landing_cam', landingCam],
    ['looking_cam', looking],
    ...entrySamples.map((position, i) => [`entry_${i}`, position])
  ].map(([state, position], i) => ({ t: i * .01, state, position }));
  const report = checkCameraClearance(points, { cityBounds, colliders, opening: cityWindow.opening });
  assert.equal(report.ok, true, JSON.stringify(report.violations.slice(0, 5)));

  // The guard is real: a point inside the wardrobe collider / wall is rejected.
  const bad = checkCameraClearance([
    { t: 0, state: 'test', position: [-.85, 1.3, 2.2] },
    { t: .1, state: 'test', position: [0, 1.5, -2.56] }
  ], { cityBounds, colliders, opening: cityWindow.opening });
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.length >= 2);
});
