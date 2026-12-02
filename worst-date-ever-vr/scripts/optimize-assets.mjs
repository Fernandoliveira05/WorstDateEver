#!/usr/bin/env node
// Reproducible asset optimisation for the WebXR build.
//
// Sources live outside public/ so this script can be re-run without
// double-simplifying or double-quantising the shipped files:
//   assets/source/bedroom/scene.glb.gz   pristine Unity export
//   assets/source/characters/*.glb       pristine character exports
//   assets/hand-qa/candidates/*.glb      pristine picnic props
//
// Usage:
//   node scripts/optimize-assets.mjs all
//   node scripts/optimize-assets.mjs scene
//   node scripts/optimize-assets.mjs sourced
//   node scripts/optimize-assets.mjs characters
//
// Flags:
//   --no-meshopt   keep the scene GLB uncompressed (skips MeshoptDecoder need)
//
// The scene transform only simplifies static meshes (no JOINTS_0, no morph
// targets) and keeps every node/mesh/material name intact, because the game
// looks objects up with getObjectByName().

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup, meshopt, prune, quantize, simplifyPrimitive, textureCompress, weld
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
const command = args.find(arg => !arg.startsWith('-')) ?? 'all';
const useMeshopt = !args.includes('--no-meshopt');

const SCENE_SOURCE = join(ROOT, 'assets/source/bedroom/scene.glb.gz');
const SCENE_TARGET = join(ROOT, 'public/assets/bedroom/scene.glb.gz');
const CHARACTER_SOURCE = join(ROOT, 'assets/source/characters');
const CHARACTER_TARGET = join(ROOT, 'public/assets/bedroom/Characters');
const PICNIC_SOURCE = join(ROOT, 'assets/hand-qa/candidates');
const PICNIC_TARGET = join(ROOT, 'public/assets/sourced');
const PICNIC_IDS = ['picnic_basket', 'picnic_blanket', 'picnic_sandwich', 'picnic_kombucha'];

// Conservative: silhouettes hold at these ratios, and the resulting scene is
// ~0.39M triangles (from ~1.04M) / ~0.46M drawn (from ~1.20M).
const SIMPLIFY = { minTriangles: 600, ratio: 0.27, error: 0.002 };
const INSTANCED_SIMPLIFY = { ratio: 0.20, error: 0.012 };
const SCENE_TEXTURE = 1024;
const PICNIC_TEXTURE = 512;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder
  });

const triangles = prim => {
  const indices = prim.getIndices();
  const position = prim.getAttribute('POSITION');
  const count = indices ? indices.getCount() : position ? position.getCount() : 0;
  return Math.floor(count / 3);
};

function stats(document) {
  const root = document.getRoot();
  const meshUse = new Map();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (mesh) meshUse.set(mesh, (meshUse.get(mesh) ?? 0) + 1);
  }
  let total = 0;
  let drawn = 0;
  let primitives = 0;
  for (const mesh of root.listMeshes()) {
    const instances = Math.max(1, meshUse.get(mesh) ?? 0);
    for (const prim of mesh.listPrimitives()) {
      const tris = triangles(prim);
      total += tris;
      drawn += tris * instances;
      primitives++;
    }
  }
  return {
    nodes: root.listNodes().length,
    meshes: root.listMeshes().length,
    primitives,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    skins: root.listSkins().length,
    animations: root.listAnimations().length,
    triangles: total,
    drawnTriangles: drawn
  };
}

