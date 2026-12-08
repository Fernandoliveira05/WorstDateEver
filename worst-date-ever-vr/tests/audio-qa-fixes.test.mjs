import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioDesign } from '../src/audio-design.mjs';
import { createPhysicsAudioRuntime } from '../src/interaction/audio-runtime.mjs';
import {
  createInteractionAudioSubscriber
} from '../src/interaction/interaction-audio-bus.mjs';
import {
  SAMPLE_CATALOG, impactSampleBanks
} from '../src/interaction/sample-library.mjs';
import { mapLid } from '../src/interaction/continuous-audio.mjs';
import { staticColliderProfile } from '../src/bedroom-physics.js';
import { interactableProfile } from '../src/interaction/profiles.mjs';

function parameter() {
  return {
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime(value) { this.value = value; }
  };
}

function audioNode() {
  return {
    connections: [],
    gain: parameter(), frequency: parameter(), Q: parameter(), delayTime: parameter(),
    threshold: parameter(), knee: parameter(), ratio: parameter(),
    attack: parameter(), release: parameter(),
    connect(target) { this.connections.push(target); return target; },
    disconnect() {}
  };
}

/** Minimal AudioContext for preload/ambience tests. */
function fakeContext() {
  const gains = [];
  return {
    currentTime: 0,
    state: 'running',
    sampleRate: 48000,
    destination: audioNode(),
    gains,
    decodeAudioData: async () => ({ duration: .5 }),
    createGain() { const node = audioNode(); gains.push(node); return node; },
    createBiquadFilter() { return audioNode(); },
    createDelay() { return audioNode(); },
    createBufferSource() {
      return {
        loop: false, buffer: null,
        playbackRate: parameter(),
        connect(target) { this.connections = [target]; return target; },
        disconnect() {},
        start() {}, stop() {}
      };
    }
  };
}

test('preloadSamples builds /assets/audio/sfx URLs and counts decode failures', async () => {
  const requested = [];
  const ctx = fakeContext();
  const design = createAudioDesign({
    context: ctx,
    fetchImpl: async url => {
      requested.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    }
  });
  const buffers = await design.preloadSamples('bedroom');
  assert.equal(buffers.length, 197, 'the bedroom scope preloads all 197 files');
  assert.equal(buffers.filter(Boolean).length, 197);
  assert.ok(requested.every(url => url.startsWith('/assets/audio/sfx/')),
    `unexpected URL: ${requested.find(url => !url.startsWith('/assets/audio/sfx/'))}`);
  assert.ok(!requested.some(url => /^\/\d+\//.test(url)), 'array index never becomes the URL base');
  assert.equal(design.stats.files, 197);
  assert.equal(design.stats.decoded, 197);
  assert.equal(design.stats.failed, 0);

  const failing = createAudioDesign({
    context: fakeContext(),
    fetchImpl: async () => ({ ok: false, status: 404 })
  });
  const failed = await failing.preloadSamples('bedroom');
  assert.equal(failed.filter(Boolean).length, 0);
  assert.equal(failing.stats.failed, 197);
  assert.equal(failing.stats.decoded, 0);
});

test('a continuous voice crossfades when the computed sample bank changes', () => {
  const started = [];
  const ctx = fakeContext();
  ctx.createBufferSource = () => {
    const source = {
      loop: false, buffer: null,
      playbackRate: parameter(),
      connect(target) { this.connections = [target]; return target; },
      disconnect() {},
      start() { started.push(this); },
      stop() {}
    };
    return source;
  };
  ctx.createPanner = () => audioNode();
  ctx.createDynamicsCompressor = () => audioNode();
  ctx.createConvolver = () => audioNode();
  ctx.createBuffer = (_, length) => ({ getChannelData: () => new Float32Array(length) });
  const design = {
    samples: SAMPLE_CATALOG,
    pickSample(bank) { return { bank, buffer: { bank }, gainDb: 0, file: bank }; }
  };
  const runtime = createPhysicsAudioRuntime({ context: ctx, design, output: audioNode() });
  runtime.playContinuous([{
    action: 'start', id: 'mug', kind: 'liquid',
    mapping: { liquidKind: 'slosh', gain: .2, rate: 1 }, targetGain: .2
  }]);
  assert.equal(started.length, 1);
  assert.equal(started[0].buffer.bank, 'continuous.liquid.slosh');
  runtime.playContinuous([{
    action: 'modulate', id: 'mug', kind: 'liquid',
    mapping: { liquidKind: 'drink', gain: .2, rate: 1 }, targetGain: .2
  }]);
  assert.equal(started.length, 2, 'drinking starts a new source');
  assert.equal(started[1].buffer.bank, 'continuous.liquid.drink');
  runtime.dispose();
});

test('drawer end stops pick open/close by travel direction and the lid has its own open bank', () => {
  const open = impactSampleBanks({
    play: true, kind: 'end-stop', objectId: 'wde_182', drawer: true,
    direction: 'open', material: 'wood'
  });
  assert.equal(open[0].bank, 'mechanism.drawer-open');
  const close = impactSampleBanks({
    play: true, kind: 'end-stop', objectId: 'wde_182', drawer: true,
    direction: 'close', material: 'wood'
  });
  assert.equal(close[0].bank, 'mechanism.drawer-close');
  const lid = impactSampleBanks({
    play: true, kind: 'lid-open', objectId: 'laptop-lid', material: 'plastic'
  });
  assert.equal(lid[0].bank, 'mechanism.laptop-lid-open');

  const opening = mapLid({ limitHit: true, direction: 'open', velocity: 1, angleDeg: 110 });
  assert.equal(opening.open.active, true);
  assert.equal(opening.close.active, false);
  const closing = mapLid({ limitHit: true, direction: 'close', velocity: -1, angleDeg: 0 });
  assert.equal(closing.close.active, true);
  assert.equal(closing.open.active, false);
});

test('rolling and cloth events drive continuous voices and stop cleanly', () => {
  const continuous = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0, onContinuous: message => continuous.push(message)
  });
  const rolling = subscriber.handle('rolling', {
    objectId: 'ball-1', angularSpeed: 24, radiusM: .03,
    material: 'plastic', surface: 'wood'
  }, 1);
  assert.equal(rolling.kind, 'rolling');
  assert.equal(rolling.active, true);
  assert.equal(continuous.at(-1).kind, 'rolling');
  assert.equal(continuous.at(-1).commands[0].action, 'start');

  subscriber.handle('rolling', { objectId: 'ball-1', active: false }, 1.2);
  assert.equal(continuous.at(-1).commands[0].targetGain, 0);

  const cloth = subscriber.handle('cloth', {
    objectId: 'wardrobe-shirt-1', speed: .8, massKg: .09, deformation: .5
  }, 2);
  assert.equal(cloth.kind, 'cloth');
  assert.equal(cloth.active, true);
  assert.equal(continuous.at(-1).commands[0].action, 'start');
  subscriber.handle('cloth', { objectId: 'wardrobe-shirt-1', active: false }, 2.2);
  assert.equal(continuous.at(-1).commands[0].targetGain, 0);
});

