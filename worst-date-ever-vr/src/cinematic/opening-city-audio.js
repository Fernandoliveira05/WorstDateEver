// City and bird sound of the opening flight (Shots 01–07).
//
//   beds      street traffic + wind (CC0 field recordings already in the game),
//             non-positional on the `environment` category; the wind swells with
//             the bird's speed while the camera rides with it.
//   one-shots wing flaps (synced to Fly_Flap / Brake_Flare / Hop_In beats),
//             chirps, foot tap, feather rustle — positional at the bird;
//             car passes — positional at the passing car, following it.
// Everything is routed through categoryBus (audio-design.mjs), so the volume
// sliders on the phone's Ajustes screen apply. Narration is not voiced here.

import { categoryBus } from '../audio-design.mjs';

const FILES = Object.freeze({
  traffic: 'sfx/ambience/street-traffic-01.ogg',
  wind: 'sfx/ambience/wind-leaves-01.ogg',
  flap: 'opening/wing-flap.ogg',
  chirpA: 'opening/chirp-a.ogg',
  chirpB: 'opening/chirp-b.ogg',
  tap: 'opening/foot-tap.ogg',
  rustle: 'opening/feather-rustle.ogg',
  car: 'opening/car-pass.ogg'
});

/**
 * @param {{ getContext: () => AudioContext|null, base: string, config: object }} options
 *   base: URL of public/assets/audio/ (with trailing slash)
 */
export function createOpeningCityAudio({ getContext, base, config }) {
  const buffers = new Map();
  let loading = null;
  const beds = new Map();   // key -> { source, gain }
  const cars = [];          // active following car voices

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
      } catch (error) { console.warn('[opening] city sound missing', file, error); }
    })).then(() => true);
    return loading;
  }

  function panner(ctx, position, refDistance) {
    const node = ctx.createPanner();
    node.panningModel = 'HRTF';
    node.distanceModel = 'inverse';
    node.refDistance = refDistance;
    node.rolloffFactor = 1.1;
    node.maxDistance = 120;
    setPosition(node, position);
    return node;
  }
  function setPosition(node, p) {
    if (node.positionX) { node.positionX.value = p[0]; node.positionY.value = p[1]; node.positionZ.value = p[2]; }
    else node.setPosition?.(p[0], p[1], p[2]);
  }

  function oneShot(key, { gain = 1, position = null, refDistance = .6, rate = 1, category = 'environment' } = {}) {
    const ctx = context();
    const buffer = buffers.get(key);
    const bus = ctx && categoryBus(ctx, category, 'diegetic');
    if (!ctx || !buffer || !bus) return null;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = ctx.createGain();
    level.gain.value = gain;
    let spatial = null;
    if (position) { spatial = panner(ctx, position, refDistance); source.connect(level).connect(spatial).connect(bus); }
    else source.connect(level).connect(bus);
    source.start();
    source.onended = () => { try { level.disconnect(); spatial?.disconnect(); } catch { /* noop */ } };
    return { source, level, spatial };
  }

  function bed(key, target, fade) {
    const ctx = context();
    if (!ctx) return;
    let voice = beds.get(key);
    if (!voice) {
      const buffer = buffers.get(key);
      const bus = categoryBus(ctx, 'environment', 'diegetic');
      if (!buffer || !bus || target <= 0) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(bus);
      source.start(0, Math.random() * buffer.duration);
      voice = { source, gain };
      beds.set(key, voice);
    }
    const now = ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(target, now + Math.max(.02, fade));
    if (target <= 0) {
      const old = voice;
      beds.delete(key);
      try { old.source.stop(now + fade + .05); } catch { /* noop */ }
    }
  }

  const bedConfig = config.cityBed;
  let bedLevel = 0;

  return {
    load,
    get ready() { return buffers.size > 0; },
    /** City bed in (fade seconds). */
    cityIn(fade = bedConfig.fadeIn) {
      bedLevel = 1;
      bed('traffic', bedConfig.traffic, fade);
      bed('wind', bedConfig.wind, fade);
    },
    cityOut(fade = bedConfig.fadeOut) {
      bedLevel = 0;
      bed('traffic', 0, fade);
      bed('wind', 0, fade);
    },
    /** Lower the street to "heard through the window" (inside the room). */
    cityMuffled(fade = 1.5) {
      if (!bedLevel) return;
      bed('traffic', bedConfig.traffic * .35, fade);
      bed('wind', bedConfig.wind * .25, fade);
    },
    /** Wind rush with the bird's airspeed while the camera rides along. */
    airspeed(speed) {
      const voice = beds.get('wind');
      const ctx = context();
      if (!voice || !ctx || !bedLevel) return;
      const target = bedConfig.wind * (.65 + Math.min(1, speed / 7) * .75);
      voice.gain.gain.setTargetAtTime(target, ctx.currentTime, .4);
    },
    flap(position, strength = 1) { return oneShot('flap', { position, gain: config.flap * strength, refDistance: .5, rate: .92 + Math.random() * .16 }); },
    chirp(position, which = 'a') { return oneShot(which === 'b' ? 'chirpB' : 'chirpA', { position, gain: config.chirp, refDistance: 1.2 }); },
    tap(position) { return oneShot('tap', { position, gain: config.tap, refDistance: .4 }); },
    rustle(position) { return oneShot('rustle', { position, gain: config.rustle, refDistance: .5 }); },
    /** A car passing near the listener; `follow()` returns its current position. */
    carPass(follow, gain = config.carPass.gain) {
      const voice = oneShot('car', { position: follow(), gain, refDistance: 3.5, rate: .9 + Math.random() * .2 });
      if (!voice) return false;
      const item = { voice, follow };
      cars.push(item);
      voice.source.addEventListener('ended', () => { const i = cars.indexOf(item); if (i >= 0) cars.splice(i, 1); });
      return true;
    },
    /** Per frame: car voices follow their cars. */
    tick() { for (const { voice, follow } of cars) setPosition(voice.spatial, follow()); },
    stopAll(fade = .5) {
      this.cityOut(fade);
      for (const { voice } of cars.splice(0)) { try { voice.source.stop(); } catch { /* noop */ } }
    }
  };
}
