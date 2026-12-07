import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { venueGripSurface } from '../src/date/venue-grip-surface.js';
import { seatVenueGripZones, tabletopGripZones } from '../src/date/venue-grips.js';
import { HEAVY_ONE_HAND_SECONDS, interactableProfile } from '../src/interaction/profiles.mjs';
import { advanceGripLoad } from '../src/interaction/body-drive.mjs';

const root = new URL('../', import.meta.url);
const readJson = path => JSON.parse(readFileSync(new URL(path, root)));

const venue = readJson('content/shared/venue-layout.json');
const sushi = readJson('content/shared/sushi-layout.json');
const boteco = readJson('content/shared/boteco-layout.json');
const cantina = readJson('content/shared/cantina-layout.json');
const park = readJson('content/shared/park-layout.json');

// Mirrors the runtime call sites in src/date/venue.js so a prop that would
// spawn with `grip_zones: null` cannot slip through again.
function zoneForVenueProp(id, size, kind, grip) {
  return tabletopGripZones(id, size, { kind, grip });
}

function assertZones(id, zones) {
  assert.ok(Array.isArray(zones) && zones.length > 0, `${id} has no authored grip zones`);
  for (const zone of zones) {
    assert.equal(zone.local_position_m.length, 3, `${id} zone position`);
    assert.equal(zone.local_normal.length, 3, `${id} zone normal`);
    assert.equal(zone.local_tangent.length, 3, `${id} zone tangent`);
    assert.ok(zone.approach_half_angle_deg >= 100, `${id} zone approach cone`);
    assert.ok(zone.left_hand_allowed && zone.right_hand_allowed, `${id} zone hands`);
    assert.ok(zone.finger_pose, `${id} zone pose`);
    assert.ok(Number.isFinite(zone.reach_m) && Number.isFinite(zone.clearance_m), `${id} zone reach`);
  }
}

test('every authored sushi prop has at least one grip zone', () => {
  for (const prop of sushi.props)
    assertZones(prop.id, zoneForVenueProp(prop.id, prop.size, prop.kind, prop.grip));
});

test('every authored boteco (bar) prop has at least one grip zone', () => {
  for (const prop of boteco.props)
    assertZones(prop.id, zoneForVenueProp(prop.id, prop.size, prop.kind, prop.grip));
});

test('every cantina (bistro) prop has at least one grip zone', () => {
  assert.equal(cantina.props.length, 33);
  for (const prop of cantina.props)
    assertZones(prop.id, zoneForVenueProp(prop.id, prop.size, prop.kind, prop.grip));
});

test('the base cup/plate/menu props have grip zones', () => {
  for (const prop of venue.props)
    assertZones(prop.id, zoneForVenueProp(prop.id, prop.size, prop.kind));
});

test('every authored park prop has at least one grip zone', () => {
  for (const prop of park.props) {
    if (prop.cloth) continue;
    assertZones(prop.id, zoneForVenueProp(prop.id, prop.size, prop.kind, prop.grip));
  }
});

test('venue grip families match how a hand holds each shape', () => {
  const families = [
    // a generic cup still offers a body wrap (the bar tumbler is curated below)
    ['cup', zoneForVenueProp('cup', [.115, .18, .115], 'cup')],
    ['water-glass', zoneForVenueProp('water-glass', [.1135, .1504, .1125])],
    // plates: rim pinch
    ['plate', zoneForVenueProp('plate', [.24, .04, .24], 'plate')],
    ['cantina-spaghetti', zoneForVenueProp('cantina-spaghetti', [.26, .1099, .26], 'plate')],
    // menu: edge pinch
    ['menu', zoneForVenueProp('menu', [.21, .022, .3], 'menu')],
    // bottle: body wrap + neck
    ['cantina-wine-bottle', zoneForVenueProp('cantina-wine-bottle', [.077, .3275, .077], 'wrap')],
    ['bar-bottle', zoneForVenueProp('bar-bottle', [.1682, .315, .1339])],
    // cutlery / food: precision pinch
    ['cantina-fork-1', zoneForVenueProp('cantina-fork-1', [.0238, .0166, .1755], 'pinch')],
    ['chopsticks', zoneForVenueProp('chopsticks', [.2322, .009, .0405], 'pinch')]
  ];
  const poses = zones => new Set(zones.map(zone => zone.finger_pose));
  assert.ok(poses(families[0][1]).has('power'), 'cup body wrap');
  assert.ok(poses(families[0][1]).has('power'), 'cup rim');
  assert.ok(poses(families[1][1]).has('power'), 'glass body wrap');
  assert.ok(poses(families[2][1]).has('flat_edge'), 'plate rim');
  assert.ok(poses(families[3][1]).has('flat_edge'), 'cantina plate rim');
  assert.ok(poses(families[4][1]).has('flat_edge'), 'menu edge');
  assert.ok(poses(families[5][1]).has('power'), 'bottle body');
  assert.ok(poses(families[6][1]).has('power'), 'bar bottle body');
  assert.ok(poses(families[7][1]).has('precision'), 'fork pinch');
  assert.ok(poses(families[8][1]).has('precision'), 'chopsticks pinch');
  // Plates offer a palm support on top; cups/bottles offer a rim/neck from above.
  assert.ok(poses(families[2][1]).has('palm_support'), 'plate palm support');
  assert.ok(poses(families[3][1]).has('palm_support'), 'cantina plate palm support');
});

