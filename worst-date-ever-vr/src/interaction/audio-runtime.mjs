/**
 * Web Audio glue for the pure audio modules.
 *
 * This is not a second audio system: it is the node graph that applies what
 * `physics-audio.mjs`, `continuous-audio.mjs`, `occlusion.mjs` and
 * `horror-director.mjs` decide. Cue selection and all thresholds stay in the
 * pure modules and in `content/shared/audio-design.json`; this file only
 * schedules oscillators/noise, panners, filters, convolution reverb and
 * `setTargetAtTime` ramps.
 *
 * Reference ideas adopted:
 * - Steam Audio direct effect: independent gain + frequency response per
 *   source, HRTF panner, per-room convolution, 0.1 s occlusion attack and
 *   0.3 s release.
 * - FMOD instruments: soft/medium/hard layers crossfaded with equal power,
 *   a parameter-driven continuous voice, scatterer variation passed in the
 *   resolved request.
 * - Half-Life: Alyx: heavy objects get a low sub layer; contents (liquid,
 *   loose items) are layered onto impacts/breaks.
 */
import { categoryBus, createAudioDesign, createSpatialEmitter, layerBus, peekAudioBuffer } from '../audio-design.mjs';
import {
  continuousSampleBank, horrorSampleBank, impactSampleBanks
} from './sample-library.mjs';
import {
  airAbsorption, computeOcclusion, reverbSpec, smoothOcclusionState
} from './occlusion.mjs';
import { automationFor } from './continuous-audio.mjs';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
function positionArray(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value.length >= 3 ? value.slice(0, 3).map(Number) : null;
  const x = Number(value.x), y = Number(value.y), z = Number(value.z);
  return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
}

