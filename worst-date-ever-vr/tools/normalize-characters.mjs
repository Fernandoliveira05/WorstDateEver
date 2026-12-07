#!/usr/bin/env node
// Bring every shipped character GLB to tools/character-spec.json.
//
//   node tools/normalize-characters.mjs            # all humans + the park dog
//   node tools/normalize-characters.mjs Kenji Roxo # a subset (clip sources are
//                                                  # read from their current GLBs)
//
// Run it after any Blender export (tools/build-new-characters.py,
// tools/build-venue-npc.py, tools/build-paty-date.py, tools/build-park-dog.py).
// It is idempotent: a second run leaves the files unchanged apart from
// re-encoding. Steps, all data-level (no regeneration, no restyling):
//
//  1. Real-world scale and origin. Each human is uniformly scaled so its Neck
//     joint sits at the spec height for its gender (the skeleton, not the
//     bounding box, so hats/buns/hair no longer shrink the body), then moved so
//     the soles are at y = 0 and the hips stand on the origin. The scale is
//     baked into joint translations, animation translations and inverse bind
//     matrices; vertex data is untouched.
//  2. Missing bones: Head_end (ragdoll head), Middle2/Index2/Pinky2 per hand
//     (npc-animation alignHand, ragdoll hand), as weightless joints placed from
//     the hand/head vertex clouds.
//  3. Missing or broken clips, mapped between the two rig families as
//     armature-space rotation deltas from each rig's Idle pose (clipSources).
//  4. Grounding: for every standing clip the Root joint gets a per-frame
//     vertical offset that keeps the lowest skinned vertex on the floor; any
//     authored root motion is removed (navigation moves the actor).
//  5. One material response for every human (the merged runtime material).
//  6. EXT_meshopt_compression (float positions, as tools/optimize-cantina.mjs
//     --keep-floats) on every character.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { SPEC, parseGlb } from './character-audit.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FPS = 30;
const RULES = SPEC.human;
const strip = name => name.replace(/[^a-zA-Z0-9]/g, '');
const clipKey = name => name.split('|').at(-1);

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const entries = SPEC.characters;
const byName = name => entries.find(entry => basename(entry.file, '.glb') === name);
const path = entry => join(ROOT, entry.file);

async function threeOf(document) {
  return parseGlb(Buffer.from(await io.writeBinary(document)));
}

function bonesByName(scene) {
  const bones = new Map();
  scene.traverse(object => { if (object.isBone) bones.set(strip(object.name), object); });
  return bones;
}

function nodesByName(document) {
  return new Map(document.getRoot().listNodes().map(node => [strip(node.getName()), node]));
}

function restMeasure(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const bones = bonesByName(scene);
  const at = name => bones.get(name)?.getWorldPosition(new THREE.Vector3());
  return { box, neck: at('Neck'), hips: at('Hips') };
}

// ---------------------------------------------------------------- 1. scale

function uniqueAccessors(document, test) {
  const set = new Set();
  for (const animation of document.getRoot().listAnimations())
    for (const channel of animation.listChannels())
      if (test(channel)) set.add(channel.getSampler().getOutput());
  return set;
}

