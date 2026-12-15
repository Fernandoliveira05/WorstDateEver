import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadGlb } from '../tools/character-audit.mjs';
import { createModelledFaceRig } from '../src/face/face-rig.js';
import { EMOTION_LAYERS, emotionLayer } from '../src/face/jali.mjs';
import { neutralFace } from '../src/face/face-params.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';
import { mergeCharacterSkins } from '../src/date/character-merge.mjs';

const MODELLED = ['Roxo', 'Cowgirl', 'Topete'];

async function loadModelled(name, options = {}) {
  const { scene } = await loadGlb(`public/assets/bedroom/Characters/${name}.glb`);
  shareSkeletons(scene);
  const { mesh } = mergeCharacterSkins(THREE, scene, { name: `${name} merged` });
  const rig = createModelledFaceRig(THREE, scene, { idleBlink: false, ...options });
  const position = mesh.geometry.attributes.position;
  const rest = Float32Array.from(position.array);
  return { scene, mesh, rig, position, rest };
}

/** Vertex indices whose position attribute differs from `rest`. */
function movedVertices(position, rest) {
  const moved = new Set();
  for (let i = 0; i < position.array.length; i++)
    if (Math.abs(position.array[i] - rest[i]) > 1e-9) moved.add(Math.floor(i / 3));
  return moved;
}

function regionVertices(mesh, matcher) {
  const set = new Set();
  for (const region of mesh.userData.regions ?? [])
    if (matcher(region.material))
      for (let i = 0; i < region.vertexCount; i++) set.add(region.vertexStart + i);
  return set;
}

test('a held expression does not creep: brow vertices are identical every frame', async () => {
  const { rig, position } = await loadModelled('Roxo');
  rig.set({ browFurrow: 1, browRaise: .4, browSad: .3 });
  rig.update(.016);
  const first = Float32Array.from(position.array);
  for (let frame = 0; frame < 40; frame++) rig.update(.016);
  let worst = 0;
  for (let i = 0; i < first.length; i++)
    worst = Math.max(worst, Math.abs(first[i] - position.array[i]));
  assert.ok(worst < 1e-6, 'vertices drifted by ' + worst);
});

test('pain (impact) and disgust layer ids exist and shape the face', () => {
  assert.ok(EMOTION_LAYERS.impact, 'pain layer id "impact"');
  assert.ok(EMOTION_LAYERS.disgust, 'disgust layer id');
  const pain = emotionLayer('impact', 1, neutralFace());
  assert.ok(pain.browFurrow > 0.7, 'pain drops the inner brows together');
  assert.ok(pain.blinkL > 0.4 && pain.blinkR > 0.4, 'pain squeezes the eyes');
  assert.ok(pain.jaw > 0.4 && pain.lipOpen > 0.3, 'pain pulls the mouth open');
  const disgust = emotionLayer('disgust', 1, neutralFace());
  // Disgust lowers the brows less than anger: its brow cue is the one-sided
  // drop the Roxo rig derives from `sneer` (VISUAL-QA §3/§4: a full V read as anger).
  assert.ok(disgust.browFurrow > 0.25 && disgust.browFurrow < EMOTION_LAYERS.angry.browFurrow,
    'disgust drops the brows, less than anger');
  assert.ok(disgust.sneer > 0.6, 'disgust raises the upper lip');
  // Ordinary emotion layers still leave speech and blinking alone.
  const laugh = emotionLayer('laugh', 1, neutralFace());
  assert.equal(laugh.jaw, 0);
  assert.equal(laugh.blinkL, 0);
});

