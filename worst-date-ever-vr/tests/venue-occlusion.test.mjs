import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createVenueOcclusion, createWallIndex, occlusionLayers, venueOcclusion, venueOcclusionSettings
} from '../src/date/venue-occlusion.js';

const settings = venueOcclusionSettings();

function wall({ x = 0, glass = false, name = 'Wall' } = {}) {
  // A 0.2 m thick, 6 m wide, 3 m tall wall across X = x (two faces).
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.2, 3, 6),
    new THREE.MeshStandardMaterial({ name: glass ? 'Room glass' : 'Room flat', transparent: glass, opacity: glass ? .3 : 1 }));
  mesh.name = name;
  mesh.position.set(x, 1.5, 0);
  return mesh;
}

function build(...meshes) {
  const root = new THREE.Group();
  root.add(...meshes);
  root.updateMatrixWorld(true);
  const index = createWallIndex(meshes.filter(m => m.isMesh));
  while (!index.step(50)) { /* incremental build */ }
  return index;
}

test('no layers is transparent; a wall and a pane combine and stay above the floor', () => {
  assert.deepEqual(venueOcclusion([]), { gain: 1, lowpassHz: 20000, layers: 0 });
  const wallOnly = venueOcclusion([{ glass: false }]);
  assert.equal(wallOnly.lowpassHz, settings.wallLowpassHz);
  assert.ok(Math.abs(20 * Math.log10(wallOnly.gain) - settings.wallGainDb) < .01);
  const glassOnly = venueOcclusion([{ glass: true }]);
  assert.ok(glassOnly.gain > wallOnly.gain && glassOnly.lowpassHz > wallOnly.lowpassHz, 'glass leaks more than a wall');
  const many = venueOcclusion(Array.from({ length: 6 }, () => ({ glass: false })));
  assert.ok(20 * Math.log10(many.gain) >= settings.minGainDb - .01);
});

test('the two faces of one wall are one layer; a frame and its pane are one window', () => {
  assert.equal(occlusionLayers([{ distance: 2, glass: false }, { distance: 2.2, glass: false }]).length, 1);
  // Bistro west window: frame face, pane, frame face, pane within 4 cm.
  const window = occlusionLayers([1.2, 1.23, 1.23, 1.24].map((distance, i) => ({ distance, glass: i % 2 === 1 })));
  assert.deepEqual(window.map(layer => layer.glass), [true]);
  assert.equal(occlusionLayers([{ distance: 2, glass: false }, { distance: 3, glass: true }]).length, 2);
  assert.equal(occlusionLayers([{ distance: 2, glass: false }, { distance: 4, glass: false }]).length, 2);
});

test('wall index: a ray through a wall hits it; floors and the emitter mount do not count', () => {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial());
  const index = build(wall({ x: 2 }), floor);
  const through = index.hits([0, 1.2, 0], [4, 1.2, .5]);
  assert.equal(occlusionLayers(through).length, 1, JSON.stringify(through));
  assert.equal(index.hits([0, 1.2, 0], [1.5, 1.2, 0]).length, 0, 'emitter in front of the wall');
  // Grazing down towards an emitter under the floor level: the floor is ignored.
  assert.equal(index.hits([0, 1.2, 0], [1.5, -.2, 0]).length, 0);
  // Emitter mounted on the wall face: the last 0.3 m are not tested.
  assert.equal(index.hits([0, 1.2, 0], [1.95, 1.2, 0]).length, 0);
  // Negative directions and cell crossings.
  assert.equal(occlusionLayers(index.hits([4, 1.2, -2], [-1, 1.4, 2.5])).length, 1);
});

test('venue occlusion drives the ambience handle and only re-casts when the head moves', () => {
  const architecture = new THREE.Group();
  architecture.add(wall({ x: 2, name: 'Kitchen wall' }), wall({ x: -2, glass: true, name: 'Window' }));
  const lantern = wall({ x: 1, name: 'SushiLanterns_1' });
  architecture.add(lantern);
  architecture.updateMatrixWorld(true);
  const applied = new Map();
  const ambience = {
    occludable: () => [{ index: 0, position: [4, 1.4, 0] }, { index: 3, position: [-4, 1.4, 0] }, { index: 5, position: [0, 1.4, 2] }],
    setOcclusion: (slot, value) => { applied.set(slot, value); return true; }
  };
  const occlusion = createVenueOcclusion({ architecture, ambience, buildBudget: 10 });
  let frames = 0;
  while (!occlusion.index.ready && frames++ < 500) occlusion.update([0, 1.2, 0], 1 / 72);
  assert.ok(occlusion.index.ready && frames > 1, 'index is built over several frames');
  assert.equal(occlusion.update([0, 1.2, 0], 1), true);
  const kitchen = applied.get(0), street = applied.get(3), open = applied.get(5);
  assert.equal(kitchen.layers, 1, 'the decor lantern in front of the kitchen wall is ignored');
  assert.equal(kitchen.lowpassHz, settings.wallLowpassHz);
  assert.equal(street.layers, 1);
  assert.equal(street.lowpassHz, settings.glassLowpassHz);
  assert.deepEqual(open, { gain: 1, lowpassHz: 20000, layers: 0 });
  assert.equal(occlusion.update([0, 1.2, .05], 1), false, 'a 5 cm head move does not re-cast');
  assert.equal(occlusion.update([3, 1.2, 0], 1), true);
  assert.equal(applied.get(0).layers, 0, 'walking past the wall clears the kitchen');
});
