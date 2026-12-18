import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

const MATERIALS = new Set(['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile', 'produce']);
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
    ...PARK_PROP_TABLE.map(prop => prop.audioId ?? prop.id),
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

// --- spatial schema / runtime ---------------------------------------------

import {
  ATTENUATION_DEFAULTS, DIALOGUE_DUCK_DB, MAX_SPATIAL_VOICES,
  acquireSpatialVoice, activeSpatialVoices, advanceSpatialVoices, categoryBus,
  clearDuckSource, createCueLimiter, disposeSpatialContext, setDuckSource,
  cameraListenerPose, cueSpatial, defaultSpatial, getListenerPose,
  offsetToWorld, registerSpatialContext, releaseSpatialVoice,
  resolveEmitterPosition, setListenerPose, updateListener
} from '../src/audio-design.mjs';
import { connectSpeechGraph } from '../src/date/npc-speech.js';

class Param {
  constructor(value = 0) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}

class Panner {
  constructor() {
    this.positionX = new Param(); this.positionY = new Param(); this.positionZ = new Param();
    this.panningModel = ''; this.distanceModel = ''; this.refDistance = 1;
    this.rolloffFactor = 1; this.maxDistance = 10000; this.disconnects = 0;
    this.connected = null;
  }
  connect(next) { this.connected = next; return next; }
  disconnect() { this.disconnects++; }
  setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; }
}

class SpatialContext {
  constructor() {
    this.destination = { connect() { return this; }, disconnect() {} };
    this.created = [];
    this.state = 'running';
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.listener = {
      positionX: new Param(), positionY: new Param(), positionZ: new Param(),
      forwardX: new Param(), forwardY: new Param(), forwardZ: new Param(),
      upX: new Param(), upY: new Param(), upZ: new Param()
    };
  }
  createPanner() { const panner = new Panner(); this.created.push(panner); return panner; }
  createGain() {
    return { gain: new Param(1), connect(next) { this.connected = next; return next; }, disconnect() {} };
  }
  createStereoPanner() { return { pan: new Param(0), connect(next) { return next; }, disconnect() {} }; }
  createBiquadFilter() { return { frequency: new Param(), Q: new Param(), type: '', connect(next) { return next; }, disconnect() {} }; }
  createDelay() { return { delayTime: new Param(), connect(next) { return next; }, disconnect() {} }; }
  createOscillator() { return { frequency: new Param(), type: '', connect(next) { return next; }, start() {}, stop() {}, disconnect() {} }; }
  createBufferSource() { return { playbackRate: new Param(1), connect(next) { return next; }, start() {}, stop() {}, disconnect() {} }; }
  createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
}

test('spatial defaults derive from the catalog section and narrative layer', () => {
  assert.equal(cueSpatial(DEFAULT_AUDIO_CATALOG.objects['wine-glass'],
    { section: 'objects', layer: 'diegetic' }), 'object');
  assert.equal(cueSpatial(DEFAULT_AUDIO_CATALOG.materials.glass,
    { section: 'materials', layer: 'diegetic' }), 'object');
  // Room bed: no position/anchor. Emitter: the runtime sent a point.
  assert.equal(cueSpatial({ layer: 'diegetic' }, { section: 'ambience', layer: 'diegetic' }), 'room');
  assert.equal(cueSpatial({ layer: 'diegetic' },
    { section: 'ambience', layer: 'diegetic', hasPosition: true }), 'emitter');
  assert.equal(cueSpatial({ layer: 'diegetic', anchor: 'jukebox' },
    { section: 'ambience', layer: 'diegetic' }), 'emitter');
  // Diegetic music with an anchor is an emitter; score is head-locked.
  assert.equal(defaultSpatial({ layer: 'diegetic' },
    { section: 'music', layer: 'diegetic', hasAnchor: true }), 'emitter');
  assert.equal(defaultSpatial({ layer: 'diegetic' }, { section: 'music', layer: 'diegetic' }), 'head');
  // Events: diegetic + source point = object; without = room; other layers = head.
  assert.equal(defaultSpatial({ layer: 'diegetic' },
    { section: 'events', layer: 'diegetic', hasPosition: true }), 'object');
  assert.equal(defaultSpatial({ layer: 'diegetic' }, { section: 'events', layer: 'diegetic' }), 'room');
  assert.equal(defaultSpatial({ layer: 'metadiegetic' },
    { section: 'events', layer: 'metadiegetic', hasPosition: true }), 'head');
  assert.equal(defaultSpatial({ layer: 'nondiegetic' },
    { section: 'events', layer: 'nondiegetic', hasPosition: true }), 'head');
  // An explicit field always wins.
  assert.equal(cueSpatial({ layer: 'diegetic', spatial: 'head' },
    { section: 'objects', layer: 'diegetic' }), 'head');
});

