#!/usr/bin/env node
// Extract the previous bedroom's hollow ceramic mug (intact body "Cerâmica
// inteira" + handle "Alça curva", local to wde_78) from the legacy export.
// Its 27 fracture pieces (wde_79..wde_105) were cut from exactly this mesh, so
// the rebuilt bedroom uses it as the mug's visual to keep the break and the
// open cup (liquid, drinking) consistent with the previous version.
//   git show <legacy-commit>:worst-date-ever-vr/public/assets/bedroom/scene.glb.gz > /tmp/legacy.glb.gz
//   node tools/bedroom-build/extract-legacy-mug.mjs /tmp/legacy.glb.gz
import { readFileSync, writeFileSync } from 'node:fs';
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
const out = fileURLToPath(new URL('./legacy-mug.glb.gz', import.meta.url));
let bytes = readFileSync(process.argv[2]);
if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
const doc = await io.readBinary(new Uint8Array(bytes));
const root = doc.getRoot();
const scene = root.listScenes()[0];
const exportRoot = scene.listChildren().find(node => node.getName() === 'Worst Date Ever Web Export') ?? scene.listChildren()[0];
const mug = exportRoot.listChildren().find(node => node.getName() === 'wde_78');
if (!mug) throw new Error('legacy wde_78 not found');
const keep = new Set(['Cerâmica inteira', 'Alça curva']);
for (const child of [...mug.listChildren()]) if (!keep.has(child.getName())) child.dispose();
for (const child of [...exportRoot.listChildren()]) if (child !== mug) child.dispose();
mug.setName('legacy-mug');
mug.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
for (const extra of root.listScenes()) if (extra !== scene) extra.dispose();
await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }));
writeFileSync(out, gzipSync(Buffer.from(await io.writeBinary(doc)), { level: 9 }));
console.log('wrote', out, mug.listChildren().map(n => n.getName()));
