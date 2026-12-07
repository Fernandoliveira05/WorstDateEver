#!/usr/bin/env node
// Character asset audit: loads every character GLB with the same three.js
// GLTFLoader the game uses and measures it against tools/character-spec.json.
//
//   node tools/character-audit.mjs                       # table on stdout
//   node tools/character-audit.mjs --md docs/evidence/characters/audit-after.md
//   node tools/character-audit.mjs --json out.json
//   node tools/character-audit.mjs --rev 7a9bc50 --fit bbox --md …   # audit the GLBs of
//     another commit as the runtime placed them then (bbox fit to 1.68 m)
//
// Bounds are the skinned rest pose (Box3.setFromObject(model, true), exactly
// what fitCharacter() measures), so "foot" is the lowest skinned vertex and
// "float" is how far each standing clip lifts that vertex off the rest floor
// the runtime pins to y = 0. Clip timing and walk speed come from playing the
// clips through an AnimationMixer.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder as TransformMeshoptDecoder } from 'meshoptimizer';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const SPEC = JSON.parse(readFileSync(join(ROOT, 'tools/character-spec.json'), 'utf8'));

const clipKey = clip => clip.name.split('|').at(-1);
// GLTFLoader strips '.' from node names (PropertyBinding.sanitizeNodeName).
const named = (scene, name) => scene.getObjectByName(name) ?? scene.getObjectByName(name.replace(/[.:/[\]]/g, ''));

// Node has no image decoder: textures become placeholders that keep their
// glTF index, and their real size/format is read with glTF-Transform.
const textureStub = parser => ({
  name: 'audit_texture_stub',
  loadTexture(index) {
    const texture = new THREE.Texture();
    texture.userData.gltfIndex = index;
    return Promise.resolve(texture);
  }
});

export function parseGlb(bytes) {
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Promise((resolve, reject) =>
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(textureStub).parse(arrayBuffer, '', resolve, reject));
}

// `rev` reads the file from a git revision instead of the working tree.
export const readCharacter = (file, rev = null) => rev
  ? execFileSync('git', ['show', `${rev}:./${file}`], { cwd: ROOT, maxBuffer: 1 << 28 })
  : readFileSync(join(ROOT, file));
export const loadGlb = (file, rev = null) => parseGlb(readCharacter(file, rev));

let io;
async function textureTable(bytes) {
  if (!io) {
    await TransformMeshoptDecoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': TransformMeshoptDecoder });
  }
  const document = await io.readBinary(new Uint8Array(bytes));
  return document.getRoot().listTextures().map(texture => {
    const [width, height] = texture.getSize() ?? [null, null];
    return { name: texture.getName(), mime: texture.getMimeType(), width, height,
      bytes: texture.getImage()?.byteLength ?? 0 };
  });
}

function meshes(scene) {
  const list = [];
  scene.traverse(object => { if (object.isMesh) list.push(object); });
  return list;
}

function lowest(scene) {
  scene.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(scene, true).min.y;
}

function materialSummary(list, table) {
  const materials = new Map();
  for (const mesh of list)
    for (const material of [mesh.material].flat()) materials.set(material.uuid, material);
  const textures = new Map();
  const rows = [...materials.values()].map(material => {
    const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']
      .filter(key => material[key]);
    for (const key of maps) {
      const texture = material[key];
      const info = table[texture.userData.gltfIndex] ?? {};
      textures.set(texture.uuid, { slot: key, ...info, name: info.name || key });
    }
    return {
      name: material.name, type: material.type,
      shading: material.isMeshBasicMaterial ? 'unlit' : material.isMeshStandardMaterial ? 'pbr' : material.type,
      metalness: material.metalness ?? null, roughness: material.roughness ?? null,
      maps, transparent: !!material.transparent
    };
  });
  return { materials: rows, textures: [...textures.values()] };
}