test('emitter anchors resolve to scene nodes and fall back to JSON positions', () => {
  const entry = { anchor: 'CantinaFan_1', position: [1, 2, 3] };
  const anchor = name => name === 'CantinaFan_1' ? [4, 5, 6] : null;
  assert.deepEqual(resolveEmitterPosition(entry, anchor), [4, 5, 6]);
  assert.deepEqual(resolveEmitterPosition(entry, () => null), [1, 2, 3]);
  assert.deepEqual(resolveEmitterPosition({ position: [-1, .5, 2] }), [-1, .5, 2]);
  assert.equal(resolveEmitterPosition({ position: 'not a point' }), null);
  // A resolver that throws must not break the whole ambience.
  assert.deepEqual(resolveEmitterPosition(entry, () => { throw new Error('missing'); }), [1, 2, 3]);
});

test('listener pose and the legacy offset API agree with the camera orientation', () => {
  const identity = { matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 4,5,6,1] } };
  assert.deepEqual(cameraListenerPose(identity), {
    position: [4, 5, 6], forward: [0, 0, -1], up: [0, 1, 0]
  });
  // Yaw +90°: the camera looks towards -X.
  const yawed = { matrixWorld: { elements: [0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1] } };
  const pose = cameraListenerPose(yawed);
  assert.deepEqual(pose.position, [0, 0, 0]);
  assert.ok(Math.abs(pose.forward[0] + 1) < 1e-9);
  assert.ok(Math.abs(pose.forward[2]) < 1e-9);

  setListenerPose({ position: [1, 2, 3], forward: [-1, 0, 0], up: [0, 1, 0] });
  // Local offset x=1 is "right"; with forward -X, right is -Z.
  assert.deepEqual(offsetToWorld({ x: 1, y: 0, z: 0 }), [1, 2, 2]);
  assert.deepEqual(offsetToWorld({ x: 0, y: .5, z: -2 }), [-1, 2.5, 3]);

  const context = new SpatialContext();
  assert.equal(updateListener(context, {
    position: [7, 8, 9], forward: [0, 0, 1], up: [0, 1, 0]
  }), true);
  assert.deepEqual([context.listener.positionX.value, context.listener.positionY.value,
    context.listener.positionZ.value], [7, 8, 9]);
  assert.deepEqual([context.listener.forwardX.value, context.listener.forwardY.value,
    context.listener.forwardZ.value], [0, 0, 1]);
});

test('the panner pool caps simultaneous voices and reuses nodes', () => {
  const context = new SpatialContext();
  registerSpatialContext(context);
  const voices = [];
  for (let i = 0; i < MAX_SPATIAL_VOICES + 5; i++)
    voices.push(acquireSpatialVoice(context, {
      position: [i, 0, 0], cue: { refDistance: .6 }, mode: 'object'
    }));
  assert.equal(activeSpatialVoices(context), MAX_SPATIAL_VOICES);
  const reused = context.created[0];
  assert.ok(reused.disconnects >= 1, 'the oldest panner was disconnected');
  // Freeing a slot and acquiring again must return a pooled node, not a new one.
  const count = context.created.length;
  releaseSpatialVoice(voices.at(-1));
  acquireSpatialVoice(context, { position: [0, 0, 0] });
  assert.equal(context.created.length, count, 'panner count stays flat');
  assert.ok(activeSpatialVoices(context) <= MAX_SPATIAL_VOICES);
});

