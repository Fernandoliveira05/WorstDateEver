#!/usr/bin/env node
// Strip EXT_meshopt_compression from a shipped GLB so Blender's importer can
// read it (lossless container decode: geometry and animation bytes unchanged).
//   node tools/blender/roxo-qa/decode-glb.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const [input, output] = process.argv.slice(2);
const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io()
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(input);
for (const ext of doc.getRoot().listExtensionsUsed())
  if (ext.extensionName === 'EXT_meshopt_compression') ext.dispose();
// Other extensions (e.g. KHR_mesh_quantization) stay: Blender reads them.
await io().write(output, doc);
console.log('decoded', input, '->', output);
