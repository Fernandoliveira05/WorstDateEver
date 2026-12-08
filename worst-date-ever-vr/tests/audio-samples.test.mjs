import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_AUDIO_CATALOG, eachCue
} from '../src/audio-design.mjs';
import {
  SAMPLE_CATALOG, SAMPLE_SCOPES, continuousSampleBank, createSamplePicker,
  cueSampleBank, horrorSampleBank, impactSampleBanks, sampleBankCrossfade,
  sampleBankFiles, sampleBankLoop, sampleBanksForScope, sampleFallbackFor,
  sampleFileSource, sampleHasBank
} from '../src/interaction/sample-library.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const audio = DEFAULT_AUDIO_CATALOG;
const samples = SAMPLE_CATALOG;
const attribution = readFileSync(root + 'public/assets/audio/ATTRIBUTION.md', 'utf8');

const MATERIALS = ['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile'];
const LAYERS = ['soft', 'medium', 'hard'];

test('sample catalog maps every file inside public/assets/audio/sfx', () => {
  assert.ok(samples && samples.files && samples.banks);
  assert.equal(samples.base, 'assets/audio/sfx');
  assert.ok(Object.keys(samples.files).length >= 150, 'at least 150 recorded files');
  for (const [file, meta] of Object.entries(samples.files)) {
    assert.match(file, /^([a-z0-9-]+\/)?[a-z0-9-]+\.ogg$/i, file);
    const disk = root + 'public/assets/audio/sfx/' + file;
    assert.ok(existsSync(disk), `${file} must exist`);
    assert.ok(meta.source && meta.author && meta.license, `${file} source metadata`);
    assert.match(meta.license, /CC0|Creative Commons 0|Public Domain|CC BY/i, `${file} license`);
    assert.ok(meta.url && meta.url.startsWith('http'), `${file} source URL`);
    assert.ok(meta.durationS > 0, `${file} duration`);
    assert.ok(Number.isFinite(meta.lufs) || Number.isFinite(meta.rmsDb), `${file} loudness`);
    assert.ok(meta.peakDb <= 0, `${file} peak is not clipping`);
  }
});

test('every sample file is credited in ATTRIBUTION.md with its license', () => {
  for (const file of Object.keys(samples.files)) {
    assert.ok(attribution.includes(`sfx/${file}`), `${file} missing from ATTRIBUTION.md`);
  }
  for (const pack of ['Kenney — Impact Sounds', 'Kenney — RPG Audio'])
    assert.ok(attribution.includes(pack), `${pack} credit`);
  assert.ok(attribution.includes('Creative Commons 0'));
  assert.ok(attribution.includes('Freesound'));
});

test('every bank references existing files and loops are explicitly flagged', () => {
  for (const [bank, entry] of Object.entries(samples.banks)) {
    const files = sampleBankFiles(samples, bank);
    assert.ok(files.length >= 1, `${bank} has files`);
    for (const file of files) assert.ok(samples.files[file], `${bank} -> ${file}`);
    assert.equal(typeof entry.loop, 'boolean', `${bank} loop flag`);
    if (entry.loop) {
      assert.ok(sampleBankCrossfade(samples, bank) > 0, `${bank} loop crossfade`);
      for (const file of files) assert.equal(samples.files[file].loop, true, `${bank}/${file} loop`);
    }
  }
});

test('coverage: every requested material x intensity has 2-4 recorded variations', () => {
  for (const material of MATERIALS) {
    for (const layer of LAYERS) {
      const bank = `impact.${material}.${layer}`;
      assert.ok(sampleHasBank(samples, bank), `missing ${bank}`);
      const count = sampleBankFiles(samples, bank).length;
      assert.ok(count >= 2 && count <= 4, `${bank} has ${count} variations`);
    }
  }
});

test('coverage: breaks, mechanisms, liquids, ambience and horror banks exist', () => {
  const required = [
    'break.ceramic', 'break.glass', 'break.plastic', 'break.electronics',
    'continuous.scrape.wood', 'continuous.scrape.ceramic', 'continuous.scrape.metal',
    'continuous.scrape.plastic', 'continuous.scrape.cloth', 'continuous.scrape.paper',
    'continuous.rolling.wood', 'continuous.rolling.metal', 'continuous.rolling.plastic',
    'continuous.hinge', 'continuous.wardrobe', 'continuous.slider', 'continuous.knob',
    'continuous.lid', 'continuous.cloth',
    'continuous.liquid.slosh', 'continuous.liquid.pour', 'continuous.liquid.drink',
    'mechanism.drawer-open', 'mechanism.drawer-close', 'mechanism.door-creak',
    'mechanism.door-latch', 'mechanism.door-knob', 'mechanism.wardrobe-hinge',
    'mechanism.laptop-lid-open', 'mechanism.laptop-lid-close', 'mechanism.key',
    'liquid.slosh', 'liquid.pour', 'liquid.sip', 'liquid.swallow',
    'ambience.bedroom', 'ambience.night', 'ambience.street', 'ambience.wind',
    'horror.stinger', 'horror.jumpscare', 'horror.drone', 'horror.whisper',
    'horror.knock', 'horror.creak', 'horror.step', 'horror.tell',
    'ui.click'
  ];
  for (const bank of required) assert.ok(sampleHasBank(samples, bank), `missing ${bank}`);
  assert.ok(sampleBankFiles(samples, 'horror.stinger').length >= 2, '2-4 stingers');
  assert.ok(sampleBankFiles(samples, 'horror.jumpscare').length >= 2, '2-4 jumpscare hits');
  assert.ok(sampleBankFiles(samples, 'horror.drone').length >= 2, 'tension drones');
  assert.ok(sampleBankFiles(samples, 'horror.whisper').length >= 2, 'whispers');
  assert.ok(sampleBankFiles(samples, 'horror.knock').length >= 2, 'distant knocks');
});