test('offset-only call sites and object positions produce real panners', () => {
  const context = new SpatialContext();
  setListenerPose({ position: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0] });
  const design = createAudioDesign({ context, debug: null });
  const offset = { x: 1, y: 0, z: -.5, length: () => Math.hypot(1, 0, .5) };
  design.playLegacy('prop_impact', offset, {
    objectId: 'wine-glass', material: 'glass', surface: 'wood', speed: 2
  });
  const state = design.spatialState();
  assert.equal(state.active.length, 1);
  assert.deepEqual(state.active[0].position, [1, 0, -.5],
    'offset is converted with the current listener orientation');
  // World position wins when the caller has it.
  design.playLegacy('prop_impact', offset, {
    objectId: 'wine-glass', material: 'glass', surface: 'wood', speed: 2,
    position: [3, 1, -2], emitterId: 'second-wine-glass'
  });
  assert.deepEqual(design.spatialState().active.at(-1).position, [3, 1, -2]);
  assert.ok(getListenerPose().position.every(Number.isFinite));
});

test('physical panners take their HRTF inverse curve from the selected category', () => {
  const context = new SpatialContext();
  for (const [category, cue, mode] of [
    ['door', { anchor: 'Porta_Vaivem_Cozinha', category: 'door' }, 'emitter'],
    ['fan', { anchor: 'Ventilador_1_Pas', refDistance: 99 }, 'emitter'],
    ['impact', {}, 'object'],
    ['street', { anchor: 'Rua_e_Calcada' }, 'emitter']
  ]) {
    const explicit = category === 'impact' ? { category } : {};
    const { panner, release } = acquireSpatialVoice(context, { cue, mode, ...explicit });
    const row = ATTENUATION_DEFAULTS[category];
    assert.equal(panner.panningModel, 'HRTF');
    assert.equal(panner.distanceModel, 'inverse');
    assert.deepEqual([panner.refDistance, panner.rolloffFactor, panner.maxDistance],
      [row.refDistance, row.rolloff, row.maxDistance]);
    const gainAt = distance => panner.refDistance /
      (panner.refDistance + panner.rolloffFactor * Math.max(0, distance - panner.refDistance));
    assert.equal(gainAt(row.refDistance / 2), 1);
    assert.ok(gainAt(2 * row.refDistance) > gainAt(4 * row.refDistance));
    release();
  }
  disposeSpatialContext(context);
});

test('cue limiter separates a repeated frame from the overlap cap', () => {
  let time = 0;
  const limiter = createCueLimiter({ now: () => time, windowMs: 80, maxVoices: 2 });
  assert.ok(limiter.allow('fan:click'));
  assert.equal(limiter.allow('fan:click'), false);
  assert.ok(limiter.allow('door:click'));
  time = 81;
  assert.ok(limiter.allow('fan:click'));
  time = 162;
  assert.equal(limiter.allow('fan:click'), false);
  limiter.release('fan:click');
  assert.ok(limiter.allow('fan:click'));
  assert.equal(limiter.stats.deduped, 1);
  assert.equal(limiter.stats.limited, 1);
});