test('the caipirinha water glass only offers a low side wrap', () => {
  const zones = zoneForVenueProp('water-glass', [.1135, .1504, .1125]);
  assert.ok(zones.length >= 4, 'water glass has side zones');
  // No rim/top zone: a top approach used to put the fingers in the drink.
  assert.ok(zones.every(zone => Math.abs(zone.local_normal[1]) < .01), 'no top-cap grip');
  assert.ok(zones.every(zone => zone.finger_pose === 'power'), 'all grips are wraps');
  assert.ok(zones.every(zone => zone.wrap_reach_m === .076), 'short wrap reach');
  assert.ok(zones.every(zone => zone.wrap_clearance_m === .010), 'tight wrap clearance');
});

test('the menu pinches its edge with a thumb on the top cover', () => {
  const zones = zoneForVenueProp('menu', [.21, .022, .3], 'menu');
  assert.ok(zones.every(zone => zone.finger_pose === 'flat_edge'), 'menu edge pose');
  assert.ok(zones.every(zone => zone.top_thumb === true), 'top-cover thumb target');
  assert.deepEqual(zones[0].local_palm_normal, [0, -1, 0], 'palm under the panel');
  assert.equal(zones[0].rim_reach_m, .102);
  assert.equal(zones[0].rim_clearance_m, .034);
});

test('venue chairs drop one-handed at ~2 s and hold with two hands', () => {
  const chair = interactableProfile('venue-chair-dynamic');
  const grab = chair.modules.GrabProfile;
  assert.equal(grab.heavy, true, 'venue chair is heavy');
  assert.equal(grab.hands, 2, 'venue chair settles into two hands');
  assert.equal(grab.requiresTwoHands, true);
  assert.equal(grab.oneHandSeconds, HEAVY_ONE_HAND_SECONDS);

  const dt = 1 / 72;
  // One hand: strain builds, still held just under the budget, dropped at it.
  const building = advanceGripLoad(1.98, dt, 1, chair);
  assert.equal(building.drop, false);
  assert.ok(building.strain > .98);
  const dropped = advanceGripLoad(building.seconds, dt, 1, chair);
  assert.equal(dropped.drop, true);

  // Two hands clear the countdown and never drop.
  assert.deepEqual(advanceGripLoad(building.seconds, dt, 2, chair), { seconds: 0, strain: 0, drop: false });

  // Light tableware never builds strain or drops.
  for (const id of ['cup', 'plate', 'beer-bucket', 'picnic_basket']) {
    const profile = interactableProfile(id);
    assert.equal(profile.modules.GrabProfile.heavy, false, `${id} stays one-hand`);
    assert.equal(advanceGripLoad(10, dt, 1, profile).drop, false, `${id} never overloads`);
  }
});

test('mesh-seated grips follow a transformed visual smaller than its collider', () => {
  const prop = new THREE.Group();
  prop.position.set(1, 2, 3);
  prop.rotation.y = Math.PI / 3;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(.04, .08, .04));
  wall.position.x = .015;
  prop.add(wall);
  const surface = venueGripSurface(THREE, prop, { position: prop.position, quaternion: prop.quaternion });
  const zones = seatVenueGripZones(THREE, tabletopGripZones('cup', [.2, .2, .2]), surface);
  assert.ok(Math.abs(zones[0].local_position_m[0] - .035) < 1e-6);
  assert.ok(Math.abs(surface.signedDistance(new THREE.Vector3(.05, 0, 0)) - .015) < 1e-6);
  assert.ok(Math.abs(surface.signedDistance(new THREE.Vector3(.03, 0, 0)) + .005) < 1e-6);
});
