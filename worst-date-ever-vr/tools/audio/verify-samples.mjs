#!/usr/bin/env node
/**
 * Verifies the recorded sample library against its catalogue and credits.
 *
 *   node tools/audio/verify-samples.mjs [--measure]
 *
 * Checks (always):
 * - every samples.files entry exists, is a non-empty .ogg, has author/license/url;
 * - every bank references only known files and loop banks have a crossfade;
 * - every file path appears in public/assets/audio/ATTRIBUTION.md;
 * - the public catalogue's `sample` fields point at real banks;
 * - the expected material/intensity/mechanism/ambience/horror classes exist.
 *
 * `--measure` additionally runs ffprobe once per file (duration + size) and
 * reports the total. Loudness/seam statistics are in tools/audio/sample-report.json.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const catalog = JSON.parse(readFileSync(path.join(root, 'content/shared/audio-design.json'), 'utf8'));
const samples = catalog.samples;
const attribution = readFileSync(path.join(root, 'public/assets/audio/ATTRIBUTION.md'), 'utf8');
const measure = process.argv.includes('--measure');
const problems = [];
const stats = { files: 0, banks: 0, bytes: 0, loops: 0, measured: 0 };

if (!samples?.files || !samples?.banks) problems.push('catalogue has no samples section');

for (const [file, meta] of Object.entries(samples?.files ?? {})) {
  stats.files++;
  const disk = path.join(root, 'public/assets/audio/sfx', file);
  if (!existsSync(disk)) { problems.push(`missing file: ${file}`); continue; }
  const size = statSync(disk).size;
  stats.bytes += size;
  if (size < 1024) problems.push(`suspiciously small file: ${file} (${size} B)`);
  for (const key of ['source', 'author', 'license', 'url'])
    if (!meta[key]) problems.push(`${file}: missing ${key}`);
  if (!/CC0|Creative Commons 0|Public Domain|CC BY/i.test(meta.license ?? ''))
    problems.push(`${file}: license is not CC0/public domain/CC BY: ${meta.license}`);
  if (!attribution.includes(`sfx/${file}`)) problems.push(`${file}: missing from ATTRIBUTION.md`);
  if (meta.loop) stats.loops++;
  if (measure) {
    try {
      const duration = Number(execFileSync('ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=nk=1:nw=1', disk
      ], { encoding: 'utf8' }).trim());
      if (!(duration > 0)) problems.push(`${file}: ffprobe duration is 0`);
      else stats.measured++;
    } catch (error) {
      problems.push(`${file}: ffprobe failed: ${error.message}`);
    }
  }
}

const bankHas = bank => Array.isArray(samples?.banks?.[bank]?.files) && samples.banks[bank].files.length > 0;
for (const [bank, entry] of Object.entries(samples?.banks ?? {})) {
  stats.banks++;
  if (!entry.files?.length) problems.push(`empty bank: ${bank}`);
  for (const file of entry.files ?? [])
    if (!samples.files?.[file]) problems.push(`${bank}: unknown file ${file}`);
  if (entry.loop && !(Number(entry.crossfadeSeconds) > 0))
    problems.push(`${bank}: loop has no crossfadeSeconds`);
}

const required = [
  ...['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile']
    .flatMap(material => ['soft', 'medium', 'hard'].map(layer => `impact.${material}.${layer}`)),
  'break.ceramic', 'break.glass', 'break.plastic', 'break.electronics',
  'continuous.scrape.wood', 'continuous.scrape.ceramic', 'continuous.scrape.metal',
  'continuous.scrape.plastic', 'continuous.scrape.cloth', 'continuous.scrape.paper',
  'continuous.rolling.wood', 'continuous.rolling.metal', 'continuous.rolling.plastic',
  'continuous.hinge', 'continuous.wardrobe', 'continuous.slider', 'continuous.knob',
  'continuous.lid', 'continuous.cloth', 'continuous.liquid.slosh',
  'continuous.liquid.pour', 'continuous.liquid.drink',
  'mechanism.drawer-open', 'mechanism.drawer-close', 'mechanism.door-creak',
  'mechanism.door-latch', 'mechanism.door-knob', 'mechanism.wardrobe-hinge',
  'mechanism.laptop-lid-open', 'mechanism.laptop-lid-close', 'mechanism.key',
  'liquid.slosh', 'liquid.pour', 'liquid.sip', 'liquid.swallow',
  'ambience.bedroom', 'ambience.night', 'ambience.street', 'ambience.wind',
  'horror.stinger', 'horror.jumpscare', 'horror.drone', 'horror.whisper',
  'horror.knock', 'horror.creak', 'horror.step', 'horror.tell', 'ui.click'
];
for (const bank of required) if (!bankHas(bank)) problems.push(`missing required bank: ${bank}`);

// Every cue that declares a sample must point at an existing bank.
const walk = value => {
  if (!value || typeof value !== 'object') return;
  if (typeof value.sample === 'string' && !bankHas(value.sample))
    problems.push(`cue references missing bank: ${value.sample}`);
  for (const child of Object.values(value)) walk(child);
};
walk(catalog.events);
walk(catalog.ambience);

if (problems.length) {
  console.error(`FAILED (${problems.length})`);
  for (const problem of problems) console.error(' -', problem);
  process.exitCode = 1;
} else {
  console.log(`OK  ${stats.files} files, ${stats.banks} banks, ${(stats.bytes / 1e6).toFixed(2)} MB, ${stats.loops} loop files`);
  if (measure) console.log(`    ffprobe checked ${stats.measured}/${stats.files} files`);
}