test('dialogue ducking attacks and releases once, including for a bus created mid-line', () => {
  const context = new SpatialContext();
  const music = categoryBus(context, 'music', 'nondiegetic');
  const dialogue = categoryBus(context, 'dialogue');
  const points = [];
  music.gain.setTargetAtTime = (target, at, tau) => {
    points.push({ target, at, tau });
    music.gain.value = target;
  };
  const baseline = music.gain.value;
  const a = Symbol('npc'), b = Symbol('npc');
  context.currentTime = 1;
  setDuckSource(context, a);
  setDuckSource(context, b);
  assert.equal(points.length, 1);
  assert.equal(20 * Math.log10(points[0].target / baseline), DIALOGUE_DUCK_DB);
  assert.equal(dialogue.gain.value, 1);
  assert.equal(music.connected, context.destination, 'music bypasses the legacy layer duck');
  const ambience = categoryBus(context, 'ambience');
  assert.ok(Math.abs(20 * Math.log10(ambience.gain.value) - (-6 + DIALOGUE_DUCK_DB)) < 1e-9);
  context.currentTime = 2;
  clearDuckSource(context, a);
  assert.equal(points.length, 1);
  clearDuckSource(context, b);
  assert.equal(points[1].target, baseline);
  assert.equal(points[1].at, 2);
  assert.ok(points[1].tau > points[0].tau);
  assert.ok(Math.abs(20 * Math.log10(ambience.gain.value) + 6) < 1e-9);
  disposeSpatialContext(context);
});

test('ambience survives the effect pool, replaces loops, and ignores decodes after teardown', async () => {
  const context = new SpatialContext();
  const sources = [];
  let finishFetch;
  context.createBufferSource = () => {
    const node = { starts: 0, stops: 0, playbackRate: new Param(),
      connect(next) { return next; }, disconnect() {},
      start() { this.starts++; }, stop() { this.stops++; } };
    sources.push(node);
    return node;
  };
  context.decodeAudioData = async () => ({ duration: 10 });
  const cue = { layer: 'diegetic', source: 'file:assets/audio/emitter.ogg', anchor: 'fan' };
  const design = createAudioDesign({
    context, catalog: { ambience: { bistro: [cue, cue] } },
    fetchImpl: () => new Promise(resolve => { finishFetch = resolve; })
  });
  let point = [2, 3, 4];
  const first = design.startAmbience('bistro', { resolveAnchor: () => point });
  const second = design.startAmbience('bistro', { resolveAnchor: () => point });
  assert.equal(first.state.stopped, true);
  assert.equal(second.state.pending, 1);
  await Promise.resolve();
  finishFetch({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sources.length, 1);
  assert.equal(sources[0].starts, 1);
  for (let i = 0; i < MAX_SPATIAL_VOICES + 1; i++)
    acquireSpatialVoice(context, { position: [i, 0, 0] });
  point = [3, 3, 4];
  advanceSpatialVoices();
  assert.deepEqual(second.emitters[0].position, point);
  design.dispose();
  assert.equal(sources[0].stops, 1);
  assert.equal(design.spatialState().sustained, 0);
  const pending = design.startAmbience('bistro', { resolveAnchor: () => point });
  design.dispose();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.state.started, 0);
  assert.equal(sources.length, 1);
  disposeSpatialContext(context);
});

test('date TTS routing falls back without a running graph and pans when it can', () => {
  const connected = [];
  const analyser = { connect(node) { connected.push(node); return node; } };
  const suspended = { state: 'suspended', destination: { id: 'destination' } };
  const forSuspended = connectSpeechGraph(suspended, analyser, {
    spatial: { position: () => [0, 1.6, 0] }
  });
  assert.equal(forSuspended.suspended, true);
  assert.equal(forSuspended.panner, null);
  assert.equal(connected.length, 0, 'a suspended context leaves the element native');

  const context = new SpatialContext();
  const routed = connectSpeechGraph(context, analyser, {
    spatial: { position: () => [.4, 1.6, -1], cue: { refDistance: .9 } },
    bus: { id: 'diegetic' }
  });
  assert.equal(routed.suspended, false);
  assert.ok(routed.panner, 'the voice is panned');
  assert.equal(connected.at(-1), routed.panner);
  assert.deepEqual([routed.panner.positionX.value, routed.panner.positionY.value,
    routed.panner.positionZ.value], [.4, 1.6, -1]);

  // Contexts without PannerNode still play, routed to the bus (never silent).
  const basic = {
    state: 'running', destination: { id: 'destination' },
    createPanner: undefined
  };
  const fallback = connectSpeechGraph(basic, analyser, { spatial: { position: () => [0, 0, 0] }, bus: { id: 'bus' } });
  assert.equal(fallback.panner, null);
  assert.equal(fallback.output.id, 'bus');
});

