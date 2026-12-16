#!/usr/bin/env node
// Lossless asset optimisation for the WebXR build (glTF Transform).
//
// Policy (docs/perf-lossless-2026-12-07.md): the shipped GLBs must render
// exactly like the authored files. Only transforms that keep every vertex,
// texel, material, animation and UV bit-for-bit (or reorder them without
// changing what is drawn) are allowed:
//
//   dedup      merge byte-identical accessors, meshes, materials, textures
//   prune      drop resources nothing references (leaf bones are kept: the
//              grip poses address *_end nodes by path)
//   weld       merge byte-identical vertices into an index buffer
//   reorder    vertex-cache / vertex-fetch locality (meshoptimizer); only the
//              order of vertices and triangles changes
//   meshopt    EXT_meshopt_compression with filter NONE: a lossless byte codec.
//              quantize() is never called, so no KHR_mesh_quantization and no
//              octahedral/exponential filters.
//   tessellate shape-preserving midpoint splits of the few long edges inside
//              a per-vertex lamp's range (scripts/light-tessellation.mjs), so
//              vertex lighting keeps the lamp pools; rooms with lamps only
//   chunks     big venue-room primitives split into spatial clusters (same
//              triangles, same material) so frustum culling can skip the part
//              of the room behind the player (scripts/spatial-chunks.mjs)
//   textures   original bytes are kept. A PNG is re-deflated only when the
//              re-encoded file decodes to exactly the same RGBA pixels.
//
// Not allowed here: simplify/decimate, quantize, textureCompress with resize
// or lossy formats, KTX2/UASTC/ETC1S, Draco (quantises).
//
// Every step is idempotent, so assets are optimised in place and the script
// can be re-run at any time without compounding loss.
//
// Usage:
//   node scripts/optimize-assets.mjs all          # every GLB under public/assets
//   node scripts/optimize-assets.mjs scene        # bedroom scene.glb.gz
//   node scripts/optimize-assets.mjs characters   # public/assets/bedroom/Characters
//   node scripts/optimize-assets.mjs venues       # sushi, boteco, cantina, park
//   node scripts/optimize-assets.mjs sourced      # public/assets/sourced props
//   node scripts/optimize-assets.mjs file <in.glb> [out.glb]
//   node scripts/optimize-assets.mjs audit        # report lossy leftovers only
//   node scripts/optimize-assets.mjs ensure [files...]
//                                                 # optimize only GLBs that are new or
//                                                 # changed since their last run (the
//                                                 # pre-commit hook and assets:ensure)
//
// Every write records the output's sha256 in content/shared/lossless-assets.json
// (scripts/lossless-manifest.mjs); tests and CI fail on any GLB not in it.
//
// Flags:
//   --dry-run     report sizes, write nothing

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { lightTessellation } from './light-tessellation.mjs';
import { spatialChunks } from './spatial-chunks.mjs';
import { PINNED, PUBLIC, ROOT, isBuildInput, listGlbs, loadManifest, record, saveManifest, stale } from './lossless-manifest.mjs';

const args = process.argv.slice(2);
const positional = args.filter(arg => !arg.startsWith('--'));
const command = positional[0] ?? 'all';
const dryRun = args.includes('--dry-run');

const GROUPS = {
  scene: ['bedroom/scene.glb.gz'],
  characters: ['bedroom/Characters'],
  venues: ['sushi', 'boteco', 'cantina', 'park'],
  sourced: ['sourced', 'hand']
};

/**
 * Per-vertex (demoted) lamps per room, in the GLB's own space. The bedroom's
 * shadowed window sun stays per fragment and the directional fills need no
 * tessellation; of the points only the three nearest the room within 8 m are
 * ever lit (bedroom-scenery.js), the street spots light the road at night.
 */
