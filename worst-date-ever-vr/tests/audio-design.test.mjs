import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_AUDIO_CATALOG, SYNTH_PRESETS, busesFor,
  createAudioDesign, cueProblems, cueSourceKind, eachCue,
  resolve, resolveAmbience, resolveCue, resolveMusic
} from '../src/audio-design.mjs';
import { assetRegistry } from '../src/asset-registry.mjs';
import { PARK_PROP_TABLE } from '../src/date/picnic.js';
import { VENUE_SONGS } from '../src/date/venue-music.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const bedroom = JSON.parse(readFileSync(root + 'public/assets/bedroom/scene.json', 'utf8'));
const venues = JSON.parse(readFileSync(root + 'content/shared/venues.json', 'utf8')).venues;

const MATERIALS = new Set(['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile']);
const FOOD_STATION_PROPS = [
  'picnic-produce',
  'sushi-platter', 'sake-flask', 'shoyu-dish', 'sushi-nigiri', 'sushi-onigiri',
  'sushi-ramen', 'sake-cup', 'chopsticks',
  'cake-slice', 'coffee-cup', 'bistro-towel', 'bistro-sauce', 'wine-glass',
  'water-glass', 'bar-bottle',
  'beer-mug', 'petiscos-bowl', 'hot-sauce', 'bistro-mustard', 'beer-bucket'
];

test('catalog has the three narrative layers and every cue is valid', () => {
  const catalog = DEFAULT_AUDIO_CATALOG;
  assert.deepEqual(Object.keys(catalog.layers).sort(),
    ['diegetic', 'metadiegetic', 'nondiegetic']);
  assert.equal(catalog.layers.diegetic.spatial, true);
  assert.equal(catalog.layers.metadiegetic.headLocked, true);
  assert.equal(catalog.layers.nondiegetic.duckDuringSpeech, true);
  let cues = 0;
  const problems = [];
  eachCue(catalog, (path, cue, options) => {
    cues++;
    const problemsForCue = cueProblems(cue, options);
    if (problemsForCue.length) problems.push(`${path}: ${problemsForCue.join(', ')}`);
  });
  assert.equal(problems.length, 0, problems.join('\n'));
  assert.ok(cues > 200, `catalog should cover the whole game (${cues} cues)`);
});

test('synth presets only reference implemented or bedroom-registered names', () => {
  for (const name of SYNTH_PRESETS) assert.ok(name.length > 0);
  const allowed = new Set(SYNTH_PRESETS);
  const bad = [];
  eachCue(DEFAULT_AUDIO_CATALOG, (path, cue) => {
    if (!cue || cueSourceKind(cue.source) !== 'synth') return;
    const preset = cue.source.slice('synth:'.length);
    if (!allowed.has(preset)) bad.push(`${path}: ${preset}`);
  });
  assert.deepEqual(bad, []);
});

test('file cues point at public/assets/audio and todo cues are explicit', () => {
  eachCue(DEFAULT_AUDIO_CATALOG, (path, cue) => {
    if (!cue) return;
    const kind = cueSourceKind(cue.source);
    assert.ok(['synth', 'file', 'todo'].includes(kind), `${path}: ${cue.source}`);
    if (kind === 'todo') assert.equal(cue.volume, 0, `${path}: todo must be silent`);
    if (kind === 'file') assert.match(cue.source, /^file:assets\/audio\/.+\.(ogg|mp3|wav)$/i);
  });
});

test('each surface has damping data and each material uses the game vocabulary', () => {
  for (const [name, surface] of Object.entries(DEFAULT_AUDIO_CATALOG.surfaces)) {
    assert.ok(surface.damp >= 0 && surface.damp <= 1, `${name} damp`);
    assert.ok(surface.lowpass > 500 && surface.lowpass <= 12000, `${name} lowpass`);
    assert.equal(typeof surface.notes, 'string');
  }
  for (const material of Object.keys(DEFAULT_AUDIO_CATALOG.materials))
    assert.ok(MATERIALS.has(material), `unknown material ${material}`);
  for (const required of MATERIALS)
    assert.ok(DEFAULT_AUDIO_CATALOG.materials[required], `missing material ${required}`);
});

test('every interactive prop has a catalog object and valid material', () => {
  const objects = DEFAULT_AUDIO_CATALOG.objects;
  const ids = new Set([
    ...Object.keys(assetRegistry),
    ...FOOD_STATION_PROPS,
    ...PARK_PROP_TABLE.map(prop => prop.id),
    ...bedroom.props.map(prop => prop.id)
  ]);
  const missing = [...ids].filter(id => !objects[id]);
  assert.deepEqual(missing, [], 'objects missing from audio-design.json');
  for (const id of ids) {
    const object = objects[id];
    assert.ok(object.name, `${id} needs a human-readable name`);
    assert.ok(MATERIALS.has(object.material), `${id} material ${object.material}`);
    for (const event of ['break', 'drop', 'hit']) {
      const cue = resolve(id, event).cue;
      if (event === 'break' && !cue) {
        const ownBreak = Object.prototype.hasOwnProperty.call(object, 'break');
        const materialBreak = DEFAULT_AUDIO_CATALOG.materials[object.material].break;
        assert.ok((ownBreak && object.break === null) || materialBreak === null,
          `${id} break must resolve or be explicitly disabled`);
        continue;
      }
      assert.ok(cue, `${id} resolves ${event} through material fallback`);
    }
    for (const [event, cue] of Object.entries(object.use ?? {}))
      assert.deepEqual(cueProblems(cue), [], `${id}.use.${event}`);
  }
});

