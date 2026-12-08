#!/usr/bin/env node
/**
 * Trims leading silence from the one-shot recorded samples.
 *
 * The sound bank is produced with "transient start + pre-roll" in mind, but a
 * batch of one-shots still ships with tens to hundreds of milliseconds of
 * digital silence at the front. A physical impact that schedules its sample
 * immediately then plays a file that starts with 300 ms of silence sounds
 * 300 ms late. This script measures each pure one-shot sample (referenced by a
 * non-loop bank and never by a loop bank), trims the silent head down to a
 * 2 ms guard and rewrites the matching `durationS`/`rmsDb`/`peakDb`/`lufs`
 * entries in `content/shared/audio-design.json`.
 *
 *   node scripts/trim-sample-silence.mjs --dry-run   # report only
 *   node scripts/trim-sample-silence.mjs             # apply trims
 *
 * Re-encode matches the production pipeline: libvorbis mono 48 kHz 64 kbps.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, existsSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measureOnset, DEFAULT_THRESHOLD_DB } from './audio-onset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalogPath = root + 'content/shared/audio-design.json';
const sfxRoot = root + 'public/assets/audio/sfx/';
const DRY_RUN = process.argv.includes('--dry-run');
const GUARD_S = 0.002;       // keep 2 ms of air before the transient
const TRIM_ABOVE_S = 0.010;  // only touch files with > 10 ms leading silence

const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
const samples = catalog.samples;

// A file is a "pure one-shot" when some non-loop bank uses it and no loop bank
// does. Loops are crossfaded into, so their head silence is never a timing bug
// and must not be cut (it would shift the seam).
const loopFiles = new Set();
const oneShotFiles = new Set();
for (const bank of Object.values(samples.banks)) {
  for (const file of bank.files ?? []) (bank.loop ? loopFiles : oneShotFiles).add(file);
}
const pure = [...oneShotFiles].filter(file => !loopFiles.has(file)).sort();

function trimOnce(path, trimFrom) {
  const tmp = path + '.trim.ogg';
  // `alimiter` keeps the lossy re-encode from pushing already-limited peaks
  // above 0 dBFS (intersample overshoot), so `peakDb` stays <= 0 as the
  // catalogue test expects.
  execFileSync('ffmpeg', [
    '-v', 'error', '-i', path, '-ss', trimFrom.toFixed(5),
    '-af', 'alimiter=limit=0.95:level=false',
    '-c:a', 'libvorbis', '-ac', '1', '-ar', '48000', '-b:a', '64k', tmp
  ]);
  return tmp;
}

const trimmed = [];
const failed = [];
for (const file of pure) {
  const path = sfxRoot + file;
  const onsetS = measureOnset(path, { thresholdDb: DEFAULT_THRESHOLD_DB });
  if (onsetS == null || onsetS <= TRIM_ABOVE_S) continue; // already clean
  if (DRY_RUN) {
    console.log(`[dry-run] ${file}: onset ${(onsetS * 1000).toFixed(1)} ms`);
    continue;
  }
  let done = false;
  // Retry with a tighter guard: 2 ms, then 0 ms, so a gradual attack still
  // lands under the threshold without cutting the transient itself.
  for (const guard of [GUARD_S, 0]) {
    const trimFrom = Math.max(0, onsetS - guard);
    try {
      const tmp = trimOnce(path, trimFrom);
      const after = measureOnset(tmp, { thresholdDb: DEFAULT_THRESHOLD_DB });
      const ok = after == null || after <= TRIM_ABOVE_S;
      if (ok) {
        renameSync(tmp, path);
        const afterMs = after == null ? null : (after * 1000);
        console.log(`trimmed ${file}: ${(onsetS * 1000).toFixed(1)} -> ${afterMs?.toFixed(1)} ms`);
        trimmed.push(file);
        done = true;
        break;
      }
      unlinkSync(tmp);
    } catch (error) {
      try { if (existsSync(path + '.trim.ogg')) unlinkSync(path + '.trim.ogg'); } catch { /* noop */ }
      console.error(`! ${file}: ${error.message}`);
      failed.push(file);
      done = true;
      break;
    }
  }
  if (!done) {
    console.error(`! ${file}: onset ${(onsetS * 1000).toFixed(1)} ms could not be trimmed below threshold`);
    failed.push(file);
  }
}

// Refresh the catalogue's loudness/duration fields so the JSON matches the
// bytes on disk. This is a surgical patch (scripts/update-sample-metadata.mjs)
// rather than a full re-serialisation, so unrelated `1.0` literals are not
// rewritten.
let refreshed = 0;
if (!DRY_RUN && trimmed.length > 0) {
  const { refreshSampleMetadata } = await import('./update-sample-metadata.mjs');
  refreshed = refreshSampleMetadata();
}

console.log(`trimmed ${trimmed.length}, refreshed ${refreshed}, failed ${failed.length}, pure one-shots ${pure.length}`);
if (failed.length) process.exitCode = 1;
