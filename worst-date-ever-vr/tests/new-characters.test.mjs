import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createSeatPose } from '../src/date/seat-ik.js';
import { createNpcAnimation } from '../src/date/npc-animation.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHARACTERS = ['Cowgirl', 'Roxo', 'Topete'];
const TARGET_HEIGHT = 1.68;

async function loadCharacter(name) {
  const buffer = readFileSync(`${ROOT}/public/assets/bedroom/Characters/${name}.glb`);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(arrayBuffer, '', resolve, reject));
}

function sanitizedBones(root) {
  const bones = {};
  root.traverse(object => {
    if (object.isBone) bones[object.name.replace(/[^a-zA-Z0-9]/g, '')] = object;
  });
  return bones;
}

const clipNamed = (animations, suffix) =>
  animations.find(clip => clip.name.split('|').at(-1) === suffix);

test('new teammate characters load as skinned rigs with Walk and Idle', async () => {
  for (const name of CHARACTERS) {
    const gltf = await loadCharacter(name);
    let skinned = 0;
    gltf.scene.traverse(object => { if (object.isSkinnedMesh) skinned++; });
    assert.ok(skinned >= 1, `${name}: no skinned mesh`);

    assert.ok(clipNamed(gltf.animations, 'Walk'), `${name}: no Walk clip`);
    assert.ok(clipNamed(gltf.animations, 'Idle'), `${name}: no Idle clip`);
    assert.ok(clipNamed(gltf.animations, 'Idle_Neutral'), `${name}: no Idle_Neutral clip`);

    const bones = sanitizedBones(gltf.scene);
    for (const bone of ['Head', 'Hips', 'UpperArmL', 'UpperArmR', 'UpperLegL', 'WristR', 'Torso']) {
      assert.ok(bones[bone], `${name}: missing ${bone} bone`);
    }

    const rest = new THREE.Box3().setFromObject(gltf.scene, true);
    const restHeight = rest.max.y - rest.min.y;
    assert.ok(restHeight > 1.9 && restHeight < 2.5, `${name}: unexpected rest height ${restHeight}`);

    // Same maths as fitCharacter(): scale the model so it is 1.68 m tall.
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.scale.multiplyScalar(TARGET_HEIGHT / restHeight);
    gltf.scene.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(gltf.scene, true);
    const fittedHeight = fitted.max.y - fitted.min.y;
    assert.ok(Math.abs(fittedHeight - TARGET_HEIGHT) < .01, `${name}: fitted height ${fittedHeight}`);
    assert.ok(fitted.min.y > -.01 && fitted.min.y < .01, `${name}: feet not on the ground`);
  }
});

test('the authored Idle lowers the arms out of the T-pose', async () => {
  for (const name of CHARACTERS) {
    const gltf = await loadCharacter(name);
    const idle = clipNamed(gltf.animations, 'Idle');
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const action = mixer.clipAction(idle);
    action.play();
    mixer.setTime(idle.duration * .5);
    gltf.scene.updateMatrixWorld(true);

    const bones = sanitizedBones(gltf.scene);
    for (const side of ['L', 'R']) {
      const shoulder = bones['UpperArm' + side];
      const hand = bones['Wrist' + side];
      const drop = shoulder.getWorldPosition(new THREE.Vector3()).y -
        hand.getWorldPosition(new THREE.Vector3()).y;
      assert.ok(drop > .35, `${name}: ${side} hand only hangs ${drop.toFixed(3)} m below the shoulder`);
    }
  }
});

test('the new rigs accept the shared seated pose and NPC overlays', async () => {
  for (const name of CHARACTERS) {
    const gltf = await loadCharacter(name);
    const actor = new THREE.Group();
    const rest = new THREE.Box3().setFromObject(gltf.scene, true);
    gltf.scene.scale.multiplyScalar(TARGET_HEIGHT / (rest.max.y - rest.min.y));
    gltf.scene.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(gltf.scene, true);
    const center = fitted.getCenter(new THREE.Vector3());
    gltf.scene.position.sub(new THREE.Vector3(center.x, fitted.min.y, center.z));
    actor.add(gltf.scene);
    actor.updateMatrixWorld(true);

    const bones = sanitizedBones(gltf.scene);
    const seat = createSeatPose(THREE, actor, bones);
    assert.doesNotThrow(() => seat.apply(1), `${name}: seat pose threw`);
    for (const side of ['L', 'R']) {
      const ankle = bones['Foot' + side].getWorldPosition(new THREE.Vector3());
      assert.ok(ankle.y > -.02 && ankle.y < .2, `${name}: ${side} ankle sits at ${ankle.y}`);
    }
    seat.reset();

    const animation = createNpcAnimation(THREE, actor, bones);
    assert.doesNotThrow(() => {
      animation.gesture('wave', .2);
      animation.gesture('nod', .2);
      animation.dance(.2);
      animation.lean(.1);
      animation.reach('R', new THREE.Vector3(0, 1, -1));
    }, `${name}: NPC overlay animation threw`);
    animation.reset();
  }
});
