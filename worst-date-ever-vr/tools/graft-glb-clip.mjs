#!/usr/bin/env node
// Copy one animation clip from a donor GLB into a shipped GLB, matching target
// nodes by name. Geometry, skin and the other clips of the base stay byte-for-
// byte as shipped; run `node scripts/optimize-assets.mjs ensure <out>` after.
//
//   node tools/graft-glb-clip.mjs <base.glb> <donor.glb> <Clip> <out.glb>
//
// Used for the park dalmatian's Squat: rebuilding the whole dog from the
// current cachorro-parque-npc.blend yields 75k triangles (the shipped dog is
// 21k), so only the new clip authored by tools/build-park-dog.py is grafted.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [base, donor, clip, out] = process.argv.slice(2);
if (!out) throw new Error('usage: graft-glb-clip.mjs <base.glb> <donor.glb> <Clip> <out.glb>');
const dst = await io.read(base);
const src = await io.read(donor);
const anim = src.getRoot().listAnimations().find(a => a.getName() === clip);
if (!anim) throw new Error(`${donor} has no clip ${clip}`);
dst.getRoot().listAnimations().filter(a => a.getName() === clip).forEach(a => a.dispose());
const nodes = new Map(dst.getRoot().listNodes().map(n => [n.getName(), n]));
const buffer = dst.getRoot().listBuffers()[0];
const copy = a => dst.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buffer);
const grafted = dst.createAnimation(clip);
let channels = 0;
for (const channel of anim.listChannels()) {
  const node = nodes.get(channel.getTargetNode().getName());
  if (!node) throw new Error(`base has no node ${channel.getTargetNode().getName()}`);
  const s = channel.getSampler();
  const sampler = dst.createAnimationSampler().setInterpolation(s.getInterpolation())
    .setInput(copy(s.getInput())).setOutput(copy(s.getOutput()));
  grafted.addSampler(sampler).addChannel(dst.createAnimationChannel()
    .setTargetNode(node).setTargetPath(channel.getTargetPath()).setSampler(sampler));
  channels++;
}
await io.write(out, dst);
console.log(`grafted ${clip} (${channels} channels) -> ${out}`);
