#!/usr/bin/env node
// Compress the Cantina GLBs for Quest: prune unused data, weld duplicate
// vertices, quantize attributes, re-encode textures as WebP and apply meshopt.
// The runtime loads these with MeshoptDecoder (see src/date/cantina.js).
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, quantize, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = join(ROOT, 'public/assets/cantina');
const FILES = ['cantina-room', 'cantina-props'];

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const name of FILES) {
  const file = join(DIR, name + '.glb');
  const before = statSync(file).size;
  const document = await io.read(file);
  const root = document.getRoot();
  await document.transform(
    dedup(),
    prune({ keepLeaves: true }),
    weld({ overwrite: false }),
    quantize({ cleanup: false }),
    prune({ keepLeaves: true })
  );
  if (root.listTextures().length) {
    await document.transform(textureCompress({
      encoder: sharp, targetFormat: 'webp', quality: 80, resize: [1024, 1024]
    }));
  }
  await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const glb = await io.writeBinary(document);
  writeFileSync(file, glb);
  let triangles = 0;
  let primitives = 0;
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      primitives++;
      const indices = primitive.getIndices();
      triangles += indices ? indices.getCount() / 3 : 0;
    }
  }
  console.log(name, {
    bytes: { before, after: glb.byteLength },
    triangles,
    primitives,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    nodes: root.listNodes().length
  });
}
