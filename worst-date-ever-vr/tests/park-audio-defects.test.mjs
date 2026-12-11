import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_AUDIO_CATALOG, cueSpatial } from '../src/audio-design.mjs';
import {
  createInteractionAudioSubscriber, INTERACTION_EVENT_TYPES
} from '../src/interaction/interaction-audio-bus.mjs';
import {
  SAMPLE_CATALOG, sampleBankFiles, sampleFileSource
} from '../src/interaction/sample-library.mjs';
import { departureCueFor } from '../src/date/departure-cue.mjs';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { installInteractionAudio } from '../src/interaction/audio-wiring.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalog = DEFAULT_AUDIO_CATALOG;
const layout = JSON.parse(readFileSync(root + 'content/shared/park-layout.json', 'utf8'));

/**
 * Read the Vorbis identification header from the first Ogg page. Its layout is
 * 0x01 + "vorbis" + version:u32 + channels:u8 + sampleRate:u32, all
 * little-endian. No ffprobe dependency, so the test is fast and portable.
 */
function oggHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(8192);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    const magic = buffer.indexOf(Buffer.from([1, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]));
    assert.ok(magic >= 0, `${path} has a Vorbis identification header`);
    assert.ok(magic + 16 <= read, `${path} header is complete`);
    return {
      channels: buffer[magic + 11],
      sampleRate: buffer.readUInt32LE(magic + 12)
    };
  } finally {
    closeSync(fd);
  }
}

function assertMono(file, label) {
  const path = root + 'public/' + sampleFileSource(file).slice('file:'.length);
  assert.ok(existsSync(path), `${label} file exists: ${file}`);
  const header = oggHeader(path);
  assert.equal(header.channels, 1, `${label} is mono: ${file}`);
  assert.equal(header.sampleRate, 48000, `${label} is 48 kHz: ${file}`);
}

test('every picnic positional ambience source is a real mono 48 kHz loop', () => {
  const entries = catalog.ambience.picnic;
  let positional = 0;
  for (const entry of entries) {
    const emitters = Array.isArray(entry.emitters) ? entry.emitters : [];
    const spatial = cueSpatial(entry, {
      section: 'ambience', layer: entry.layer ?? 'diegetic', hasPosition: Boolean(entry.position)
    });
    if (spatial !== 'emitter') continue;
    for (const emitter of emitters.length ? emitters : [entry]) {
      const cue = emitter.cue && typeof emitter.cue === 'object' ? emitter.cue : entry;
      positional++;
      assert.ok(cue.sample, `positional cue has a recorded bank: ${emitter.anchor ?? cue.notes}`);
      for (const file of sampleBankFiles(SAMPLE_CATALOG, cue.sample))
        assertMono(file, `${emitter.anchor ?? cue.sample} loop`);
    }
  }
  assert.ok(positional >= 4, 'birds, visitors, traffic and joggers are positional');
});

test('the picnic config has no child anchor, label or audio slot', () => {
  const picnic = JSON.stringify(catalog.ambience.picnic);
  for (const word of ['crian', 'child', 'kid'])
    assert.ok(!picnic.toLowerCase().includes(word), `no ${word} audio slot in picnic ambience`);
  const anchors = JSON.stringify(layout.ambienceAnchors ?? []);
  for (const word of ['crian', 'child', 'kid'])
    assert.ok(!anchors.toLowerCase().includes(word), `no ${word} anchor in park-layout`);
  assert.ok(!catalog.ambience.picnic.some(entry => entry.source === 'todo'),
    'every picnic bed/emitter has a real source');
});

test('bus handles the swallow event at the drinker mouth', () => {
  assert.ok(INTERACTION_EVENT_TYPES.includes('swallow'));
  const gestures = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0, onGesture: gesture => gestures.push(gesture)
  });
  const result = subscriber.handle('swallow', {
    objectId: 'picnic_kombucha', amount: .028, point: [.2, 1.35, .7]
  }, 1.25);
  assert.equal(result.type, 'swallow');
  assert.equal(result.cue, 'events.swallow');
  assert.deepEqual(result.position, [.2, 1.35, .7]);
  assert.ok(result.gain > .2, 'swallow is audible');
  assert.equal(gestures.length, 1);
  const cue = catalog.events.swallow;
  assert.equal(cue.sample, 'liquid.swallow');
  assert.equal(cueSpatial(cue, { section: 'events', layer: 'diegetic', hasPosition: true }), 'object');
});

