#!/usr/bin/env node
/**
 * Deterministic attempts-vs-hits table for thrown park props (Node only).
 *
 *   node tools/hit-qa/throw-matrix.mjs [--out file.json] [--shard i/n] [--frames 72|jitter]
 *
 * An "attempt" is a throw the oracle (rig present, 1/1440 s steps) says
 * touches the date. A "hit" is exactly one ImpactEvent from the game path.
 */
import { writeFileSync } from 'node:fs';
import { restTargets, aimVelocity, oracleThrow, gameThrow, summarise } from './throw-sim.mjs';
import * as THREE from 'three';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const [shard, shards] = option('shard', '0/1').split('/').map(Number);
const out = option('out', null);
const frames = option('frames', '72') === 'jitter' ? [1 / 72, 1 / 72, 2 / 72, 1 / 90, 1 / 60] : [1 / 72];
const props = option('props', 'park-strawberry-00,park-orange,park-banana-0,park-napkins,park-book-poems,park-cup-0').split(',');
const targets = option('targets', 'head,chest,pelvis,upperArmL,upperArmR,lowerArmL,handR,thighL,shinR,footL').split(',');
const distances = option('distances', '.6,1.2,2').split(',').map(Number);
const speeds = option('speeds', '3,6').split(',').map(Number);
const offsets = option('offsets', '0,.7').split(',').map(Number);
const pose = option('pose', 'floor');

const rest = restTargets(pose);
const rows = [];
let seed = 0;
for (const prop of props) for (const target of targets) for (const distance of distances)
  for (const speed of speeds) for (const offset of offsets) {
    seed++;
    if (seed % shards !== shard) continue;
    const goal = rest[target].position.clone().add(new THREE.Vector3(offset * rest[target].radius * 2, 0, 0));
    const start = new THREE.Vector3(.18, pose === 'floor' ? .85 : 1.3, goal.z + distance);
    const velocity = aimVelocity(start, goal, speed);
    const spec = { prop, pose, start, velocity, seed, frames };
    const oracle = oracleThrow(spec);
    const game = gameThrow(spec);
    rows.push({ prop, target, distance, speed, offset, seed, oracle, game });
  }

if (out) writeFileSync(out, JSON.stringify(rows));
else console.log(JSON.stringify(summarise(rows), null, 1));

