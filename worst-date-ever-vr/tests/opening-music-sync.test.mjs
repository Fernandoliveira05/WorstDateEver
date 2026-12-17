import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMusicSchedule, MID_FILE_FADE_IN } from '../src/cinematic/opening-music-sync.mjs';
import { createOpeningMusic } from '../src/cinematic/opening-music.js';
import { OPENING_MUSIC } from '../src/opening-music-config.js';

test('opening music config uses the replacement song with its 31 s drop synced to bird contact', () => {
  assert.equal(OPENING_MUSIC.dropTime, 31.0);
  assert.equal(OPENING_MUSIC.syncMark, 'contact');
  assert.equal(OPENING_MUSIC.src, 'assets/audio/opening/opening-song.mp3');
  assert.equal(OPENING_MUSIC.volume, 0.5);
  assert.equal(OPENING_MUSIC.fadeIn, 4);
  assert.equal(OPENING_MUSIC.fadeOut, 6);
  // Current Pietra-room bird contact mark (plan.openingMarks().contact):
  // 6 s title pre-roll + 28.1515 s bird route = 34.1515 s.
  const contact = 34.15149150660986;
  const schedule = computeMusicSchedule({
    musicStartAt: 0, landingAt: contact, dropTime: OPENING_MUSIC.dropTime, fadeIn: OPENING_MUSIC.fadeIn
  });
  assert.equal(schedule.mode, 'synced');
  assert.ok(Math.abs(schedule.startDelay - (contact - 31)) < 1e-9);
  assert.ok(Math.abs(schedule.startDelay - 3.1515) < 1e-4);
  assert.equal(schedule.fileOffset, 0);
  assert.ok(Math.abs(schedule.dropAtSequenceTime - contact) < 1e-9);
  assert.equal(schedule.aligned, true);
});

test('positive offset: delay the start then play from file 0', () => {
  const schedule = computeMusicSchedule({ musicStartAt: 0, landingAt: 34, dropTime: 31, fadeIn: 4 });
  assert.equal(schedule.mode, 'synced');
  assert.equal(schedule.startDelay, 3);
  assert.equal(schedule.fileOffset, 0);
  assert.equal(schedule.fadeIn, 4);
  assert.equal(schedule.dropAtSequenceTime, 34);
  assert.equal(schedule.aligned, true);
});

test('negative offset: current contact 28.132 - drop 31.0 starts 2.868 s into the file', () => {
  const schedule = computeMusicSchedule({ musicStartAt: 0, landingAt: 28.132, dropTime: 31.0, fadeIn: 4 });
  assert.equal(schedule.mode, 'synced');
  assert.equal(schedule.startDelay, 0);
  assert.ok(Math.abs(schedule.fileOffset - 2.868) < 1e-9);
  assert.equal(schedule.fadeIn, MID_FILE_FADE_IN, 'mid-file start gets the short fade');
  assert.ok(schedule.fadeIn <= .35);
  assert.ok(Math.abs(schedule.dropAtSequenceTime - 28.132) < 1e-9);
  assert.equal(schedule.aligned, true);
});

test('legacy: dropTime null keeps the old immediate start and fade-in', () => {
  const schedule = computeMusicSchedule({ musicStartAt: 0, landingAt: 28.132, dropTime: null, fadeIn: 4 });
  assert.equal(schedule.mode, 'legacy');
  assert.equal(schedule.startDelay, 0);
  assert.equal(schedule.fileOffset, 0);
  assert.equal(schedule.fadeIn, 4);
  assert.equal(schedule.dropAtSequenceTime, null);
  assert.equal(schedule.aligned, false);
});

test('fileOffset beyond the file duration falls back safely and reports unaligned', () => {
  const schedule = computeMusicSchedule({
    musicStartAt: 0, landingAt: 28.132, dropTime: 31.0, fadeIn: 4, duration: 2
  });
  assert.equal(schedule.mode, 'fallback');
  assert.equal(schedule.startDelay, 0);
  assert.equal(schedule.fileOffset, 0);
  assert.equal(schedule.fadeIn, 4);
  assert.equal(schedule.aligned, false);
  assert.equal(schedule.dropAtSequenceTime, null);
  assert.match(schedule.reason, /duration/);
});

