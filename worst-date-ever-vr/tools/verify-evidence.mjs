#!/usr/bin/env node
/**
 * Evidence gate for animation / VFX work.
 *
 * An agent that says "I looked at the frames" is only trustworthy if the
 * frames exist, are not blank, and actually change from frame to frame. This
 * checks a directory of PNGs against an expected list of names, and for
 * contact sheets it checks that adjacent panels differ (a sheet of repeated
 * frames means the clip was not actually animated or the render was frozen).
 *
 * Usage:
 *   node tools/verify-evidence.mjs <dir> [--expect a,b,c] [--frames N]
 *
 * Exit code 1 if anything fails, so it can gate a merge or a CI step.
 */
import { readdir, stat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const dir = args.find(arg => !arg.startsWith('--'));
if (!dir) {
  console.error('usage: node tools/verify-evidence.mjs <dir> [--expect a,b,c] [--frames N]');
  process.exit(2);
}
const flag = name => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : undefined;
};
const expect = (flag('expect') ?? '').split(',').map(value => value.trim()).filter(Boolean);
const frames = Number(flag('frames') ?? 0);

const MIN_SIDE = 256;
const MIN_STDEV = 6;
const MIN_PANEL_STDEV = 3;
const MIN_PANEL_DIFF = 1.5;

function stdev(values) {
  let sum = 0;
  for (const value of values) sum += value;
  const mean = sum / values.length;
  let squares = 0;
  for (const value of values) squares += (value - mean) ** 2;
  return Math.sqrt(squares / values.length);
}

async function inspect(file) {
  const image = sharp(file);
  const meta = await image.metadata();
  const { data, info } = await image.clone().greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const report = { file: basename(file), width, height, problems: [] };
  if (width < MIN_SIDE || height < MIN_SIDE)
    report.problems.push(`too small (${width}x${height}, need >= ${MIN_SIDE})`);
  const overall = stdev(data);
  report.stdev = Number(overall.toFixed(1));
  if (overall < MIN_STDEV) report.problems.push(`looks blank or uniform (stdev ${report.stdev})`);
  if (frames > 1) {
    const panelWidth = Math.floor(width / frames);
    const panels = [];
    for (let index = 0; index < frames; index++) {
      const x0 = index * panelWidth;
      const values = [];
      for (let y = 0; y < height; y += 2) {
        const row = y * width;
        for (let x = x0; x < x0 + panelWidth; x += 2) values.push(data[row + x]);
      }
      panels.push(values);
    }
    report.panels = panels.map(values => Number(stdev(values).toFixed(1)));
    panels.forEach((values, index) => {
      if (stdev(values) < MIN_PANEL_STDEV) report.problems.push(`panel ${index + 1} is blank`);
    });
    report.diffs = [];
    for (let index = 1; index < panels.length; index++) {
      const a = panels[index - 1], b = panels[index];
      let total = 0;
      for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
      const diff = total / a.length;
      report.diffs.push(Number(diff.toFixed(2)));
      if (diff < MIN_PANEL_DIFF)
        report.problems.push(`panels ${index} and ${index + 1} are the same frame (diff ${diff.toFixed(2)})`);
    }
  }
  return report;
}

let files;
try {
  files = (await readdir(dir)).filter(name => name.toLowerCase().endsWith('.png')).sort();
} catch (error) {
  console.error(`cannot read ${dir}: ${error.message}`);
  process.exit(1);
}

let failed = 0;
const reports = [];
for (const name of files) {
  const file = join(dir, name);
  if (!(await stat(file)).size) { reports.push({ file: name, problems: ['empty file'] }); failed++; continue; }
  try {
    const report = await inspect(file);
    reports.push(report);
    if (report.problems.length) failed++;
  } catch (error) {
    reports.push({ file: name, problems: [error.message] });
    failed++;
  }
}

const seen = new Set(files.map(name => name.replace(/\.png$/i, '')));
const missing = expect.filter(name => !seen.has(name));
for (const name of missing) {
  reports.push({ file: name + '.png', problems: ['missing'] });
  failed++;
}

for (const report of reports) {
  const shape = report.width ? `${report.width}x${report.height}` : '';
  const panels = report.panels ? ` panels=[${report.panels.join(',')}] diffs=[${(report.diffs ?? []).join(',')}]` : '';
  const status = report.problems?.length ? 'FAIL' : 'ok  ';
  console.log(`${status} ${report.file} ${shape}${report.stdev !== undefined ? ` stdev=${report.stdev}` : ''}${panels}${report.problems?.length ? ' :: ' + report.problems.join('; ') : ''}`);
}
if (missing.length) console.log(`missing expected: ${missing.join(', ')}`);
console.log(failed ? `\n${failed} problem(s)` : `\n${files.length} image(s) verified`);
process.exit(failed ? 1 : 0);
