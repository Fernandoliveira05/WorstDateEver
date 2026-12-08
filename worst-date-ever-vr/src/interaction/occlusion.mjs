/**
 * Pure occlusion, transmission, air absorption and room-reverb rules.
 *
 * Steam Audio's direct effect separates three things that are easy to confuse:
 * distance attenuation (gain), air absorption / material transmission
 * (frequency response) and occlusion (how much of the direct path is blocked).
 * This module reproduces that split with the data in
 * `audio-design.json > physicsAudio.occlusion/rooms`, then the Web Audio layer
 * turns the result into a low-pass filter, a gain and a convolver send.
 *
 * Reference ideas adopted:
 * - `steam-audio/core/src/core/direct_effect.cpp`: `applyDistanceAttenuation`,
 *   `applyAirAbsorption`, `applyOcclusion` + per-band transmission, with the EQ
 *   normalised so the common gain does not double-attenuate.
 * - `direct_simulator.cpp`: occlusion is 0..1 visibility, transmission is the
 *   product of material coefficients along the ray.
 * - `research/liquid-and-audio.md`: 0.1 s attack / 0.3 s release when a door
 *   closes, air cutoff `max(800, 20000 * exp(-d/40))`, Sabine RT60 and a
 *   generated impulse response per room.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const round = (value, digits = 4) => Number(value.toFixed(digits));
const dbToGain = db => 10 ** (db / 20);

function dataBlock(catalog) {
  return catalog?.physicsAudio?.occlusion ?? audioCatalog?.physicsAudio?.occlusion ?? {};
}

export function occlusionSettings(catalog = audioCatalog) {
  const data = dataBlock(catalog);
  return {
    attackS: finite(data.attackS, .1),
    releaseS: finite(data.releaseS, .3),
    closedDoorGainDb: finite(data.closedDoorGainDb, -14),
    closedDoorLowpassHz: finite(data.closedDoorLowpassHz, 700),
    wallGainDb: finite(data.wallGainDb, -20),
    wallLowpassHz: finite(data.wallLowpassHz, 500),
    airScaleM: finite(data.airAbsorptionScaleM, 40),
    minAirCutoffHz: finite(data.minAirCutoffHz, 800),
    maxAirCutoffHz: finite(data.maxAirCutoffHz, 20000),
    transmission: data.transmission ?? {}
  };
}

/** Material transmission coefficient (0 = opaque, 1 = open). */
export function transmissionCoefficient(material, catalog = audioCatalog) {
  const table = occlusionSettings(catalog).transmission;
  return clamp(finite(table[material], .18), 0, 1);
}

/** Transmission for a wall made of `material` and optionally a door. */
export function transmissionFor({ material = 'wood', thicknessM = .04 } = {}, catalog = audioCatalog) {
  const coefficient = transmissionCoefficient(material, catalog);
  const thickness = Math.max(.005, finite(thicknessM, .04));
  // Thin panels leak more than thick walls; the exponent is a design
  // approximation, not a measured material model.
  return clamp(coefficient * Math.pow(.04 / thickness, .35), .005, 1);
}

/**
 * Occlusion of a source relative to the listener.
 *
 * `doorOpen` is 0 (closed) .. 1 (fully open). The closed-door gain/low-pass
 * crossfades to transparent as the door opens, which is what makes a corridor
 * source audible again without a hard cut.
 */
export function computeOcclusion({
  sourceRoom = 'bedroom', listenerRoom = 'bedroom', doorOpen = null,
  distanceM = 1, portal = null, wallMaterial = 'wood', catalog = audioCatalog
} = {}) {
  const settings = occlusionSettings(catalog);
  const sameRoom = sourceRoom === listenerRoom;
  const air = airAbsorption(distanceM, catalog);
  if (sameRoom) {
    return {
      sameRoom: true, occlusion: 0, gain: 1,
      lowpassHz: air.lowpassHz, air,
      door: null, reason: 'same-room'
    };
  }
  const openness = clamp(finite(doorOpen, portal?.doorOpen ?? 0), 0, 1);
  const hasDoor = portal?.kind === 'door' || doorOpen !== null;
  const closedGainDb = hasDoor ? settings.closedDoorGainDb : settings.wallGainDb;
  const closedLowpass = hasDoor ? settings.closedDoorLowpassHz : settings.wallLowpassHz;
  const material = portal?.material ?? wallMaterial;
  const transmission = transmissionFor({ material }, catalog);
  const closedGain = clamp(dbToGain(closedGainDb) * (.7 + transmission * .6), .01, 1);
  // Equal-power-ish fade from closed to open keeps the middle of the swing
  // audible while the door opens.
  const gain = clamp(closedGain + (1 - closedGain) * openness ** 1.35, 0, 1);
  const lowpassHz = clamp(
    closedLowpass + (settings.maxAirCutoffHz - closedLowpass) * openness ** 1.2,
    120, settings.maxAirCutoffHz
  );
  const occlusion = clamp(1 - gain, 0, 1);
  return {
    sameRoom: false,
    occlusion: round(occlusion),
    gain: round(gain * air.gain),
    lowpassHz: round(Math.min(lowpassHz, air.lowpassHz), 1),
    air,
    door: {
      open: round(openness, 3),
      material,
      transmission: round(transmission, 3),
      closedGainDb,
      closedLowpassHz: closedLowpass
    },
    reason: hasDoor ? 'door-portal' : 'wall'
  };
}