test('every venue has ambience and music, and songs exist', () => {
  const catalog = DEFAULT_AUDIO_CATALOG;
  for (const venue of venues) {
    const ambience = resolveAmbience(venue.sceneVariant ?? venue.id);
    assert.ok(ambience.length > 0, `${venue.id} ambience`);
    const music = resolveMusic(venue.sceneVariant ?? venue.id);
    assert.ok(music, `${venue.id} music`);
    assert.ok(['diegetic', 'metadiegetic', 'nondiegetic'].includes(music.layer));
    assert.ok(VENUE_SONGS[music.song], `${venue.id} song ${music.song}`);
    assert.equal(typeof music.source, 'string');
  }
  for (const environment of ['bedroom', 'corridor', 'bistro', 'sushi', 'bar', 'picnic'])
    assert.ok(catalog.ambience[environment]?.length > 0, `${environment} ambience`);
});

test('resolver fallback order is object event -> object use -> material -> default', () => {
  const catalog = {
    layers: DEFAULT_AUDIO_CATALOG.layers,
    surfaces: DEFAULT_AUDIO_CATALOG.surfaces,
    materials: {
      glass: {
        hit: { layer: 'diegetic', source: 'synth:prop', volume: .5, notes: 'material hit' },
        drop: { layer: 'diegetic', source: 'synth:prop', volume: .4, notes: 'material drop' },
        break: { layer: 'diegetic', source: 'synth:prop', volume: .6, notes: 'material break' }
      }
    },
    defaults: {
      hit: { layer: 'diegetic', source: 'synth:prop', volume: .2, notes: 'default hit' },
      drop: { layer: 'diegetic', source: 'synth:prop', volume: .2, notes: 'default drop' }
    },
    objects: {
      glassA: {
        material: 'glass',
        hit: { layer: 'diegetic', source: 'synth:prop', volume: .9, notes: 'object hit' },
        break: null,
        use: { drink: { layer: 'diegetic', source: 'todo', volume: 0, notes: 'drink todo' } }
      },
      glassB: { material: 'glass' }
    }
  };
  assert.equal(resolveCue(catalog, 'glassA', 'hit').cue.notes, 'object hit');
  assert.equal(resolveCue(catalog, 'glassA', 'hit').via, 'object:glassA');
  assert.equal(resolveCue(catalog, 'glassA', 'drink').cue.notes, 'drink todo');
  assert.equal(resolveCue(catalog, 'glassA', 'drink').via, 'object:glassA.use');
  assert.equal(resolveCue(catalog, 'glassB', 'hit').cue.notes, 'material hit');
  assert.equal(resolveCue(catalog, 'glassB', 'hit').via, 'material:glass');
  assert.equal(resolveCue(catalog, 'missing', 'hit').cue.notes, 'default hit');
  assert.equal(resolveCue(catalog, 'missing', 'hit').via, 'default');
  // A null break is an explicit "this object cannot break", not a fallback.
  assert.equal(resolveCue(catalog, 'glassA', 'break').cue, null);
});

test('surface profile is returned with the resolved cue', () => {
  const resolved = resolve('wine-glass', 'hit', { surface: 'grass' });
  assert.equal(resolved.surface.damp, DEFAULT_AUDIO_CATALOG.surfaces.grass.damp);
  assert.equal(resolved.surface.lowpass, 1700);
});

test('todo cues are silent and never throw, even without an AudioContext', () => {
  const design = createAudioDesign({ debug: null });
  assert.equal(design.playEvent('waiter_arrives'), false);
  assert.equal(design.playObject('wine-glass', 'drink'), false);
  assert.equal(design.playCue({ layer: 'diegetic', source: 'todo', volume: 0, notes: 'x' }), false);
  assert.equal(design.playEvent('entrance'), false, 'no context means no playback, not a crash');
});

test('music and ambience resolvers fall back to empty lists instead of throwing', () => {
  assert.equal(resolveMusic('missing-venue'), null);
  assert.deepEqual(resolveAmbience('missing-venue'), []);
});

test('runtime creates three buses per context and plays a synth cue', () => {
  class FakeParam {
    constructor(value = 0) { this.value = value; }
    setTargetAtTime(value) { this.value = value; }
    setValueAtTime(value) { this.value = value; }
    linearRampToValueAtTime(value) { this.value = value; }
    exponentialRampToValueAtTime(value) { this.value = value; }
    cancelScheduledValues() {}
  }
  class FakeNode {
    constructor() {
      this.gain = new FakeParam(1);
      this.frequency = new FakeParam(0);
      this.pan = new FakeParam(0);
      this.delayTime = new FakeParam(0);
      this.Q = new FakeParam(1);
      this.type = '';
    }
    connect(next) { this.next = next; return next; }
    disconnect() {}
    start() {}
    stop() {}
  }
  class FakeContext {
    constructor() {
      this.destination = new FakeNode();
      this.currentTime = 0;
      this.sampleRate = 48000;
    }
    createGain() { return new FakeNode(); }
    createBiquadFilter() { return new FakeNode(); }
    createDelay() { return new FakeNode(); }
    createStereoPanner() { return new FakeNode(); }
    createOscillator() { return new FakeNode(); }
    createBufferSource() { return new FakeNode(); }
    decodeAudioData() { return Promise.resolve({}); }
  }
  const context = new FakeContext();
  const buses = busesFor(context);
  assert.ok(buses.diegetic && buses.metadiegetic && buses.nondiegetic);
  assert.equal(buses.duckGain.gain.value, 1);
  const design = createAudioDesign({ context, debug: null });
  assert.equal(design.playEvent('entrance'), true);
  design.duck(1);
  assert.ok(Math.abs(buses.duckGain.gain.value - .05) < 1e-9);
  design.setEcho(.5);
  assert.ok(Math.abs(buses.metaWet.gain.value - .19) < 1e-9);
});