test('licensed venue music is wired as spatial file playlists with credits', () => {
  const bistro = resolveMusic('bistro');
  const sushi = resolveMusic('sushi');
  for (const [venue, tracks, credits] of [
    ['bistro', ['bistro-bugumi-todays-diary.ogg', 'bistro-freesound-locked-in-my-room.ogg'],
      ["Today's diary", 'Locked In My Room']],
    ['sushi', ['sushi-mogomogo-jazz-06.ogg', 'sushi-mogomogo-jazz-12.ogg'],
      ['Mogo Mogo', 'Jazz Music #6']]
  ]) {
    const music = venue === 'bistro' ? bistro : sushi;
    assert.equal(music.spatial, 'emitter', `${venue} music comes from its speaker`);
    assert.ok(music.position, `${venue} music needs a position`);
    assert.ok(Array.isArray(music.files) && music.files.length === 2, `${venue} playlist`);
    assert.equal(music.source, music.files[0]);
    for (const file of music.files) {
      assert.equal(cueSourceKind(file), 'file');
      const disk = root + 'public/' + file.slice('file:'.length);
      assert.ok(existsSync(disk), `${file} must exist`);
      assert.ok(tracks.some(name => file.endsWith(name)), `${venue} track ${file}`);
    }
    const attribution = readFileSync(root + 'public/assets/audio/ATTRIBUTION.md', 'utf8');
    for (const credit of credits) assert.ok(attribution.includes(credit), `${venue} credit: ${credit}`);
  }
  for (const venue of ['picnic', 'cafe'])
    assert.ok(!resolveMusic(venue).files, `${venue} keeps its procedural track`);
});

test('bar radio loops Noite de Sertão alongside the existing ambience', () => {
  const radio = resolveMusic('bar');
  assert.equal(radio.layer, 'diegetic');
  assert.equal(radio.spatial, 'emitter');
  assert.equal(radio.anchor, 'boteco-counter');
  assert.deepEqual(radio.files, ['file:assets/audio/music/bar-noite-de-sertao.mp3']);
  assert.equal(radio.source, radio.files[0]);
  assert.ok(existsSync(root + 'public/' + radio.source.slice('file:'.length)));
  const ambience = resolveAmbience('bar');
  for (const sound of ['bar-crowd-murmur', 'bar-clinks', 'street-traffic'])
    assert.ok(ambience.some(cue => cue.source.includes(sound)), sound);
});

test('park ambience is a crossfaded room bed with its credit', () => {
  const attribution = readFileSync(root + 'public/assets/audio/ATTRIBUTION.md', 'utf8');
  for (const venue of ['picnic', 'cafe']) {
    const cue = resolveAmbience(venue).find(item => item.source?.startsWith('file:'));
    assert.ok(cue, `${venue} needs the licensed park ambience`);
    assert.equal(cue.source, 'file:assets/audio/ambience/park-spring-newlocknew.ogg');
    assert.equal(cueSpatial(cue, { section: 'ambience', layer: 'diegetic' }), 'room');
    assert.equal(cue.loop, true);
    assert.ok(cue.crossfadeSeconds >= 1 && cue.crossfadeSeconds <= 4, `${venue} short crossfade`);
    if (venue === 'picnic') {
      // T7a lifted the park bed ~9 dB and high-passed the sub rumble.
      assert.ok(cue.volume >= .7 && cue.volume <= .95, `${venue} bed was lifted`);
      assert.equal(cue.highpassHz, 120);
    } else {
      assert.ok(cue.volume > 0 && cue.volume <= .35, `${venue} stays under the voices`);
    }
    assert.ok(existsSync(root + 'public/' + cue.source.slice('file:'.length)));
  }
  assert.ok(attribution.includes('newlocknew — https://freesound.org/people/newlocknew/sounds/850770/ — CC BY 4.0'));
});
