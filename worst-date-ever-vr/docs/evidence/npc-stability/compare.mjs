// Builds comparison.json and the tables in README.md from two runs of
// tools/game-qa/npc-stability.mjs:
//   node docs/evidence/npc-stability/compare.mjs before.json after.json
import { readFileSync, writeFileSync } from 'node:fs';
const [beforeFile, afterFile] = process.argv.slice(2);
const before = JSON.parse(readFileSync(beforeFile)), after = JSON.parse(readFileSync(afterFile));
const metrics = ['hipVerticalSteps1cm', 'rootJerkSnaps1cm', 'headJerkSnaps1cm', 'maxRootStepCm',
  'hipVelocitySignFlipsPerSec', 'yawRateSignFlipsPerSec', 'hipHighPassMm', 'headHighPassMm',
  'maxFootJointBelowFloorCm', 'rigCreates', 'navSnaps'];
const out = { generatedFrom: { before: beforeFile, after: afterFile }, dt: after.dt, venues: {} };
const rows = [];
for (const venue of Object.keys(after.venues)) {
  out.venues[venue] = {};
  for (const [scenario, data] of Object.entries(after.venues[venue].scenarios)) {
    const old = before.venues[venue]?.scenarios[scenario];
    const entry = out.venues[venue][scenario] = {
      context: { before: old?._ ?? null, after: data._ }, npcs: {} };
    for (const [npc, m] of Object.entries(data)) {
      if (npc === '_') continue;
      const o = old?.[npc];
      entry.npcs[npc] = Object.fromEntries(metrics.map(k => [k, { before: o?.[k] ?? null, after: m[k] }]));
      entry.npcs[npc].rigStates = { before: o?.rigStates ?? null, after: m.rigStates };
      if ('returnedToAnimation' in m) entry.npcs[npc].returnedToAnimation = { before: o?.returnedToAnimation ?? null, after: m.returnedToAnimation };
      const moved = metrics.some(k => (o?.[k] ?? 0) !== 0 || m[k] !== 0);
      if (moved) rows.push({ venue, scenario, npc, o, m });
    }
  }
}
writeFileSync(new URL('./comparison.json', import.meta.url), JSON.stringify(out, null, 2));
const f = v => v == null ? '–' : String(v);
const pair = (o, m, k) => `${f(o?.[k])} → ${f(m[k])}`;
const lines = ['| venue | scenario | npc | hip y-steps ≥1 cm | root jerks ≥1 cm | head jerks ≥1 cm | max root step cm | hip vel flips/s | hip HP mm | head HP mm | foot below floor cm | rig creates |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const { venue, scenario, npc, o, m } of rows)
  lines.push(`| ${venue} | ${scenario} | ${npc} | ${['hipVerticalSteps1cm', 'rootJerkSnaps1cm', 'headJerkSnaps1cm', 'maxRootStepCm',
    'hipVelocitySignFlipsPerSec', 'hipHighPassMm', 'headHighPassMm', 'maxFootJointBelowFloorCm', 'rigCreates'].map(k => pair(o, m, k)).join(' | ')} |`);
const context = ['| venue | scenario | contact events before → after | date phase at end before → after |', '|---|---|---|---|'];
for (const venue of Object.keys(out.venues)) for (const [scenario, e] of Object.entries(out.venues[venue]))
  context.push(`| ${venue} | ${scenario} | ${f(e.context.before?.impacts)} ${JSON.stringify(e.context.before?.impactKinds ?? {})} → ${e.context.after.impacts} ${JSON.stringify(e.context.after.impactKinds)} | ${f(e.context.before?.endPhase)} → ${e.context.after.endPhase} |`);
writeFileSync(new URL('./tables.md', import.meta.url), context.join('\n') + '\n\n' + lines.join('\n') + '\n');
console.log(context.join('\n')); console.log(); console.log(lines.join('\n'));