async function normalizeScale(document, entry) {
  const { scene } = await threeOf(document);
  const { box, neck } = restMeasure(scene);
  const hips = bonesByName(scene).get('Hips').getWorldPosition(new THREE.Vector3());
  const target = RULES.neckHeight[entry.gender];
  const s = target / (neck.y - box.min.y);
  const offset = new THREE.Vector3(-s * hips.x, -s * box.min.y, -s * hips.z);
  if (Math.abs(s - 1) < 1e-4 && offset.length() < 1e-4) return false;
  const root = document.getRoot();
  // Scaling every translation by s conjugates each node matrix by S (a
  // uniform scale commutes with rotations and node scales), so every world
  // matrix becomes S·W·S⁻¹.
  for (const node of root.listNodes()) node.setTranslation(node.getTranslation().map(value => value * s));
  const tops = document.getRoot().getDefaultScene().listChildren();
  for (const top of tops) top.setTranslation(new THREE.Vector3().fromArray(top.getTranslation()).add(offset).toArray());
  const animatedTops = uniqueAccessors(document, channel =>
    channel.getTargetPath() === 'translation' && tops.includes(channel.getTargetNode()));
  if (animatedTops.size) throw new Error(`${entry.file}: a scene root is animated`);
  for (const accessor of uniqueAccessors(document, channel => channel.getTargetPath() === 'translation')) {
    const array = accessor.getArray();
    accessor.setArray(Float32Array.from(array, value => value * s));
  }
  // Joint worlds become X·W·S⁻¹ (X = offset·scale); with the glTF bind-shape
  // convention the inverse binds must become S·IBM to keep skinning exact.
  const scale = new THREE.Matrix4().makeScale(s, s, s);
  for (const skin of root.listSkins()) {
    const accessor = skin.getInverseBindMatrices();
    const array = Float32Array.from(accessor.getArray());
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < accessor.getCount(); i++) {
      matrix.fromArray(array, i * 16).premultiply(scale).toArray(array, i * 16);
    }
    accessor.setArray(array);
  }
  // Verify against the skinned rest pose: every vertex must land on s·v + offset.
  const after = await threeOf(document);
  const verify = (sourceScene, targetScene) => {
    const a = [], b = [];
    sourceScene.traverse(object => { if (object.isSkinnedMesh) a.push(object); });
    targetScene.traverse(object => { if (object.isSkinnedMesh) b.push(object); });
    sourceScene.updateMatrixWorld(true);
    targetScene.updateMatrixWorld(true);
    let worst = 0;
    a.forEach((mesh, index) => {
      const count = mesh.geometry.attributes.position.count;
      for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 400))) {
        const p = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).multiplyScalar(s).add(offset);
        const q = b[index].getVertexPosition(i, new THREE.Vector3()).applyMatrix4(b[index].matrixWorld);
        worst = Math.max(worst, p.distanceTo(q));
      }
    });
    return worst;
  };
  const error = verify(scene, after.scene);
  if (error > 1e-3) throw new Error(`${entry.file}: rescale moved vertices by ${error} m`);
  console.log(`  scale ${s.toFixed(4)}, offset ${offset.toArray().map(v => v.toFixed(3)).join(',')} (max skin error ${(error * 1000).toFixed(3)} mm)`);
  return true;
}

// ------------------------------------------------------------ 2. end bones

function weightedPoints(scene, boneSet) {
  const points = [];
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      let best = 0, bone = -1;
      for (let k = 0; k < 4; k++) if (skinWeight.getComponent(i, k) > best) { best = skinWeight.getComponent(i, k); bone = skinIndex.getComponent(i, k); }
      if (best > .5 && boneSet.has(mesh.skeleton.bones[bone])) points.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
    }
  });
  return points;
}

function principalAxis(points, normal) {
  // Power iteration on the covariance of the points projected off `normal`.
  const centre = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
  const projected = points.map(p => { const d = p.clone().sub(centre); return d.addScaledVector(normal, -d.dot(normal)); });
  let axis = new THREE.Vector3(1, .3, .2).addScaledVector(normal, -normal.x).normalize();
  for (let iteration = 0; iteration < 40; iteration++) {
    const next = new THREE.Vector3();
    for (const d of projected) next.addScaledVector(d, d.dot(axis));
    next.addScaledVector(normal, -next.dot(normal));
    if (next.lengthSq() < 1e-12) break;
    axis = next.normalize();
  }
  const values = projected.map(d => d.dot(axis));
  return { axis, centre, min: Math.min(...values), max: Math.max(...values) };
}

function addJoint(document, parentNode, name, worldPosition, parentWorld) {
  const root = document.getRoot();
  const local = worldPosition.clone().applyMatrix4(parentWorld.clone().invert());
  const node = document.createNode(name).setTranslation(local.toArray());
  parentNode.addChild(node);
  const world = parentWorld.clone().multiply(new THREE.Matrix4().makeTranslation(local.x, local.y, local.z));
  for (const skin of root.listSkins()) {
    if (!skin.listJoints().includes(parentNode)) continue;
    const accessor = skin.getInverseBindMatrices();
    const array = new Float32Array(accessor.getArray().length + 16);
    array.set(accessor.getArray());
    world.clone().invert().toArray(array, accessor.getArray().length);
    accessor.setArray(array);
    skin.addJoint(node);
  }
  return node;
}

