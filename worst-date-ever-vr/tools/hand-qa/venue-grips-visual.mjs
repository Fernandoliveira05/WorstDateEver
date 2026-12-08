// Headless finger-fit QA for the venue grip zones. Loads the real first-person
// player hand, poses it on each representative venue prop through the same
// shared `authoredGrip` / `createStandaloneHand` path the game uses, and
// measures how far every fingertip sits from the prop surface (negative =
// inside the mesh). Writes a markdown table + JSON into
// docs/evidence/venue-grips/.
//
// This mirrors tools/hand-qa/round4.test.mjs (the bedroom VISUAL_QA round):
// it is a geometric check of "fingers contact the surface without
// intersecting", not a rendered screenshot (no headless WebGL in node).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { Body, Box, Vec3 } from 'cannon-es';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createStandaloneHand } from '../../src/avatar-hands.js';
import { authoredGrip, gripSurface } from '../../src/grip-pose.mjs';
import { tabletopGripZones } from '../../src/date/venue-grips.js';

const root = new URL('../../', import.meta.url);

// Representative props spanning every grip family across the four venues.
// `kind`/`grip` mirror the authored layout fields the venue passes through.
const props = [
  ['cup', 'cup (base/picnic)', [.115, .18, .115], 'cup', undefined],
  ['water-glass', 'water glass (bar)', [.1135, .1504, .1125], undefined, undefined],
  ['plate', 'plate (base)', [.24, .04, .24], 'plate', undefined],
  ['cantina-spaghetti', 'spaghetti plate (bistro)', [.26, .1099, .26], 'plate', 'lateral'],
  ['menu', 'menu (all venues)', [.21, .022, .3], 'menu', undefined],
  ['cantina-wine-bottle', 'wine bottle (bistro)', [.077, .3275, .077], 'wrap', 'power'],
  ['bar-bottle', 'beer bottle (bar)', [.1682, .315, .1339], undefined, undefined],
  ['sake-flask', 'sake flask (sushi)', [.1862, .2118, .166], undefined, 'power'],
  ['cantina-fork-1', 'fork (bistro)', [.0238, .0166, .1755], 'pinch', 'pinch'],
  ['chopsticks', 'chopsticks (sushi)', [.2322, .009, .0405], undefined, 'pinch'],
  ['cantina-bread-basket', 'bread basket (bistro)', [.264, .0786, .264], 'wrap', 'power'],
  ['beer-bucket', 'beer bucket (bar)', [.23, .2123, .304], undefined, undefined],
  ['sushi-nigiri', 'nigiri (sushi)', [.085, .042, .046], undefined, 'pinch'],
  ['cantina-salt', 'salt shaker (bistro)', [.046, .0864, .046], 'mug', 'pinch']
];

const DIRECTIONS = {
  side: new THREE.Vector3(1, .08, .12).normalize(),
  top: new THREE.Vector3(.06, 1, 0).normalize()
};
const TIP_BONES = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

function surfacePoint(body, direction) {
  const center = new THREE.Vector3().copy(body.position);
  const surface = gripSurface(THREE, body);
  let high = .05;
  while (surface(center.clone().addScaledVector(direction, high)) < 0 && high < 2) high *= 2;
  let low = 0;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (surface(center.clone().addScaledVector(direction, middle)) > 0) high = middle;
    else low = middle;
  }
  return center.addScaledVector(direction, (low + high) / 2);
}

function handBasis(direction, hand = 'right') {
  const palmar = direction.clone().negate();
  const tangent = Math.abs(direction.x) > .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const wrist = tangent.sub(palmar.clone().multiplyScalar(tangent.dot(palmar))).normalize();
  const y = hand === 'left' ? palmar.clone().negate() : palmar.clone();
  const thumb = new THREE.Vector3().crossVectors(y, wrist).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, y, wrist));
}

