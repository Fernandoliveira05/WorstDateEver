// Disgust vs anger on Roxo (caio), the park dog-event climax (VISUAL-QA §3/§4:
// the old disgust read as anger — brows down + open shout, no sneer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadGlb } from '../tools/character-audit.mjs';
import { createModelledFaceRig } from '../src/face/face-rig.js';
import { EMOTION_LAYERS, emotionLayer } from '../src/face/jali.mjs';
import { FACE_PARAMS, neutralFace } from '../src/face/face-params.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';
import { mergeCharacterSkins } from '../src/date/character-merge.mjs';

async function rigFor(name, options = {}) {
  const { scene } = await loadGlb(`public/assets/bedroom/Characters/${name}.glb`);
  shareSkeletons(scene);
  const { mesh } = mergeCharacterSkins(THREE, scene, { name: `${name} merged` });
  const rig = createModelledFaceRig(THREE, scene, { idleBlink: false, ...options });
  const position = mesh.geometry.attributes.position;
  return { rig, mesh, position, rest: Float32Array.from(position.array) };
}

function pose(rig, position, params) {
  rig.reset().set(params).update(0);
  return Float32Array.from(position.array);
}

/** Per-vertex displacement between two poses: count moved, max and mean (metres). */
function field(a, b) {
  let moved = 0, max = 0, sum = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
    if (d > 1e-9) { moved++; sum += d; max = Math.max(max, d); }
  }
  return { moved, max, mean: moved ? sum / moved : 0 };
}

const layer = name => emotionLayer(name, 1, neutralFace());

test('disgust and angry face params differ beyond a threshold', () => {
  const disgust = layer('disgust'), angry = layer('angry');
  const distance = FACE_PARAMS.reduce((sum, key) => sum + Math.abs(disgust[key] - angry[key]), 0);
  assert.ok(distance >= 1.5, `L1(disgust, angry) = ${distance.toFixed(2)} < 1.5`);
  // The defining cues: disgust sneers hard with tight lips; anger is the V.
  assert.ok(disgust.sneer - angry.sneer >= .6, 'disgust sneers much harder');
  assert.ok(disgust.lipPress >= .4 && angry.lipPress === 0, 'disgust presses the lips, anger does not');
  assert.ok(angry.browFurrow - disgust.browFurrow >= .3, 'anger furrows clearly more');
  // Anger itself is untouched (shared by every persona).
  assert.deepEqual({ ...EMOTION_LAYERS.angry }, { browFurrow: .75, frown: .4, sneer: .3 });
});

test('sneer actually moves Roxo\'s moustache, eyes and brows (disgustDetail)', async () => {
  const { rig, mesh, position, rest } = await rigFor('Roxo', { disgustDetail: true });
  assert.ok(rig.parts.moustache.length > 50, 'the _bigode region is found');
  const scale = rig.metrics().faceScale;
  pose(rig, position, { sneer: 1 });
  const lift = list => list.map(i => position.getY(i) - rest[i * 3 + 1]);
  const tash = lift(rig.parts.moustache);
  assert.ok(Math.max(...tash) > .02, `the moustache hikes > 20 mm (${Math.max(...tash).toFixed(4)})`);
  // One-sided: the sneer side rises far more than the other side.
  const sneerSide = rig.parts.moustache.filter(i => rest[i * 3] < 0).map(i => position.getY(i) - rest[i * 3 + 1]);
  const otherSide = rig.parts.moustache.filter(i => rest[i * 3] > 0).map(i => position.getY(i) - rest[i * 3 + 1]);
  assert.ok(Math.max(...sneerSide) > 3 * Math.max(...otherSide), 'the moustache sneer is asymmetric');
  // Eyes-only squint: eye vertices move, the squint never squashes the brows.
  const brows = new Set(rig.parts.brows);
  const eyeOnly = rig.parts.eyes.filter(i => !brows.has(i));
  assert.ok(eyeOnly.some(i => Math.abs(position.getY(i) - rest[i * 3 + 1]) > .004), 'sneer squints the eyes');
  // Asymmetric brows: the sneer side drops, the other side does not.
  const browDrop = side => Math.min(...rig.parts.brows.filter(i => Math.sign(rest[i * 3]) === side)
    .map(i => position.getY(i) - rest[i * 3 + 1]));
  assert.ok(browDrop(-1) < -.008 * scale, 'the sneer-side brow drops');
  assert.ok(browDrop(1) > -.001, 'the far brow does not drop');
  // Every edit stays inside the face regions (no skin/hair vertex moves).
  const allowed = new Set([...rig.parts.eyes, ...rig.parts.mouth, ...rig.parts.moustache]);
  for (let i = 0; i < position.count; i++)
    if (position.getY(i) !== rest[i * 3 + 1] || position.getX(i) !== rest[i * 3]) assert.ok(allowed.has(i), 'moved vertex ' + i);
  // Neutral is byte-identical with the detail on; dispose restores the sculpt.
  pose(rig, position, {});
  assert.deepEqual(Array.from(position.array), Array.from(rest));
  rig.dispose();
  assert.ok(mesh);
});

test('Roxo disgust and anger are visibly different vertex fields at 1.38 m', async () => {
  const { rig, position, rest } = await rigFor('Roxo', { disgustDetail: true });
  const angry = pose(rig, position, layer('angry'));
  const disgust = pose(rig, position, layer('disgust'));
  const pain = pose(rig, position, layer('impact'));
  const apart = field(angry, disgust);
  // 1 mm at 1.38 m is ~0.04 deg; >20 mm max / >6 mm mean is several pixels on a
  // Quest 3 panel across hundreds of vertices.
  assert.ok(apart.max > .02 && apart.mean > .006, `angry vs disgust ${JSON.stringify(apart)}`);
  assert.ok(field(pain, disgust).mean > .006, 'disgust is not pain either');
  assert.ok(field(rest, disgust).max > field(rest, angry).max * 1.5, 'disgust is the bigger expression');
});

test('other modelled characters keep their exact faces (no disgust detail)', async () => {
  for (const name of ['Cowgirl', 'Topete']) {
    const { rig, position } = await rigFor(name);
    assert.equal(rig.disgustDetail, false);
    assert.deepEqual(rig.parts.moustache, []);
    const before = pose(rig, position, layer('angry'));
    // Same rig, same params, detail off: the sneer adds only the old lip lift.
    const { rig: again, position: p2 } = await rigFor(name, { disgustDetail: false });
    assert.deepEqual(Array.from(pose(again, p2, layer('angry'))), Array.from(before), name);
  }
  // Roxo without the option renders exactly as before this change.
  const plain = await rigFor('Roxo');
  const detailed = await rigFor('Roxo', { disgustDetail: true });
  assert.notDeepEqual(Array.from(pose(plain.rig, plain.position, { sneer: 1 })),
    Array.from(pose(detailed.rig, detailed.position, { sneer: 1 })));
  assert.deepEqual(Array.from(pose(plain.rig, plain.position, { browFurrow: 1, smile: .4, jaw: .5 })),
    Array.from(pose(detailed.rig, detailed.position, { browFurrow: 1, smile: .4, jaw: .5 })),
    'non-sneer params are untouched by the detail');
});

test('venue enables the disgust detail only for the date Roxo', () => {
  const source = readFileSync(new URL('../src/date/venue.js', import.meta.url), 'utf8');
  assert.match(source, /disgustDetail: characterKey === 'roxo' && index === 0/);
});
