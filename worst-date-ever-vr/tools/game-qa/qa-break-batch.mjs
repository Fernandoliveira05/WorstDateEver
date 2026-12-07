#!/usr/bin/env node
// Regression: breaking a batched prop must hide its batched (merged) copy.
//
// The bedroom draws resting props through BatchedMesh copies. When a prop
// breaks, the physics hides the source object and spawns fragments; the batch
// must re-sync visibility, otherwise the intact object stays drawn, frozen in
// the air, next to its own fragments. Runs the real bedroom tick (not only the
// physics) so the main-loop wiring is covered.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('break-batch', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const bedroom = document.querySelector('a-scene').components['wde-bedroom'].bedroom;
    const batches = bedroom.propBatches;
    const result = { checks: {}, detail: {} };
    if (!batches) { result.pass = false; result.failedChecks = ['noPropBatches']; return result; }
    const mug = q.prop('wde_78');
    const meshes = [];
    mug.object.traverse(o => { if (o.isMesh) meshes.push(o); });
    const batched = meshes.filter(m => batches.isBatched(m));
    result.detail.batchedMeshes = batched.length;
    // Fracture pieces live under the prop until it breaks, then leave it and
    // become fragments. Only the meshes that stay under the prop (the intact
    // object) must disappear from the batch.
    const fragmentMeshes = () => new Set(q.physics.fragments.flatMap(part => {
      const list = []; part.object.traverse(o => { if (o.isMesh) list.push(o); }); return list;
    }));
    const instanceVisible = () => {
      const pieces = fragmentMeshes();
      return batched.filter(m => !pieces.has(m)).map(m => ({ name: m.name, drawn: batches.isDrawn(m) }));
    };
    // Let the real loop settle the mug at rest first (it is drawn by the batch).
    for (let i = 0; i < 10; i++) bedroom.tick(1 / 72);
    result.detail.beforeVisible = instanceVisible();
    q.place(mug, new THREE.Vector3(0, 1.55, 0));
    mug.body.velocity.setZero();
    mug.body.angularVelocity.setZero();
    mug.body.wakeUp();
    q.clearLog();
    let broke = false;
    for (let i = 0; i < 200 && !broke; i++) {
      bedroom.tick(1 / 72);
      broke = q.events('break').some(e => e.objectId === 'wde_78') || mug.active === false;
    }
    for (let i = 0; i < 5; i++) bedroom.tick(1 / 72);
    result.detail.fragmentsDrawnByPropBatch = [...fragmentMeshes()].filter(m => batches.isDrawn(m)).length;
    const after = instanceVisible();
    result.detail.afterVisible = after;
    result.detail.fragments = q.fragmentCount();
    result.checks.mugBroke = broke && mug.active === false;
    result.checks.fragmentsSpawned = q.fragmentCount() >= 3;
    result.checks.fragmentsNotDrawnTwice = result.detail.fragmentsDrawnByPropBatch === 0;
    result.checks.intactCopyHidden = Array.isArray(after) && after.length > 0 && after.every(v => v.drawn === false);
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    result.pass = failed.length === 0;
    result.failedChecks = failed;
    return result;
  })()`);
});