test('impact/break/continuous helpers select the recorded bank', () => {
  for (const material of MATERIALS) {
    for (const layer of LAYERS) {
      const banks = impactSampleBanks({
        play: true, material,
        layers: Object.fromEntries(LAYERS.map(name => [name, name === layer ? 1 : 0]))
      });
      assert.equal(banks[0].bank, `impact.${material}.${layer}`);
      assert.equal(banks[0].loop, false);
    }
  }
  const ceramicBreak = impactSampleBanks({ play: true, break: true, material: 'ceramic' });
  assert.equal(ceramicBreak[0].bank, 'break.ceramic');
  const notebook = impactSampleBanks({
    play: true, break: true, material: 'glass', objectId: 'Notebook dobrável', component: 'screen'
  });
  assert.equal(notebook[0].bank, 'break.electronics');
  assert.equal(continuousSampleBank('scrape', { texture: 'metal', material: 'metal' }, {}),
    'continuous.scrape.metal');
  assert.equal(continuousSampleBank('hinge', { material: 'wood' }, { id: 'wardrobe-door' }),
    'continuous.wardrobe');
  assert.equal(continuousSampleBank('liquid', { liquidKind: 'pour', material: 'glass' }, {}),
    'continuous.liquid.pour');
  assert.equal(horrorSampleBank('knock', 'ambient'), 'horror.knock');
  assert.equal(horrorSampleBank(null, 'scare'), 'horror.jumpscare');
});

test('sample picker never repeats immediately and the fallback is documented', () => {
  const picker = createSamplePicker({ rng: () => 0.42 });
  const files = sampleBankFiles(samples, 'impact.wood.soft');
  let previous = null;
  for (let index = 0; index < 60; index++) {
    const chosen = picker.pick('impact.wood.soft', files);
    assert.ok(chosen);
    assert.notEqual(chosen, previous, 'no immediate repeat');
    previous = chosen;
  }
  for (const family of ['impact', 'break', 'continuous', 'mechanism', 'ambience', 'horror', 'ui'])
    assert.ok(sampleFallbackFor(family), `${family} fallback documented`);
});

test('scale preloads cover bedroom and venue without the whole library', () => {
  const bedroom = sampleBanksForScope('bedroom');
  const venue = sampleBanksForScope('venue');
  assert.ok(bedroom.length > 50 && bedroom.includes('horror.stinger'));
  assert.ok(venue.includes('impact.ceramic.soft') && venue.includes('ambience.street'));
  assert.ok(!venue.includes('horror.stinger'), 'venue does not preload horror one-shots');
  assert.ok(Object.keys(SAMPLE_SCOPES).includes('bedroom'));
});

test('every catalogue cue with a sample field resolves to a real bank', () => {
  const missing = [];
  eachCue(audio, (path, cue) => {
    if (!cue) return;
    const bank = cueSampleBank(cue);
    if (bank && !sampleHasBank(samples, bank)) missing.push(`${path}: ${bank}`);
  });
  assert.deepEqual(missing, []);
  // The bedroom/venue beds are present and looped.
  for (const venue of ['bedroom', 'corridor', 'bistro', 'sushi', 'picnic', 'cafe']) {
    const entries = audio.ambience[venue] ?? [];
    assert.ok(entries.some(entry => cueSampleBank(entry)), `${venue} recorded ambience`);
  }
});

test('sample sources produce a file: URL ending in the recorded path', () => {
  assert.equal(sampleFileSource('impact/wood-soft-01.ogg'),
    'file:assets/audio/sfx/impact/wood-soft-01.ogg');
  assert.equal(sampleFileSource('/impact/wood-soft-01.ogg'),
    'file:assets/audio/sfx/impact/wood-soft-01.ogg');
  assert.equal(sampleFileSource(null), null);
});
