import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_AUDIO_CATALOG, cueSourceKind, resolveAmbience } from '../src/audio-design.mjs';
import { SAMPLE_CATALOG, sampleBankFiles, sampleFileSource } from '../src/interaction/sample-library.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/**
 * A cue is an "audible bed" when it is loud enough to hear (volume > 0) and it
 * resolves to a real file on disk — either a recorded bank (`sample`) or a
 * direct `file:` source. `todo` and `synth:` cues do not count.
 */
function audibleFileCue(cue) {
  if (!cue || !(Number(cue.volume) > 0)) return false;
  const bankFiles = cue.sample ? sampleBankFiles(SAMPLE_CATALOG, cue.sample) : [];
  const candidates = bankFiles.length
    ? bankFiles.map(file => sampleFileSource(file))
    : (cueSourceKind(cue.source) === 'file' ? [cue.source] : []);
  return candidates.some(source =>
    source && existsSync(root + 'public/' + source.slice('file:'.length)));
}

test('every scene has at least one audible, file-backed ambient bed', () => {
  for (const venue of ['bedroom', 'corridor', 'bistro', 'sushi', 'bar', 'picnic', 'cafe']) {
    const entries = resolveAmbience(venue);
    assert.ok(entries.length > 0, `${venue} ambience list`);
    const audible = entries.filter(audibleFileCue);
    assert.ok(audible.length >= 1, `${venue} has no audible file bed (volume > 0, file exists)`);
  }
});

test('bar, bistro and sushi each layer at least three audible beds', () => {
  for (const venue of ['bar', 'bistro', 'sushi']) {
    const audible = resolveAmbience(venue).filter(audibleFileCue);
    assert.ok(audible.length >= 3,
      `${venue} should be 2-4 beds deep (got ${audible.length}: ` +
      audible.map(cue => cue.sample ?? cue.source).join(', ') + ')');
  }
});

test('bar / bistro / sushi have no audible room bed still marked todo', () => {
  for (const venue of ['bar', 'bistro', 'sushi']) {
    const room = resolveAmbience(venue).find(cue => cueSourceKind(cue.source) === 'todo' && cue.volume > 0);
    assert.equal(room, undefined, `${venue} still has an audible todo bed`);
  }
});
