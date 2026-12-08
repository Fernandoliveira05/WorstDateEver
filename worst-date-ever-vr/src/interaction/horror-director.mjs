/**
 * Pure horror audio director.
 *
 * It does not play anything: it turns observable game state into a score
 * plan (vertical layer gains, bar-quantised transitions, silence windows,
 * randomised ambient events, pre-scare tells and a jumpscare decision). The
 * Web Audio glue in `audio-runtime.mjs` applies that plan with ramps and the
 * existing buses.
 *
 * Reference ideas adopted:
 * - Half-Life: Alyx commentary `a1_01_music` / `a3_06_soundscapes`: music is a
 *   state signal, not a constant score; volume follows position and the door
 *   state; repeat an off-screen cue at varying volume to imply a hidden source.
 * - `a4_04_strider_sounds`: enemy pre-attack audio tells make danger fair.
 * - `a3_03_reviver_foreshadowing`: VR is intense by default, so foreshadow with
 *   sound and deliberate silence instead of only louder stingers.
 * - FMOD adaptive music: shared tempo, transitions on the next bar of the audio
 *   clock, cooldowns instead of spamming stingers.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const round = (value, digits = 4) => Number(value.toFixed(digits));

export const DIRECTOR_LEVELS = Object.freeze(['calm', 'uneasy', 'tense', 'panic', 'recovery']);

function dataBlock(catalog) {
  return catalog?.physicsAudio?.director ?? audioCatalog?.physicsAudio?.director ?? {};
}

export function directorSettings(catalog = audioCatalog) {
  const data = dataBlock(catalog);
  return {
    barSeconds: finite(data.barSeconds, 2),
    recoverySeconds: finite(data.recoverySeconds, 18),
    scareCooldownSeconds: finite(data.scareCooldownSeconds, 26),
    tellCooldownSeconds: finite(data.tellCooldownSeconds, 12),
    tellLeadSeconds: finite(data.tellLeadSeconds, 1.4),
    ambientIntervalS: data.ambientIntervalS ?? [10, 22],
    silenceIntervalS: data.silenceIntervalS ?? [26, 48],
    silenceMinSeconds: finite(data.silenceMinSeconds, 3),
    silenceMaxSeconds: finite(data.silenceMaxSeconds, 7),
    thresholds: {
      uneasy: finite(data.thresholds?.uneasy, .22),
      tense: finite(data.thresholds?.tense, .5),
      panic: finite(data.thresholds?.panic, .78)
    },
    panicTension: finite(data.thresholds?.panic, .78),
    levels: data.levels ?? {},
    weights: data.weights ?? {},
    events: Array.isArray(data.events) ? data.events : [],
    scare: data.scare ?? {},
    intensity: finite(data.intensity, .8)
  };
}

/** Deterministic RNG for tests and reproducible scares. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Next musical bar boundary. Exactly on a bar returns that same instant. */
export function nextBar(now, barSeconds = 2) {
  const bar = Math.max(.05, finite(barSeconds, 2));
  const time = Math.max(0, finite(now, 0));
  const bars = Math.ceil(time / bar - 1e-9);
  return round(Math.max(time, bars * bar), 4);
}

export function estimateTension(input = {}, weights = {}) {
  const keys = [
    ['threatProximity', .38], ['environmentalDanger', .18],
    ['playerIsolation', .14], ['darkness', .16], ['unrest', .14]
  ];
  let total = 0;
  let weightSum = 0;
  for (const [key, fallback] of keys) {
    const weight = Math.max(0, finite(weights[key], fallback));
    total += clamp(finite(input[key], 0), 0, 1) * weight;
    weightSum += weight;
  }
  const estimated = weightSum > 0 ? total / weightSum : 0;
  const explicit = input.tension === undefined ? null : clamp(finite(input.tension, 0), 0, 1);
  if (explicit === null) return clamp(estimated, 0, 1);
  return clamp(explicit * .6 + estimated * .4, 0, 1);
}

export function levelForTension(tension, thresholds = {}, recovery = false) {
  if (recovery) return 'recovery';
  const t = clamp(finite(tension, 0), 0, 1);
  if (t >= finite(thresholds.panic, .78)) return 'panic';
  if (t >= finite(thresholds.tense, .5)) return 'tense';
  if (t >= finite(thresholds.uneasy, .22)) return 'uneasy';
  return 'calm';
}