function noiseBuffer(context, seconds = 2) {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x1234567;
  for (let index = 0; index < length; index++) {
    // Cheap deterministic white noise; the catalogue does the artistic work.
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    data[index] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

function generateImpulse(context, spec) {
  const duration = clamp(finite(spec?.durationS, .8), .12, 8);
  const length = Math.max(1, Math.floor(context.sampleRate * duration));
  const buffer = context.createBuffer(2, length, context.sampleRate);
  const decay = Math.exp(-6.907755 / Math.max(.05, finite(spec?.rt60S, .6))); // -60 dB after RT60
  const preDelay = Math.floor(context.sampleRate * clamp(finite(spec?.preDelayS, .01), 0, .2));
  const damping = clamp(finite(spec?.damping, .6), 0, .95);
  let previous = 0;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let seed = 0x9e3779b9 + channel * 7919;
    for (let index = preDelay; index < length; index++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      const white = ((seed >>> 0) / 0xffffffff) * 2 - 1;
      // One-pole low-pass gives the tail its air/material damping.
      previous = previous * damping + white * (1 - damping);
      data[index] = previous * Math.pow(decay, index / context.sampleRate);
    }
  }
  return buffer;
}

/** Mirrors the pure occluder for callers that only have a source distance. */
export function runtimeOcclusion({ sourceRoom, listenerRoom, doorOpen = 0, distanceM = 1, portal, catalog } = {}) {
  if (sourceRoom === listenerRoom) {
    const air = airAbsorption(distanceM, catalog);
    return { sameRoom: true, gain: 1, lowpassHz: air.lowpassHz, occlusion: 0 };
  }
  return computeOcclusion({ sourceRoom, listenerRoom, doorOpen, distanceM, portal, catalog });
}

export function listAudioDevices() {
  try {
    return globalThis.navigator?.mediaDevices?.enumerateDevices?.() ?? null;
  } catch { return null; }
}

/**
 * Creates the physics/continuous/occlusion graph for one AudioContext.
 * The graph is deliberately small: sources -> filter -> occlusion gain ->
 * HRTF panner -> master (dry) + generated room convolver (wet).
 */
export function createPhysicsAudioRuntime({
  context, catalog = null, design = null, output = null, reduced = false,
  listener = null, maxVoices = 12
} = {}) {
  if (!context?.createGain) {
    return {
      ready: false, playImpact: () => false, playContinuous: () => false,
      update: () => [], setRoom: () => false, setOcclusion: () => false,
      playAmbient: () => false, playScare: () => false, playTell: () => false,
      dispose() {}
    };
  }

  const ctx = context;
  const master = ctx.createGain();
  master.gain.value = reduced ? .65 : 1;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 8;
  limiter.ratio.value = 8;
  limiter.attack.value = .003;
  limiter.release.value = .18;
  // Everything new is diegetic and shares the catalogue's diegetic bus, so
  // speech ducking and the room gains keep working. The limiter is local to
  // the Agent C voices and never replaces the global master.
  const target = output ?? categoryBus(ctx, 'sfx', 'diegetic') ?? layerBus(ctx, 'diegetic') ?? ctx.destination;
  master.connect(limiter).connect(target);
  const voiceOutput = master;

  const noise = noiseBuffer(ctx, 2.5);
  const continuous = new Map();
  const chains = new Map();
  const impactChains = new Map();
  const fading = new Map();
  const occlusionTargets = new Map();
  const occlusionStates = new Map();
  const roomBeds = [];
  let activeRoom = null;
  let lastAmbientAt = -Infinity;
  let lastScareAt = -Infinity;

  function now() { return ctx.currentTime; }

  function setParam(param, value, seconds = .05) {
    if (!param) return;
    const time = now();
    try {
      if (seconds <= 0) param.value = value;
      else param.setTargetAtTime(value, time, Math.max(.002, seconds / 3));
    } catch { try { param.value = value; } catch { /* detached */ } }
  }

  function sendToRoom(node, amount = .25) {
    if (!roomBeds.length || !node.connect) return;
    const send = ctx.createGain();
    send.gain.value = clamp(amount, 0, 1);
    node.connect(send);
    for (const bed of roomBeds) send.connect(bed.input);
    return send;
  }

  function createChain({ position = null, occlusion = null, wet = .2, category = 'object' } = {}) {
    const input = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 18000;
    filter.Q.value = .4;
    const portalFilter = ctx.createBiquadFilter();
    portalFilter.type = 'lowpass';
    portalFilter.Q.value = 0;
    portalFilter.frequency.value = finite(occlusion?.lowpassHz, 20000);
    const occGain = ctx.createGain();
    occGain.gain.value = clamp(finite(occlusion?.gain, 1), 0, 1);
    const emitter = position && createSpatialEmitter(ctx, { position, category });
    const panner = emitter?.panner;
    input.connect(filter).connect(portalFilter).connect(occGain);
    if (panner) {
      occGain.connect(panner);
      panner.connect(voiceOutput);
    } else occGain.connect(voiceOutput);
    const send = sendToRoom(occGain, wet);
    const chain = { input, filter, portalFilter, occGain, emitter, panner, send, owned: new Set() };
    chains.set(input, chain);
    return chain;
  }

  function disposeChain(chain, delay = 0) {
    if (!chain || !chains.has(chain.input)) return;
    clearTimeout(chain.timer);
    if (delay > 0) {
      chain.timer = setTimeout(() => disposeChain(chain), delay * 1000);
      chain.timer.unref?.();
      return;
    }
    chains.delete(chain.input);
    if (impactChains.get(chain.impactKey) === chain) impactChains.delete(chain.impactKey);
    if (fading.get(chain.fadingKey) === chain) fading.delete(chain.fadingKey);
    for (const stop of chain.owned) stop();
    chain.owned.clear();
    chain.emitter?.disconnect();
    for (const node of [chain.input, chain.filter, chain.portalFilter, chain.occGain, chain.send])
      node?.disconnect();
  }

  function ownSource(output, source, ...nodes) {
    const owned = chains.get(output)?.owned;
    const disconnect = () => {
      owned?.delete(stop);
      for (const node of [source, ...nodes]) node.disconnect();
    };
    const stop = () => {
      try { source.stop(); } catch { /* already ended */ }
      disconnect();
    };
    owned?.add(stop);
    source.onended = disconnect;
  }

  function playNoiseBurst(output, {
    at, frequency = 1200, q = 1, gain = .2, duration = .12, type = 'bandpass'
  }) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = clamp(frequency, 40, 18000);
    filter.Q.value = clamp(q, .1, 18);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(Math.max(.0001, gain), at);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + Math.max(.02, duration));
    source.connect(filter).connect(envelope).connect(output);
    source.start(at);
    source.stop(at + duration + .02);
    ownSource(output, source, filter, envelope);
    return { source, filter, envelope };
  }

  function playTone(output, {
    at, frequency = 240, gain = .2, duration = .18, type = 'sine', detune = 0, glide = 1
  }) {
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(clamp(frequency, 20, 12000), at);
    if (glide !== 1) oscillator.frequency.exponentialRampToValueAtTime(
      clamp(frequency * glide, 20, 12000), at + Math.max(.02, duration));
    if (oscillator.detune) oscillator.detune.value = clamp(detune, -2400, 2400);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.0001, gain), at + .004);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + Math.max(.03, duration));
    oscillator.connect(envelope).connect(output);
    oscillator.start(at);
    oscillator.stop(at + duration + .03);
    ownSource(output, oscillator, envelope);
    return { oscillator, envelope };
  }

  /**
   * Plays one resolved impact request. `resolved.cue` is the catalogue entry;
   * file cues go through `createAudioDesign`, synth cues are rendered here so
   * the resolved gain/detune/filter/layers are actually applied.
   */
  function playImpact(resolved, {
    position = null, occlusion = null, volume = 1, emitterId = null
  } = {}) {
    if (!resolved?.play) return false;
    const point = positionArray(position) ?? positionArray(resolved.point);
    const cue = resolved.cue ?? null;
    const key = emitterId ?? resolved.objectId ?? resolved.contactKey;
    const previous = key ? impactChains.get(key) : null;
    if (previous?.at === now() && previous.breaking === Boolean(resolved.break)) return false;
    if (previous) disposeChain(previous);
    const chain = createChain({ position: point, occlusion, wet: .22, category: 'impact' });
    if (key) {
      chain.at = now();
      chain.breaking = Boolean(resolved.break);
      chain.impactKey = key;
      impactChains.set(key, chain);
    }
    const own = stop => chain.owned.add(stop);

    // Recorded samples are the primary voice. They use the same HRTF chain,
    // resolved EQ and occlusion; the synth below is only the fallback for a
    // cold cache or a material with no bank.
    const sampleBanks = impactSampleBanks(resolved, design?.samples ?? catalog?.samples ?? undefined);
    if (sampleBanks.length && design?.playSampleBank) {
      chain.filter.frequency.setValueAtTime(
        clamp(finite(resolved.filter?.frequency, 12000), 300, 19000), now() + .004);
      chain.filter.Q.value = clamp(finite(resolved.filter?.q, .7), .1, 8);
      const level = clamp(finite(resolved.gain, .5) * volume * (reduced ? .7 : 1), 0, 1);
      let played = false;
      for (const entry of sampleBanks) {
        if (design.playSampleBank(entry.bank, {
          output: chain.input, own, volume: level * entry.gain,
          detuneCents: finite(resolved.detune, 0), loop: false
        })) played = true;
      }
      if (played) {
        disposeChain(chain, 2);
        return true;
      }
    }

    if (cue?.source?.startsWith('file:') && design) {
      design.playCue?.({ ...cue, spatial: 'head' }, {
        bus: chain.input, own, emitterId,
        volume: clamp(finite(resolved.gain, 1) * volume * (reduced ? .7 : 1), 0, 1),
        section: 'objects'
      });
      disposeChain(chain, cue.tailSeconds ?? 2.6);
      return true;
    }
    const at = now() + .006;
    const character = resolved.character ?? {};
    const tone = clamp(finite(character.bodyHz, 240) *
      (resolved.lowFrequency ? .55 : 1), 35, 4200);
    const brightness = clamp(finite(character.brightness, 1), .2, 2);
    const decay = clamp(finite(character.decay, .8), .08, 2.4);
    const base = clamp(finite(resolved.gain, .5) * volume * (reduced ? .55 : 1), 0, 1);
    const layers = resolved.layers ?? { soft: 1, medium: 0, hard: 0 };
    const detune = finite(resolved.detune, 0);
    const lowpass = clamp(finite(resolved.filter?.frequency, 12000), 300, 19000);

    // One filter on the whole voice mirrors the resolved EQ; layer gains are
    // equal-power crossfades already computed by physics-audio.mjs.
    chain.filter.frequency.setValueAtTime(lowpass, at);
    chain.filter.Q.value = clamp(finite(resolved.filter?.q, .7), .1, 8);
    chain.input.gain.value = 1;

    for (const [index, layer] of Object.entries(layers)) {
      const weight = clamp(finite(layer, 0), 0, 1);
      if (weight <= .015) continue;
      const hard = index === 'hard';
      const medium = index === 'medium';
      const body = hard ? tone * 1.35 : medium ? tone : tone * .72;
      // Noise transient: band-limited around the material's brightness.
      playNoiseBurst(chain.input, {
        at, frequency: clamp(tone * (1.5 + brightness * 2.4), 180, 11000),
        q: hard ? 1.6 : medium ? 1.05 : .75,
        gain: base * weight * (hard ? .34 : medium ? .25 : .17) * (.5 + brightness * .5),
        duration: .045 + decay * .07, type: 'bandpass'
      });
      // Tonal body; low-frequency objects get an extra sub layer.
      playTone(chain.input, {
        at, frequency: body, type: hard ? 'triangle' : 'sine',
        gain: base * weight * (hard ? .22 : .28) * (.65 + brightness * .35),
        duration: .08 + decay * .16, detune
      });
      if (resolved.lowFrequency)
        playTone(chain.input, {
          at, frequency: body * .5, type: 'sine',
          gain: base * weight * .2, duration: .12 + decay * .2, detune: detune * .5
        });
    }

    // Alyx-style contents layering.
    if (resolved.contents) {
      const kind = resolved.contents.kind;
      if (kind === 'liquid') {
        playNoiseBurst(chain.input, {
          at: at + .012, frequency: 520, q: .9, gain: base * .16, duration: .28
        });
        playTone(chain.input, {
          at: at + .012, frequency: 210 + finite(resolved.contents.fill, .5) * 180,
          gain: base * .07, duration: .22, type: 'sine'
        });
      } else {
        const count = clamp(finite(resolved.contents.count, 3), 1, 8);
        for (let index = 0; index < Math.min(5, Math.ceil(count / 2)); index++) {
          playNoiseBurst(chain.input, {
            at: at + .018 + index * .024, frequency: 1500 + index * 320,
            q: 1.8, gain: base * .08, duration: .035, type: 'bandpass'
          });
        }
      }
    }

    if (resolved.break) {
      playNoiseBurst(chain.input, {
        at, frequency: 2600, q: .6, gain: base * .38, duration: .16, type: 'highpass'
      });
      const shards = clamp(finite(resolved.breakLayers?.shards, 8), 0, 24);
      for (let index = 0; index < Math.min(6, Math.ceil(shards / 3)); index++) {
        playTone(chain.input, {
          at: at + .012 + index * .018, frequency: tone * (1.6 + index * .37),
          gain: base * .09, duration: .09 + index * .02, type: 'triangle',
          detune: detune + (index % 2 ? 22 : -18)
        });
      }
    }

    // Release the chain after the longest tail.
    const tail = .35 + decay * .4 + (resolved.break ? .5 : 0);
    disposeChain(chain, tail);
    return true;
  }

  function createContinuousVoice(key, kind, position, occlusion, command = {}) {
    disposeChain(fading.get(key));
    const chain = createChain({ position, occlusion, wet: .18,
      category: kind === 'hinge' || kind === 'latch' ? 'door' : 'object' });
    const mapping = command.mapping ?? {};
    const bank = continuousSampleBank(kind, mapping, command, design?.samples ?? catalog?.samples ?? undefined);
    const pick = bank && design?.pickSample ? design.pickSample(bank) : null;
    let sample = null;
    if (pick?.buffer) {
      const source = ctx.createBufferSource();
      source.buffer = pick.buffer;
      source.loop = true;
      source.playbackRate.value = clamp(finite(mapping.rate, 1), .3, 3);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(chain.input);
      source.start();
      ownSource(chain.input, source, gain);
      sample = { source, gain, bank, gainDb: pick.gainDb, file: pick.file };
    }
    let noiseSource = null, band = null, textureGain = null, oscillator = null, toneGain = null;
    if (!sample) {
      noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noise;
      noiseSource.loop = true;
      band = ctx.createBiquadFilter();
      band.type = kind === 'liquid' ? 'bandpass' : 'bandpass';
      band.frequency.value = kind === 'cloth' ? 1600 : 900;
      band.Q.value = kind === 'metal' ? 1.8 : .9;
      textureGain = ctx.createGain();
      textureGain.gain.value = 0;
      noiseSource.connect(band).connect(textureGain).connect(chain.input);

      oscillator = ctx.createOscillator();
      oscillator.type = kind === 'hinge' || kind === 'lid' ? 'sawtooth' : 'sine';
      oscillator.frequency.value = kind === 'hinge' ? 42 : 220;
      toneGain = ctx.createGain();
      toneGain.gain.value = 0;
      oscillator.connect(toneGain).connect(chain.input);

      noiseSource.start();
      oscillator.start();
      ownSource(chain.input, noiseSource, band, textureGain);
      ownSource(chain.input, oscillator, toneGain);
    }

    const voice = {
      key, kind, chain, noiseSource, band, textureGain, oscillator, toneGain, sample,
      sampleBank: bank, startedAt: now(), target: 0, mapping: null
    };
    continuous.set(key, voice);
    // Voice budget: the mixer already caps decisions, this is the node guard.
    while (continuous.size > maxVoices) {
      const oldest = [...continuous.values()].sort((a, b) => a.startedAt - b.startedAt)[0];
      if (!oldest) break;
      stopContinuous(oldest.key, .08);
    }
    return voice;
  }

  /**
   * Crossfades a running continuous voice onto a different sample bank.
   * The same physical action (slosh → drink) has to change timbre, not just
   * gain/rate, so a new looping source fades in while the old one fades out.
   */
  function swapContinuousSample(voice, bank, pick, fadeS = .18) {
    if (!ctx || !voice || !pick?.buffer) return false;
    const at = now();
    const fade = clamp(finite(fadeS, .18), .03, 1);
    const source = ctx.createBufferSource();
    source.buffer = pick.buffer;
    source.loop = true;
    source.playbackRate.value = clamp(finite(voice.mapping?.rate, 1), .3, 3);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(.0001, at);
    gain.gain.exponentialRampToValueAtTime(.95, at + fade);
    source.connect(gain).connect(voice.chain.input);
    source.start(at);
    ownSource(voice.chain.input, source, gain);
    const previous = voice.sample;
    if (previous) {
      try {
        previous.gain.gain.setValueAtTime(Math.max(.0001, previous.gain.gain.value), at);
        previous.gain.gain.exponentialRampToValueAtTime(.0001, at + fade);
      } catch { /* detached */ }
      try { previous.source.stop(at + fade + .02); } catch { /* stopped */ }
    }
    // The procedural fallback fades out of the same chain as the sample enters.
    if (!previous) {
      setParam(voice.textureGain?.gain, .0001, fade);
      setParam(voice.toneGain?.gain, .0001, fade);
    }
    voice.sample = { source, gain, bank, gainDb: pick.gainDb, file: pick.file };
    voice.sampleBank = bank;
    return true;
  }

  function applyContinuous(voice, mapping, command) {
    if (!voice || !mapping) return;
    const at = now();
    const attack = command?.automation?.timeConstantS;
    const target = clamp(finite(command?.targetGain ?? mapping.gain, 0) * (reduced ? .6 : 1), 0, 1);
    voice.target = target;
    voice.mapping = mapping;
    // One parameter registry, one voice: recompute the bank from the current
    // physical state and crossfade only when it actually changes.
    const nextBank = continuousSampleBank(
      voice.kind, mapping, command, design?.samples ?? catalog?.samples ?? undefined);
    if (nextBank && nextBank !== voice.sampleBank) {
      const pick = design?.pickSample ? design.pickSample(nextBank) : null;
      if (pick?.buffer) swapContinuousSample(voice, nextBank, pick, .18);
      else voice.sampleBank = nextBank;
    }
    setParam(voice.chain.input.gain, 1, .04);
    setParam(voice.chain.filter.frequency,
      clamp(finite(mapping.lowpassHz, 9000), 250, 18000), attack ?? .06);
    setParam(voice.chain.filter.Q, clamp(finite(mapping.q, .8), .1, 8), .08);
    if (mapping.kind === 'liquid' || mapping.kind === 'knob') {
      setParam(voice.band?.frequency, clamp(finite(mapping.frequencyHz ?? mapping.turnHz, 800), 100, 8000), .08);
      setParam(voice.band?.Q, clamp(finite(mapping.q, 1.2), .2, 8), .08);
    } else if (mapping.kind === 'hinge' || mapping.kind === 'lid') {
      setParam(voice.band?.frequency, clamp(finite(mapping.creakHz, 42) * 8, 120, 5000), .08);
    } else {
      setParam(voice.band?.frequency,
        clamp(finite(mapping.bandpassHz ?? mapping.rustleHz ?? mapping.railHz, 900), 120, 9000), .08);
    }
    if (voice.sample) {
      const bankGain = 10 ** (clamp(finite(voice.sample.gainDb, 0), -12, 12) / 20);
      setParam(voice.sample.gain.gain, target * bankGain * .95, attack ?? .06);
      setParam(voice.sample.source.playbackRate,
        clamp(finite(mapping.rate, 1), .3, 3), .08);
      return;
    }
    // Split the mapping gain between noise texture and tonal body.
    const toneKind = ['hinge', 'lid', 'knob', 'rolling', 'liquid'].includes(mapping.kind);
    setParam(voice.textureGain.gain, target * (toneKind ? .55 : .9), attack ?? .06);
    setParam(voice.toneGain.gain, target * (toneKind ? .45 : .08), attack ?? .06);
    if (mapping.creakHz || mapping.turnHz || mapping.railHz || mapping.frequencyHz) {
      setParam(voice.oscillator.frequency,
        clamp(finite(mapping.creakHz ?? mapping.turnHz ?? mapping.railHz ?? mapping.frequencyHz, 220), 22, 4000), .1);
    }
  }

  function stopContinuous(key, fadeS = .15) {
    const voice = continuous.get(key);
    if (!voice) return false;
    continuous.delete(key);
    occlusionTargets.delete(key);
    occlusionStates.delete(key);
    const fade = clamp(finite(fadeS, .15), .02, 1);
    setParam(voice.chain.input.gain, .0001, fade);
    fading.set(key, voice.chain);
    voice.chain.fadingKey = key;
    disposeChain(voice.chain, fade + .12);
    return true;
  }

  /**
   * Applies commands from `createContinuousMixer`. Returns the commands that
   * were actually applied (useful in tests and debug overlays).
   */
  function playContinuous(commands, { position = null, occlusion = null } = {}) {
    const list = Array.isArray(commands) ? commands : [commands];
    const applied = [];
    for (const command of list) {
      if (!command) continue;
      if (command.action === 'one-shot') {
        const { mapping } = command;
        const chain = createChain({ position, occlusion, wet: .18,
          category: ['hinge', 'latch'].includes(command.kind) ? 'door' : 'object' });
        const bank = continuousSampleBank(command.kind, mapping, command,
          design?.samples ?? catalog?.samples ?? undefined);
        if (bank && design?.playSampleBank &&
            design.playSampleBank(bank, {
              output: chain.input, own: stop => chain.owned.add(stop), volume: mapping.gain, loop: false,
              detuneCents: mapping.detuneCents ?? 0, rate: mapping.rate ?? 1
            })) {
          disposeChain(chain, 3.5);
          applied.push(command);
          continue;
        }
        playTone(chain.input, { at: now(), frequency: mapping.frequencyHz, gain: mapping.gain,
          duration: .22, type: 'sine' });
        disposeChain(chain, .4);
        applied.push(command);
        continue;
      }
      if (command.action === 'stop') {
        if (stopContinuous(command.key, command.fadeS)) applied.push(command);
        continue;
      }
      let voice = continuous.get(command.key);
      if (!voice) {
        if (finite(command.targetGain, 0) <= .001) continue;
        voice = createContinuousVoice(command.key, command.kind, position, occlusion, command);
        if (occlusion) occlusionStates.set(command.key, occlusion);
      }
      const point = positionArray(position);
      const panner = voice.chain.panner;
      if (point && panner?.positionX) {
        setParam(panner.positionX, point[0]);
        setParam(panner.positionY, point[1]);
        setParam(panner.positionZ, point[2]);
      } else if (point) panner?.setPosition?.(...point);
      applyContinuous(voice, command.mapping, command);
      applied.push(command);
    }
    return applied;
  }

  function setOcclusion(key, target = {}) {
    if (!key) return false;
    occlusionTargets.set(key, {
      gain: clamp(finite(target.gain, 1), 0, 1),
      lowpassHz: clamp(finite(target.lowpassHz, 18000), 120, 20000)
    });
    if (!occlusionStates.has(key)) occlusionStates.set(key, {
      gain: 1, lowpassHz: 18000, occlusion: 0, sameRoom: false
    });
    return true;
  }

  function applyOcclusionToVoice(voice, state) {
    if (!voice || !state) return;
    setParam(voice.chain.portalFilter.frequency, state.lowpassHz, .02);
    setParam(voice.chain.occGain.gain, state.gain, .12);
  }

  function setRoom(room, { crossfadeS = 1.2, wetGain = null } = {}) {
    if (!room || room === activeRoom) return false;
    const spec = reverbSpec(room, catalog ?? undefined);
    const input = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = generateImpulse(ctx, spec);
    const wet = ctx.createGain();
    wet.gain.value = 0;
    input.connect(convolver).connect(wet).connect(master);
    const bed = { room, input, convolver, wet, spec };
    roomBeds.push(bed);
    activeRoom = room;
    const at = now();
    wet.gain.setValueAtTime(0, at);
    wet.gain.linearRampToValueAtTime(
      wetGain ?? clamp(finite(spec.wetGain, .18), 0, .7), at + crossfadeS);
    // Retire older beds after their equal-power fade.
    for (const old of roomBeds) {
      if (old === bed) continue;
      old.wet.gain.setValueAtTime(old.wet.gain.value, at);
      old.wet.gain.linearRampToValueAtTime(0, at + crossfadeS);
      setTimeout(() => {
        try { old.input.disconnect(); old.convolver.disconnect(); old.wet.disconnect(); } catch { /* noop */ }
        const index = roomBeds.indexOf(old);
        if (index >= 0) roomBeds.splice(index, 1);
      }, (crossfadeS + .1) * 1000);
    }
    return { ...spec };
  }

  // --- horror score ------------------------------------------------------

  function directionPosition(direction, distance = 2) {
    const pose = typeof listener === 'function' ? listener() : listener;
    const base = positionArray(pose?.position) ?? [0, 0, 0];
    const forward = positionArray(pose?.forward) ?? [0, 0, -1];
    const right = positionArray(pose?.right) ?? [1, 0, 0];
    const d = clamp(finite(distance, 2), .3, 8);
    switch (direction) {
      case 'front': return [base[0] + forward[0] * d, base[1] + forward[1] * d, base[2] + forward[2] * d];
      case 'left': return [base[0] - right[0] * d, base[1] - right[1] * d, base[2] - right[2] * d];
      case 'right': return [base[0] + right[0] * d, base[1] + right[1] * d, base[2] + right[2] * d];
      case 'above': return [base[0], base[1] + d, base[2]];
      case 'wardrobe': return [base[0] + forward[0] * 1.2 + right[0] * 1.4, base[1] + .2, base[2] + forward[2] * 1.2 + right[2] * 1.4];
      case 'underBed': return [base[0] + forward[0] * .7, base[1] - .55, base[2] + forward[2] * .7];
      case 'door': return [base[0] + forward[0] * 2.4, base[1], base[2] + forward[2] * 2.4];
      case 'behind':
      default: return [base[0] - forward[0] * d, base[1] - forward[1] * d, base[2] - forward[2] * d];
    }
  }

  function playAmbient(event = {}) {
    const at = now();
    if (at - lastAmbientAt < .8) return false;
    lastAmbientAt = at;
    const position = directionPosition(event.direction ?? 'behind', 1.8);
    const chain = createChain({ position, wet: .35 });
    const gain = clamp(finite(event.gain, .4) * (reduced ? .6 : 1), .02, 1);
    const sound = event.sound ?? 'creak';
    const sample = horrorSampleBank(sound, 'ambient');
    if (sample && design?.playSampleBank &&
        design.playSampleBank(sample, { output: chain.input, volume: gain, loop: false })) {
      setTimeout(() => disposeChain(chain), 4500);
      return true;
    }
    if (sound === 'knock') {
      for (let index = 0; index < 3; index++) {
        playTone(chain.input, {
          at: at + index * .17, frequency: 110 - index * 8, gain: gain * .28,
          duration: .18, type: 'triangle', glide: .8
        });
        playNoiseBurst(chain.input, {
          at: at + index * .17, frequency: 380, q: 1.2, gain: gain * .1, duration: .08
        });
      }
    } else if (sound === 'scrape') {
      playNoiseBurst(chain.input, {
        at, frequency: 900, q: .7, gain: gain * .22, duration: .5, type: 'bandpass'
      });
      playTone(chain.input, {
        at, frequency: 68, gain: gain * .12, duration: .55, type: 'sine', glide: .7
      });
    } else if (sound === 'step') {
      playTone(chain.input, {
        at, frequency: 72, gain: gain * .22, duration: .24, type: 'sine', glide: .8
      });
      playNoiseBurst(chain.input, {
        at, frequency: 240, q: .8, gain: gain * .1, duration: .12
      });
    } else {
      // creak: slow, irregular pitch drop with a wooden body.
      playTone(chain.input, {
        at, frequency: 94, gain: gain * .2, duration: .55, type: 'sawtooth', glide: .72
      });
      playTone(chain.input, {
        at: at + .05, frequency: 46, gain: gain * .12, duration: .45, type: 'triangle'
      });
      playNoiseBurst(chain.input, {
        at, frequency: 1300, q: 2.2, gain: gain * .1, duration: .4
      });
    }
    setTimeout(() => disposeChain(chain), 1100);
    return true;
  }

  function playStinger(gain = .8, when = .05) {
    const at = now() + clamp(finite(when, .05), 0, 8);
    const chain = createChain({ position: directionPosition('behind', 1.4), wet: .3 });
    const level = clamp(finite(gain, .8) * (reduced ? .55 : 1), .05, 1);
    if (design?.playSampleBank &&
        design.playSampleBank('horror.stinger', { output: chain.input, volume: level, loop: false })) {
      setTimeout(() => disposeChain(chain), 9000);
      return true;
    }
    const notes = [65.41, 69.3, 138.59];
    notes.forEach((note, noteIndex) => {
      [1, 2.008, 3.028, 4.09].forEach((partial, index) => {
        playTone(chain.input, {
          at: at + noteIndex * .004, frequency: note * partial,
          gain: level * .07 / (1 + index * 1.7),
          duration: .34 - index * .05, type: 'sawtooth'
        });
      });
    });
    playNoiseBurst(chain.input, {
      at, frequency: 1800, q: .5, gain: level * .22, duration: .12, type: 'highpass'
    });
    playTone(chain.input, {
      at, frequency: 42, gain: level * .3, duration: .42, type: 'sine', glide: .55
    });
    setTimeout(() => disposeChain(chain), 1500);
    return true;
  }

  function playScare(scare = {}) {
    const at = now();
    if (at - lastScareAt < .5) return false;
    lastScareAt = at;
    const chain = createChain({ position: directionPosition(scare.localized ?? 'behind', 1.6), wet: .3 });
    const level = clamp(finite(scare.gain, .8) * (reduced ? .55 : 1), .05, 1);
    if (design?.playSampleBank &&
        design.playSampleBank('horror.jumpscare', { output: chain.input, volume: level, loop: false })) {
      setTimeout(() => disposeChain(chain), 9000);
    } else {
      disposeChain(chain);
      playStinger(scare.gain, 0);
    }
    const hitIn = finite(scare.musicHitAt, at) - at;
    if (hitIn > .02) playStinger(finite(scare.gain, .8) * .75, hitIn);
    return true;
  }

  function playTell(tell = {}) {
    const at = now();
    const chain = createChain({ position: directionPosition(tell.direction ?? 'behind', 2.4), wet: .3 });
    const gain = clamp(finite(tell.gain, .2) * (reduced ? .6 : 1), .02, .7);
    if (design?.playSampleBank &&
        design.playSampleBank('horror.tell', { output: chain.input, volume: gain, loop: false })) {
      setTimeout(() => disposeChain(chain), 5000);
      return true;
    }
    playTone(chain.input, {
      at, frequency: 28, gain: gain * .5, duration: 1.2, type: 'sine', glide: 1.8
    });
    playNoiseBurst(chain.input, {
      at: at + .05, frequency: 420, q: 1.4, gain: gain * .12, duration: 1.1
    });
    setTimeout(() => disposeChain(chain), 1800);
    return true;
  }

  function update(dt = 1 / 72) {
    for (const [key, target] of occlusionTargets) {
      const current = occlusionStates.get(key) ?? {
        gain: 1, lowpassHz: 18000, occlusion: 0, sameRoom: false
      };
      const next = smoothOcclusionState(current, {
        gain: target.gain, lowpassHz: target.lowpassHz,
        occlusion: 1 - target.gain
      }, { dt, attackS: .1, releaseS: .3 });
      occlusionStates.set(key, next);
      const voice = continuous.get(key);
      if (voice) applyOcclusionToVoice(voice, next);
    }
    return { voices: continuous.size, room: activeRoom, beds: roomBeds.length };
  }

  return {
    ready: true,
    context: ctx,
    master,
    // Exposed for QA: an analyser can tap the post-limiter output and verify
    // that action peaks stay under the ceiling.
    limiter,
    get room() { return activeRoom; },
    get voices() { return continuous.size; },
    playImpact,
    playContinuous,
    stopContinuous,
    setOcclusion,
    setRoom,
    update,
    directionPosition,
    playAmbient,
    playScare,
    playStinger,
    playTell,
    resetVoices() {
      for (const chain of chains.values()) disposeChain(chain);
      continuous.clear();
      occlusionStates.clear();
      occlusionTargets.clear();
    },
    dispose() {
      this.resetVoices();
      for (const bed of roomBeds.splice(0)) {
        try { bed.input.disconnect(); bed.convolver.disconnect(); bed.wet.disconnect(); } catch { /* noop */ }
      }
      try { master.disconnect(); limiter.disconnect(); } catch { /* noop */ }
    }
  };
}