test('brow and sneer edits stay inside the dark and mouth region masks', async () => {
  for (const name of MODELLED) {
    const { mesh, rig, position, rest } = await loadModelled(name);
    const dark = regionVertices(mesh, material => /_escuro$/i.test(material));
    const mouthRegion = regionVertices(mesh, material => /_(boca|lingua)$/i.test(material));

    // The brow band is a subset of the dark (brow/eye) region, and the mouth
    // is drawn from the boca/lingua regions (or the dark region on a sculpt
    // without a mouth material, e.g. Topete).
    for (const i of rig.parts.brows) assert.ok(dark.has(i), `${name}: brow band inside the dark region`);
    for (const i of rig.parts.mouth)
      assert.ok(mouthRegion.has(i) || dark.has(i), `${name}: mouth inside a face region`);

    rig.reset().set({ browRaise: 1 }).update(0);
    const browMoved = movedVertices(position, rest);
    assert.ok(browMoved.size > 0, `${name}: browRaise moves brows`);
    const browSet = new Set(rig.parts.brows);
    for (const i of browMoved) assert.ok(browSet.has(i), `${name}: brow edit moved a non-brow vertex`);

    rig.reset().set({ sneer: 1 }).update(0);
    const sneerMoved = movedVertices(position, rest);
    assert.ok(sneerMoved.size > 0, `${name}: sneer moves the mouth`);
    const mouthSet = new Set(rig.parts.mouth);
    for (const i of sneerMoved) assert.ok(mouthSet.has(i), `${name}: sneer edit moved a non-mouth vertex`);

    rig.dispose();
  }
});

test('brow amplitudes are clamped and neutral is a no-op', async () => {
  for (const name of MODELLED) {
    const { rig, position, rest } = await loadModelled(name);

    // Neutral writes nothing.
    rig.reset().set(neutralFace()).update(0);
    assert.equal(movedVertices(position, rest).size, 0, `${name}: neutral is a no-op`);

    // Overshoot is clamped: the lift is bounded by the rig's amplitude (10 mm
    // on a human-scale face, scaled with the measured brow span).
    rig.reset().set({ browRaise: 5 }).update(0);
    const lift = rig.parts.brows.map(i => position.getY(i) - rest[i * 3 + 1]);
    const scale = rig.metrics().faceScale;
    assert.ok(scale >= 1 && scale <= 3, `${name}: face scale ${scale}`);
    assert.ok(Math.max(...lift) <= 0.0101 * scale, `${name}: browRaise is clamped (${Math.max(...lift)})`);

    rig.reset().set({ browFurrow: -2 }).update(0);
    assert.equal(movedVertices(position, rest).size, 0, `${name}: negative furrow clamps to 0`);

    rig.dispose();
  }
});

test('Roxo (the park date) gets a real brow band above the eyes', async () => {
  const { rig, rest } = await loadModelled('Roxo');
  const brows = new Set(rig.parts.brows);
  assert.ok(brows.size > 20, 'Roxo brow band found');
  const minBrowY = Math.min(...rig.parts.brows.map(i => rest[i * 3 + 1]));
  const eyeOnly = rig.parts.eyes.filter(i => !brows.has(i));
  const maxEyeY = Math.max(...eyeOnly.map(i => rest[i * 3 + 1]));
  assert.ok(minBrowY > maxEyeY, 'brows sit above the eyes');
  rig.dispose();
});

test('Roxo brow furrow stays stable through speech and returns to rest', async () => {
  const { rig, position, rest } = await loadModelled('Roxo');
  const browX = () => rig.parts.brows.map(i => position.getX(i));
  const restX = rig.parts.brows.map(i => rest[i * 3]);
  rig.set({ browFurrow: 1 }).update(1 / 60);
  const furrowedX = browX();
  assert.notDeepEqual(furrowedX, restX, 'furrowing moves the brows inward');

  for (let frame = 0; frame < 120; frame++) {
    rig.set({ jaw: frame % 2 ? .2 : .6 }).update(1 / 60);
  }
  assert.deepEqual(browX(), furrowedX, 'speech does not accumulate sideways brow movement');

  rig.reset().update(1 / 60);
  assert.equal(movedVertices(position, rest).size, 0, 'neutral restores the sculpt');
  rig.dispose();
});

