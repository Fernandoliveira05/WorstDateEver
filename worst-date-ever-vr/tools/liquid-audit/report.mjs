/**
 * Worst penetration before → after, computed against the same measured wall.
 * `node tools/liquid-audit/report.mjs [old-profiles.json]`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { penetration, penetrationOld } from './audit.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const oldPath = process.argv[2] ?? '/tmp/opencode/interaction-profiles.before.json';
const old = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
const current = JSON.parse(fs.readFileSync(path.join(root, 'content/shared/interaction-profiles.json'), 'utf8'));
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/liquid-containers.json'), 'utf8'));

const rows = [];
for (const [id, measured] of Object.entries(fixture.vessels)) {
  const before = old.objects[id]?.liquid;
  const after = current.objects[id]?.liquid;
  if (!before || !after) continue;
  const oldCenter = before.center ?? [0, 0, 0];
  const oldQuaternion = before.rotation?.length === 4
    ? new THREE.Quaternion().fromArray(before.rotation) : new THREE.Quaternion();
  const newCenter = measured.center;
  const newQuaternion = measured.rotation?.length === 4
    ? new THREE.Quaternion().fromArray(measured.rotation) : new THREE.Quaternion();
  const beforeResult = penetrationOld(before.interior, oldCenter, oldQuaternion,
    newCenter, newQuaternion, measured.wall, measured.floor, measured.top);
  const afterResult = penetration(after.interior, measured.wall, measured.floor, measured.top);
  rows.push({ id, before: beforeResult.depth * 1000, after: afterResult.depth * 1000,
    fillBefore: before.fillL, fillAfter: after.fillL, tilt: measured.tiltDeg,
    capacity: after.capacityL, center: measured.center });
}
rows.sort((a, b) => b.before - a.before);
console.log('| Recipiente (`profile`) | Antes (mm) | Depois (mm) | Inclinação | fillL antes → depois |');
console.log('|---|---:|---:|---:|---|');
for (const row of rows) {
  console.log(`| ${row.id} | ${row.before.toFixed(2)} | ${row.after.toFixed(2)} | ` +
    `${row.tilt ? row.tilt.toFixed(1) + '°' : '—'} | ${row.fillBefore} → ${row.fillAfter} |`);
}
const reduced = rows.filter(row => row.fillAfter < row.fillBefore - 1e-9);
console.log('\nfillL reduzido:');
for (const row of reduced) console.log(`- ${row.id}: ${row.fillBefore} → ${row.fillAfter}`);
