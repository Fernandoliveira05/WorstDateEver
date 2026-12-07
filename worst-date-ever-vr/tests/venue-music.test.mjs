import test from 'node:test';
import assert from 'node:assert/strict';
import { VENUE_SONGS, createVenueMusic, relationshipToFeeling, songFor } from '../src/date/venue-music.js';

test('each venue has a distinct, deterministic soundtrack profile', () => {
  for (const id of ['picnic', 'sushi', 'bistro', 'bar']) {
    const song = songFor(id);
    assert.equal(song, VENUE_SONGS[id]);
    assert.ok(song.tempo > 60 && song.tempo < 140);
    assert.ok(song.scale.length >= 5);
    assert.ok(song.progression.length >= 4);
    assert.ok(song.pattern.length === 16);
  }
  assert.notEqual(songFor('picnic').tempo, songFor('sushi').tempo);
  assert.notEqual(songFor('bistro').color, songFor('bar').color);
});

test('unknown venues fall back to the bistro song without throwing', () => {
  assert.equal(songFor('unknown'), VENUE_SONGS.bistro);
});

test('relationship state maps to the four music layers', () => {
  const base = relationshipToFeeling({ interest: 42, awkwardness: 24, patience: 58, safety: 65 });
  const engaged = relationshipToFeeling({ interest: 90, awkwardness: 10, patience: 80, safety: 90 });
  const awkward = relationshipToFeeling({ interest: 30, awkwardness: 90, patience: 60, safety: 70 });
  const impatient = relationshipToFeeling({ interest: 50, awkwardness: 30, patience: 10, safety: 70 });
  const unsafe = relationshipToFeeling({ interest: 50, awkwardness: 30, patience: 60, safety: 5 });

  // High interest -> warmer, fuller layer.
  assert.ok(engaged.warmth > base.warmth, 'interest raises warmth');
  assert.ok(engaged.warmth > .8);
  // Awkwardness -> dissonance.
  assert.ok(awkward.dissonance > base.dissonance, 'awkwardness raises dissonance');
  assert.ok(awkward.dissonance > .8);
  // Low patience -> tense rhythm.
  assert.ok(impatient.tension > base.tension, 'low patience raises tension');
  assert.ok(impatient.tension > .8);
  // Low safety -> uneasy drone.
  assert.ok(unsafe.drone > base.drone, 'low safety raises drone');
  assert.ok(unsafe.drone > .8);

  // Engagement brightens and sustains; fear/awkwardness darken and duck.
  assert.ok(engaged.cutoff > base.cutoff, 'interest brightens the cutoff');
  assert.ok(engaged.level > base.level, 'interest sustains the level');
  assert.ok(unsafe.cutoff < base.cutoff, 'low safety darkens the cutoff');
  assert.ok(awkward.level < base.level, 'awkwardness ducks the level');
});

test('mapping clamps out-of-range relationship values', () => {
  const clamped = relationshipToFeeling({ interest: -50, awkwardness: 500, patience: NaN, safety: undefined });
  for (const key of ['warmth', 'dissonance', 'tension', 'drone'])
    assert.ok(clamped[key] >= 0 && clamped[key] <= 1, `${key} is normalised`);
  assert.ok(clamped.cutoff >= 900 && clamped.cutoff <= 18000);
  assert.ok(clamped.level >= 0 && clamped.level <= 1);
});

test('setRelationship ramps the emotion layer gains and folds into the filter', () => {
  class Param {
    constructor(value = 0) { this.value = value; }
    setValueAtTime(value) { this.value = value; }
    setTargetAtTime(value) { this.value = value; }
    exponentialRampToValueAtTime(value) { this.value = value; }
    linearRampToValueAtTime(value) { this.value = value; }
    cancelScheduledValues() {}
  }
  class Node {
    constructor() {
      this.gain = new Param(1);
      this.frequency = new Param(0);
      this.delayTime = new Param(0);
      this.Q = new Param(1);
      this.threshold = new Param(0);
      this.knee = new Param(0);
      this.ratio = new Param(0);
      this.pan = new Param(0);
      this.playbackRate = new Param(1);
      this.type = '';
      this.loop = false;
      this.buffer = null;
    }
    connect(next) { this.connected = next; return next; }
    disconnect() {}
    start() { this.started = true; }
    stop() { this.stopped = true; }
  }
  class FakeAudioContext {
    constructor() {
      this.destination = new Node();
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.state = 'running';
    }
    createGain() { return new Node(); }
    createBiquadFilter() { return new Node(); }
    createDelay() { return new Node(); }
    createDynamicsCompressor() { return new Node(); }
    createStereoPanner() { return new Node(); }
    createOscillator() { return new Node(); }
    createBufferSource() { return new Node(); }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }

  const Original = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    const music = createVenueMusic('bar');
    assert.equal(music.start(), true);
    const initial = music.emotion;
    assert.ok(initial.gains, 'emotion gains are exposed once the graph is built');

    music.setRelationship({ interest: 95, awkwardness: 5, patience: 90, safety: 90 });
    assert.ok(music.emotion.mood.warmth > .9, 'warmth tracks interest');
    assert.ok(music.emotion.gains.warmth > initial.gains.warmth, 'warmth gain ramps up');

    music.setRelationship({ interest: 5, awkwardness: 95, patience: 10, safety: 10 });
    assert.ok(music.emotion.mood.dissonance > .9, 'dissonance tracks awkwardness');
    assert.ok(music.emotion.gains.dissonance > 0, 'dissonance gain ramps up');
    assert.ok(music.emotion.gains.drone > 0, 'drone gain ramps up when unsafe');
    assert.ok(music.emotion.gains.tension > 0, 'tension gain ramps up when impatient');

    // The horror director's darkening still applies alongside the mood.
    music.setFeeling({ cutoff: 3800, level: .66 });
    assert.equal(music.feeling.level, .66);
    music.stop();
  } finally {
    globalThis.AudioContext = Original;
  }
});
