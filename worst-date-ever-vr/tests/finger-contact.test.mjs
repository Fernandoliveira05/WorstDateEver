import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Body, Box, ConvexPolyhedron, Cylinder, Quaternion, Sphere, Trimesh, Vec3 } from 'cannon-es';
import {
  clearPhalanx, closePhalanx, contactSurface, fitThumb, oppositionDirection, segmentClearance, thumbContact
} from '../src/interaction/finger-contact.mjs';

const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const box = (x, y, z, at = new Vec3()) => {
  const body = new Body({ position: at });
  body.addShape(new Box(new Vec3(x, y, z)));
  return body;
};

test('finger closure stops at first contact even when the fully closed tip is clear', () => {
  const obstacle = new Body({ position: new Vec3(.031, .018, 0) });
  obstacle.addShape(new Sphere(.008));
  const surface = contactSurface(THREE, [obstacle]);
  const clearance = segmentClearance(THREE, surface);
  const origin = vector(0, 0, 0), open = vector(.045, 0, 0), axis = vector(0, 0, 1);
  const tip = new THREE.Vector3();
  assert.ok(clearance(origin, open.clone().applyAxisAngle(axis, 1.6)) > .008);
  assert.ok(closePhalanx(THREE, origin, open, axis, 1.6, clearance, .008, tip));
  assert.ok(tip.angleTo(open) > 0 && tip.angleTo(open) < .55);
  assert.ok(surface(tip) >= .008);
  assert.ok(clearance(origin, tip) >= .008);
  assert.ok(clearance(origin, tip.clone().applyAxisAngle(axis, .004)) < .008);
});

test('a bar grip respects the drawer panel across the full phalanx', () => {
  const bar = box(.10, .009, .009);
  const panel = box(.15, .15, .003, new Vec3(0, 0, -.030));
  const origin = vector(0, -.03, .016), open = vector(0, 0, -.010).setLength(.075);
  const axis = vector(1, 0, 0);
  const barOnly = segmentClearance(THREE, contactSurface(THREE, [bar]));
  const withPanel = segmentClearance(THREE, contactSurface(THREE, [bar, panel]));
  const start = open.clone().applyAxisAngle(axis, -.85);
  // The wrist approaches the rail from below and swings toward the panel.
  const barTip = new THREE.Vector3(), safeTip = new THREE.Vector3();
  assert.ok(closePhalanx(THREE, origin, start, axis, .85, barOnly, .009, barTip));
  assert.ok(closePhalanx(THREE, origin, start, axis, .85, withPanel, .009, safeTip));
  assert.ok(withPanel(origin, barTip) < 0);
  assert.ok(withPanel(origin, safeTip) >= .009);
  assert.ok(origin.clone().add(safeTip).z > -.018);
});

test('a blocked open phalanx can lift away from the panel without changing length', () => {
  const surface = contactSurface(THREE, [box(.16, .16, .003)]);
  const clearance = segmentClearance(THREE, surface);
  const origin = vector(0, 0, .022), open = vector(.025, 0, -.035);
  const adjusted = new THREE.Vector3();
  assert.ok(clearance(origin, open) < 0);
  assert.ok(clearPhalanx(THREE, origin, open, vector(0, 0, 1), clearance, .009, adjusted));
  assert.ok(clearance(origin, adjusted) >= .009);
  assert.ok(Math.abs(adjusted.length() - open.length()) < 1e-9);
});

test('thumb pad reaches the side of the bar opposite the finger contacts', () => {
  const bar = box(.012, .07, .012);
  const surface = contactSurface(THREE, [bar]);
  const center = vector(0, 0, 0), axis = vector(0, 1, 0);
  const fingers = vector(.021, -.020, 0), outward = vector(0, 0, 1);
  const opposite = oppositionDirection(THREE, center, fingers, axis, outward);
  const target = thumbContact(THREE, center, axis, opposite, .01, surface, .010);
  const origin = vector(-.072, -.005, .044);
  const segments = [vector(.012, .018, -.026), vector(.013, .002, -.010), vector(.012, 0, -.009)];
  const clearance = segmentClearance(THREE, surface);
  const directions = fitThumb(THREE, origin, segments, target, clearance, .009);
  const tip = origin.clone();
  for (const segment of directions) {
    assert.ok(clearance(tip, segment) >= .009);
    tip.add(segment);
  }
  assert.ok(tip.x < -.012 && fingers.x > .012);
  assert.ok(tip.distanceTo(target) < .012);
});

test('surface handles shape-local rotations, convex cylinders and thin triangle meshes', () => {
  const body = new Body({ position: new Vec3(2, 3, 4) });
  const rotation = new Quaternion().setFromAxisAngle(new Vec3(0, 0, 1), Math.PI / 2);
  body.addShape(new Cylinder(.025, .025, .1, 16), new Vec3(0, .2, 0), rotation);
  const cube = new Box(new Vec3(.01, .01, .01)).convexPolyhedronRepresentation;
  body.addShape(new ConvexPolyhedron({ vertices: cube.vertices, faces: cube.faces }), new Vec3(0, 0, .25));
  body.addShape(new Trimesh([-.1, -.1, 0, .1, -.1, 0, .1, .1, 0, -.1, .1, 0], [0, 1, 2, 0, 2, 3]),
    new Vec3(0, 0, .5));
  const surface = contactSurface(THREE, [body]);
  assert.ok(surface(vector(2.04, 3.2, 4)) < 0);
  assert.ok(surface(vector(2, 3.24, 4)) > .01);
  assert.ok(surface(vector(2, 3, 4.25)) < 0);
  assert.ok(Math.abs(surface(vector(2, 3, 4.501)) - .001) < 1e-9);
  const clearance = segmentClearance(THREE, surface);
  assert.ok(clearance(vector(2, 3, 4.48), vector(0, 0, .045)) < .004);
});