function roomLights(file) {
  const rel = relative(PUBLIC, file);
  const json = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  if (rel === 'bedroom/scene.glb.gz') {
    const lights = json('public/assets/bedroom/scene.json').lights;
    const anchor = [0, 1.4, 0];
    const distance = def => Math.hypot(...def.position.map((v, i) => v - anchor[i]));
    const points = lights.filter(def => def.type === 'Point' && distance(def) < 8)
      .sort((a, b) => distance(a) - distance(b)).slice(0, 3);
    const spots = lights.filter(def => def.type === 'Spot' && !(def.shadow && !def.night));
    return [...points, ...spots].map(def => ({ position: def.position, range: def.range }));
  }
  // The sushi and boteco rooms render unlit with their baked lightmap
  // (authored-venue.js); only their props are lit.
  if (/^(sushi|boteco)\/room\.glb$/.test(rel)) return [];
  const layout = { sushi: 'sushi-layout', boteco: 'boteco-layout', cantina: 'cantina-layout' }[rel.split('/')[0]];
  if (!layout || !existsSync(join(ROOT, 'content/shared', layout + '.json'))) return [];
  return (json(`content/shared/${layout}.json`).lights ?? [])
    .map(light => ({ position: light.position, range: light.distance }));
}

/**
 * Nodes whose meshes may be split into spatial chunks. Only rooms, and never a
 * node the runtime finds by name and expects to be a single mesh (cloth sway,
 * fans, park wind).
 */
function chunkRule(file) {
  const rel = relative(PUBLIC, file);
  if (rel === 'sushi/room.glb' || rel === 'boteco/room.glb') return () => true;
  if (rel === 'cantina/cantina-room.glb') return name => !/^(CantinaTablecloths|CantinaCurtains|CantinaFan_)/.test(name);
  if (rel === 'park/park-scenery.glb') return name => name === 'ParkStatic';
  return null;
}

/** Extensions whose presence means geometry or texels were stored lossily. */
const LOSSY_EXTENSIONS = ['KHR_mesh_quantization', 'KHR_draco_mesh_compression', 'KHR_texture_basisu',
  'EXT_texture_webp', 'EXT_texture_avif'];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

export function geometryStats(document) {
  const root = document.getRoot();
  let triangles = 0, vertices = 0, primitives = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      primitives++;
      const position = prim.getAttribute('POSITION');
      const indices = prim.getIndices();
      vertices += position ? position.getCount() : 0;
      triangles += Math.floor((indices ? indices.getCount() : position?.getCount() ?? 0) / 3);
    }
  }
  // Triangles as drawn: dedup shares identical meshes between nodes, so the
  // per-unique-mesh count drops while the rendered scene is unchanged.
  let drawnTriangles = 0;
  for (const node of root.listNodes()) {
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const position = prim.getAttribute('POSITION');
      const indices = prim.getIndices();
      drawnTriangles += Math.floor((indices ? indices.getCount() : position?.getCount() ?? 0) / 3);
    }
  }
  return {
    triangles, drawnTriangles, vertices, primitives,
    nodes: root.listNodes().length,
    namedNodes: root.listNodes().filter(node => node.getName()).length,
    meshes: root.listMeshes().length,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    animations: root.listAnimations().length,
    skins: root.listSkins().length,
    // Identical skins are shared by dedup; what must survive is every skinned node.
    skinnedNodes: root.listNodes().filter(node => node.getSkin() && node.getMesh()).length,
    morphTargets: root.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives()
      .reduce((n, prim) => n + prim.listTargets().length, 0), 0),
    animationChannels: root.listAnimations().reduce((sum, animation) => sum + animation.listChannels().length, 0),
    // Per node: tessellation only adds triangles and chunking keeps them, so
    // every meshed node must keep at least its triangles (catches a dropped
    // mesh that the scene total, raised by tessellation, would hide).
    nodeTriangles: new Map(root.listNodes().filter(node => node.getMesh()).map((node, index) => [
      (node.getName() || '#') + ':' + index,
      node.getMesh().listPrimitives().reduce((n, prim) => n + Math.floor((prim.getIndices()?.getCount()
        ?? prim.getAttribute('POSITION')?.getCount() ?? 0) / 3), 0)])),
    materialNames: new Set(root.listMaterials().map(material => material.getName()).filter(Boolean)),
    meshNames: new Set(root.listMeshes().map(mesh => mesh.getName()).filter(Boolean)),
    texels: root.listTextures().reduce((sum, texture) => {
      const size = texture.getSize();
      return sum + (size ? size[0] * size[1] : 0);
    }, 0)
  };
}

