#!/usr/bin/env node
/**
 * Rewrites the sample-file loudness/duration fields in the audio catalog
 * without re-serialising the whole JSON (which would normalise `1.0` -> `1`
 * and produce hundreds of lines of noise). Only the `durationS`, `lufs`,
 * `rmsDb` and `peakDb` lines of a sample-file entry are touched, and only when
 * the measured value differs from what is already recorded.
 *
 * Also importable: `refreshSampleMetadata()` returns the number of entries
 * patched and is used by scripts/trim-sample-silence.mjs after trimming.
 *
 *   node scripts/update-sample-metadata.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measureLoudness } from './audio-onset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalogPath = root + 'content/shared/audio-design.json';
const sfxRoot = root + 'public/assets/audio/sfx/';

function oneShotFiles(catalog) {
  const loopFiles = new Set();
  const oneShot = new Set();
  for (const bank of Object.values(catalog.samples.banks)) {
    for (const file of bank.files ?? []) (bank.loop ? loopFiles : oneShot).add(file);
  }
  return [...oneShot].filter(file => !loopFiles.has(file)).sort();
}

/** Surgical in-place patch; returns the number of entries changed. */
export function refreshSampleMetadata() {
  const text = readFileSync(catalogPath, 'utf8');
  const catalog = JSON.parse(text);
  const files = oneShotFiles(catalog);
  let edits = 0;
  let out = text;
  for (const file of files) {
    const entry = catalog.samples.files[file];
    if (!entry) continue;
    const meta = measureLoudness(sfxRoot + file);
    const changes = {};
    for (const key of ['durationS', 'rmsDb', 'peakDb']) {
      if (Number.isFinite(meta[key]) && entry[key] !== meta[key]) changes[key] = meta[key];
    }
    if (meta.lufs != null && entry.lufs !== meta.lufs) changes.lufs = meta.lufs;
    if (!Object.keys(changes).length) continue;

    const keyLine = `    "${file}": {`;
    const keyIndex = out.indexOf(keyLine);
    if (keyIndex < 0) {
      console.error(`! entry not found: ${file}`);
      continue;
    }
    const open = out.indexOf('{', keyIndex);
    const close = out.indexOf('\n    },', open) + '\n    },'.length;
    let block = out.slice(open, close);
    for (const [key, value] of Object.entries(changes)) {
      block = block.replace(
        new RegExp(`("${key}":\\s*)(-?[\\d.eE+-]+)`),
        `$1${String(value)}`
      );
    }
    out = out.slice(0, open) + block + out.slice(close);
    edits++;
  }
  if (edits > 0) writeFileSync(catalogPath, out);
  return edits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const edits = refreshSampleMetadata();
  console.log(edits > 0 ? `patched ${edits} sample-file entries` : 'no changes needed');
}