async function addEndBones(document) {
  const { scene } = await threeOf(document);
  scene.updateMatrixWorld(true);
  const bones = bonesByName(scene);
  const nodes = nodesByName(document);
  const added = [];
  const head = bones.get('Head');
  if (head && !nodes.has('Headend')) {
    const points = weightedPoints(scene, new Set([head]));
    const base = head.getWorldPosition(new THREE.Vector3());
    const crown = Math.max(...points.map(p => p.y));
    // Head body centre sits between the neck joint and the skull top; hair and
    // hats push the raw maximum up, so stop at 85 % of it.
    addJoint(document, nodes.get('Head'), 'Head_end', new THREE.Vector3(base.x, base.y + .85 * (crown - base.y), base.z), head.matrixWorld);
    added.push('Head_end');
  }
  for (const side of ['L', 'R']) {
    const wrist = bones.get('Wrist' + side);
    if (!wrist) continue;
    const handBones = new Set([wrist, bones.get('Middle2' + side), bones.get('Thumb1' + side)].filter(Boolean));
    const points = weightedPoints(scene, handBones);
    const origin = wrist.getWorldPosition(new THREE.Vector3());
    const centroid = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
    const along = centroid.clone().sub(origin).normalize();
    const reach = Math.max(...points.map(p => p.clone().sub(origin).dot(along)));
    let middle = bones.get('Middle2' + side)?.getWorldPosition(new THREE.Vector3());
    if (!middle) {
      middle = origin.clone().addScaledVector(along, .75 * reach);
      addJoint(document, nodes.get('Wrist' + side), `Middle2.${side}`, middle, wrist.matrixWorld);
      added.push(`Middle2.${side}`);
    }
    const { axis, min, max } = principalAxis(points, along);
    // The index finger is on the character's front (+Z) in both rest poses.
    if (axis.z < 0) axis.negate();
    const half = .6 * (max - min) / 2;
    for (const [name, sign] of [['Index2', 1], ['Pinky2', -1]]) {
      if (nodes.has(name + side)) continue;
      addJoint(document, nodes.get('Wrist' + side), `${name}.${side}`, middle.clone().addScaledVector(axis, sign * half), wrist.matrixWorld);
      added.push(`${name}.${side}`);
    }
  }
  if (added.length) console.log('  added joints', added.join(' '));
}

// --------------------------------------------------------- 3. clip mapping

function pose(scene, clip, time) {
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  mixer.setTime(time);
  scene.updateMatrixWorld(true);
  return () => { action.stop(); mixer.uncacheRoot(scene); };
}

function findClip(animations, name) {
  return animations.find(clip => clipKey(clip.name) === name);
}

function orderedBones(scene) {
  const list = [];
  scene.traverse(object => { if (object.isBone) list.push(object); });
  return list;
}