/** Re-deflate PNGs only when the decoded pixels are bit-identical. */
async function losslessPng(document) {
  let saved = 0;
  for (const texture of document.getRoot().listTextures()) {
    if (texture.getMimeType() !== 'image/png') continue;
    const image = texture.getImage();
    if (!image) continue;
    const input = Buffer.from(image);
    // 16-bit PNGs would be re-encoded to 8 bits while the raw comparison
    // below (8-bit decode) still matched: never touch them.
    if ((await sharp(input).metadata()).depth !== 'uchar') continue;
    const output = await sharp(input).png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }).toBuffer();
    if (output.byteLength >= input.byteLength) continue;
    const [a, b] = await Promise.all([input, output].map(buffer =>
      sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
    if (a.info.width !== b.info.width || a.info.height !== b.info.height || a.info.channels !== b.info.channels
      || !a.data.equals(b.data)) continue;
    saved += input.byteLength - output.byteLength;
    texture.setImage(new Uint8Array(output));
  }
  return saved;
}

export async function optimizeDocument(document, { lights = [], chunk = null } = {}) {
  let tessellation = null, chunks = null;
  if (lights.length) await document.transform(lightTessellation(lights, { report: stats => { tessellation = stats; } }));
  if (chunk) await document.transform(spatialChunks({ allow: chunk, report: stats => { chunks = stats; } }));
  await document.transform(
    // keepUniqueNames: the runtime keys behaviour on material/mesh names
    // (bedroom mirror, horizon haze tints parsed from the name, shop glass,
    // back-face manifest), so two identical materials with different names
    // must stay two materials.
    dedup({ keepUniqueNames: true }),
    // keepLeaves: grip poses and the hand rig address *_end bones by path.
    // keepAttributes: runtime code assigns textures/vertex colours to GLB
    // materials, so "unused" UV/colour sets are not provably unused.
    // keepSolidTextures: keep texture slots the runtime may read or swap.
    prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
    weld(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true })
  );
  const pngSaved = await losslessPng(document);
  // Lossless meshopt: the QUANTIZE method encodes with filter NONE; since
  // quantize() is not applied the attributes stay float32 bit-for-bit.
  document.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { pngSaved, tessellation, chunks };
}

function lossyExtensions(document) {
  return document.getRoot().listExtensionsUsed().map(ext => ext.extensionName)
    .filter(name => LOSSY_EXTENSIONS.includes(name));
}

async function readAsset(path) {
  const raw = readFileSync(path);
  const glb = path.endsWith('.gz') ? gunzipSync(raw) : raw;
  return { raw, glb, document: await io.readBinary(new Uint8Array(glb)) };
}

async function optimizeFile(input, output = input) {
  if (isBuildInput(output)) throw new Error(`${relative(ROOT, output)} is a canonical uncompressed build input; merge it into scene.glb.gz instead of re-encoding it`);
  const { raw, glb, document } = await readAsset(input);
  const before = geometryStats(document);
  const lossy = lossyExtensions(document);
  const { pngSaved, tessellation, chunks } = await optimizeDocument(document, { lights: roomLights(input), chunk: chunkRule(input) });
  const after = geometryStats(document);
  // Guard the policy: nothing visible may disappear.
  for (const key of ['drawnTriangles', 'namedNodes', 'animations', 'skinnedNodes', 'morphTargets', 'animationChannels']) {
    if (after[key] < before[key]) throw new Error(`${input}: ${key} dropped ${before[key]} -> ${after[key]}`);
  }
  for (const [node, triangles] of before.nodeTriangles) {
    const now = after.nodeTriangles.get(node);
    if (!(now >= triangles)) throw new Error(`${input}: node ${node} lost triangles ${triangles} -> ${now}`);
  }
  for (const key of ['materialNames', 'meshNames']) {
    const lost = [...before[key]].filter(name => !after[key].has(name));
    if (lost.length) throw new Error(`${input}: ${key} lost ${lost.slice(0, 5).join(', ')}`);
  }
  let bytes = await io.writeBinary(document);
  if (output.endsWith('.gz')) bytes = gzipSync(bytes, { level: 9 });
  // When the content is unchanged (no tessellation), both are lossless
  // encodings of the same data: ship the smaller one.
  const sameContent = !tessellation?.primitives && !chunks?.primitives;
  if (input === output && sameContent && bytes.byteLength >= raw.byteLength) bytes = raw;
  const rel = relative(ROOT, output);
  if (!dryRun) {
    writeFileSync(output, bytes);
    record(manifest, output, bytes);
  }
  console.log(rel.padEnd(52), String(raw.byteLength).padStart(10), '->', String(bytes.byteLength).padStart(10),
    `tri ${after.drawnTriangles} (unique ${before.triangles}->${after.triangles}) vtx ${before.vertices}->${after.vertices} prim ${after.primitives}`
    + (pngSaved ? ` png -${pngSaved}` : '')
    + (chunks?.primitives ? ` chunks ${chunks.primitives} prims -> ${chunks.chunks}` : '')
    + (tessellation?.primitives ? ` lamp-tess ${tessellation.primitives} prims +${tessellation.trianglesAfter - tessellation.trianglesBefore} tri` : '') + (lossy.length ? `  (quantized upstream: ${lossy.join(',')})` : ''));
  return { input: rel, rawBytes: raw.byteLength, glbBytes: glb.byteLength, outBytes: bytes.byteLength, before, after, lossy };
}

