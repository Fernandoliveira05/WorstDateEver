import { outputContext } from '../game-audio.js';
// Tiny procedural soundtrack engine. No external audio files: each venue gets
// a deterministic, low-volume loop plus a room-tone layer. The scheduler is
// driven by the venue tick so it stops cleanly when the date ends.
//
// The output is routed through the catalog's layer bus (diegetic for radios and
// jukeboxes, nondiegetic for score) so music obeys the same ducking rules as
// every other cue.
import { categoryBus, createSpatialEmitter, disposeSpatialContext, layerBus, loadAudioBuffer, registerSpatialContext } from '../audio-design.mjs';

export const VENUE_SONGS = {
  picnic: {
    tempo: 104, key: 60, scale: [0, 2, 4, 7, 9, 12], wave: 'triangle',
    bassWave: 'sine', progression: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]],
    pattern: [0, 2, 4, 2, 5, 4, 2, 0, 1, 3, 5, 3, 4, 2, 1, 0],
    pulse: 104, color: 'park'
  },
  sushi: {
    tempo: 72, key: 62, scale: [0, 3, 5, 7, 10, 12], wave: 'sawtooth',
    bassWave: 'triangle', progression: [[0, 3, 7], [5, 8, 12], [3, 7, 10], [0, 3, 7]],
    pattern: [0, 2, 1, 3, 0, 4, 3, 1, 0, 2, 4, 3, 1, 0, 2, 1],
    pulse: 72, color: 'lantern'
  },
  bistro: {
    tempo: 92, key: 60, scale: [0, 2, 3, 5, 7, 9, 10, 12], wave: 'triangle',
    bassWave: 'sine', progression: [[0, 4, 7, 11], [9, 12, 16, 19], [2, 5, 9, 12], [7, 11, 14, 17]],
    pattern: [0, 3, 4, 2, 5, 4, 6, 3, 1, 4, 5, 3, 6, 2, 4, 1],
    pulse: 92, color: 'wine'
  },
  bar: {
    tempo: 120, key: 57, scale: [0, 3, 5, 7, 10, 12], wave: 'square',
    bassWave: 'triangle', progression: [[0, 3, 7], [0, 5, 8], [3, 7, 10], [5, 8, 12]],
    pattern: [0, 2, 3, 2, 4, 3, 5, 4, 2, 3, 4, 5, 3, 2, 1, 0],
    pulse: 120, color: 'neon'
  }
};

export function songFor(venueId) {
  return VENUE_SONGS[venueId] ?? VENUE_SONGS.bistro;
}

const midi = note => 440 * 2 ** ((note - 69) / 12);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const isDev = () => { try { return Boolean(import.meta.env?.DEV); } catch { return false; } };

/**
 * Maps the date's relationship state (interest / awkwardness / patience /
 * safety, each 0..100 from src/date/session-core.mjs) to a music state.
 *
 * The result drives four cheap, continuously-gained layers plus an overall
 * brightness/level:
 * - warmth:      high interest  -> a fuller, warmer pad
 * - dissonance:  awkwardness    -> a sparse, dissonant rub (near-silence at 0)
 * - tension:     low patience   -> a tense off-beat rhythm
 * - drone:       low safety     -> an uneasy low drone
 *
 * Pure and side-effect free, so the mapping is unit-testable without Web Audio.
 */
export function relationshipToFeeling(relationship = {}) {
  const pick = (key, fallback) => {
    const value = Number(relationship?.[key]);
    return Number.isFinite(value) ? clamp(value, 0, 100) : fallback;
  };
  const interest = pick('interest', 42);
  const awkwardness = pick('awkwardness', 24);
  const patience = pick('patience', 58);
  const safety = pick('safety', 65);

  const warmth = interest / 100;
  const dissonance = awkwardness / 100;
  const tension = 1 - patience / 100;
  const drone = 1 - safety / 100;

  // Engagement brightens and sustains; fear/awkwardness darken and duck.
  const cutoff = clamp(18000 + warmth * 1200 - dissonance * 7000 - drone * 5000, 900, 18000);
  const level = clamp(0.55 + warmth * 0.45 - dissonance * 0.35, 0.15, 1);

  return { interest, awkwardness, patience, safety, warmth, dissonance, tension, drone, cutoff, level };
}

