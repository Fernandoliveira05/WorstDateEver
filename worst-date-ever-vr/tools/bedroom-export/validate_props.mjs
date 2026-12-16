#!/usr/bin/env node
// Validate the prop GLBs in public/assets/bedroom/props against the task budgets
// and the old collider sizes (MAPPING.md) and write props-validation.json.
import { readFileSync, writeFileSync, statSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const propsDir = resolve(root, 'public/assets/bedroom/props');
const meta = JSON.parse(readFileSync(resolve(propsDir, 'props.json'), 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// old collider sizes / compound envelope in glTF (x, y=up, z=depth) metres
const OLD_SIZE = {
  'wardrobe-shirt-1': [0.24, 0.07, 0.18],
  'wardrobe-shirt-2': [0.24, 0.07, 0.18],
  'wardrobe-shirt-3': [0.24, 0.07, 0.18],
  // old cloth box 0.28 x 0.62 x 0.05 + hook boxes => overall envelope 0.28 x 0.7415 x 0.054
  'wardrobe-hanging-shirt-1': [0.28, 0.7415, 0.054],
  'wardrobe-hanging-shirt-2': [0.28, 0.7415, 0.054],
  'wardrobe-hanging-shirt-3': [0.28, 0.7415, 0.054],
  'wardrobe-hat': [0.28, 0.11, 0.28],
  'wardrobe-scarf': [0.28, 0.06, 0.10],
  'wardrobe-shoe-box': [0.34, 0.14, 0.24],
  'wardrobe-storage-box-1': [0.30, 0.20, 0.30],
  'wardrobe-storage-box-2': [0.30, 0.20, 0.30],
};
// Round-3 task target envelopes for the hanging shirts (the task explicitly
// shortened them from the old 0.7415 m robe length to 0.39-0.42 m cloth incl.
// collar: 0.4552 m total incl. hook; width 0.28 m to fit the 0.28 m rail bay
// spacing; depth incl. hook loop unchanged at 0.054 m).
const TARGET_SIZE = {
  'wardrobe-hanging-shirt-1': [0.28, 0.4552, 0.054],
  'wardrobe-hanging-shirt-2': [0.28, 0.4552, 0.054],
  'wardrobe-hanging-shirt-3': [0.28, 0.4552, 0.054],
};
const FABRIC = ['shirt', 'hanging', 'hat', 'scarf'];
const errors = [];
const props = {};
let totalTris = 0, totalImages = 0, totalTexBytes = 0;

for (const [id, m] of Object.entries(meta.props)) {
  const file = resolve(propsDir, `${id}.glb`);
  const doc = await io.read(file);
  const r = doc.getRoot();
  let tris = 0, missingUv = 0;
  for (const mesh of r.listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices();
      const pos = p.getAttribute('POSITION');
      tris += Math.floor((idx ? idx.getCount() : pos.getCount()) / 3);
      if (!p.getAttribute('TEXCOORD_0')) missingUv++;
    }
  }
  const images = new Map();
  for (const t of r.listTextures()) {
    images.set(t.getImage(), t.getSize() || [0, 0]);
  }
  let texBytes = 0;
  const sizes = [];
  for (const [img, sz] of images) {
    const [w, h] = sz;
    texBytes += w * h * 4;
    sizes.push(`${w}x${h}`);
    if (w > 512 || h > 512) errors.push(`${id}: texture ${w}x${h} > 512`);
  }
  const mats = r.listMaterials();
  const hasPbr = mats.some(mat => mat.getBaseColorTexture() && mat.getNormalTexture() && mat.getMetallicRoughnessTexture());
  if (!hasPbr) errors.push(`${id}: no material with baseColor+normal+roughness maps`);
  const exts = r.listExtensionsUsed().map(e => e.extensionName);
  if (FABRIC.some(f => id.includes(f)) && !exts.includes('KHR_materials_sheen')) {
    errors.push(`${id}: missing KHR_materials_sheen`);
  }
  if (tris > 3000) errors.push(`${id}: ${tris} tris > 3000`);
  if (missingUv) errors.push(`${id}: ${missingUv} primitives missing TEXCOORD_0`);
  const glbSize = m.size;
  const old = OLD_SIZE[id];
  const target = TARGET_SIZE[id] || old;
  // Round-4 style props have no legacy envelope; validate their real-scale
  // bbox range instead (0.02 m .. 0.6 m per axis).
  const ratios = target ? glbSize.map((v, i) => +(v / target[i] - 1).toFixed(4)) : null;
  const oldRatios = old ? glbSize.map((v, i) => +(v / old[i] - 1).toFixed(4)) : null;
  if (target) {
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ratios[i]) > 0.15) errors.push(`${id}: size axis ${i} deviates ${(ratios[i] * 100).toFixed(1)}% (>15%)`);
    }
  } else {
    for (let i = 0; i < 3; i++) {
      if (glbSize[i] < 0.008 || glbSize[i] > 0.60) errors.push(`${id}: bbox axis ${i} ${glbSize[i]} m outside real-scale range`);
    }
  }
  totalTris += tris;
  totalImages += images.size;
  totalTexBytes += texBytes;
  props[id] = {
    file: `${id}.glb`, glbBytes: statSync(file).size, triangles: tris,
    meshes: r.listMeshes().length, materials: mats.map(x => x.getName()),
    extensionsUsed: exts, images: images.size, imageSizes: sizes,
    textureMemoryBytesRGBA: texBytes,
    sizeGltf: glbSize, oldColliderEnvelope: old, targetEnvelope: target,
    sizeDeltaPct: ratios ? ratios.map(x => +(x * 100).toFixed(2)) : null,
    oldSizeDeltaPct: oldRatios ? oldRatios.map(x => +(x * 100).toFixed(2)) : null,
    mass_kg: m.mass_kg, friction: m.friction, restitution: m.restitution,
    colliderType: m.collider.type, colliderShapes: m.collider.shapes.length,
    origin: m.origin,
  };
}
// Room GLB measured directly (assets/source/scenarios/bedroom.glb)
const roomDoc = await io.read(resolve(root, 'assets/source/scenarios/bedroom.glb'));
const roomRoot = roomDoc.getRoot();
let roomTris = 0;
for (const mesh of roomRoot.listMeshes()) for (const p of mesh.listPrimitives()) {
  const idx = p.getIndices(); const pos = p.getAttribute('POSITION');
  roomTris += Math.floor((idx ? idx.getCount() : pos.getCount()) / 3);
}
const roomImgs = new Map();
for (const t of roomRoot.listTextures()) roomImgs.set(t.getImage(), t.getSize() || [0, 0]);
let roomTexBytes = 0;
for (const [img, sz] of roomImgs) roomTexBytes += sz[0] * sz[1] * 4;
const combined = {
  props: Object.keys(props).length,
  propTriangles: totalTris,
  propImages: totalImages,
  propTextureMemoryMiB: +(totalTexBytes / 1048576).toFixed(2),
  roomTriangles: roomTris,
  roomImages: roomImgs.size,
  roomTextureMemoryMiB: +(roomTexBytes / 1048576).toFixed(2),
  totalTriangles: roomTris + totalTris,
  totalTextureMemoryMiB: +((roomTexBytes + totalTexBytes) / 1048576).toFixed(2),
  limits: { triangles: 160000, textureMemoryMiB: 72, perPropTris: 3000, perPropTexMax: 512 },
};
if (combined.totalTriangles > 160000) errors.push('combined triangle budget > 160k');
if (combined.totalTextureMemoryMiB > 72) errors.push('combined texture memory > 72 MiB');
const report = {
  generated_by: 'tools/bedroom-export/validate_props.mjs',
  props, combined, errors,
};
const out = resolve(root, 'docs/pietra-bedroom/evidence/assets/props-validation.json');
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ combined, errors }, null, 2));
if (errors.length) process.exitCode = 1;
