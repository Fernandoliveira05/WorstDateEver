#!/usr/bin/env node
// Extract the reusable legacy bedroom source (exterior city/street/sky, the
// original phone, soft-goods rigs, drawer contents, fracture pieces and old
// unpaired props) from the Legacy Unity export. Run once before replacing
// public/assets/bedroom/scene.glb.gz:
//   node tools/bedroom-build/extract-legacy.mjs [legacy-scene.glb[.gz]]
// Writes tools/bedroom-build/legacy-exterior.glb.gz, which build-bedroom.mjs
// consumes as its set-in-stone exterior/content source.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('./legacy-exterior.glb.gz', import.meta.url));
const input = process.argv[2] ?? root + 'public/assets/bedroom/scene.glb.gz';
if (!existsSync(input)) throw new Error(`legacy export not found: ${input}`);
let bytes = readFileSync(input);
if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
const doc = await io.readBinary(new Uint8Array(bytes));
const gltfRoot = doc.getRoot();
const scene = gltfRoot.listScenes()[0];
const exportRoot = scene.listChildren().find(node => node.getName() === 'Worst Date Ever Web Export')
  ?? scene.listChildren()[0];
const byName = new Map();
for (const child of exportRoot.listChildren()) byName.set(child.getName(), child);

// Old drawers / wardrobe shells / door and replaced props are dropped. Their
// old batches (room_*) are interior too. Everything exterior and every old
// content/rig/unpaired prop subtree is preserved.
function keepName(name) {
  if (!name) return false;
  if (name.startsWith('street_') || name.startsWith('sky_')) return true;
  const match = /^wde_(\d+)$/.exec(name);
  if (!match) return false;
  const id = Number(match[1]);
  if (id <= 31 || id === 33) return true;             // sky/mountains/glass/lamps/beams
  if (id === 51) return true;                          // original bedroom phone
  if ((id >= 79 && id <= 105) || (id >= 107 && id <= 127)) return true; // ceramic fracture pieces
  if (id >= 37 && id <= 49) return id !== 46;         // soft bedding/sock rigs (46 is old pull)
  if (id === 53 || id === 55) return true;            // stamp, teeth
  if (id >= 57 && id <= 76) return true;              // 20 rubber balls
  if (id >= 128 && id <= 138) return id !== 131 && id !== 132; // caterpillar + keys/pencil + prep items (131/132 replaced by new model)
  if (id >= 140 && id <= 180) return id !== 149 && id !== 139; // outfits and bones
  if (id === 150) return true;                        // spring frog
  if (id >= 189 && id <= 267) return true;            // clouds/panes/fixtures/birds/cars/signals
  return false;
}

// The old ceramic fracture pieces live under wde_78 / wde_106. Move them to
// the export root before the replaced parent nodes are dropped.
for (const parentName of ['wde_78', 'wde_106']) {
  const parent = byName.get(parentName);
  if (!parent) continue;
  const range = parentName === 'wde_78' ? [79, 105] : [107, 127];
  for (const child of [...parent.listChildren()]) {
    const m = /^wde_(\d+)$/.exec(child.getName() ?? '');
    if (m && Number(m[1]) >= range[0] && Number(m[1]) <= range[1]) { parent.removeChild(child); exportRoot.addChild(child); }
    else if (child.getName() === 'Alça curva' && parentName === 'wde_78') {
      // kept as the handle-loop reference child of the new mug
      parent.removeChild(child); exportRoot.addChild(child);
    }
  }
}

for (const child of [...exportRoot.listChildren()]) {
  const name = child.getName();
  if (name === 'wde_78' || name === 'wde_106') { child.dispose(); continue; }
  if (keepName(name)) continue;
  if (/^wde_\d+$/.test(name)) { child.dispose(); continue; }
  if (name.startsWith('room_') || name.startsWith('street_') || name.startsWith('sky_')) {
    if (!keepName(name)) child.dispose();
    continue;
  }
  // loose fracture/handle nodes reparented above
  const m = /^wde_(\d+)$/.exec(name ?? '');
  if (m && ((+m[1] >= 79 && +m[1] <= 105) || (+m[1] >= 107 && +m[1] <= 127))) continue;
  if (name === 'Alça curva') continue;
  child.dispose();
}

// Drop other scenes, duplicate roots and unreferenced resources.
for (const extra of gltfRoot.listScenes()) if (extra !== scene) extra.dispose();
await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }));
const written = await io.writeBinary(doc);
writeFileSync(out, gzipSync(Buffer.from(written), { level: 9 }));
const kept = exportRoot.listChildren().map(n => n.getName()).filter(Boolean);
console.log(`Wrote ${out}: ${kept.length} top-level nodes, ${gltfRoot.listNodes().length} nodes, ` +
  `${gltfRoot.listMeshes().length} meshes, ${gltfRoot.listMaterials().length} materials`);
