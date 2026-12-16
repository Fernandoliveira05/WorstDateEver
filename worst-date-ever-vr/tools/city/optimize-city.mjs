// Shrink the Blender exports of the city for the web/Quest:
//   node tools/city/optimize-city.mjs            (city.glb + city-vehicles.glb)
//
// Untextured materials (paint, glow) drop their UVs, every primitive drops the
// unused second UV set, vertices are welded, attributes quantized (colours to
// normalized bytes) and the result meshopt-compressed. Textures are resized to
// 512 px and re-encoded as WebP. The loader (src/city/city.js) registers the
// MeshoptDecoder the game already ships.
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, quantize, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = new URL('../..', import.meta.url).pathname;
const files = process.argv.slice(2).length ? process.argv.slice(2)
  : ['public/assets/city/city.glb', 'public/assets/city/city-vehicles.glb', 'public/assets/city/city-instances.glb'];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder
});

function bytesToColor(doc) {
  // Colours as normalized unsigned bytes (quantize leaves COLOR_0 alone).
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const color = prim.getAttribute('COLOR_0');
    if (!color || color.getComponentType() === 5121) continue;
    const src = color.getArray(), n = color.getCount(), size = color.getElementSize();
    const max = color.getComponentType() === 5123 ? 65535 : 1;
    const out = new Uint8Array(n * size);
    for (let i = 0; i < n * size; i++) out[i] = Math.round(Math.min(1, Math.max(0, src[i] / max)) * 255);
    color.setArray(out).setNormalized(true);
  }
}

for (const file of files) {
  const path = ROOT + file;
  const before = statSync(path).size;
  const rawInstanced = file.includes('vehicles') || file.includes('instances');
  const doc = await io.read(path);
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    prim.setAttribute('TEXCOORD_1', null);
    if (!prim.getMaterial()?.getBaseColorTexture()) prim.setAttribute('TEXCOORD_0', null);
  }
  bytesToColor(doc);
  await doc.transform(
    dedup(),
    prune(),
    weld(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }),
    // Vehicle and instanced-asset prototype meshes are instanced by geometry
    // alone, so they stay unquantized (quantization, also done by meshopt(),
    // moves a scale/offset into the node).
    ...(rawInstanced ? [] : [
      quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }),
      meshopt({ encoder: MeshoptEncoder, level: 'high' })
    ])
  );
  await io.write(path, doc);
  const after = statSync(path).size;
  let triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives())
    triangles += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
  console.log(`${file}: ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB, ` +
    `${doc.getRoot().listMeshes().length} meshes, ${triangles} triangles`);
}
