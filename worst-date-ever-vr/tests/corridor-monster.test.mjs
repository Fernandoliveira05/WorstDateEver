import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = join(ROOT, 'public/assets/bedroom/monster');
const GLB = join(DIR, 'corridor-monster.glb');
const FACE = join(DIR, 'face-mask.png');
const FACE_SOURCE = join(DIR, 'face-source.png');

function gltfFromGlb(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const jsonLength = bytes.readUInt32LE(12);
  return { bytes, gltf: JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength)) };
}

test('the rebuilt monster GLB is tiny, rigged and animated', () => {
  assert.ok(existsSync(GLB), 'corridor-monster.glb exists');
  const size = statSync(GLB).size;
  assert.ok(size < 3 * 1024 * 1024, `GLB is ${(size / 1048576).toFixed(2)} MiB`);
  const { gltf } = gltfFromGlb(GLB);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.skins?.length > 0, 'has a skin');
  assert.ok(gltf.skins[0].joints.length >= 60, 'keeps the full deform skeleton');
  assert.ok(gltf.animations?.some(clip => /idle/i.test(clip.name)), 'keeps the Idle clip');
  assert.ok(gltf.meshes?.length > 0, 'has a mesh');
  const position = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  const height = position.max[1] - position.min[1];
  assert.ok(height > 2.05 && height < 2.45, `monster is ${height.toFixed(2)} m tall`);
  // The armature node carries the non-uniform thinning: local X and depth are
  // well under the height axis, while the skinned rest mesh stays intact.
  const armature = gltf.nodes.find(node => node.name === 'Armature.002') ??
    gltf.nodes.find(node => Array.isArray(node.scale) && node.children?.length >= 2);
  assert.ok(armature, 'armature node has a scale');
  assert.ok(armature.scale[0] < armature.scale[2] * .6, 'silhouette is thin in X');
  assert.ok(armature.scale[1] < armature.scale[2] * .7, 'silhouette is thin in depth');
  assert.ok(gltf.materials?.length === 1);
  assert.ok(gltf.materials[0].normalTexture, 'normal map survives');
  assert.ok(gltf.materials[0].pbrMetallicRoughness.baseColorTexture, 'dark albedo survives');
  assert.ok(gltf.images?.length >= 2);
  for (const image of gltf.images) assert.equal(image.mimeType, 'image/png');
});

test('the face mask exists, is RGBA and keeps transparent black around the features', async () => {
  assert.ok(existsSync(FACE), 'face-mask.png exists');
  assert.ok(existsSync(FACE_SOURCE), 'user-provided face-source.png is kept');
  const bytes = readFileSync(FACE);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const colorType = bytes[25];
  assert.equal(colorType, 6, 'RGBA PNG');
  assert.ok(width >= 512 && height >= 512, `mask is ${width}x${height}`);

  const { data, info } = await sharp(FACE).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  // Corners are the black void: fully transparent.
  const corner = (0 * info.width + 0) * 4;
  assert.equal(data[corner + 3], 0);
  // At least some pixels are bright eyes/teeth and opaque.
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 200 && data[i] > 120 && data[i + 1] > 120) bright += 1;
  }
  assert.ok(bright > 100, 'the eyes and grin are bright and opaque');
});

test('the body albedo was desaturated to a near-black charcoal (no blood red)', async () => {
  const skin = join(DIR, 'skin-dark.png');
  assert.ok(existsSync(skin));
  const { data, info } = await sharp(skin).raw().toBuffer({ resolveWithObject: true });
  let max = 0;
  let maxRed = 0;
  let maxChannelGap = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    max = Math.max(max, r, g, b);
    maxRed = Math.max(maxRed, r);
    maxChannelGap = Math.max(maxChannelGap, Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
  }
  assert.ok(max <= 40, `brightest body value is ${max}/255`);
  assert.ok(maxRed <= 40, `no red blood: max red is ${maxRed}/255`);
  assert.ok(maxChannelGap <= 6, 'albedo is effectively grayscale');
});

test('the attribution and reproducible build script are present', () => {
  const attribution = readFileSync(join(DIR, 'ATTRIBUTION.md'), 'utf8');
  assert.match(attribution, /HorrorGameMaker/);
  assert.match(attribution, /CC0|Creative Commons/i);
  assert.match(attribution, /face-source\.png/);
  const script = readFileSync(join(ROOT, 'tools/build-corridor-monster.py'), 'utf8');
  assert.match(script, /Idle\.fbx/);
  assert.match(script, /corridor-monster\.glb/);
  assert.match(script, /face-mask\.png/);
});

test('the corridor scare wires the new GLB and exposes the flicker hook', () => {
  const upgrade = readFileSync(join(ROOT, 'src/bedroom-upgrade.js'), 'utf8');
  assert.match(upgrade, /loadCorridorMonster\(THREE\)/);
  assert.match(upgrade, /setFlicker\(level\)/);
  assert.match(upgrade, /buildCorridorCreature\(THREE, fallback/);
  const model = readFileSync(join(ROOT, 'src/corridor-creature-model.js'), 'utf8');
  assert.match(model, /polygonOffset/);
  assert.match(model, /AdditiveBlending/);
  assert.match(model, /headBone\.attach\(face\)/);
});
