// Phone sounds of the opening: positional at the real iClona, routed through
// the `interaction` category (see categoryBus in audio-design.mjs). Narration
// and environment cues reuse the same category system when they are wired.

import { categoryBus, createFollowingEmitter } from '../audio-design.mjs';

const FILES = Object.freeze({
  ringFirst: 'ring-first.ogg',
  ringSecond: 'ring-second.ogg',
  buzzSoft: 'buzz-soft.ogg',
  buzzStrong: 'buzz-strong.ogg',
  tap: 'tap.ogg'
});

/**
 * @param {{ getContext: () => AudioContext|null, phonePosition: () => number[], base: string }} options
 */
export function createOpeningAudio({ getContext, phonePosition, base }) {
  const buffers = new Map();
  let loading = null;
  let emitter = null, emitterContext = null;
  let ring = null; // { source, gain, kind }

  function context() {
    const ctx = getContext();
    return ctx && ctx.state !== 'closed' ? ctx : null;
  }

  function load() {
    const ctx = context();
    if (!ctx) return Promise.resolve(false);
    loading ??= Promise.all(Object.entries(FILES).map(async ([key, file]) => {
      try {
        const response = await fetch(base + file);
        if (!response.ok) throw new Error(file + ' ' + response.status);
        buffers.set(key, await ctx.decodeAudioData(await response.arrayBuffer()));
      } catch (error) { console.warn('[opening] phone sound missing', file, error); }
    })).then(() => true);
    return loading;
  }

  function output() {
    const ctx = context();
    if (!ctx) return null;
    if (emitterContext !== ctx) {
      emitter?.release?.();
      emitter = createFollowingEmitter(ctx, { mode: 'object', provider: phonePosition });
      emitterContext = ctx;
      emitter?.panner.connect(categoryBus(ctx, 'interaction', 'diegetic') ?? ctx.destination);
    }
    return emitter?.panner ?? categoryBus(ctx, 'interaction', 'diegetic') ?? ctx.destination;
  }

  function play(key, { gain = 1, loop = false, when = 0 } = {}) {
    const ctx = context();
    const buffer = buffers.get(key);
    const destination = output();
    if (!ctx || !buffer || !destination) return null;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const level = ctx.createGain();
    level.gain.value = gain;
    source.connect(level).connect(destination);
    source.start(ctx.currentTime + when);
    source.onended = () => { try { level.disconnect(); } catch { /* noop */ } };
    return { source, gain: level };
  }

  function stopRing(fade = .12) {
    const ctx = context();
    if (!ring || !ctx) { ring = null; return; }
    const { source, gain } = ring;
    ring = null;
    try {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + fade);
      source.stop(ctx.currentTime + fade + .02);
    } catch { /* already stopped */ }
  }

  return {
    load,
    get ready() { return buffers.size > 0; },
    get ringing() { return ring?.kind ?? null; },
    ring(kind) {
      stopRing(.04);
      const voice = play(kind === 'second' ? 'ringSecond' : 'ringFirst', { loop: kind === 'second', gain: kind === 'second' ? .95 : .7 });
      if (voice) ring = { ...voice, kind };
      return Boolean(voice);
    },
    stopRing,
    buzz(profile, strength = 1) {
      return Boolean(play(profile === 'strong' ? 'buzzStrong' : 'buzzSoft', { gain: .9 * Math.min(1, strength) }));
    },
    tap() { return Boolean(play('tap', { gain: .8 })); },
    dispose() { stopRing(0); emitter?.release?.(); emitter = null; }
  };
}