/** Air absorption: distance-dependent high-frequency loss. */
export function airAbsorption(distanceM, catalog = audioCatalog) {
  const settings = occlusionSettings(catalog);
  const distance = Math.max(0, finite(distanceM, 0));
  const cutoff = clamp(
    settings.maxAirCutoffHz * Math.exp(-distance / settings.airScaleM),
    settings.minAirCutoffHz, settings.maxAirCutoffHz
  );
  return {
    distanceM: round(distance, 3),
    lowpassHz: round(cutoff, 1),
    gain: round(clamp(Math.exp(-distance / 180), .5, 1), 4)
  };
}

/**
 * Exponential smoother with separate attack and release. The values are time
 * constants that reach ~95% after the configured time, matching the 0.1 s /
 * 0.3 s rule from the Steam Audio research notes.
 */
export function smoothOcclusion(current, target, {
  dt = 1 / 72, attackS = .1, releaseS = .3
} = {}) {
  const from = clamp(finite(current, 0), 0, 1);
  const to = clamp(finite(target, 0), 0, 1);
  const seconds = to > from ? attackS : releaseS;
  const tau = Math.max(.002, finite(seconds, .1) / 3);
  const alpha = 1 - Math.exp(-Math.max(0, finite(dt, 0)) / tau);
  return round(from + (to - from) * alpha, 5);
}

/** Smooths a full occlusion result (gain + low-pass together). */
export function smoothOcclusionState(current, target, options = {}) {
  const previous = current ?? { gain: 1, lowpassHz: 20000, occlusion: 0 };
  const attack = clamp(finite(options.attackS, .1), .005, 2);
  const release = clamp(finite(options.releaseS, .3), .005, 4);
  const dt = finite(options.dt, 1 / 72);
  const sameDirection = clamp(finite(target?.gain, 1), 0, 1) <
    clamp(finite(previous.gain, 1), 0, 1);
  const seconds = sameDirection ? attack : release;
  const tau = Math.max(.002, seconds / 3);
  const alpha = 1 - Math.exp(-Math.max(0, dt) / tau);
  const lerp = (a, b) => a + (b - a) * alpha;
  return {
    gain: round(lerp(finite(previous.gain, 1), finite(target?.gain, 1)), 5),
    lowpassHz: round(lerp(finite(previous.lowpassHz, 20000), finite(target?.lowpassHz, 20000)), 1),
    occlusion: round(lerp(finite(previous.occlusion, 0), finite(target?.occlusion, 0)), 5),
    sameRoom: target?.sameRoom ?? previous.sameRoom ?? false
  };
}

/** Sabine RT60 when a room only declares volume and absorption area. */
export function sabineRt60(volumeM3, surfaceAreaM2, absorption = .25) {
  const volume = Math.max(.1, finite(volumeM3, 30));
  const area = Math.max(.1, finite(surfaceAreaM2, volume * 2));
  const alpha = clamp(finite(absorption, .25), .01, 1);
  return clamp(.161 * volume / (area * alpha), .08, 6);
}

/**
 * Spec for a generated impulse response. The runtime fills a noise buffer with
 * an exponential decay and a short pre-delay; the pure spec is testable.
 */
export function reverbSpec(roomId, catalog = audioCatalog) {
  const rooms = catalog?.physicsAudio?.rooms ?? audioCatalog?.physicsAudio?.rooms ?? {};
  const room = rooms[roomId] ?? rooms.default ?? {};
  const rt60 = finite(room.rt60, sabineRt60(
    finite(room.volumeM3, 35), finite(room.surfaceAreaM2, 70), finite(room.absorption, .25)
  ));
  return {
    room: roomId,
    rt60S: round(rt60, 3),
    durationS: round(clamp(rt60 * finite(room.tailScale, 1.35), .15, 8), 3),
    preDelayS: round(finite(room.preDelayS, .012), 4),
    wetGain: round(clamp(finite(room.wetGain, .2), 0, .7), 3),
    damping: clamp(finite(room.damping, .55), 0, .95),
    earlyTaps: Array.isArray(room.earlyTaps) ? room.earlyTaps.slice(0, 6) : [.011, .019, .031, .047],
    notes: room.notes ?? ''
  };
}

/**
 * Equal-power crossfade between two room reverb beds. The result is a pure
 * schedule; the runtime only ramps the wet gains at the given times.
 */
export function roomCrossfade(fromRoom, toRoom, {
  now = 0, crossfadeS = 1.2
} = {}) {
  const duration = clamp(finite(crossfadeS, 1.2), .05, 8);
  return {
    from: fromRoom, to: toRoom, startedAt: now, endsAt: now + duration,
    durationS: duration,
    curve: 'equal-power',
    gains: [
      { room: fromRoom, at: now, from: 1, to: 0 },
      { room: toRoom, at: now, from: 0, to: 1 }
    ],
    sample(at) {
      const t = clamp((at - now) / duration, 0, 1);
      return {
        [fromRoom]: round(Math.cos(t * Math.PI / 2), 4),
        [toRoom]: round(Math.sin(t * Math.PI / 2), 4)
      };
    }
  };
}

/**
 * Door state -> occlusion for the two rooms it connects. `open` is 0..1.
 * This is the only place the runtime needs to touch when a door closes.
 */
export function doorOcclusion(roomA, roomB, open, catalog = audioCatalog) {
  const aToB = computeOcclusion({
    sourceRoom: roomB, listenerRoom: roomA, doorOpen: open, distanceM: 2,
    portal: { kind: 'door', material: 'wood' }, catalog
  });
  return {
    open: clamp(finite(open, 0), 0, 1),
    roomA, roomB,
    aToB,
    bToA: computeOcclusion({
      sourceRoom: roomA, listenerRoom: roomB, doorOpen: open, distanceM: 2,
      portal: { kind: 'door', material: 'wood' }, catalog
    })
  };
}