async function optimizeScene() {
  if (!existsSync(SCENE_SOURCE)) throw new Error(`Missing pristine scene: ${SCENE_SOURCE}`);
  await MeshoptSimplifier.ready;
  await MeshoptEncoder.ready;
  const raw = gunzipSync(readFileSync(SCENE_SOURCE));
  const document = await io.readBinary(new Uint8Array(raw));
  const before = stats(document);
  const sourceBytes = raw.byteLength;

  await document.transform(dedup(), prune(), weld({ overwrite: false }));

  const meshUse = new Map();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (mesh) meshUse.set(mesh, (meshUse.get(mesh) ?? 0) + 1);
  }

  let simplified = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    const instances = meshUse.get(mesh) ?? 0;
    for (const prim of mesh.listPrimitives()) {
      if (!prim.getIndices()) continue; // the simplifier needs an index buffer
      if (prim.getAttribute('JOINTS_0')) continue; // leave every skinned mesh alone
      if (prim.listTargets().length) continue; // morph targets must stay untouched
      if (triangles(prim) < SIMPLIFY.minTriangles) continue;
      simplifyPrimitive(prim, {
        simplifier: MeshoptSimplifier,
        ratio: instances > 1 ? INSTANCED_SIMPLIFY.ratio : SIMPLIFY.ratio,
        error: instances > 1 ? INSTANCED_SIMPLIFY.error : SIMPLIFY.error,
        lockBorder: false
      });
      simplified++;
    }
  }

  await document.transform(prune());
  await document.transform(textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    quality: 80,
    resize: [SCENE_TEXTURE, SCENE_TEXTURE]
  }));
  if (useMeshopt) {
    await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  }

  const glb = await io.writeBinary(document);
  const compressed = gzipSync(glb, { level: 9 });
  mkdirSync(dirname(SCENE_TARGET), { recursive: true });
  writeFileSync(SCENE_TARGET, compressed);

  const after = stats(document);
  console.log('scene', {
    simplifiedPrimitives: simplified,
    rawBytes: { before: sourceBytes, after: glb.byteLength },
    gzipBytes: { before: readFileSync(SCENE_SOURCE).byteLength, after: compressed.byteLength },
    before,
    after
  });
}

async function optimizePicnic() {
  for (const id of PICNIC_IDS) {
    const source = join(PICNIC_SOURCE, `${id}.glb`);
    const target = join(PICNIC_TARGET, `${id}.glb`);
    if (!existsSync(source)) throw new Error(`Missing pristine picnic asset: ${source}`);
    const document = await io.read(source);
    const before = stats(document);
    await document.transform(dedup(), prune(), weld({ overwrite: false }));
    await document.transform(textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      quality: 80,
      resize: [PICNIC_TEXTURE, PICNIC_TEXTURE],
      // Normal maps lose their slot when recompressed (and then get pruned);
      // keep them as authored.
      slots: /^(?!normalTexture$).*$/
    }));
    await document.transform(prune());
    const glb = await io.writeBinary(document);
    mkdirSync(dirname(target), { recursive: true });
    const original = readFileSync(source);
    const chosen = glb.byteLength < original.byteLength ? glb : original;
    writeFileSync(target, chosen);
    console.log(id, {
      bytes: { before: original.byteLength, after: chosen.byteLength },
      triangles: before.triangles,
      materials: before.materials,
      textures: before.textures
    });
  }
}

async function optimizeCharacters() {
  for (const file of readdirSync(CHARACTER_SOURCE).filter(name => name.endsWith('.glb'))) {
    const source = join(CHARACTER_SOURCE, file);
    const target = join(CHARACTER_TARGET, file);
    const document = await io.read(source);
    const before = stats(document);
    // Keep leaf nodes: grip-pose tests and the hand rig walk the *_end children
    // authored on the finger bones. Quantize cleanup is disabled for the same
    // reason, then a leaf-preserving prune removes the temporary accessors.
    await document.transform(
      dedup(),
      prune({ keepLeaves: true }),
      weld({ overwrite: false }),
      quantize({ cleanup: false }),
      prune({ keepLeaves: true })
    );
    const glb = await io.writeBinary(document);
    mkdirSync(dirname(target), { recursive: true });
    const original = readFileSync(source);
    // Quantisation occasionally grows an already-tiny asset; keep the smaller one.
    const chosen = glb.byteLength < original.byteLength ? glb : original;
    writeFileSync(target, chosen);
    console.log(file, {
      bytes: { before: original.byteLength, after: chosen.byteLength },
      animations: before.animations,
      skins: before.skins,
      triangles: before.triangles
    });
  }
}

async function main() {
  if (command === 'all' || command === 'scene') await optimizeScene();
  if (command === 'all' || command === 'sourced') await optimizePicnic();
  if (command === 'all' || command === 'characters') await optimizeCharacters();
}

await main();
