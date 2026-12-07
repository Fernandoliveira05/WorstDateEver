import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadGlb } from '../tools/character-audit.mjs';
import { createFaceRig, createModelledFaceRig, mouthShape, browLift } from '../src/face/face-rig.js';
import { FACE_PARAMS, neutralFace } from '../src/face/face-params.mjs';
import { mergeCharacterSkins } from '../src/date/character-merge.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';

test('the mouth and brow drivers read only the shared face contract', () => {
  const contract = new Set(FACE_PARAMS);
  const read = new Set();
  const spy = new Proxy({}, { get: (_, key) => { read.add(key); return 0; } });
  mouthShape(spy);
  browLift(spy);
  for (const key of read) assert.ok(contract.has(key), `${key} is not a FACE_PARAMS name`);
  assert.deepEqual(mouthShape(neutralFace()), { open: 0, width: 1 });
  assert.ok(mouthShape({ lipRound: .95, lipWidth: .29 }).width < .8, 'u/o visemes round the lips');
  assert.ok(mouthShape({ smile: 1 }).width > 1.15, 'smile widens the mouth');
});

test('authored face bones follow brows, smile and rounded visemes', async () => {
  for (const name of ['Kenji', 'Bia']) {
    const { scene } = await loadGlb(`public/assets/bedroom/Characters/${name}.glb`);
    const rig = createFaceRig(THREE, scene, { persona: name.toLowerCase(), idleBlink: false });
    const mouth = rig.parts.mouth, [brow] = rig.parts.brows;
    const width = values => { rig.reset().set(values).update(1 / 60); return mouth.scale.x; };
    const browY = values => { rig.reset().set(values).update(1 / 60); return brow.position.y; };
    assert.ok(width({ smile: 1 }) > width({}) * 1.15, `${name}: smile`);
    assert.ok(width({ lipRound: .9, lipOpen: .3 }) < width({}) * .8, `${name}: rounded viseme`);
    assert.ok(browY({ browRaise: 1 }) > browY({}) + .02, `${name}: brow raise`);
    assert.ok(browY({ browFurrow: 1 }) < browY({}) - .02, `${name}: brow furrow`);
    rig.dispose();
  }
});

test('modelled teammate mouths round and widen with the visemes', async () => {
  for (const name of ['Cowgirl', 'Roxo', 'Topete']) {
    const { scene } = await loadGlb(`public/assets/bedroom/Characters/${name}.glb`);
    shareSkeletons(scene);
    const { mesh } = mergeCharacterSkins(THREE, scene, { name });
    const rig = createModelledFaceRig(THREE, scene, { idleBlink: false });
    const position = mesh.geometry.attributes.position;
    const span = () => { const xs = rig.parts.mouth.map(i => position.getX(i)); return Math.max(...xs) - Math.min(...xs); };
    const rest = span();
    rig.set({ lipRound: .95, lipOpen: .2 }).update(1 / 60);
    assert.ok(span() < rest * .8, `${name}: rounded lips narrow the mouth`);
    rig.reset().set({ smile: 1 }).update(1 / 60);
    assert.ok(span() > rest * 1.15, `${name}: smile widens the mouth`);
    rig.dispose();
    assert.ok(Math.abs(span() - rest) < 1e-6, `${name}: dispose restores the sculpt`);
  }
});