/**
 * Vertical horror score. Layer gains come from `horror-director.mjs`; this
 * graph supplies the four beds and schedules transitions on the bar.
 */
export function createHorrorScore({
  context, catalog = null, output = null, listener = null, reduced = false, design = null
} = {}) {
  if (!context?.createGain) {
    return { ready: false, applyPlan: () => false, setIntensity: () => 0, dispose() {} };
  }
  const ctx = context;
  const bus = output ?? categoryBus(ctx, 'music', 'nondiegetic');
  const master = ctx.createGain();
  master.gain.value = reduced ? .72 : 1;
  master.connect(bus);
  const noise = noiseBuffer(ctx, 3);
  const layers = {};

  function layer(name, initial = 0) {
    const gain = ctx.createGain();
    gain.gain.value = initial;
    gain.connect(master);
    layers[name] = { gain };
    return gain;
  }

  // Room tone: a quiet, filtered air bed.
  const roomGain = layer('roomTone', .8);
  const roomFilter = ctx.createBiquadFilter();
  roomFilter.type = 'lowpass';
  roomFilter.frequency.value = 620;
  roomFilter.Q.value = .35;
  const roomSource = ctx.createBufferSource();
  roomSource.buffer = noise;
  roomSource.loop = true;
  const roomTexture = ctx.createGain();
  roomTexture.gain.value = .018;
  roomSource.connect(roomFilter).connect(roomTexture).connect(roomGain);
  roomSource.start();

  // Drone: two detuned low oscillators.
  const droneGain = layer('drone', .08);
  const droneA = ctx.createOscillator();
  const droneB = ctx.createOscillator();
  droneA.type = 'sine'; droneB.type = 'triangle';
  droneA.frequency.value = 48;
  droneB.frequency.value = 48.9;
  const droneLevel = ctx.createGain();
  droneLevel.gain.value = .075;
  droneA.connect(droneLevel); droneB.connect(droneLevel); droneLevel.connect(droneGain);
  droneA.start(); droneB.start();

  // Dissonance: minor-second cluster, opened by tension.
  const dissonanceGain = layer('dissonance', 0);
  const dissonanceLevel = ctx.createGain();
  dissonanceLevel.gain.value = .05;
  const dissonance = [196, 207.65, 293.66].map((frequency, index) => {
    const oscillator = ctx.createOscillator();
    oscillator.type = index === 2 ? 'sawtooth' : 'sine';
    oscillator.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.value = index === 2 ? .35 : .7;
    oscillator.connect(gain).connect(dissonanceLevel);
    oscillator.start();
    return oscillator;
  });
  dissonanceLevel.connect(dissonanceGain);

  // Stinger bus for the vertical accent layer, plus an always-on effects bus
  // for localized ambient events and scares (a scare must not be silenced by
  // a low `stinger` layer value in a calm plan).
  const stingerGain = layer('stinger', 0);
  const sfxGain = ctx.createGain();
  sfxGain.gain.value = 1;
  sfxGain.connect(master);
  let current = { roomTone: .8, drone: .08, dissonance: 0, stinger: 0 };
  let lastScare = null;
  let lastAmbient = null;
  let sampleDrone = null;

  // The recorded low drone replaces the oscillators as soon as its buffer is
  // decoded. Until then the synth drone keeps the score alive (fallback).
  function ensureDroneSample() {
    if (sampleDrone || !design?.pickSample) return;
    const pick = design.pickSample('horror.drone');
    if (!pick?.buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = pick.buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(droneGain);
    source.start();
    const level = 10 ** (clamp(finite(pick.gainDb, 0), -12, 12) / 20);
    gain.gain.setTargetAtTime(level * .8, ctx.currentTime, 1.2);
    sampleDrone = { source, gain };
    try { droneLevel.gain.setTargetAtTime(.0001, ctx.currentTime, 1.2); }
    catch { /* detached */ }
  }

  function applyLayers(target, at, seconds) {
    for (const [name, value] of Object.entries(target)) {
      const entry = layers[name];
      if (!entry) continue;
      try {
        entry.gain.gain.cancelScheduledValues(at);
        entry.gain.gain.setValueAtTime(entry.gain.gain.value, at);
        entry.gain.gain.linearRampToValueAtTime(clamp(finite(value, 0), 0, 2), at + seconds);
      } catch { entry.gain.gain.value = value; }
    }
    current = { ...current, ...target };
  }

  function applyPlan(plan) {
    if (!plan) return false;
    ensureDroneSample();
    const transition = plan.transition;
    if (transition) {
      const when = ctx.currentTime + Math.max(0, finite(transition.at, 0) - finite(plan.now, 0));
      applyLayers(plan.layers, when, Math.max(.25, finite(transition.durationS, 2)));
    } else {
      applyLayers(plan.layers, ctx.currentTime, .35);
    }
    if (plan.scare && plan.scare !== lastScare) {
      lastScare = plan.scare;
      playScoreScare(plan.scare, plan.now);
    }
    if (plan.ambientEvent && plan.ambientEvent !== lastAmbient) {
      lastAmbient = plan.ambientEvent;
      playScoreAmbient(plan.ambientEvent);
    }
    if (plan.tell) playScoreTell(plan.tell);
    return true;
  }

  function scoreChain(position) {
    const gain = ctx.createGain();
    gain.gain.value = 1;
    let tail = gain;
    const emitter = position && createSpatialEmitter(ctx, { position, category: 'emitter' });
    if (emitter) {
      gain.connect(emitter.panner).connect(sfxGain);
      tail = { disconnect: emitter.disconnect };
    } else gain.connect(sfxGain);
    return { gain, tail };
  }

  function scoreTone(output, { at, frequency, duration, type = 'sine', level = .2, glide = 1 }) {
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), at);
    if (glide !== 1) oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, frequency * glide), at + duration);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.0001, level), at + .006);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
    oscillator.connect(envelope).connect(output);
    oscillator.start(at);
    oscillator.stop(at + duration + .03);
    oscillator.onended = () => { try { oscillator.disconnect(); envelope.disconnect(); } catch { /* noop */ } };
  }

  function scoreNoise(output, { at, frequency, duration, level = .15, q = 1 }) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(Math.max(.0001, level), at);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
    source.connect(filter).connect(envelope).connect(output);
    source.start(at);
    source.stop(at + duration + .03);
    source.onended = () => { try { source.disconnect(); filter.disconnect(); envelope.disconnect(); } catch { /* noop */ } };
  }

  function playScoreScare(scare, planNow = null) {
    const chain = scoreChain(positionForDirection(scare.localized ?? 'behind', scare.distanceM ?? 1.6));
    const when = ctx.currentTime + .01;
    const gain = clamp(finite(scare.gain, .8) * (reduced ? .55 : 1), .05, 1);
    if (design?.playSampleBank &&
        design.playSampleBank('horror.jumpscare', { output: chain.gain, volume: gain, loop: false })) {
      setTimeout(() => {
        try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
      }, 9000);
      return;
    }
    scoreTone(chain.gain, { at: when, frequency: 41, duration: .5, level: gain * .32, glide: .55 });
    scoreNoise(chain.gain, { at: when, frequency: 2400, duration: .14, level: gain * .24, q: .6 });
    for (const [index, note] of [65.41, 69.3, 138.59].entries())
      scoreTone(chain.gain, {
        at: when + index * .005, frequency: note * 2.01, duration: .42,
        type: 'sawtooth', level: gain * .06
      });
    // The musical hit lands on the next bar, not with the localized impact.
    const hitIn = finite(scare.musicHitAt, 0) - finite(planNow, 0);
    if (hitIn > .02) {
      const hitChain = scoreChain(positionForDirection('front', 2.4));
      const hitAt = when + clamp(hitIn, .02, 8);
      for (const [index, note] of [65.41, 69.3, 138.59].entries())
        scoreTone(hitChain.gain, {
          at: hitAt + index * .004, frequency: note * 2.01, duration: .34,
          type: 'sawtooth', level: gain * .07
        });
      scoreTone(hitChain.gain, {
        at: hitAt, frequency: 41, duration: .46, level: gain * .28, glide: .6
      });
      setTimeout(() => {
        try { hitChain.gain.disconnect(); hitChain.tail.disconnect(); } catch { /* noop */ }
      }, (hitIn + 1.5) * 1000);
    }
    setTimeout(() => {
      try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
    }, 1400);
  }

  function playScoreAmbient(event) {
    const at = ctx.currentTime + .02;
    const chain = scoreChain(positionForDirection(event.direction ?? 'behind', 1.8));
    const gain = clamp(finite(event.gain, .4) * (reduced ? .6 : 1), .02, 1);
    const sound = event.sound ?? 'creak';
    const sample = horrorSampleBank(sound, 'ambient');
    if (sample && design?.playSampleBank &&
        design.playSampleBank(sample, { output: chain.gain, volume: gain, loop: false })) {
      setTimeout(() => {
        try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
      }, 4500);
      return;
    }
    if (sound === 'knock') {
      for (let index = 0; index < 3; index++)
        scoreTone(chain.gain, {
          at: at + index * .17, frequency: 105 - index * 7,
          duration: .18, type: 'triangle', level: gain * .22, glide: .8
        });
    } else if (sound === 'scrape') {
      scoreNoise(chain.gain, { at, frequency: 900, duration: .5, level: gain * .2, q: .7 });
      scoreTone(chain.gain, { at, frequency: 62, duration: .55, level: gain * .12, glide: .7 });
    } else if (sound === 'step') {
      scoreTone(chain.gain, { at, frequency: 70, duration: .22, level: gain * .2, glide: .8 });
      scoreNoise(chain.gain, { at, frequency: 260, duration: .1, level: gain * .08, q: .8 });
    } else {
      scoreTone(chain.gain, { at, frequency: 92, duration: .55, type: 'sawtooth', level: gain * .16, glide: .72 });
      scoreTone(chain.gain, { at: at + .04, frequency: 44, duration: .45, level: gain * .1 });
      scoreNoise(chain.gain, { at, frequency: 1500, duration: .35, level: gain * .08, q: 2.2 });
    }
    setTimeout(() => {
      try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
    }, 1200);
  }

  function playScoreTell(tell) {
    const at = ctx.currentTime + .02;
    const chain = scoreChain(positionForDirection(tell.direction ?? 'behind', 2.4));
    const gain = clamp(finite(tell.gain, .2) * (reduced ? .6 : 1), .02, .6);
    if (design?.playSampleBank &&
        design.playSampleBank('horror.tell', { output: chain.gain, volume: gain, loop: false })) {
      setTimeout(() => {
        try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
      }, 5000);
      return;
    }
    scoreTone(chain.gain, { at, frequency: 27, duration: 1.25, level: gain * .4, glide: 1.9 });
    scoreNoise(chain.gain, { at: at + .05, frequency: 380, duration: 1.15, level: gain * .1, q: 1.3 });
    setTimeout(() => {
      try { chain.gain.disconnect(); chain.tail.disconnect(); } catch { /* noop */ }
    }, 1800);
  }

  function positionForDirection(direction, distance) {
    const pose = typeof listener === 'function' ? listener() : listener;
    const base = positionArray(pose?.position) ?? [0, 0, 0];
    const forward = positionArray(pose?.forward) ?? [0, 0, -1];
    const right = positionArray(pose?.right) ?? [1, 0, 0];
    const d = clamp(finite(distance, 2), .3, 8);
    const map = {
      front: [forward[0] * d, forward[1] * d, forward[2] * d],
      left: [-right[0] * d, -right[1] * d, -right[2] * d],
      right: [right[0] * d, right[1] * d, right[2] * d],
      above: [0, d, 0],
      wardrobe: [forward[0] * 1.2 + right[0] * 1.4, .2, forward[2] * 1.2 + right[2] * 1.4],
      underBed: [forward[0] * .7, -.55, forward[2] * .7],
      door: [forward[0] * 2.4, 0, forward[2] * 2.4],
      behind: [-forward[0] * d, -forward[1] * d, -forward[2] * d]
    };
    const offset = map[direction] ?? map.behind;
    return [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
  }

  return {
    ready: true,
    context: ctx,
    master,
    get layers() { return { ...current }; },
    applyPlan,
    setIntensity(value) {
      const level = clamp(finite(value, 1), 0, 1);
      for (const entry of Object.values(layers)) {
        try { entry.gain.gain.setTargetAtTime(entry.gain.gain.value * level, ctx.currentTime, .3); }
        catch { /* detached */ }
      }
      return level;
    },
    dispose() {
      for (const oscillator of [droneA, droneB, ...dissonance]) {
        try { oscillator.stop(); oscillator.disconnect(); } catch { /* stopped */ }
      }
      try { roomSource.stop(); roomSource.disconnect(); } catch { /* stopped */ }
      try { sampleDrone?.source.stop(); sampleDrone?.source.disconnect(); sampleDrone?.gain.disconnect(); }
      catch { /* stopped */ }
      try { master.disconnect(); } catch { /* noop */ }
    }
  };
}

/** Convenience: a catalogue runtime with the Agent C synth handlers installed. */
export function installAgentCSynths(design) {
  if (!design) return null;
  // `physics-impact` and `physics-continuous` are played by the runtime above;
  // these handlers keep direct catalogue playback honest (e.g. grab/touch).
  const noop = () => true;
  for (const name of ['physics-impact', 'physics-continuous', 'continuous', 'horror-ambient', 'horror-stinger', 'horror-tell'])
    design.registerSynth(name, noop);
  return design;
}

export function ensureAudioDesign({ context, catalog = null, synths = {} } = {}) {
  const design = createAudioDesign({ context, catalog: catalog ?? undefined, synths });
  return installAgentCSynths(design);
}