/** Per-frame local poses of `target` that follow `source`'s clip. */
function transferClip(source, target, clipName) {
  const sourceClip = findClip(source.animations, clipName);
  const sourceIdle = findClip(source.animations, 'Idle');
  const targetIdle = findClip(target.animations, 'Idle');
  const sourceBones = bonesByName(source.scene);
  const targetBones = orderedBones(target.scene);
  const world = bone => bone.getWorldQuaternion(new THREE.Quaternion());
  const hipsOffset = (bones) => bones.get('Hips').getWorldPosition(new THREE.Vector3())
    .sub(bones.get('Root').getWorldPosition(new THREE.Vector3()));

  let release = pose(source.scene, sourceIdle, 0);
  const sourceBase = new Map([...sourceBones].map(([name, bone]) => [name, world(bone)]));
  const sourceHipsBase = hipsOffset(sourceBones);
  const sourceFloor = new THREE.Box3().setFromObject(source.scene, true).min.y;
  const sourceHipsHeight = sourceBones.get('Hips').getWorldPosition(new THREE.Vector3()).y - sourceFloor;
  release();
  release = pose(target.scene, targetIdle, 0);
  const targetByName = bonesByName(target.scene);
  const targetBase = new Map(targetBones.map(bone => [bone, { world: world(bone), local: bone.quaternion.clone() }]));
  const targetHipsBase = hipsOffset(targetByName);
  const targetFloor = new THREE.Box3().setFromObject(target.scene, true).min.y;
  const ratio = (targetByName.get('Hips').getWorldPosition(new THREE.Vector3()).y - targetFloor) / sourceHipsHeight;
  release();

  const frames = Math.max(2, Math.round(sourceClip.duration * FPS) + 1);
  const times = Array.from({ length: frames }, (_, i) => sourceClip.duration * i / (frames - 1));
  const tracks = new Map(targetBones.map(bone => [bone, []]));
  const hipsTrack = [];
  const sourceMixer = new THREE.AnimationMixer(source.scene);
  sourceMixer.clipAction(sourceClip).play();
  for (const time of times) {
    sourceMixer.setTime(time);
    source.scene.updateMatrixWorld(true);
    for (const bone of targetBones) {
      const name = strip(bone.name);
      const from = sourceBones.get(name);
      const base = targetBase.get(bone);
      if (from && name !== 'Root') {
        const delta = world(from).multiply(sourceBase.get(name).clone().invert());
        const desired = delta.multiply(base.world);
        bone.quaternion.copy(world(bone.parent).invert().multiply(desired));
      } else bone.quaternion.copy(base.local);
      bone.updateMatrixWorld(true);
      tracks.get(bone).push(bone.quaternion.clone());
    }
    const hips = targetByName.get('Hips');
    const offset = hipsOffset(sourceBones).sub(sourceHipsBase).multiplyScalar(ratio).add(targetHipsBase);
    const worldTarget = targetByName.get('Root').getWorldPosition(new THREE.Vector3()).add(offset);
    hipsTrack.push(hips.parent.worldToLocal(worldTarget));
  }
  sourceMixer.stopAllAction();
  sourceMixer.uncacheRoot(source.scene);
  for (const [bone, base] of targetBase) bone.quaternion.copy(base.local);
  return { times, rotations: tracks, hips: hipsTrack };
}

function writeClip(document, name, times, channels) {
  const root = document.getRoot();
  let animation = root.listAnimations().find(item => clipKey(item.getName()) === name);
  if (animation) {
    for (const channel of animation.listChannels()) channel.dispose();
    for (const sampler of animation.listSamplers()) sampler.dispose();
  } else animation = document.createAnimation(name);
  const buffer = root.listBuffers()[0];
  const input = document.createAccessor().setType('SCALAR').setArray(Float32Array.from(times)).setBuffer(buffer);
  for (const { node, path, type, values } of channels) {
    const output = document.createAccessor().setType(type).setArray(Float32Array.from(values.flat())).setBuffer(buffer);
    const sampler = document.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
    animation.addSampler(sampler).addChannel(document.createAnimationChannel()
      .setTargetNode(node).setTargetPath(path).setSampler(sampler));
  }
  return animation;
}

function channelsFromTransfer(document, transfer) {
  const nodes = nodesByName(document);
  const channels = [];
  for (const [bone, quaternions] of transfer.rotations) {
    const node = nodes.get(strip(bone.name));
    if (node) channels.push({ node, path: 'rotation', type: 'VEC4', values: quaternions.map(q => q.toArray()) });
  }
  channels.push({ node: nodes.get('Hips'), path: 'translation', type: 'VEC3', values: transfer.hips.map(v => v.toArray()) });
  return channels;
}

// ------------------------------------------------------------ 4. grounding