async function audit(files) {
  let failed = 0;
  for (const file of files) {
    const { document } = await readAsset(file);
    const lossy = lossyExtensions(document);
    const jpeg = document.getRoot().listTextures().filter(texture => texture.getMimeType() === 'image/jpeg').length;
    if (lossy.length || jpeg) {
      console.log('lossy', relative(ROOT, file), [...lossy, jpeg ? `${jpeg} JPEG texture(s)` : ''].filter(Boolean).join(','));
      if (!PINNED.has(file)) failed++;
    }
  }
  // Most of these are lossy upstream (publisher-quantized props, textures
  // authored as JPEG); the pipeline never adds loss. `--strict` makes the
  // audit a CI gate once those sources are replaced.
  if (failed) {
    console.log(`${failed} unpinned file(s) store lossy data (upstream)`);
    if (args.includes('--strict')) process.exitCode = 1;
  }
}

const manifest = loadManifest();

async function main() {
  if (command === 'file') {
    const [, input, output] = positional;
    if (!input) throw new Error('usage: optimize-assets.mjs file <in.glb> [out.glb]');
    await optimizeFile(resolve(input), resolve(output ?? input));
    if (!dryRun) saveManifest(manifest);
    return;
  }
  if (command === 'ensure') {
    // New or changed GLBs only (all of public/assets when no files are named).
    const named = positional.slice(1).map(file => resolve(file));
    const todo = stale(named.length ? named : listGlbs(), manifest);
    for (const file of todo) await optimizeFile(file);
    if (!dryRun) saveManifest(manifest);
    console.log(todo.length ? `optimized ${todo.length} new/changed GLB(s)` : 'every GLB already optimized');
    return;
  }
  const groups = command === 'all' || command === 'audit' ? Object.keys(GROUPS) : [command];
  let files = [...new Set(groups.flatMap(group => {
    if (!GROUPS[group]) throw new Error(`unknown group ${group}`);
    return GROUPS[group].flatMap(listGlbs);
  }))];
  if (command === 'all' || command === 'audit') {
    // Catch any GLB that is not in a named group.
    for (const file of listGlbs('.')) if (!files.includes(file) && !isBuildInput(file)) files.push(file);
  }
  if (command === 'audit') return audit(files);
  const pinned = files.filter(file => PINNED.has(file));
  if (pinned.length) console.log(`skipping ${pinned.length} provenance-pinned CC0 files (publisher bytes)`);
  files = files.filter(file => !PINNED.has(file) && !isBuildInput(file));
  const results = [];
  for (const file of files) results.push(await optimizeFile(file));
  if (!dryRun) saveManifest(manifest);
  const total = results.reduce((sum, r) => ({ before: sum.before + r.rawBytes, after: sum.after + r.outBytes }), { before: 0, after: 0 });
  console.log(`\n${results.length} files: ${total.before} -> ${total.after} bytes` + (dryRun ? ' (dry run)' : ''));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
