#!/usr/bin/env node
// Compress the Cantina GLBs for Quest: prune unused data, weld duplicate
// vertices, quantize attributes, re-encode textures as WebP and apply meshopt.
// The runtime loads these with MeshoptDecoder (see src/date/cantina.js).
import { writeFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, quantize, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = join(ROOT, 'public/assets/cantina');
const keepFloats = process.argv.includes('--keep-floats');
// Baked lightmap atlases keep 2048 px; every other texture is capped at 1024.
const maxTextureIndex = process.argv.indexOf('--max-texture');
const maxTexture = maxTextureIndex > 0 ? Number(process.argv[maxTextureIndex + 1]) : 1024;
const inputs = process.argv.slice(2).filter((arg, index, all) =>
  arg !== '--keep-floats' && arg !== '--max-texture' && all[index - 1] !== '--max-texture');
const files = inputs.length ? inputs :
  ['cantina-room', 'cantina-props'].map(name => join(DIR, name + '.glb'));

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const file of files) {
  const before = statSync(file).size;
  const document = await io.read(file);
  const root = document.getRoot();
  await document.transform(
    dedup(),
    prune({ keepLeaves: true }),
    weld({ overwrite: false }),
    ...keepFloats ? [] : [quantize({ cleanup: false })],
    prune({ keepLeaves: true })
  );
  if (root.listTextures().length) {
    await document.transform(textureCompress({
      encoder: sharp, targetFormat: 'webp', quality: 80, resize: [maxTexture, maxTexture]
    }));
  }
  if (keepFloats) {
    // Character skin merging uses the original floating-point bind positions.
    await MeshoptEncoder.ready;
    document.createExtension(EXTMeshoptCompression).setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  } else await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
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
  console.log(basename(file), {
    bytes: { before, after: glb.byteLength },
    triangles,
    primitives,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    nodes: root.listNodes().length
  });
}
