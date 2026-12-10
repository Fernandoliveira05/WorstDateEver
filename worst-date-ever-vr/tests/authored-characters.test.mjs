import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createFaceRig } from '../src/face/face-rig.js';

// Isa's sculpts rigged by tools/build-venue-npc.py and tools/build-paty-date.py:
// the Bia date (Paty) and the venue staff and guests.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHARACTERS = ['Bia', 'Kenji', 'Yuki', 'Tiago', 'BiaWaitress', 'BarGuest', 'BarBlond',
  'ParkRedhead', 'ParkCap'];
const CLIPS = ['Idle', 'Walk', 'Sit', 'Talk', 'Wave', 'Eat', 'Drink', 'React'];

async function load(name) {
  const buffer = readFileSync(`${ROOT}/public/assets/bedroom/Characters/${name}.glb`);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  return new Promise((resolve, reject) =>
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
}

test('authored characters are skinned, budgeted and carry every clip', async () => {
  for (const name of CHARACTERS) {
    const { scene, animations } = await load(name);
    let triangles = 0, skinned = 0;
    scene.traverse(object => {
      if (!object.isSkinnedMesh) return;
      skinned++;
      const index = object.geometry.index;
      triangles += (index ? index.count : object.geometry.attributes.position.count) / 3;
    });
    assert.ok(skinned >= 1, `${name}: skinned mesh`);
    // The staff and guests ship at their sculpt's own density (4.7-7.4k, no
    // decimation); Paty is the one dense source and is reduced to ~30k.
    // Lossless asset policy: the date (Paty's sculpt) ships at its authored
    // ~60k triangles; NPCs stay light.
    const limit = name === 'Bia' ? 64000 : 30000;
    assert.ok(triangles >= 4000 && triangles <= limit, `${name}: ${triangles} triangles`);
    for (const clip of CLIPS)
      assert.ok(animations.some(animation => animation.name.split('|').at(-1) === clip), `${name}: ${clip} clip`);
    for (const bone of ['Hips', 'Head', 'UpperArm.L', 'LowerLeg.R'])
      assert.ok(scene.getObjectByName(bone.replace('.', ''))?.isBone || scene.getObjectByName(bone)?.isBone,
        `${name}: ${bone} bone`);
  }
});

test('the Walk clip moves the skeleton between frames', async () => {
  for (const name of CHARACTERS) {
    const { scene, animations } = await load(name);
    const mixer = new THREE.AnimationMixer(scene);
    const walk = animations.find(clip => clip.name.split('|').at(-1) === 'Walk');
    mixer.clipAction(walk).play();
    const hand = scene.getObjectByName('WristL') ?? scene.getObjectByName('Wrist.L');
    const sample = () => { mixer.update(0); scene.updateMatrixWorld(true); return hand.getWorldPosition(new THREE.Vector3()); };
    mixer.setTime(.1);
    const a = sample();
    mixer.setTime(.6);
    const b = sample();
    assert.ok(a.distanceTo(b) > .02, `${name}: Walk swings the hand ${a.distanceTo(b).toFixed(3)} m`);
  }
});

test('the authored face blinks, talks and restores its bones', async () => {
  for (const name of CHARACTERS) {
    const { scene } = await load(name);
    const rig = createFaceRig(THREE, scene, { persona: name.toLowerCase(), idleBlink: false });
    assert.equal(rig.mesh, null, `${name}: drives the sculpt's own face bones`);
    const [eye] = rig.parts.eyes;
    const restEye = eye.scale.y, restMouth = rig.parts.mouth.scale.y;
    rig.set({ blinkL: 1, blinkR: 1, jaw: 1 }).update(1 / 60);
    assert.ok(eye.scale.y < restEye * .2, `${name}: blink closes the eye`);
    assert.ok(rig.parts.mouth.scale.y > restMouth * 1.3, `${name}: jaw opens the mouth`);
    rig.dispose();
    assert.equal(eye.scale.y, restEye);
    assert.equal(rig.parts.mouth.scale.y, restMouth);
  }
});

test('the teammate sculpts blink and open their own modelled features', async () => {
  const { mergeCharacterSkins } = await import('../src/date/character-merge.mjs');
  const { shareSkeletons } = await import('../src/date/skeleton-share.mjs');
  const { createModelledFaceRig } = await import('../src/face/face-rig.js');
  for (const name of ['Cowgirl', 'Roxo', 'Topete']) {
    const { scene } = await load(name);
    shareSkeletons(scene);
    const { mesh } = mergeCharacterSkins(THREE, scene, { name: `${name} merged` });
    const rig = createModelledFaceRig(THREE, scene, { idleBlink: false });
    assert.ok(rig.parts.eyes.length > 20 && rig.parts.mouth.length > 20, `${name}: eyes and mouth found`);
    const position = mesh.geometry.attributes.position;
    const span = list => { const ys = list.map(i => position.getY(i)); return Math.max(...ys) - Math.min(...ys); };
    const eyeRest = span(rig.parts.eyes), mouthRest = span(rig.parts.mouth);
    const eyesTop = Math.min(...rig.parts.eyes.map(i => position.getY(i)));
    assert.ok(eyesTop > Math.max(...rig.parts.mouth.map(i => position.getY(i))), `${name}: eyes sit above the mouth`);
    rig.set({ blinkL: 1, blinkR: 1, jaw: 1 }).update(1 / 60);
    assert.ok(span(rig.parts.eyes) < eyeRest * .5, `${name}: blink squashes the eyes`);
    assert.ok(span(rig.parts.mouth) > mouthRest * 1.6, `${name}: the mouth drops open`);
    assert.equal(rig.metrics().lidCoverageL, 1);
    rig.dispose();
    assert.ok(Math.abs(span(rig.parts.eyes) - eyeRest) < 1e-6, `${name}: dispose restores the sculpt`);
  }
});