function defaultLevels() {
  return {
    calm: { roomTone: 1, drone: .1, dissonance: 0, stinger: 0 },
    uneasy: { roomTone: .85, drone: .28, dissonance: .06, stinger: 0 },
    tense: { roomTone: .65, drone: .48, dissonance: .32, stinger: 0 },
    panic: { roomTone: .45, drone: .58, dissonance: .68, stinger: .12 },
    recovery: { roomTone: .8, drone: .22, dissonance: .03, stinger: 0 }
  };
}

function normalizedLevels(provided) {
  const defaults = defaultLevels();
  const out = {};
  for (const name of DIRECTOR_LEVELS) {
    out[name] = { ...defaults[name], ...(provided?.[name] ?? {}) };
  }
  return out;
}

/**
 * Creates the director. Call `update(input, now)` each frame (or at a lower
 * cadence, e.g. 10 Hz); returns a plan. Nothing here touches Web Audio.
 */
export function createHorrorDirector({
  catalog = audioCatalog, now = 0, rng = Math.random,
  intensity = null, reduced = false, data = null
} = {}) {
  const settings = { ...directorSettings(catalog), ...(data ?? {}) };
  const levels = normalizedLevels(settings.levels);
  let clock = finite(now, 0);
  let lastUpdate = clock;
  let tension = 0;
  let level = 'calm';
  let lastScare = -Infinity;
  let lastTell = -Infinity;
  let tellHeardAt = -Infinity;
  let scareAllowedAfter = 0;
  let silenceUntil = 0;
  let nextAmbientAt = clock + 3;
  let nextSilenceAt = clock + settings.silenceIntervalS[0];
  let currentIntensity = clamp(intensity ?? settings.intensity, 0, 1);
  let accessibility = Boolean(reduced);
  const eventCooldowns = new Map();

  function setNow(value) {
    if (Number.isFinite(Number(value))) clock = Number(value);
    return clock;
  }

  function scaledLevels(targetLevel) {
    const base = levels[targetLevel] ?? levels.calm;
    const scale = layer => layer === 'roomTone' ? 1 : currentIntensity;
    const silent = clock < silenceUntil;
    return {
      roomTone: round(base.roomTone * (silent ? .35 : 1), 3),
      drone: round(silent ? 0 : base.drone * scale('drone'), 3),
      dissonance: round(silent ? 0 : base.dissonance * scale('dissonance'), 3),
      stinger: round(silent ? 0 : base.stinger * scale('stinger'), 3)
    };
  }

  function eligibleEvent(at, input = {}) {
    const pool = settings.events.filter(event => {
      const until = eventCooldowns.get(event.id) ?? -Infinity;
      if (at < until) return false;
      if (Array.isArray(event.rooms) && event.rooms.length &&
          !event.rooms.includes(input.currentRoom)) return false;
      if (Array.isArray(event.phases) && event.phases.length &&
          !event.phases.includes(input.narrativePhase)) return false;
      if (event.minTension !== undefined && tension < finite(event.minTension, 0)) return false;
      if (event.maxTension !== undefined && tension > finite(event.maxTension, 1)) return false;
      return true;
    });
    if (!pool.length) return null;
    const weighted = [];
    for (const event of pool) {
      const weight = Math.max(0, finite(event.weight, 1));
      for (let i = 0; i < Math.ceil(weight * 10); i++) weighted.push(event);
    }
    if (!weighted.length) return null;
    return weighted[Math.floor(rng() * weighted.length) % weighted.length];
  }

  function scheduleAmbient(at, input = {}) {
    if (at < nextAmbientAt) return null;
    const interval = settings.ambientIntervalS;
    const low = Math.max(1, finite(interval[0], 10));
    const high = Math.max(low, finite(interval[1], 22));
    // Tense scenes get denser ambience; calm rooms breathe longer.
    const tensionScale = 1.15 - clamp(tension, 0, 1) * .45;
    const chosen = eligibleEvent(at, input);
    nextAmbientAt = at + (low + rng() * (high - low)) * tensionScale;
    if (!chosen) return null;
    eventCooldowns.set(chosen.id, at + finite(chosen.cooldownS, 20));
    return {
      ...chosen,
      at: round(at + rng() * 1.2, 3),
      gain: round(clamp(finite(chosen.gain, .55) * (.7 + tension * .5), .1, 1), 3),
      // `direction` is where the sound should seem to come from relative to
      // the head; the runtime turns it into a world position.
      direction: chosen.direction ?? 'behind',
      source: chosen.cue ?? chosen.sound ?? 'events.ambience'
    };
  }

  function scheduleSilence(at) {
    if (at < nextSilenceAt) return null;
    const [low, high] = settings.silenceIntervalS;
    nextSilenceAt = at + finite(low, 26) + rng() * (finite(high, 48) - finite(low, 26));
    if (tension < settings.thresholds.tense) return null;
    const length = settings.silenceMinSeconds +
      rng() * (settings.silenceMaxSeconds - settings.silenceMinSeconds);
    silenceUntil = at + length;
    return { at: round(at, 3), until: round(silenceUntil, 3), seconds: round(length, 2) };
  }

  function maybeScare(at, input) {
    if (input.allowScare === false) return null;
    if (currentIntensity <= 0) return null;
    if (tension < settings.panicTension) return null;
    if (at - lastScare < settings.scareCooldownSeconds) return null;
    if (at < scareAllowedAfter) return null;
    const prior = clamp(finite(input.priorAmbience, .35), 0, 1);
    const contrast = clamp(1.05 - prior * .35, .6, 1.05);
    const gain = clamp(
      Math.min(finite(settings.scare.gain, .8), .38 + currentIntensity * .5) *
      contrast * (accessibility ? .55 : 1),
      0, 1
    );
    lastScare = at;
    silenceUntil = 0;
    return {
      at: round(at, 3),
      gain: round(gain, 3),
      localized: settings.scare.localized ?? 'behind',
      distanceM: finite(settings.scare.distanceM, 1.6),
      musicHitAt: round(nextBar(at, settings.barSeconds), 3),
      musicHit: settings.scare.musicHit ?? 'events.monster_sting',
      tellCue: settings.scare.tellCue ?? 'events.monster_glimpse',
      tellLeadUsed: Boolean(input.tellHeard) || at - tellHeardAt <= settings.tellLeadSeconds * 1.5,
      recoveryUntil: round(at + settings.recoverySeconds, 3),
      reason: 'panic-threshold'
    };
  }

  function maybeTell(at, input) {
    if (input.allowScare === false) return null;
    if (currentIntensity <= 0) return null;
    if (tension < settings.thresholds.tense) return null;
    if (at - lastScare < settings.scareCooldownSeconds) return null;
    if (at - lastTell < settings.tellCooldownSeconds) return null;
    if (at < scareAllowedAfter) return null;
    lastTell = at;
    tellHeardAt = at;
    scareAllowedAfter = at + settings.tellLeadSeconds;
    return {
      at: round(at, 3),
      leadS: round(settings.tellLeadSeconds, 3),
      gain: round(clamp(.18 + tension * .22, .1, .5) * (accessibility ? .6 : 1), 3),
      source: settings.scare.tellCue ?? 'events.monster_glimpse',
      direction: settings.scare.localized ?? 'behind',
      scareWindow: [
        round(scareAllowedAfter, 3),
        round(scareAllowedAfter + 2.4, 3)
      ]
    };
  }

  /**
   * `input` (all 0..1 unless stated): tension, threatProximity,
   * environmentalDanger, playerIsolation, darkness, unrest, priorAmbience,
   * currentRoom, narrativePhase, timeSinceLastScare (seconds), allowScare.
   */
  function update(input = {}, at = clock) {
    setNow(at);
    const dt = clamp(clock - lastUpdate, 0, .5);
    lastUpdate = clock;
    if (input.timeSinceLastScare !== undefined && Number.isFinite(input.timeSinceLastScare))
      lastScare = clock - Math.max(0, input.timeSinceLastScare);

    const target = estimateTension(input, settings.weights);
    const smoothing = input.smoothing ?? .8;
    const tau = Math.max(.08, finite(smoothing, .8));
    tension = tension + (target - tension) * (1 - Math.exp(-dt / tau));
    if (dt === 0) tension = target;

    const recovering = clock - lastScare < settings.recoverySeconds;
    const nextLevel = levelForTension(tension, settings.thresholds, recovering);

    let transitionAt = null;
    let transition = null;
    const previousLevel = level;
    const previousLayers = scaledLevels(previousLevel);
    const changed = nextLevel !== level;
    if (changed) {
      level = nextLevel;
      // Layers change on the next musical bar so the score never cuts mid-bar.
      transitionAt = nextBar(clock, settings.barSeconds);
      transition = {
        from: previousLevel, to: nextLevel, at: transitionAt,
        durationS: settings.barSeconds,
        curve: 'equal-power'
      };
    }

    // Silence is decided before the layer gains are computed so the plan that
    // starts a silence window is already the quiet one.
    const silence = recovering ? null : scheduleSilence(clock);
    const layers = scaledLevels(level);
    if (level === 'panic' && !recovering && clock >= silenceUntil) layers.stinger = round(
      clamp(.08 + tension * .12, 0, .3) * currentIntensity, 3);

    const ambientEvent = level === 'panic' ? null : scheduleAmbient(clock, input);
    const tell = maybeTell(clock, input);
    const scare = maybeScare(clock, input);
    if (scare) {
      // The musical hit lands on the next bar; the localised sound is now.
      level = 'panic';
      layers.stinger = round(clamp(.12 + currentIntensity * .2, .1, .4) * currentIntensity, 3);
    }
    return {
      now: round(clock, 3),
      room: input.currentRoom ?? 'unknown',
      phase: input.narrativePhase ?? 'unknown',
      level,
      previousLevel,
      previousLayers,
      transition,
      transitionAt,
      applyAt: transitionAt ?? round(clock, 3),
      bars: { barSeconds: settings.barSeconds, nextBar: nextBar(clock, settings.barSeconds) },
      tension: round(tension, 4),
      targetTension: round(target, 4),
      settings: {
        intensity: round(currentIntensity, 3),
        reduced: accessibility,
        scareCooldownSeconds: settings.scareCooldownSeconds,
        recoverySeconds: settings.recoverySeconds
      },
      layers,
      tell,
      scare,
      ambientEvent,
      silence,
      silenceUntil: round(silenceUntil, 3),
      lastScare: Number.isFinite(lastScare) ? round(lastScare, 3) : null,
      canScare: !recovering && clock - lastScare >= settings.scareCooldownSeconds
    };
  }

  function notifyScare(at = clock, { tellHeard = false } = {}) {
    setNow(at);
    lastScare = clock;
    scareAllowedAfter = 0;
    silenceUntil = 0;
    if (tellHeard) lastTell = clock - settings.tellLeadSeconds;
    return { at: clock, recoveryUntil: clock + settings.recoverySeconds };
  }

  function setIntensity(value) {
    currentIntensity = clamp(finite(value, currentIntensity), 0, 1);
    return currentIntensity;
  }

  function setReduced(value) {
    accessibility = Boolean(value);
    return accessibility;
  }

  function reset(at = 0) {
    clock = finite(at, 0);
    lastUpdate = clock;
    tension = 0;
    level = 'calm';
    lastScare = -Infinity;
    lastTell = -Infinity;
    tellHeardAt = -Infinity;
    scareAllowedAfter = 0;
    silenceUntil = 0;
    nextAmbientAt = clock + 3;
    nextSilenceAt = clock + settings.silenceIntervalS[0];
    eventCooldowns.clear();
  }

  return {
    update, notifyScare, setIntensity, setReduced, reset, setNow,
    get state() {
      return {
        tension: round(tension, 4), level,
        lastScare: Number.isFinite(lastScare) ? round(lastScare, 3) : null,
        recoveryRemaining: round(Math.max(0, lastScare + settings.recoverySeconds - clock), 3),
        silenceUntil: round(silenceUntil, 3), intensity: currentIntensity, reduced: accessibility
      };
    },
    get settings() { return { ...settings, levels }; }
  };
}