test('a scrape contract resolves a continuous scrape without retriggering impacts', () => {
  const continuous = [];
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0,
    onContinuous: message => continuous.push(message),
    onImpact: resolved => impacts.push(resolved)
  });
  const result = subscriber.handle('impact', {
    finish: 'scrape', objectId: 'desk-chair', material: 'wood', surface: 'wood',
    normalSpeed: .8, force: 14
  }, 1);
  assert.equal(result, null);
  assert.equal(impacts.length, 0);
  assert.equal(continuous.at(-1).kind, 'scrape');
  assert.equal(continuous.at(-1).mapping.active, true);
  assert.equal(continuous.at(-1).commands[0].action, 'start');
});

test('one break per object is played inside the 150 ms dedupe window', () => {
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0, onImpact: resolved => impacts.push(resolved)
  });
  const first = subscriber.handle('impact', {
    objectIdA: 'wde_78', materialA: 'ceramic', materialB: 'wood',
    normalSpeed: 8, massA: .23
  }, 1);
  assert.equal(first.play, true);
  assert.equal(first.break, true);
  const duplicate = subscriber.handle('break', {
    objectId: 'wde_78', material: 'ceramic', normalSpeed: 8
  }, 1.05);
  assert.equal(duplicate.play, false);
  assert.equal(duplicate.reason, 'break-dedupe');
  assert.equal(impacts.length, 1);
  const later = subscriber.handle('break', {
    objectId: 'wde_78', material: 'ceramic', normalSpeed: 8
  }, 1.3);
  assert.equal(later.play, true);
  assert.equal(impacts.length, 2);
});

test('the static desk collider is furniture (wood), not room structure (tile)', () => {
  const desk = {
    position: [1.27, .86, 2.96],
    shape: { size: [1.46, .08, .69] }
  };
  const floor = {
    position: [0, -.08, .55],
    shape: { size: [4.6, .16, 5.7] }
  };
  const wall = {
    position: [2.3, 1.45, .55],
    shape: { size: [.15, 2.9, 5.7] }
  };
  assert.equal(staticColliderProfile(desk), 'room-furnishing');
  assert.equal(staticColliderProfile(floor), 'room-structure');
  assert.equal(staticColliderProfile(wall), 'room-structure');
  assert.equal(staticColliderProfile({ ...desk, profileId: 'wardrobe' }), 'wardrobe');
  assert.equal(interactableProfile(staticColliderProfile(desk)).modules.PhysicsBody.material, 'wood');
});

test('ambience groups fade independently so night can crossfade over day', async () => {
  const ctx = fakeContext();
  const catalog = {
    ambience: {
      test: [{
        layer: 'diegetic',
        source: 'file:assets/audio/sfx/ambience/test.ogg',
        sample: 'ambience.night',
        volume: .4, loop: true, notes: 'teste'
      }]
    }
  };
  const design = createAudioDesign({
    context: ctx, catalog, samples: null,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  });
  const before = ctx.gains.length;
  const handle = design.startAmbience('test', {
    scaleFor: cue => cue.sample === 'ambience.night' ? 0 : 1
  });
  assert.ok(handle);
  await new Promise(resolve => setTimeout(resolve, 10));
  // busesFor creates five gains, then the cue gain, then the room gain.
  // The category bus is created lazily, so locate the cue gain by its value
  // instead of relying on an absolute offset in the fake context.
  const cueGain = ctx.gains.slice(before).filter(gain => gain.gain.value === 0).at(-1);
  assert.ok(cueGain, 'ambience cue gain exists');
  assert.equal(cueGain.gain.value, 0);
  assert.equal(handle.setGroupScale('ambience.night', 1, .4), 1);
  assert.ok(Math.abs(cueGain.gain.value - .4) < 1e-9);
  handle.stop();
});