test('dropTime beyond the file duration also falls back safely', () => {
  const schedule = computeMusicSchedule({
    musicStartAt: 0, landingAt: 28.132, dropTime: 31.0, fadeIn: 4, duration: 20
  });
  assert.equal(schedule.mode, 'fallback');
  assert.equal(schedule.fileOffset, 0);
  assert.equal(schedule.aligned, false);
});

test('synced WebAudio scheduling uses AudioBufferSourceNode.start(when, offset) and audio clock', async () => {
  // Synthetic in-memory signal: 100 s of silence metadata (a real Float32Array).
  const sampleRate = 48000;
  const seconds = 100;
  const signal = new Float32Array(sampleRate).fill(0);
  const params = [];
  const makeParam = (value = 0) => {
    const param = { value, events: [] };
    param.setValueAtTime = (v, t) => { param.events.push(['set', v, t]); param.value = v; };
    param.linearRampToValueAtTime = (v, t) => { param.events.push(['ramp', v, t]); };
    param.cancelScheduledValues = t => { param.events.push(['cancel', t]); };
    param.setTargetAtTime = (v, t) => { param.events.push(['target', v, t]); };
    params.push(param);
    return param;
  };
  const makeNode = value => ({ gain: makeParam(value), connect() { return this; }, disconnect() {} });
  const sources = [];
  const ctx = {
    state: 'running',
    currentTime: 100,
    destination: {},
    createGain: () => makeNode(1),
    createBiquadFilter: () => ({ frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return this; }, disconnect() {} }),
    createDelay: () => ({ delayTime: makeParam(0), connect() { return this; }, disconnect() {} }),
    decodeAudioData: async () => ({
      duration: seconds, sampleRate, length: seconds * sampleRate,
      numberOfChannels: 1, getChannelData: () => signal
    }),
    resume: async () => {},
    createBufferSource: () => {
      const source = {
        buffer: null, loop: false,
        connect(destination) { this.destination = destination; return destination; },
        start(when, offset) { this.startedAt = when; this.offset = offset; sources.push(this); },
        stop(when) { this.stoppedAt = when; }
      };
      return source;
    }
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) });
  try {
    const music = createOpeningMusic({
      getContext: () => ctx,
      src: '/synthetic.wav',
      durations: { PHONE_FOCUS: 13 },
      dropTime: 31.0,
      syncMark: 'contact',
      landingAt: 28.132,
      volume: .5,
      fadeIn: 4,
      fadeOut: 6
    });
    music.onState({ state: 'CITY_ESTABLISHING' });
    // Let fetch/decode settle.
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(sources.length, 1);
    assert.equal(sources[0].startedAt, 100, 'starts immediately (negative offset)');
    assert.ok(Math.abs(sources[0].offset - 2.868) < 1e-9, 'starts 2.868 s into the audio file');

    let elapsed = 0;
    const step = 1 / 60;
    while (elapsed < 28.3) {
      ctx.currentTime += step;
      elapsed += step;
      const delta = music.clockDelta(step);
      assert.ok(delta >= 0);
    }
    const measured = music.debug().measuredAtMark;
    assert.ok(measured, 'contact mark measured');
    assert.ok(Math.abs(measured.audioPosition - 31.0) < 1e-6,
      `expected audio position 31.0 at contact, got ${measured.audioPosition}`);
    assert.ok(Math.abs(measured.error) < 1e-6);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('late decode catches up to keep the drop on the contact mark', async () => {
  const sampleRate = 48000;
  const signal = new Float32Array(256).fill(0);
  const makeParam = (value = 0) => ({
    value,
    setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {},
    setTargetAtTime() {}
  });
  const makeNode = value => ({ gain: makeParam(value), connect() { return this; }, disconnect() {} });
  const sources = [];
  const ctx = {
    state: 'running', currentTime: 0, destination: {},
    createGain: () => makeNode(1),
    createBiquadFilter: () => ({ frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return this; }, disconnect() {} }),
    createDelay: () => ({ delayTime: makeParam(0), connect() { return this; }, disconnect() {} }),
    decodeAudioData: async () => ({ duration: 100, sampleRate, length: 48000 * 100, numberOfChannels: 1, getChannelData: () => signal }),
    resume: async () => {},
    createBufferSource: () => {
      const source = {
        connect(destination) { this.destination = destination; return destination; },
        start(when, offset) { this.startedAt = when; this.offset = offset; sources.push(this); },
        stop() {}
      };
      return source;
    }
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) });
  try {
    const music = createOpeningMusic({
      getContext: () => ctx, src: '/synthetic.wav', durations: { PHONE_FOCUS: 13 },
      dropTime: 31.0, syncMark: 'contact', landingAt: 28.132, volume: .5, fadeIn: 4, fadeOut: 6
    });
    music.onState({ state: 'CITY_ESTABLISHING' });
    // Simulate 0.5 s of decode latency before the buffer resolves.
    ctx.currentTime = 0.5;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(sources.length, 1);
    assert.equal(sources[0].startedAt, 0.5);
    assert.ok(Math.abs(sources[0].offset - (2.868 + 0.5)) < 1e-9, 'skips ahead to stay aligned');
    // Audio position at sequence 28.132 is still 31.0.
    ctx.currentTime = 28.132;
    assert.ok(Math.abs(music.audioPosition() - 31.0) < 1e-9);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the synced track starts downloading when created, before the cutscene begins', async () => {
  // Playtest: loaded on the first state change, the ~5 MB song began seconds late.
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => { requested.push(url); return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) }; };
  try {
    createOpeningMusic({ getContext: () => null, src: '/song.mp3', durations: {}, dropTime: 31, landingAt: 28, fadeIn: 4 });
    assert.deepEqual(requested, ['/song.mp3'], 'fetched at construction, no AudioContext needed');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the film holds at its start while the song loads, then both start together', async () => {
  const makeParam = (value = 0) => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  const sources = [];
  const ctx = {
    state: 'running', currentTime: 10, destination: {},
    createGain: () => ({ gain: makeParam(1), connect() { return this; }, disconnect() {} }),
    createBiquadFilter: () => ({ frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return this; }, disconnect() {} }),
    createDelay: () => ({ delayTime: makeParam(0), connect() { return this; }, disconnect() {} }),
    decodeAudioData: async () => ({ duration: 100, sampleRate: 48000, length: 4800000, numberOfChannels: 1, getChannelData: () => new Float32Array(8) }),
    resume: async () => {},
    createBufferSource: () => ({ connect(d) { return d; }, start(when, offset) { this.startedAt = when; this.offset = offset; sources.push(this); }, stop() {} })
  };
  const originalFetch = globalThis.fetch;
  let release;
  const arrived = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async () => { await arrived; return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) }; };
  try {
    const music = createOpeningMusic({
      getContext: () => ctx, src: '/song.mp3', durations: { PHONE_FOCUS: 13 },
      dropTime: 31.0, syncMark: 'contact', landingAt: 28.132, volume: .5, fadeIn: 4, fadeOut: 6
    });
    music.onState({ state: 'CITY_ESTABLISHING' });
    // 3 s of download: the film clock does not advance.
    let film = 0;
    for (let i = 0; i < 180; i++) { ctx.currentTime += 1 / 60; film += music.clockDelta(1 / 60); }
    assert.equal(film, 0, 'held at the start while loading');
    release();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(sources.length, 1);
    assert.ok(Math.abs(sources[0].offset - 2.868) < 1e-9, 'starts at its scheduled point, no catch-up skip');
    ctx.currentTime += .5;
    assert.ok(Math.abs(music.clockDelta(.5) - .5) < 1e-6, 'film runs once the song plays');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