test('brows raise, furrow the inner ends down and sadden them up', async () => {
  const { rig, position, rest } = await loadModelled('Roxo');
  const brows = rig.parts.brows;
  const centreX = brows.reduce((sum, i) => sum + rest[i * 3], 0) / brows.length;
  const sorted = [...brows].sort((a, b) =>
    Math.abs(rest[a * 3] - centreX) - Math.abs(rest[b * 3] - centreX));
  const inner = sorted.slice(0, Math.ceil(sorted.length * 0.25));
  const outer = sorted.slice(-Math.ceil(sorted.length * 0.25));
  const avgDelta = list => list.reduce((sum, i) => sum + (position.getY(i) - rest[i * 3 + 1]), 0) / list.length;

  rig.reset().set({ browRaise: 1 }).update(0);
  assert.ok(avgDelta(brows) > 0.004, 'raise lifts the brows');

  rig.reset().set({ browFurrow: 1 }).update(0);
  assert.ok(avgDelta(inner) < 0, 'furrow drops the inner ends');
  assert.ok(avgDelta(inner) < avgDelta(outer), 'furrow drops the inner more than the outer');

  rig.reset().set({ browSad: 1 }).update(0);
  assert.ok(avgDelta(inner) > 0, 'sad lifts the inner ends');
  assert.ok(avgDelta(outer) < 0, 'sad drops the outer ends');

  rig.dispose();
});

test('sneer is asymmetric: it lifts one mouth corner while lowering the other', async () => {
  const { rig, position, rest } = await loadModelled('Roxo');
  const mouth = rig.parts.mouth;
  const centreX = mouth.reduce((sum, i) => sum + rest[i * 3], 0) / mouth.length;
  const ys = mouth.map(i => rest[i * 3 + 1]);
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const upper = i => rest[i * 3 + 1] > centreY;
  const left = mouth.filter(i => rest[i * 3] < centreX && upper(i));
  const right = mouth.filter(i => rest[i * 3] > centreX && upper(i));

  rig.reset().set({ sneer: 1 }).update(0);
  const liftLeft = left.reduce((sum, i) => sum + (position.getY(i) - rest[i * 3 + 1]), 0) / left.length;
  const liftRight = right.reduce((sum, i) => sum + (position.getY(i) - rest[i * 3 + 1]), 0) / right.length;
  assert.ok(liftLeft > 0.001, `sneer raises the left lip (${liftLeft})`);
  assert.ok(liftRight < liftLeft, `sneer is asymmetric (${liftRight} < ${liftLeft})`);

  rig.dispose();
});

test('blink and mouth still behave after adding brow/sneer controls', async () => {
  for (const name of MODELLED) {
    const { rig, position, rest } = await loadModelled(name);
    const span = list => {
      const ys = list.map(i => position.getY(i));
      return Math.max(...ys) - Math.min(...ys);
    };
    const eyeRest = span(rig.parts.eyes), mouthRest = span(rig.parts.mouth);
    rig.set({ blinkL: 1, blinkR: 1, jaw: 1 }).update(0);
    assert.ok(span(rig.parts.eyes) < eyeRest * 0.5, `${name}: blink squashes the eyes`);
    assert.ok(span(rig.parts.mouth) > mouthRest * 1.6, `${name}: the mouth drops open`);
    rig.dispose();
    assert.ok(Math.abs(span(rig.parts.eyes) - eyeRest) < 1e-6, `${name}: dispose restores the sculpt`);
  }
});

test('Roxo pain and disgust move the brows/mouth enough to read at 1.38 m (QA run 2)', async () => {
  const { rig, position, rest } = await loadModelled('Roxo', { disgustDetail: true });
  // Roxo's outer brow tip is ~14 cm from the centre line: twice the human
  // face the offsets were tuned on, so they are scaled ~2x.
  assert.ok(rig.metrics().faceScale > 1.8, `Roxo face scale ${rig.metrics().faceScale}`);
  const browMove = () => Math.max(...rig.parts.brows.map(i =>
    Math.hypot(position.getX(i) - rest[i * 3], position.getY(i) - rest[i * 3 + 1])));
  rig.reset().set(emotionLayer('impact', 1, neutralFace())).update(0);
  assert.ok(browMove() > .015, `pain moves the inner brows >15 mm (${browMove()})`);
  const mouthMove = () => Math.max(...rig.parts.mouth.map(i => Math.abs(position.getY(i) - rest[i * 3 + 1])));
  rig.reset().set(emotionLayer('disgust', 1, neutralFace())).update(0);
  assert.ok(browMove() > .015, `disgust furrows the brows >15 mm (${browMove()})`);
  assert.ok(mouthMove() > .015, `disgust sneers the lip >15 mm (${mouthMove()})`);
  rig.dispose();
});
