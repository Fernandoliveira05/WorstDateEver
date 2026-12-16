// Decompress a meshopt-compressed .glb into a plain glTF 2.0 binary that
// Blender's importer can read (some Blender packages ship without the meshopt
// bridge). Used by tools/city/build-city.py for the sourced CC0 models.
//   node tools/city/unpack-glb.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: node tools/city/unpack-glb.mjs <in.glb> <out.glb>');
  process.exit(1);
}
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder
});
const doc = await io.read(input);
for (const extension of [...doc.getRoot().listExtensionsUsed()]) extension.dispose();
await io.write(output, doc);
