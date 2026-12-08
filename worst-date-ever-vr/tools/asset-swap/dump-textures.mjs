#!/usr/bin/env node
// Write every texture of a (meshopt-compressed) GLB next to an output prefix.
//   node tools/asset-swap/dump-textures.mjs public/assets/sushi/room.glb /tmp/sushi-tex
import { writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const [file, prefix] = process.argv.slice(2);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const document = await io.read(file);
document.getRoot().listTextures().forEach((texture, index) => {
  const ext = texture.getMimeType().split('/')[1];
  const out = `${prefix}-${index}-${(texture.getName() || 'texture').replace(/[^a-z0-9]+/gi, '_')}.${ext}`;
  writeFileSync(out, texture.getImage());
  console.log(out, texture.getSize());
});
