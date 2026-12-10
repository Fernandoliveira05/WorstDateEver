#!/usr/bin/env node
// tools/blender/bird/build/bird.raw.glb -> public/assets/bird/bird.glb
// Lossless keyframe resampling, prune/dedup, meshopt compression (the game's
// GLTFLoader already registers MeshoptDecoder). Clip names are untouched.
//   node tools/blender/bird/optimize_bird.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const root = new URL('../../../', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
const doc = await io.read(root + 'tools/blender/bird/build/bird.raw.glb');
// Static scale channels (every key = 1) are pure weight; drop them.
for (const anim of doc.getRoot().listAnimations()) {
  for (const channel of anim.listChannels()) {
    if (channel.getTargetPath() !== 'scale') continue;
    const out = channel.getSampler().getOutput().getArray();
    if (!out.every(v => Math.abs(v - 1) < 1e-4)) continue;
    const sampler = channel.getSampler();
    channel.dispose();
    sampler.dispose();
  }
}
await doc.transform(resample({ tolerance: 1e-4 }), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(root + 'public/assets/bird/bird.glb', doc);
const anims = doc.getRoot().listAnimations().map(a => a.getName());
console.log('wrote public/assets/bird/bird.glb', anims.join(', '));
