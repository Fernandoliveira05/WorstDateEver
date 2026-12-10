#!/usr/bin/env node
// Lists bedroom prop pairs that rest on each other after the scene settles.
import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

await runScenario('probe-stacks', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const q = window.__qa;
    q.tick(144);
    const byBody = new Map([...q.physics.props].map(([id, prop]) => [prop.body, id]));
    const pairs = new Map();
    for (const c of q.physics.world.contacts) {
      const a = byBody.get(c.bi), b = byBody.get(c.bj);
      if (!a || !b) continue;
      if (Math.abs(c.ni.y) < .7) continue;
      const lower = c.bi.position.y < c.bj.position.y ? a : b, upper = lower === a ? b : a;
      pairs.set(lower + '<' + upper, { lower, upper,
        lowerMass: +q.prop(lower).body.mass.toFixed(3), upperMass: +q.prop(upper).body.mass.toFixed(3),
        lowerSleep: q.prop(lower).body.sleepState, upperSleep: q.prop(upper).body.sleepState });
    }
    const list = [...q.physics.props].filter(([, p]) => p.active && p.body.mass > 0);
    for (const [, p] of list) { p.body.aabbNeedsUpdate = true; p.body.updateAABB(); }
    const geometric = [];
    for (const [a, pa] of list) for (const [b, pb] of list) {
      if (a === b) continue;
      const A = pa.body.aabb, B = pb.body.aabb;
      const overlapX = Math.min(A.upperBound.x, B.upperBound.x) - Math.max(A.lowerBound.x, B.lowerBound.x);
      const overlapZ = Math.min(A.upperBound.z, B.upperBound.z) - Math.max(A.lowerBound.z, B.lowerBound.z);
      const gap = B.lowerBound.y - A.upperBound.y;
      if (overlapX > .01 && overlapZ > .01 && gap > -.03 && gap < .01 && pb.body.position.y > pa.body.position.y)
        geometric.push({ lower: a, upper: b, gap: +gap.toFixed(3), lowerMass: +pa.body.mass.toFixed(3), upperMass: +pb.body.mass.toFixed(3) });
    }
    const masses = [...q.physics.props].filter(([, p]) => p.body.mass > 0).map(([id, p]) => [id, +p.body.mass.toFixed(3), p.profile?.modules.GrabProfile?.heavy ?? null]);
    return { pass: true, pairs: [...pairs.values()], geometric, masses };
  })()`);
});
