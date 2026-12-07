import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ffmpegAvailable, measureOnsets, DEFAULT_THRESHOLD_DB
} from '../scripts/audio-onset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalog = JSON.parse(readFileSync(root + 'content/shared/audio-design.json', 'utf8'));
const samples = catalog.samples;

/**
 * One-shot files = referenced by a non-loop bank and never by a loop bank.
 * Their head must be silent for no more than one frame (10 ms): a physical
 * event schedules the sample immediately, so any longer lead-in is heard as a
 * late sound. Loop/ambience files are exempt — they are crossfaded into and
 * their head silence is intentional.
 */
function pureOneShotFiles() {
  const loop = new Set();
  const oneShot = new Set();
  for (const bank of Object.values(samples.banks)) {
    for (const file of bank.files ?? []) (bank.loop ? loop : oneShot).add(file);
  }
  return [...oneShot].filter(file => !loop.has(file)).sort();
}

test('one-shot samples have no more than 10 ms leading silence', async (t) => {
  const files = pureOneShotFiles();
  assert.ok(files.length >= 100, `expected the one-shot set to be populated, got ${files.length}`);

  const hasFfmpeg = ffmpegAvailable();
  if (!hasFfmpeg) {
    t.skip('ffmpeg is not available; onset measurement skipped');
    return;
  }

  const offenders = [];
  const paths = files.map(file => root + 'public/assets/audio/sfx/' + file);
  for (const file of files) assert.ok(existsSync(root + 'public/assets/audio/sfx/' + file), `${file} missing on disk`);
  // A 1 s window is ample: the threshold is 10 ms, and trimming keeps the
  // transient within the first frame. The pool keeps this fast.
  const measured = await measureOnsets(paths, { thresholdDb: DEFAULT_THRESHOLD_DB, maxSeconds: 1 }, 8);
  for (const { path, onsetS } of measured) {
    if (onsetS != null && onsetS > 0.010) {
      const file = path.slice(path.indexOf('sfx/') + 4);
      offenders.push(`${file}: ${(onsetS * 1000).toFixed(1)} ms`);
    }
  }
  assert.deepEqual(offenders, [], [
    `${offenders.length} one-shot sample(s) start with more than 10 ms of silence.`,
    'Run `node scripts/trim-sample-silence.mjs` to trim them.'
  ].join('\n'));
});