test('bus handles throw with a speed-scaled whoosh cue', () => {
  const gestures = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0, onGesture: gesture => gestures.push(gesture)
  });
  const slow = subscriber.handle('throw', {
    objectId: 'park-strawberry', material: 'produce', speed: 2.2, point: [0, 1, 1]
  }, 1);
  const fast = subscriber.handle('throw', {
    objectId: 'park-strawberry', material: 'produce', speed: 7.5, point: [0, 1, 1]
  }, 2);
  assert.equal(slow.cue, 'events.throw');
  assert.equal(fast.cue, 'events.throw');
  assert.ok(fast.rate > slow.rate, 'faster throws sweep higher');
  assert.ok(fast.gain > slow.gain, 'faster throws are louder');
  assert.equal(gestures.length, 2);
  assert.equal(catalog.events.throw.sample, 'throw.whoosh');
  assert.equal(cueSpatial(catalog.events.throw,
    { section: 'events', layer: 'diegetic', hasPosition: true }), 'object');
  for (const file of sampleBankFiles(SAMPLE_CATALOG, 'throw.whoosh'))
    assertMono(file, 'throw whoosh');
});

test('the installed audio layer plays the throw and swallow cues positionally', () => {
  const played = [];
  const design = {
    catalog,
    playCue(cue, options) { played.push({ cue, options }); return true; },
    preloadSamples() {}, registerSynth() {}
  };
  const events = createInteractionEvents();
  const audio = installInteractionAudio({ events, context: null, design, now: () => 1 });
  audio.attachBus(events);
  events.emit('throw', { objectId: 'park-strawberry', speed: 5, point: [0, 1, .4] });
  events.emit('swallow', { objectId: 'picnic_kombucha', amount: .03, point: [.1, 1.3, .7] });
  assert.equal(played.length, 2);
  assert.equal(played[0].cue.sample, 'throw.whoosh');
  assert.equal(played[0].options.event, 'throw');
  assert.ok(played[0].options.rate > 1);
  assert.deepEqual(played[0].options.position, [0, 1, .4]);
  assert.equal(played[1].cue.sample, 'liquid.swallow');
  assert.equal(played[1].options.event, 'swallow');
  assert.deepEqual(played[1].options.position, [.1, 1.3, .7]);
  audio.dispose();
});

test('spatial:true in play options makes legacy relationship cues positional', () => {
  assert.equal(cueSpatial({ layer: 'diegetic', source: 'synth:venue' },
    { section: 'events', layer: 'diegetic', spatial: true }), 'object');
  assert.equal(cueSpatial({ layer: 'diegetic', source: 'synth:venue' },
    { section: 'events', layer: 'diegetic', spatial: false }), 'room');
});

test('picnic departure selects footstep audio while other venues keep the door cue', () => {
  assert.equal(departureCueFor({ picnic: true }), 'date_leaves_picnic');
  assert.equal(departureCueFor({ picnic: false }), 'date_leaves');
  assert.equal(departureCueFor({}), 'date_leaves');

  const picnic = catalog.events.date_leaves_picnic;
  assert.equal(picnic.sample, 'footsteps.grass-departure');
  assert.equal(cueSpatial(picnic,
    { section: 'events', layer: 'diegetic', hasPosition: true }), 'object');
  for (const file of sampleBankFiles(SAMPLE_CATALOG, picnic.sample))
    assertMono(file, 'departure footsteps');
  // The old cue is untouched for the indoor venues.
  assert.equal(catalog.events.date_leaves.sample, 'mechanism.door-close');
  assert.equal(catalog.events.date_leaves.volume, 0);
});

test('produce has its own impact bank and every produce object resolves to it', () => {
  for (const layer of ['soft', 'medium', 'hard']) {
    const files = sampleBankFiles(SAMPLE_CATALOG, `impact.produce.${layer}`);
    assert.ok(files.length >= 2, `impact.produce.${layer} has variations`);
    for (const file of files) assertMono(file, `produce ${layer}`);
  }
  for (const id of ['park-strawberry', 'park-banana', 'park-grapes', 'park-orange',
    'park-mango', 'park-papaya', 'picnic-produce']) {
    assert.equal(catalog.objects[id].material, 'produce', `${id} uses the produce material`);
    assert.ok(catalog.objects[id].hit, `${id} has an object hit cue`);
  }
  assert.ok(!sampleBankFiles(SAMPLE_CATALOG, 'impact.produce.medium')
    .some(file => /rustle/.test(file)), 'produce never falls back to a rustle');
});

test('the short impact banks stay under 300 ms and reject the old rustles', () => {
  // The metadata in the catalog is measured with ffmpeg at build time; the
  // runtime keeps the duration to bound the tail of cloth/paper/produce hits.
  for (const material of ['cloth', 'paper', 'produce']) {
    for (const layer of ['soft', 'medium', 'hard']) {
      for (const file of sampleBankFiles(SAMPLE_CATALOG, `impact.${material}.${layer}`)) {
        const meta = SAMPLE_CATALOG.files[file];
        assert.ok(meta.durationS <= .3, `${file} is a short impact (${meta.durationS}s)`);
        assert.ok(meta.durationS > .05, `${file} is not a click-only stub`);
      }
    }
  }
  for (const file of sampleBankFiles(SAMPLE_CATALOG, 'continuous.cloth'))
    assert.ok(file.includes('rustle'), `continuous cloth keeps the rustle: ${file}`);
});