function triangles(list) {
  let count = 0, draws = 0, vertexColours = 0;
  for (const mesh of list) {
    const { geometry } = mesh;
    const groups = Math.max(1, geometry.groups.length);
    draws += groups;
    count += (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    if (geometry.attributes.color) vertexColours++;
  }
  return { triangles: Math.round(count), drawCalls: draws, vertexColourMeshes: vertexColours };
}

function bonesOf(scene) {
  const bones = [];
  scene.traverse(object => { if (object.isBone) bones.push(object); });
  return bones;
}

function rootScale(scene) {
  // The topmost node that owns the armature (GLTFLoader's scene is a Group).
  const top = scene.children.find(child => child.children.some(item => item.isBone || item.isSkinnedMesh)) ??
    scene.children[0];
  return top ? top.scale.toArray().map(value => +value.toFixed(4)) : [1, 1, 1];
}

function faceMode(scene, list) {
  if (scene.getObjectByName('FaceMouth')?.isBone) return 'authored';
  const names = list.flatMap(mesh => [mesh.material].flat().map(material => material.name));
  if (names.some(name => /_escuro$/i.test(name))) return 'modelled';
  return 'overlay';
}

function sampleClip(scene, clip, samples) {
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const lows = [];
  for (let i = 0; i < samples; i++) {
    mixer.setTime(clip.duration * i / samples);
    lows.push(lowest(scene));
  }
  action.stop();
  mixer.uncacheRoot(scene);
  return lows;
}

function loopGap(scene, clip) {
  // Largest bone rotation difference between the first and last frame.
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const bones = bonesOf(scene);
  mixer.setTime(0);
  const first = bones.map(bone => bone.quaternion.clone());
  mixer.setTime(clip.duration - 1e-4);
  let worst = 0;
  bones.forEach((bone, index) => { worst = Math.max(worst, bone.quaternion.angleTo(first[index])); });
  action.stop();
  mixer.uncacheRoot(scene);
  return worst;
}

function walkSpeed(scene, clip, fitScale) {
  // The planted foot moves backwards relative to the hips at the walk speed of
  // an in-place cycle; this is the metric src/walk-speed.mjs was measured with.
  // Returns { speed, rootMotion }: rootMotion is how far the hips travel
  // forward over one cycle (must be 0, the navigation moves the actor).
  const feet = ['Foot.L', 'Foot.R'].map(name => named(scene, name));
  const hips = named(scene, 'Hips');
  if (feet.some(foot => !foot) || !hips) return null;
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const steps = 96, dt = clip.duration / steps;
  const at = time => {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    const h = hips.getWorldPosition(new THREE.Vector3());
    return feet.map(foot => foot.getWorldPosition(new THREE.Vector3()).sub(h));
  };
  const speeds = [];
  const hipsAt = time => { mixer.setTime(time); scene.updateMatrixWorld(true); return hips.getWorldPosition(new THREE.Vector3()); };
  const travel = hipsAt(clip.duration - 1e-3).z - hipsAt(0).z;
  let previous = at(0);
  for (let i = 1; i <= steps; i++) {
    const current = at(i * dt);
    const planted = current[0].y + previous[0].y < current[1].y + previous[1].y ? 0 : 1;
    speeds.push(-(current[planted].z - previous[planted].z) / dt);
    previous = current;
  }
  action.stop();
  mixer.uncacheRoot(scene);
  speeds.sort((a, b) => a - b);
  // Median of the planted-foot samples: robust to the foot swap frames.
  return { speed: speeds[Math.floor(speeds.length / 2)] * fitScale, rootMotion: travel * fitScale };
}

function facingOf(scene) {
  const pairs = [['Foot.L', 'Toe.L'], ['Foot.R', 'Toe.R']]
    .map(([a, b]) => [named(scene, a), named(scene, b)]).filter(([a, b]) => a && b);
  if (!pairs.length) return null;
  scene.updateMatrixWorld(true);
  const z = pairs.reduce((sum, [a, b]) =>
    sum + b.getWorldPosition(new THREE.Vector3()).z - a.getWorldPosition(new THREE.Vector3()).z, 0);
  return z > 0 ? '+Z' : '-Z';
}

export async function auditCharacter(entry, spec = SPEC, rev = null) {
  const rules = spec[entry.kind];
  const bytes = readCharacter(entry.file, rev);
  const gltf = await parseGlb(bytes);
  const { scene, animations } = gltf;
  const list = meshes(scene);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const height = entry.kind === 'hand' ? Math.max(size.x, size.y, size.z) : size.y;
  const fit = spec.runtimeFit ?? { mode: 'native' };
  const fitScale = entry.kind === 'human' && fit.mode === 'bbox' ? fit.height / size.y : 1;
  const neck = named(scene, 'Neck');
  const neckHeight = neck ? neck.getWorldPosition(new THREE.Vector3()).y - box.min.y : null;
  const bones = bonesOf(scene).map(bone => bone.name);
  const clips = animations.map(clip => ({ name: clipKey(clip), duration: +clip.duration.toFixed(3), clip }));
  const grounded = new Set(rules.groundedClips ?? []);
  for (const item of clips) {
    if (grounded.has(item.name)) {
      const lows = sampleClip(scene, item.clip, 24);
      // float: the worst frame's lowest vertex above the rest floor that the
      // runtime pins to y = 0 (both feet in the air); sink: the deepest frame
      // below it. Both in fitted metres.
      item.float = +Math.max(0, (Math.max(...lows) - box.min.y) * fitScale).toFixed(4);
      item.sink = +Math.max(0, (box.min.y - Math.min(...lows)) * fitScale).toFixed(4);
    }
    if ((rules.loopClips ?? []).includes(item.name)) item.loopGap = +loopGap(scene, item.clip).toFixed(4);
  }
  const walk = animations.find(clip => clipKey(clip) === 'Walk');
  const gait = entry.kind === 'human' && walk ? walkSpeed(scene, walk, fitScale) : null;
  const hips = named(scene, 'Hips');
  scene.updateMatrixWorld(true);
  const hipsXZ = hips ? hips.getWorldPosition(new THREE.Vector3()) : null;
  const report = {
    file: entry.file, name: basename(entry.file, '.glb'), kind: entry.kind, role: entry.role,
    persona: entry.persona ?? null,
    bytes: bytes.byteLength,
    rootScale: rootScale(scene),
    height: +height.toFixed(4),
    footY: +box.min.y.toFixed(4),
    gender: entry.gender ?? null,
    neckHeight: neckHeight == null ? null : +neckHeight.toFixed(4),
    centre: [+centre.x.toFixed(4), +centre.z.toFixed(4)],
    facing: entry.kind === 'human' ? facingOf(scene) : null,
    bones,
    clips: clips.map(({ clip, ...rest }) => rest),
    hips: hipsXZ ? [+hipsXZ.x.toFixed(4), +hipsXZ.z.toFixed(4)] : null,
    walkSpeed: gait ? +gait.speed.toFixed(3) : null,
    rootMotion: gait ? +gait.rootMotion.toFixed(3) : null,
    face: entry.kind === 'human' ? faceMode(scene, list) : null,
    ...triangles(list),
    ...materialSummary(list, await textureTable(bytes))
  };
  const waived = spec.waivers?.[report.name] ?? {};
  report.issues = check(report, entry, rules).map(issue =>
    waived[issue.area] ? { ...issue, waived: waived[issue.area] } : issue);
  return report;
}

const within = (value, [low, high]) => value >= low && value <= high;
const strip = name => name.replace(/[^a-zA-Z0-9]/g, '');

export function check(report, entry, rules) {
  const issues = [];
  const add = (area, message) => issues.push({ area, message });
  if (rules.nativeHeight && !within(report.height, rules.nativeHeight))
    add('scale', `height ${report.height.toFixed(3)} m outside ${rules.nativeHeight.join('-')} m`);
  const neckTarget = rules.neckHeight?.[entry.gender];
  if (neckTarget && Math.abs(report.neckHeight - neckTarget) > (rules.neckTolerance ?? .01))
    add('scale', `neck at ${report.neckHeight.toFixed(3)} m, spec ${neckTarget} m for ${entry.gender} (skeleton scale)`);
  if (rules.length && !within(report.height, rules.length))
    add('scale', `length ${report.height.toFixed(3)} m outside ${rules.length.join('-')} m`);
  if (rules.footToOrigin != null && Math.abs(report.footY) > rules.footToOrigin)
    add('origin', `lowest vertex at y=${report.footY.toFixed(3)} (feet must sit on the origin)`);
  if (rules.hipsToOrigin != null && report.hips && Math.hypot(...report.hips) > rules.hipsToOrigin)
    add('origin', `hips at x,z ${report.hips.map(v => v.toFixed(3)).join(',')} (body must stand on the origin)`);
  if (rules.uniformRootScale && report.rootScale.some(value => Math.abs(value - 1) > 1e-3))
    add('scale', `armature root scale ${report.rootScale.join(',')} (must be 1)`);
  if (rules.facing && report.facing && report.facing !== rules.facing)
    add('origin', `faces ${report.facing}, spec ${rules.facing}`);
  const have = new Set(report.bones.map(strip));
  const missing = [...(rules.requiredBones ?? []), ...(rules.handBones ?? []), ...(rules.leafBones ?? [])].filter(bone => !have.has(strip(bone)));
  if (missing.length) add('skeleton', `missing bones ${missing.join(' ')}`);
  const clipNames = new Set(report.clips.map(clip => clip.name));
  const absent = (rules.requiredClips ?? []).filter(name => !clipNames.has(name));
  if (absent.length) add('clips', `missing clips ${absent.join(' ')}`);
  for (const clip of report.clips) {
    if (clip.float != null && clip.float > (rules.groundTolerance ?? .02))
      add('grounding', `${clip.name} lifts both feet ${(clip.float * 100).toFixed(1)} cm off the floor`);
    if (clip.sink != null && clip.sink > (rules.groundTolerance ?? .02))
      add('grounding', `${clip.name} sinks ${(clip.sink * 100).toFixed(1)} cm into the floor`);
    if (clip.loopGap != null && clip.loopGap > .05)
      add('clips', `${clip.name} does not loop (end-to-start jump ${clip.loopGap.toFixed(2)} rad)`);
  }
  if (report.rootMotion != null && Math.abs(report.rootMotion) > .02)
    add('clips', `Walk carries ${report.rootMotion.toFixed(2)} m of root motion per cycle (must be in place)`);
  if (rules.walkSpeed && report.walkSpeed != null && !within(report.walkSpeed, rules.walkSpeed))
    add('clips', `Walk authored speed ${report.walkSpeed} m/s outside ${rules.walkSpeed.join('-')}`);
  if (rules.face && report.face && !rules.face.includes(report.face))
    add('face', `face mode ${report.face} (spec ${rules.face.join('/')})`);
  if (rules.face && entry.face && report.face !== entry.face)
    add('face', `face mode ${report.face}, registered as ${entry.face}`);
  const budget = typeof rules.triangles === 'number' ? rules.triangles : rules.triangles?.[entry.role];
  if (budget && report.triangles > budget) add('budget', `${report.triangles} triangles > ${budget}`);
  const materials = rules.materials ?? {};
  if (materials.maxMaterials && report.materials.length > materials.maxMaterials)
    add('materials', `${report.materials.length} materials > ${materials.maxMaterials}`);
  for (const material of report.materials) {
    if (materials.shading && material.shading !== materials.shading)
      add('materials', `${material.name} is ${material.shading}, spec ${materials.shading}`);
    if (materials.metalness && material.metalness != null && !within(material.metalness, materials.metalness))
      add('materials', `${material.name} metalness ${material.metalness.toFixed(2)}`);
    if (materials.roughness && material.roughness != null && !within(material.roughness, materials.roughness))
      add('materials', `${material.name} roughness ${material.roughness.toFixed(2)}`);
  }
  for (const texture of report.textures)
    if (materials.maxTextureSize && Math.max(texture.width ?? 0, texture.height ?? 0) > materials.maxTextureSize)
      add('materials', `${texture.name} ${texture.width}x${texture.height} > ${materials.maxTextureSize}`);
  return issues;
}

export async function auditAll(spec = SPEC, rev = null) {
  const reports = [];
  for (const entry of spec.characters) reports.push(await auditCharacter(entry, spec, rev));
  return reports;
}

const cm = value => value == null ? '-' : (value * 100).toFixed(1);

export function markdown(reports, title = 'Character audit', spec = SPEC, rev = null) {
  const lines = [`# ${title}`, '',
    `Generated by \`node tools/character-audit.mjs${rev ? ` --rev ${rev} --fit ${spec.runtimeFit.mode}` : ''} --md <file>\` against \`tools/character-spec.json\`${rev ? ` (GLBs from ${rev})` : ''}.`,
    'Heights are native GLB metres; float/sink, walk speed and root motion are in the runtime frame',
    `(runtimeFit ${JSON.stringify(spec.runtimeFit)}).`, '',
    '| Character | Role | KB | Height m | Neck m | Foot y cm | Root scale | Bones | Clips | Idle float/sink cm | Walk float/sink cm | Walk m/s | Root motion m | Face | Tris | Draws | Materials | Textures | Issues |',
    '|---|---|---:|---:|---:|---:|---|---:|---|---|---|---:|---:|---|---:|---:|---|---|---:|'];
  for (const r of reports) {
    const clip = name => r.clips.find(item => item.name === name);
    const fs = name => clip(name)?.float != null ? `${cm(clip(name).float)} / ${cm(clip(name).sink)}` : '-';
    const materialKinds = [...new Set(r.materials.map(m => m.shading))].join('+');
    const textureText = r.textures.length
      ? r.textures.map(t => `${t.slot} ${t.width}² ${(t.mime ?? '').replace('image/', '')} ${(t.bytes / 1024).toFixed(0)} KB`).join(', ')
      : 'none (vertex/flat colour)';
    lines.push(`| ${r.name} | ${r.kind}/${r.role} | ${(r.bytes / 1024).toFixed(0)} | ${r.height.toFixed(3)} | ${r.neckHeight?.toFixed(3) ?? '-'} | ${cm(r.footY)} | ${
      r.rootScale.join(',')} | ${r.bones.length} | ${r.clips.map(c => c.name).join(' ') || '-'} | ${fs('Idle')} | ${fs('Walk')} | ${
      r.walkSpeed ?? '-'} | ${r.rootMotion ?? '-'} | ${r.face ?? '-'} | ${r.triangles} | ${r.drawCalls} | ${r.materials.length} ${materialKinds} | ${textureText} | ${r.issues.filter(issue => !issue.waived).length} |`);
  }
  lines.push('', '## Issues by character', '');
  for (const r of reports) {
    lines.push(`### ${r.name}${r.issues.length ? '' : ' - passes'}`);
    for (const issue of r.issues)
      lines.push(`- **${issue.area}**: ${issue.message}${issue.waived ? ` _(waived: ${issue.waived})_` : ''}`);
    lines.push('');
  }
  const total = reports.reduce((sum, r) => sum + r.issues.filter(issue => !issue.waived).length, 0);
  const waived = reports.reduce((sum, r) => sum + r.issues.filter(issue => issue.waived).length, 0);
  lines.push(`**${total} open issue(s)${waived ? ` and ${waived} waived` : ''} across ${reports.length} characters.**`, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const spec = option('--fit') === 'bbox' ? { ...SPEC, runtimeFit: { mode: 'bbox', height: 1.68 } } : SPEC;
  const rev = option('--rev');
  const reports = await auditAll(spec, rev);
  const md = markdown(reports, option('--title') ?? 'Character audit', spec, rev);
  if (option('--md')) {
    mkdirSync(dirname(join(ROOT, option('--md'))), { recursive: true });
    writeFileSync(join(ROOT, option('--md')), md);
  }
  if (option('--json')) writeFileSync(option('--json'), JSON.stringify(reports, null, 2));
  console.log(md);
}