function groundClip(document, gltf, name, rootName) {
  const clip = findClip(gltf.animations, name);
  if (!clip) return null;
  const { scene } = gltf;
  const rootBone = bonesByName(scene).get(rootName);
  const rootNode = nodesByName(document).get(rootName);
  const base = new THREE.Vector3().fromArray(rootNode.getTranslation());
  scene.updateMatrixWorld(true);
  const restFloor = new THREE.Box3().setFromObject(scene, true).min.y;
  const frames = Math.max(2, Math.round(clip.duration * FPS) + 1);
  const times = Array.from({ length: frames }, (_, i) => clip.duration * i / (frames - 1));
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  const values = [];
  let worst = 0;
  for (const time of times) {
    mixer.setTime(time);
    // Root motion is the navigation's job: pin the root to its rest spot.
    rootBone.position.copy(base);
    scene.updateMatrixWorld(true);
    const lift = restFloor - new THREE.Box3().setFromObject(scene, true).min.y;
    worst = Math.max(worst, Math.abs(lift));
    // A world-space vertical offset expressed in the root's parent frame.
    const parentRotation = rootBone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    const parentScale = rootBone.parent.getWorldScale(new THREE.Vector3());
    const local = new THREE.Vector3(0, lift, 0).applyQuaternion(parentRotation).divide(parentScale);
    values.push(base.clone().add(local).toArray());
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  rootBone.position.copy(base);
  const animation = document.getRoot().listAnimations().find(item => clipKey(item.getName()) === name);
  for (const channel of animation.listChannels()) {
    if (channel.getTargetNode() === rootNode && channel.getTargetPath() === 'translation') {
      const sampler = channel.getSampler();
      channel.dispose();
      if (!sampler.listParents().some(parent => parent.propertyType === 'AnimationChannel')) sampler.dispose();
    }
  }
  const buffer = document.getRoot().listBuffers()[0];
  const input = document.createAccessor().setType('SCALAR').setArray(Float32Array.from(times)).setBuffer(buffer);
  const output = document.createAccessor().setType('VEC3').setArray(Float32Array.from(values.flat())).setBuffer(buffer);
  const sampler = document.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
  animation.addSampler(sampler).addChannel(document.createAnimationChannel()
    .setTargetNode(rootNode).setTargetPath('translation').setSampler(sampler));
  return worst;
}

// ------------------------------------------------------------- 5/6. finish

function uniformMaterials(document) {
  const { roughness, metalness } = RULES.materials;
  for (const material of document.getRoot().listMaterials()) {
    material.setRoughnessFactor(roughness[0]);
    material.setMetallicFactor(metalness[0]);
  }
}

function compress(document) {
  document.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
}

function prune(document) {
  const root = document.getRoot();
  for (const accessor of root.listAccessors())
    if (!accessor.listParents().some(parent => parent !== root)) accessor.dispose();
}

// ------------------------------------------------------------------ main

const only = process.argv.slice(2);
const selected = entries.filter(entry => !only.length || only.includes(basename(entry.file, '.glb')));
const humans = selected.filter(entry => entry.kind === 'human');

// Pass 1: structure (scale, origin, bones, materials) for every human, so the
// clip pass below maps between normalized skeletons.
for (const entry of humans) {
  console.log(basename(entry.file));
  const document = await io.read(path(entry));
  await normalizeScale(document, entry);
  await addEndBones(document);
  uniformMaterials(document);
  compress(document);
  prune(document);
  writeFileSync(path(entry), await io.writeBinary(document));
}

// Pass 2: clips.
const sources = new Map();
const sourceOf = async name => {
  if (!sources.has(name)) sources.set(name, await parseGlb(readFileSync(path(byName(name)))));
  return sources.get(name);
};
const mapped = new Map();
for (const entry of humans) {
  const document = await io.read(path(entry));
  for (const [clipName, { from, to }] of Object.entries(RULES.clipSources)) {
    if (entry.rig !== to) continue;
    const source = await sourceOf(from);
    const target = await threeOf(document);
    const transfer = transferClip(source, target, clipName);
    writeClip(document, clipName, transfer.times, channelsFromTransfer(document, transfer));
    (mapped.get(entry) ?? mapped.set(entry, []).get(entry)).push(clipName);
  }
  prune(document);
  const gltf = await threeOf(document);
  const grounded = RULES.groundedClips.map(name => [name, groundClip(document, gltf, name, 'Root')])
    .filter(([, worst]) => worst != null);
  prune(document);
  writeFileSync(path(entry), await io.writeBinary(document));
  console.log(basename(entry.file), 'mapped', (mapped.get(entry) ?? []).join(' ') || '-',
    '| grounded', grounded.map(([name, worst]) => `${name} ${(worst * 100).toFixed(1)}cm`).join(', '));
}

// The park dog: grounding only (its scale is applied by park-scene.js).
for (const entry of selected.filter(item => item.kind === 'animal')) {
  const document = await io.read(path(entry));
  const gltf = await threeOf(document);
  const grounded = SPEC.animal.groundedClips.map(name => [name, groundClip(document, gltf, name, 'root')])
    .filter(([, worst]) => worst != null);
  prune(document);
  writeFileSync(path(entry), await io.writeBinary(document));
  console.log(basename(entry.file), '| grounded', grounded.map(([name, worst]) => `${name} ${(worst * 100).toFixed(1)}cm`).join(', '));
}