async function main() {
  const rig = new THREE.Group();
  const hands = {};
  for (const side of ['left', 'right']) {
    const bytes = await readFile(new URL(`public/assets/hand/${side}.glb`, root));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    rig.add(scene);
    hands[side] = createStandaloneHand(THREE, scene, side === 'left' ? 'L' : 'R');
    if (!hands[side]) throw new Error('no ' + side + ' hand rig');
  }
  rig.updateMatrixWorld(true);

  const rows = [];
  const mm = value => (value * 1000).toFixed(1);
  const problems = [];

  for (const [id, label, size, kind, grip] of props) {
    const zones = tabletopGripZones(id, size, { kind, grip });
    const body = new Body({ position: new Vec3(0, 0, 0) });
    body.addShape(new Box(new Vec3(...size.map(value => value / 2))));
    const surface = gripSurface(THREE, body);

    for (const approachName of ['side', 'top']) {
      const direction = DIRECTIONS[approachName];
      for (const side of ['left', 'right']) {
        const contact = surfacePoint(body, direction);
        const from = contact.clone().addScaledVector(direction, .04);
        const basis = handBasis(direction, side);
        const pose = authoredGrip(THREE, body, zones, contact, from, basis, side);
        if (!pose) { problems.push(`${id} ${approachName} ${side}: no grip zone matched`); continue; }
        hands[side].update({ ...pose, preset: pose.profile, heldBody: body }, true);

        const suffix = side[0].toUpperCase();
        const distances = {};
        let contacting = 0;
        let deepest = 0;
        for (const digit of TIP_BONES) {
          const bone = rig.getObjectByName(digit + (digit === 'Thumb' ? 3 : 4) + suffix + '_end');
          const gap = bone ? surface(bone.getWorldPosition(new THREE.Vector3())) : Infinity;
          distances[digit] = gap;
          if (gap > -.005 && gap < .045) contacting++;
          deepest = Math.min(deepest, gap);
        }
        // No fingertip may drive more than 1.5 cm into the mesh, and at least
        // two digits must close on the surface (a rim pinch wraps the others).
        if (deepest <= -.015) problems.push(`${id} ${approachName} ${side}: fingertip ${mm(deepest)} mm inside`);
        if (contacting < 2) problems.push(`${id} ${approachName} ${side}: only ${contacting} digits contact`);

        rows.push({ id, label, kind: kind ?? grip ?? '', approach: approachName, hand: side, zone: pose.zone, profile: pose.profile,
          deepest: deepest, contacting,
          thumb: distances.Thumb, index: distances.Index, middle: distances.Middle,
          ring: distances.Ring, pinky: distances.Pinky });
        hands[side].update(null, false);
      }
    }
  }

  const directory = new URL('docs/evidence/venue-grips/', root);
  await mkdir(directory, { recursive: true });
  const lines = [
    '# Venue authored grips — finger fit',
    '',
    'Generated by `tools/hand-qa/venue-grips-visual.mjs`. Each row poses the real',
    'first-person player hand on one venue prop through the shared',
    '`authoredGrip` / `createStandaloneHand` path and records the signed distance',
    'of every fingertip bone centre to the collider surface. A positive value is',
    'outside the mesh (the finger pad closes the gap), a negative value is inside.',
    '`deepest` is the most-penetrating fingertip; `contacting` counts the digits',
    'within a finger-pad of the surface.',
    '',
    '| Prop | Kind/grip | Approach | Hand | Zone | Profile | Deepest | Contacting | Thumb | Index | Middle | Ring | Pinky |',
    '| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
  ];
  for (const row of rows) {
    const fmt = value => Number.isFinite(value) ? mm(value) + ' mm' : '—';
    lines.push(`| ${row.label} | ${row.kind} | ${row.approach} | ${row.hand} | ${row.zone} | ${row.profile} | ` +
      `${mm(row.deepest)} mm | ${row.contacting} | ${fmt(row.thumb)} | ${fmt(row.index)} | ${fmt(row.middle)} | ` +
      `${fmt(row.ring)} | ${fmt(row.pinky)} |`);
  }
  lines.push('', `Rows: ${rows.length}`, '');
  await writeFile(new URL('venue-grips.md', directory), lines.join('\n'));
  await writeFile(new URL('finger-fit.json', directory),
    JSON.stringify({ props: rows, problems }, null, 2) + '\n');

  console.log(`rows: ${rows.length}`);
  console.log('problems:', problems.length ? problems : 'none');
  if (problems.length) process.exitCode = 1;
}

await main();