export function createVenueMusic(venueId, {
  reduced = false, layer = 'nondiegetic', position = null, anchor = null, spatial = null,
  files = [], label = null, contextFactory = null
} = {}) {
  const song = songFor(venueId);
  let context, master, compressor, delay, feedback, ambientGain, noise, fileGain;
  let damp, fileGeneration = 0;
  const scheduled = new Set();
  let feelFilter, feelLevel = 1;
  let horrorCutoff = 18000;
  let mood = relationshipToFeeling();
  let moodCutoff = 18000, moodLevel = 1;
  let emotionGains = null, droneOsc = null, warmthOscs = [];
  let emitter = null, emitterPosition = position;
  const emitterMode = spatial ?? (layer === 'diegetic' && (position || anchor) ? 'emitter' : 'head');
  let running = false, nextStep = 0, nextTime = 0, step = 0, ambientTimer = 0;
  let ducked = false, seed = 0x9e3779b9;
  let fileNode = null, fileIndex = 0, fileState = files.length ? 'idle' : 'off';
  const tracks = files.filter(source => typeof source === 'string' && source.startsWith('file:'));

  const random = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) / 0xffffffff);
  };

  function build() {
    if (context) return true;
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    context = contextFactory ? contextFactory() : Audio ? new Audio() : null;
    if (!context) return false;
    registerSpatialContext(context);
    compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    master = context.createGain();
    master.gain.value = 0;
    fileGain = context.createGain();
    fileGain.gain.value = 1;
    fileGain.connect(master);
    delay = context.createDelay(1.2);
    delay.delayTime.value = song.color === 'park' ? .19 : .23;
    feedback = context.createGain();
    feedback.gain.value = .16;
    damp = context.createBiquadFilter();
    damp.type = 'lowpass'; damp.frequency.value = 2200;
    delay.connect(damp).connect(feedback).connect(delay);
    master.connect(compressor);
    // Diegetic music (jukebox/radio) comes from a point in the room; score
    // without a source stays head-locked on the nondiegetic bus.
    if (emitterMode === 'emitter') {
      emitter = createSpatialEmitter(context, {
        position: emitterPosition, mode: 'emitter', category: 'radio'
      });
    }
    const bus = categoryBus(context, 'music', layer) ?? layerBus(context, layer) ?? context.destination;
    // The horror director can darken/duck the whole song without cutting it;
    // the filter is transparent (18 kHz, unity) until setFeeling() is called.
    feelFilter = context.createBiquadFilter();
    feelFilter.type = 'lowpass';
    feelFilter.frequency.value = 18000;
    if (emitter) {
      compressor.connect(feelFilter);
      feelFilter.connect(emitter.panner);
      emitter.panner.connect(bus);
    } else {
      compressor.connect(feelFilter);
      feelFilter.connect(bus);
    }
    master.connect(delay);
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    ambientGain = context.createGain();
    ambientGain.gain.value = 0;
    ambientGain.connect(master);
    // Emotion layers driven by the date's relationship. Each is a cheap
    // continuous voice; amplitude follows setRelationship() with a slow ramp.
    emotionGains = {
      warmth: context.createGain(),
      dissonance: context.createGain(),
      tension: context.createGain(),
      drone: context.createGain()
    };
    for (const gain of Object.values(emotionGains)) { gain.gain.value = 0; gain.connect(master); }
    droneOsc = context.createOscillator();
    droneOsc.type = 'sine';
    droneOsc.frequency.value = midi(song.key - 24);
    droneOsc.connect(emotionGains.drone);
    droneOsc.start();
    warmthOscs = [0, 1, 2].map(() => {
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = midi(song.key - 12);
      osc.connect(emotionGains.warmth);
      osc.start();
      return osc;
    });
    return true;
  }

  function trackScheduled(source, ...nodes) {
    const cleanup = () => {
      scheduled.delete(stop);
      for (const node of [source, ...nodes]) node.disconnect();
    };
    const stop = () => {
      try { source.stop(); } catch { /* already ended */ }
      cleanup();
    };
    scheduled.add(stop);
    source.onended = cleanup;
  }

  function tone(time, frequency, duration, wave = song.wave, level = .045, cutoff = 1800, pan = 0) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    const panner = context.createStereoPanner();
    osc.type = wave;
    osc.frequency.setValueAtTime(frequency, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, time);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    panner.pan.value = pan;
    osc.connect(gain).connect(filter).connect(panner).connect(master);
    if (song.color !== 'neon') filter.connect(delay);
    osc.start(time);
    osc.stop(time + duration + .03);
    trackScheduled(osc, gain, filter, panner);
  }

  function hit(time, kind) {
    const src = context.createBufferSource();
    src.buffer = noise;
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    const panner = context.createStereoPanner();
    filter.type = kind === 'kick' ? 'lowpass' : 'bandpass';
    filter.frequency.value = kind === 'kick' ? 95 : kind === 'brush' ? 1800 : 5200;
    filter.Q.value = kind === 'kick' ? .7 : 1.2;
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(kind === 'kick' ? .10 : .028, time + .006);
    gain.gain.exponentialRampToValueAtTime(.0001, time + (kind === 'kick' ? .20 : .075));
    panner.pan.value = kind === 'brush' ? .18 : 0;
    src.connect(filter).connect(gain).connect(panner).connect(master);
    src.start(time);
    src.stop(time + .24);
    trackScheduled(src, filter, gain, panner);
  }

  function ambient(time = context.currentTime) {
    const src = context.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = song.color === 'park' ? 'bandpass' : 'lowpass';
    filter.frequency.value = song.color === 'park' ? 620 : song.color === 'neon' ? 280 : 420;
    filter.Q.value = song.color === 'park' ? .34 : .7;
    const gain = context.createGain();
    gain.gain.value = reduced ? .006 : song.color === 'park' ? .014 : .010;
    src.connect(filter).connect(gain).connect(ambientGain);
    src.start(time);
    ambientNodes.push({ src, filter, gain });
  }

  let ambientNodes = [];

  /** Short enveloped oscillator into an arbitrary output (emotion layers). */
  function burst(time, frequency, duration, wave, level, cutoff, output, pan = 0) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    const panner = context.createStereoPanner();
    osc.type = wave;
    osc.frequency.setValueAtTime(frequency, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, time);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0001, level), time + .018);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    panner.pan.value = pan;
    osc.connect(gain).connect(filter).connect(panner).connect(output);
    osc.start(time);
    osc.stop(time + duration + .03);
    trackScheduled(osc, gain, filter, panner);
  }

  /** Sparse dissonant rub that rises with awkwardness. */
  function emotionDissonance(time) {
    if (!emotionGains || mood.dissonance <= .02) return;
    const note = song.key + song.scale[step % song.scale.length];
    burst(time, midi(note + 1), .5, 'sawtooth', .06, 900, emotionGains.dissonance, -.18);
  }

  /** Tense off-beat pulse that rises as patience falls. */
  function emotionTension(time) {
    if (!emotionGains || mood.tension <= .02) return;
    const src = context.createBufferSource();
    src.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 800;
    const gain = context.createGain();
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(.07, time + .006);
    gain.gain.exponentialRampToValueAtTime(.0001, time + .09);
    src.connect(filter).connect(gain).connect(emotionGains.tension);
    src.start(time);
    src.stop(time + .11);
    trackScheduled(src, filter, gain);
  }

  /** Retunes the soft warmth pad to the current chord (octave down). */
  function retuneWarmth(chord, time) {
    if (!warmthOscs || !warmthOscs.length) return;
    warmthOscs.forEach((osc, index) => {
      const interval = chord[index % chord.length] ?? chord[0];
      osc.frequency.setTargetAtTime(midi(song.key + interval - 12), time, .4);
    });
  }

  function scheduleStep(time) {
    const bar = Math.floor(step / 16) % song.progression.length;
    const chord = song.progression[bar];
    const noteIndex = song.pattern[step % 16];
    if (song.color === 'park' && step % 16 === 0) {
      const root = song.key + chord[0];
      tone(time, midi(root), 1.5, 'sine', .028, 800, -.15);
      tone(time + .01, midi(root + chord[1]), 1.35, 'sine', .018, 900, .15);
    }
    if (song.color === 'sushi' && step % 8 === 0)
      tone(time, midi(song.key + chord[0] - 12), 1.7, 'triangle', .026, 520, 0);
    if (song.color === 'bistro' && step % 8 === 0)
      tone(time, midi(song.key + chord[0] - 12), 1.2, 'sine', .032, 620, -.1);
    if (song.color === 'neon' && step % 4 === 0)
      tone(time, midi(song.key + chord[0] - 12), .42, 'triangle', .05, 480, 0);
    const melody = song.key + song.scale[noteIndex % song.scale.length] + (step % 32 < 16 ? 12 : 0);
    const level = song.color === 'neon' ? .035 : song.color === 'sushi' ? .026 : .027;
    if (song.color === 'park') {
      if (step % 2 === 0) tone(time, midi(melody), .32, 'triangle', level, 2600, -.18);
    } else if (song.color === 'sushi') {
      if (step % 4 === 0 || random() > .57)
        tone(time, midi(melody), .55, 'sawtooth', level, 1200, .12);
    } else if (song.color === 'bistro') {
      if (step % 2 === 0) tone(time, midi(melody), .38, 'triangle', level, 1500, .08);
      if (step % 8 === 4) tone(time, midi(melody + 4), .26, 'sine', level * .8, 1800, -.14);
    } else {
      if (step % 2 === 0) tone(time, midi(melody), .24, 'square', level * .9, 1500, .08);
      if (step % 8 === 6) tone(time, midi(melody + 7), .20, 'square', level * .7, 1300, -.12);
    }
    if (step % 4 === 0) hit(time, song.color === 'neon' ? 'kick' : 'brush');
    if (step % 8 === 2 || step % 8 === 6) hit(time, 'brush');
    // Emotion layers (date relationship). All cheap and gated by their gains.
    if (step % 8 === 0 && mood.warmth > .02) retuneWarmth(chord, time);
    if (step % 8 === 4) emotionDissonance(time);
    if (step % 2 === 1) emotionTension(time);
  }

  function levelTarget(duckedNow = ducked) {
    if (fileState === 'playing' || fileState === 'loading')
      return duckedNow ? (reduced ? .07 : .10) : (reduced ? .20 : .40);
    return duckedNow ? .030 : reduced ? .035 : .085;
  }

  function applyLevel(immediate = false) {
    if (!context || !master) return;
    const target = levelTarget() * feelLevel * moodLevel;
    if (immediate) {
      master.gain.setTargetAtTime(Math.max(.0001, target), context.currentTime, .16);
    } else master.gain.setTargetAtTime(target, context.currentTime, .16);
  }

  function applyFilter() {
    if (!context || !feelFilter) return;
    const cutoff = clamp(Math.min(horrorCutoff, moodCutoff), 350, 18000);
    feelFilter.frequency.setTargetAtTime(cutoff, context.currentTime, .35);
  }

  /**
   * Licensed track playback. The file goes through the same compressor and
   * spatial emitter as the procedural score, so ducking and radio position
   * keep working. Two files per venue advance when a track ends; if the
   * network/decode fails the procedural engine takes over.
   */
  function startFile() {
    if (!tracks.length || fileState === 'failed' || !context) return false;
    const source = tracks[fileIndex % tracks.length];
    fileState = 'loading';
    applyLevel();
    const generation = ++fileGeneration;
    loadAudioBuffer(context, source).then(buffer => {
      if (!running || generation !== fileGeneration) return;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.loop = tracks.length === 1;
      node.connect(fileGain);
      node.start();
      fileNode = node;
      fileState = 'playing';
      applyLevel(true);
      node.onended = () => {
        node.disconnect();
        if (!running || fileNode !== node) return;
        fileNode = null;
        fileIndex = (fileIndex + 1) % tracks.length;
        startFile();
      };
    }).catch(error => {
      if (!running || generation !== fileGeneration) return;
      fileState = 'failed';
      applyLevel(true);
      if (isDev()) console.debug?.('[venue-music] faixa indisponível, usando síntese', source,
        error?.message ?? error);
    });
    return true;
  }

  function stopFile() {
    fileGeneration++;
    if (!fileNode) return;
    try { fileNode.stop(); } catch { /* already stopped */ }
    try { fileNode.disconnect(); } catch { /* noop */ }
    fileNode = null;
  }

  function schedule() {
    if (!running || !context || context.state !== 'running') return;
    if (fileState === 'loading' || fileState === 'playing') return;
    const horizon = context.currentTime + .18;
    if (nextTime < context.currentTime) nextTime = context.currentTime + .02;
    while (nextTime < horizon) {
      scheduleStep(nextTime);
      nextTime += 60 / song.tempo / 2;
      step = (step + 1) % 32;
    }
    ambientTimer -= .18;
    if (ambientTimer <= 0 && !ambientNodes.length) {
      ambientTimer = 5.5;
      ambient(context.currentTime + .05);
    }
  }

  return {
    start() {
      if (!build()) return false;
      if (running) {
        if (context.state === 'suspended') void context.resume().catch(() => {});
        return true;
      }
      running = true;
      const resume = context.state === 'suspended' ? context.resume() : Promise.resolve();
      void resume.catch(() => {});
      nextTime = context.currentTime + .05;
      step = 0; ambientTimer = .1;
      master.gain.cancelScheduledValues(context.currentTime);
      master.gain.setValueAtTime(.0001, context.currentTime);
      if (tracks.length) {
        fileState = 'loading';
        master.gain.exponentialRampToValueAtTime(levelTarget(), context.currentTime + 1.1);
        startFile();
      } else {
        master.gain.exponentialRampToValueAtTime(reduced ? .035 : .085, context.currentTime + 1.1);
        ambient(context.currentTime);
      }
      return true;
    },
    tick(dt, { duck = false } = {}) {
      if (!running) return;
      if (duck !== ducked) {
        ducked = duck;
        applyLevel();
      }
      schedule();
    },
    stop() {
      if (!running) return;
      running = false;
      stopFile();
      for (const stop of scheduled) stop();
      fileState = tracks.length ? 'idle' : 'off';
      if (context) master.gain.setTargetAtTime(.0001, context.currentTime, .25);
      for (const node of ambientNodes) {
        try { node.src.stop(); } catch { /* already stopped */ }
        node.src.disconnect(); node.filter.disconnect(); node.gain.disconnect();
      }
      ambientNodes = [];
    },
    get state() {
      return {
        running, ducked, context: context?.state ?? 'absent', song: song.color,
        spatial: emitter ? 'emitter' : emitterMode,
        file: fileState, track: tracks[fileIndex % Math.max(1, tracks.length)] ?? null,
        label
      };
    },
    setEmitter(position) {
      emitterPosition = position ?? emitterPosition;
      if (emitter && position) emitter.setPosition(position);
      return this;
    },
    /**
     * Scene feeling from the HorrorAudioDirector: `cutoff` darkens the song
     * as tension rises, `level` ducks it under stingers/voices. Both ramp
     * slowly so the music never cuts on a state change. The date's own
     * relationship state (see setRelationship) folds into the same filter.
     */
    setFeeling({ cutoff = 18000, level = 1 } = {}) {
      feelLevel = clamp(Number(level) || 0, 0, 1);
      horrorCutoff = clamp(Number(cutoff) || 18000, 350, 18000);
      if (context && feelFilter) {
        applyFilter();
        applyLevel();
      }
      return this;
    },
    /**
     * Date relationship -> music. Called with the live session state; the four
     * layer gains ramp over ~0.6 s so nothing pops, and the overall cutoff and
     * level fold into the same filter the horror director uses.
     */
    setRelationship(relationship = {}) {
      mood = relationshipToFeeling(relationship);
      moodCutoff = mood.cutoff;
      moodLevel = mood.level;
      if (context) {
        const at = context.currentTime;
        if (emotionGains) {
          emotionGains.warmth.gain.setTargetAtTime(mood.warmth * .045, at, .6);
          emotionGains.dissonance.gain.setTargetAtTime(mood.dissonance * .045, at, .6);
          emotionGains.tension.gain.setTargetAtTime(mood.tension * .045, at, .6);
          emotionGains.drone.gain.setTargetAtTime(mood.drone * .055, at, .6);
        }
        applyFilter();
        applyLevel();
      }
      return this;
    },
    get feeling() {
      return { cutoff: feelFilter?.frequency?.value ?? 18000, level: feelLevel };
    },
    get emotion() {
      return {
        mood: { ...mood },
        gains: emotionGains
          ? Object.fromEntries(Object.entries(emotionGains).map(([name, gain]) => [name, gain.gain.value]))
          : null
      };
    },
    dispose() {
      this.stop();
      emitter?.disconnect();
      emitter = null;
      for (const osc of [droneOsc, ...warmthOscs]) {
        if (!osc) continue;
        try { osc.stop(); } catch { /* already stopped */ }
        osc.disconnect();
      }
      for (const node of [master, compressor, delay, feedback, damp, ambientGain, feelFilter,
        fileGain, ...Object.values(emotionGains ?? {})]) node?.disconnect();
      if (context && !contextFactory) {
        disposeSpatialContext(context);
        void context.close().catch(() => {});
      }
      droneOsc = null;
      warmthOscs = [];
      emotionGains = null;
      context = undefined;
    }
  };
}
