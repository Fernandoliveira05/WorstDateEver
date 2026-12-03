/**
 * Single runtime for the audio design catalog (content/shared/audio-design.json).
 *
 * The catalog names every sound by narrative layer and by source. `synth:`
 * sources delegate to the procedural synths the game already had, so wiring a
 * cue through here changes nothing audible. `file:` sources are fetched and
 * decoded once per AudioContext; `todo` sources stay silent and log a single
 * dev hint so the missing sound is visible without breaking the scene.
 */
import audioCatalog from '../content/shared/audio-design.json' with { type: 'json' };
import { playPropSound } from './date/prop-audio.js';
import { playEatSound } from './food-eating.js';

export const DEFAULT_AUDIO_CATALOG = audioCatalog;

const LAYER_NAMES = ['diegetic', 'metadiegetic', 'nondiegetic'];
const SYNTH_SOURCE = /^synth:[a-z0-9][a-z0-9-]*$/;
const FILE_SOURCE = /^file:assets\/audio\/[^\s]+\.(ogg|mp3|wav|m4a|aac|flac)$/i;
const EVENT_ALIASES = Object.freeze({
  impact: 'hit', collision: 'hit', dropped: 'drop',
  prop_impact: 'hit', prop_break: 'break'
});
const ZERO_OFFSET = Object.freeze({ x: 0, y: 0, z: 0, length: () => 0 });

const busCache = new WeakMap();
const bufferCache = new WeakMap();
const loggedTodos = new Set();

// Presets implemented by this module or registered by the bedroom layer.
// `synth:<name>` in the catalog must use one of these names.
export const SYNTH_PRESETS = Object.freeze([
  'prop', 'eat', 'venue',
  'bedroom-room-tone', 'bedroom-hall-tone', 'bedroom-buzz',
  'bedroom-match', 'bedroom-tone', 'bedroom-mint', 'bedroom-latch',
  'bedroom-locked-rattle', 'bedroom-shatter', 'bedroom-creature-sting',
  'bedroom-teleport', 'bedroom-croak'
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function isDev() {
  try { return Boolean(import.meta.env?.DEV); } catch { return false; }
}

/** Classifies a cue source so tests and the report can check it. */
export function cueSourceKind(source) {
  if (typeof source !== 'string') return 'missing';
  if (source === 'todo') return 'todo';
  if (SYNTH_SOURCE.test(source)) return 'synth';
  if (FILE_SOURCE.test(source)) return 'file';
  return 'invalid';
}

/** Returns an array of human-readable problems; empty means valid. */
export function cueProblems(cue, { allowNull = false } = {}) {
  if (cue == null) return allowNull ? [] : ['cue is null'];
  const problems = [];
  if (!LAYER_NAMES.includes(cue.layer)) problems.push(`invalid layer: ${cue.layer}`);
  const kind = cueSourceKind(cue.source);
  if (kind === 'missing') problems.push('missing source');
  if (kind === 'invalid') problems.push(`invalid source: ${cue.source}`);
  if (typeof cue.volume !== 'number' || cue.volume < 0 || cue.volume > 1)
    problems.push(`volume out of range: ${cue.volume}`);
  if (cue.pitchJitter !== undefined &&
      (typeof cue.pitchJitter !== 'number' || cue.pitchJitter < 0 || cue.pitchJitter > 1))
    problems.push(`pitchJitter out of range: ${cue.pitchJitter}`);
  if (!cue.notes || typeof cue.notes !== 'string') problems.push('missing pt-BR notes');
  return problems;
}

/**
 * Visits every cue in the catalog with a stable path such as
 * `objects/wine-glass/use/drink`. Null cues (an object that cannot break) are
 * visited too so callers can decide whether to allow them.
 */
export function eachCue(catalog = audioCatalog, visit) {
  const walk = (value, path, allowNull = false) => {
    if (value == null) {
      if (allowNull) visit(path, value, { allowNull });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (typeof value !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(value, 'source')) {
      visit(path, value, { allowNull });
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const next = path ? `${path}/${key}` : key;
      walk(child, next, key === 'break');
    }
  };
  for (const section of ['materials', 'defaults', 'objects', 'ambience', 'events'])
    walk(catalog?.[section] ?? {}, section);
}

/**
 * Fallback order: object event -> object use -> material event -> catalog
 * default. Surface profiles never replace a cue; they damp the chosen cue.
 */
export function resolveCue(catalog = audioCatalog, objectId, event, { surface } = {}) {
  const objects = catalog?.objects ?? {};
  const materials = catalog?.materials ?? {};
  const defaults = catalog?.defaults ?? {};
  const object = objectId ? objects[objectId] : null;
  const materialId = object?.material ?? null;
  const material = materialId ? materials[materialId] : null;
  const surfaceProfile = surface ? catalog?.surfaces?.[surface] ?? null : null;
  const key = EVENT_ALIASES[event] ?? event;
  const has = (target, name) => Boolean(target) && Object.prototype.hasOwnProperty.call(target, name);
  const result = (cue, via) => ({ cue, via, object, material: materialId, event, surface: surfaceProfile });

  if (object) {
    if (key === 'hit' && surface && has(object.surfaces, surface))
      return result(object.surfaces[surface], `object:${objectId}:surface:${surface}`);
    if (has(object, key)) return result(object[key], `object:${objectId}`);
    if (has(object.use, event)) return result(object.use[event], `object:${objectId}.use`);
    if (has(object.use, key)) return result(object.use[key], `object:${objectId}.use`);
  }
  if (material && has(material, key)) return result(material[key], `material:${materialId}`);
  if (has(defaults, key)) return result(defaults[key], 'default');
  return result(defaults.default ?? null, 'default');
}

/** Convenience wrapper around the shipped catalog. */
export function resolve(objectId, event, options) {
  return resolveCue(audioCatalog, objectId, event, options);
}

/** Music profile for a venue (the song itself still lives in venue-music.js). */
export function resolveMusic(venueId, catalog = audioCatalog) {
  return catalog?.music?.[venueId] ?? null;
}

/** Ambience cue list for an environment. */
export function resolveAmbience(venueId, catalog = audioCatalog) {
  return catalog?.ambience?.[venueId] ?? [];
}

// --- buses ---------------------------------------------------------------

/**
 * One set of three buses per AudioContext:
 * - diegetic: positional, connected straight to the room output;
 * - metadiegetic: head-locked, through a candy filter + echo send;
 * - nondiegetic: dry, through a duck gain controlled by duck().
 */
export function busesFor(context) {
  if (!context) return null;
  const existing = busCache.get(context);
  if (existing) return existing;
  const gain = value => {
    const node = context.createGain();
    node.gain.value = value;
    return node;
  };
  const diegetic = gain(1);
  diegetic.connect(context.destination);
  const metadiegetic = gain(1);
  const metaFilter = context.createBiquadFilter();
  metaFilter.type = 'lowpass';
  metaFilter.frequency.value = 12000;
  const metaDelay = context.createDelay(.3);
  metaDelay.delayTime.value = .115;
  const metaWet = gain(0);
  metadiegetic.connect(metaFilter);
  metaFilter.connect(context.destination);
  metaFilter.connect(metaDelay);
  metaDelay.connect(metaWet);
  metaWet.connect(context.destination);
  const nondiegetic = gain(1);
  const duckGain = gain(1);
  nondiegetic.connect(duckGain);
  duckGain.connect(context.destination);
  const buses = { diegetic, metadiegetic, nondiegetic, metaFilter, metaDelay, metaWet, duckGain };
  busCache.set(context, buses);
  return buses;
}

export function layerBus(context, layer = 'diegetic') {
  const buses = busesFor(context);
  if (!buses) return null;
  return buses[LAYER_NAMES.includes(layer) ? layer : 'diegetic'];
}

/** level 0 = no ducking, 1 = almost silent (max 0.95). */
export function duck(context, level = 0) {
  const buses = busesFor(context);
  if (!buses) return;
  const target = 1 - clamp(Number(level) || 0, 0, .95);
  buses.duckGain.gain.setTargetAtTime(target, context.currentTime, .11);
}

/** Candy/room echo for the metadiegetic bus. 0..1. */
export function setMetaEcho(context, amount = 0) {
  const buses = busesFor(context);
  if (!buses) return;
  const value = clamp(Number(amount) || 0, 0, 1);
  buses.metaFilter.frequency.setTargetAtTime(12000 - value * 9300, context.currentTime, .18);
  buses.metaWet.gain.setTargetAtTime(value * .38, context.currentTime, .18);
}

// --- procedural tone used by the legacy venue cues -----------------------

function echoRoomSound(context, source, amount, output) {
  if (!amount) return;
  const delay = context.createDelay(.25);
  const echo = context.createGain();
  delay.delayTime.value = .125;
  echo.gain.value = amount;
  source.connect(delay).connect(echo).connect(output);
  setTimeout(() => { delay.disconnect(); echo.disconnect(); }, 670);
}

/**
 * The generic one-oscillator cue that venueSound used before the catalog.
 * Keeping it here (instead of in main.js) is what makes "synth:venue" honest.
 */
export function playVenueTone(context, offset, kind, {
  output = context.destination, reduced = false, echo = 0, volumeScale = 1, qteActive = false
} = {}) {
  const pan = context.createStereoPanner();
  const gain = context.createGain();
  const oscillator = context.createOscillator();
  const filter = context.createBiquadFilter();
  const now = context.currentTime;
  const chime = kind === 'entrance';
  const qteCue = kind.startsWith('qte_');
  const interactionCue = kind.startsWith('interaction_');
  const mint = kind === 'mint';
  const level = (mint ? (reduced ? .012 : .026) : qteCue ? kind === 'qte_start' ? .12 : .055 :
    kind === 'interaction_pulse' ? .065 : kind === 'interaction_downbeat' ? .12 : interactionCue ? .075 :
    (kind === 'ambience' || kind === 'step' ? .028 : .09) * (qteActive ? .36 : 1)) * volumeScale;
  const duration = kind === 'qte_start' ? .82 : kind === 'qte_end' ? .42 :
    kind === 'interaction_perfect' ? .34 : kind === 'interaction_combo' ? .40 :
      kind === 'interaction_warning' ? .19 : kind === 'interaction_countdown' ? .14 :
    kind === 'interaction_drop' ? .38 : kind === 'interaction_success' ? .4 : .25;
  pan.pan.value = clamp(offset.x / Math.max(offset.length(), .1), -1, 1);
  oscillator.type = kind === 'ambience' || kind === 'qte_start' || kind === 'interaction_drop' ||
    kind === 'interaction_warning' ? 'triangle' : 'sine';
  oscillator.frequency.setValueAtTime(mint ? 580 : kind === 'qte_start' ? 230 : kind === 'qte_end' ? 360 :
    kind === 'qte_tick' ? 620 : kind === 'interaction_clink' ? 1100 :
    kind === 'interaction_drop' ? 320 : kind === 'interaction_hit' ? 700 :
    kind === 'interaction_perfect' ? 960 : kind === 'interaction_combo' ? 740 :
    kind === 'interaction_warning' ? 160 : kind === 'interaction_countdown' ? 520 :
    kind === 'interaction_pulse' ? 118 : kind === 'interaction_downbeat' ? 88 :
    kind === 'interaction_beat' ? 260 : kind === 'interaction_toss' ? 410 :
    kind === 'interaction_success' ? 760 : kind === 'interaction_fail' ? 180 :
    kind === 'interaction_bite' ? 420 : chime ? 780 : kind === 'ambience' ? 190 : kind === 'step' ? 96 : 490, now);
  oscillator.frequency.exponentialRampToValueAtTime(mint ? 463 : kind === 'qte_start' ? 76 :
    kind === 'qte_end' ? 690 : kind === 'qte_tick' ? 420 :
    kind === 'interaction_clink' ? 700 : kind === 'interaction_success' ? 1180 :
    kind === 'interaction_perfect' ? 1480 : kind === 'interaction_combo' ? 1120 :
    kind === 'interaction_warning' ? 100 : kind === 'interaction_countdown' ? 380 :
    kind === 'interaction_pulse' ? 72 : kind === 'interaction_downbeat' ? 48 :
    kind === 'interaction_drop' || kind === 'interaction_fail' ? 85 :
    kind === 'interaction_beat' ? 180 : kind === 'interaction_toss' ? 300 :
    chime ? 520 : 135, now + duration);
  filter.type = 'lowpass';
  filter.frequency.value = qteActive && !qteCue ? 650 : 12000;
  gain.gain.setValueAtTime(.001, now);
  gain.gain.exponentialRampToValueAtTime(level / (1 + .15 * offset.length()), now + .03);
  gain.gain.exponentialRampToValueAtTime(.001, now + duration);
  oscillator.connect(gain).connect(filter).connect(pan).connect(output);
  echoRoomSound(context, pan, echo, output);
  oscillator.start(now);
  oscillator.stop(now + duration + .02);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); filter.disconnect(); pan.disconnect(); };
  return true;
}

// --- file playback --------------------------------------------------------

function assetUrl(source) {
  const path = source.slice('file:'.length).replace(/^\/+/, '');
  let base = '/';
  try { base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/'; } catch { /* node */ }
  if (!base.endsWith('/')) base += '/';
  return base + path;
}

function buffersFor(context) {
  let cache = bufferCache.get(context);
  if (!cache) { cache = new Map(); bufferCache.set(context, cache); }
  return cache;
}

/**
 * Fetches + decodes a file once per context and caches the AudioBuffer. The
 * request is only started the first time a cue actually plays.
 */
export function loadAudioBuffer(context, source, fetchImpl) {
  const url = assetUrl(source);
  const cache = buffersFor(context);
  if (!cache.has(url)) {
    const fetchFn = fetchImpl ?? globalThis.fetch;
    cache.set(url, Promise.resolve()
      .then(() => {
        if (!fetchFn) throw new Error('fetch indisponível');
        return fetchFn(url);
      })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then(data => context.decodeAudioData(data)));
  }
  return cache.get(url);
}

// --- runtime --------------------------------------------------------------

/**
 * Creates a catalog runtime bound to one AudioContext (which may be attached
 * later with setContext). Synth handlers can be registered by the bedroom
 * layer; unknown presets fall back to silence instead of throwing.
 */
export function createAudioDesign({
  catalog = audioCatalog, context = null, fetchImpl,
  reduced = false, echo = 0, debug, synths = {}
} = {}) {
  let ctx = context;
  let isReduced = reduced;
  let metaEcho = echo;
  const handlers = { ...synths };
  const logger = debug === undefined ? (isDev() ? globalThis.console : null) : debug;

  function logTodo(key, cue) {
    if (loggedTodos.has(key)) return;
    loggedTodos.add(key);
    logger?.debug?.('[audio-design] som pendente (todo):', key, cue?.notes ?? '');
  }

  function currentBuses() { return ctx ? busesFor(ctx) : null; }

  function playFile(cue, options) {
    const bus = options.bus;
    if (!bus) return false;
    const gain = ctx.createGain();
    gain.gain.value = options.volume;
    let tail = gain;
    if (options.layer === 'diegetic') {
      const pan = ctx.createStereoPanner();
      const offset = options.offset ?? ZERO_OFFSET;
      pan.pan.value = clamp(offset.x / Math.max(offset.length(), .15), -1, 1);
      gain.connect(pan).connect(bus);
      tail = pan;
    } else {
      gain.connect(bus);
    }
    const sourceNode = ctx.createBufferSource();
    sourceNode.loop = Boolean(options.loop);
    const jitter = Number(cue.pitchJitter) || 0;
    if (jitter) sourceNode.playbackRate.value = 1 + (Math.random() * 2 - 1) * jitter;
    loadAudioBuffer(ctx, cue.source, fetchImpl).then(buffer => {
      sourceNode.buffer = buffer;
      sourceNode.start();
      sourceNode.onended = () => {
        sourceNode.disconnect();
        gain.disconnect();
        if (tail !== gain) tail.disconnect?.();
      };
    }).catch(error => {
      logger?.debug?.('[audio-design] falha ao carregar', cue.source, error?.message ?? error);
      sourceNode.disconnect?.();
      gain.disconnect();
      tail.disconnect?.();
    });
    return true;
  }

  function playSynth(preset, cue, options) {
    if (preset === 'prop') {
      const surface = options.surfaceProfile;
      return playPropSound(ctx, options.offset ?? ZERO_OFFSET, {
        speed: options.speed ?? 1.2,
        material: options.material ?? 'wood',
        surface: options.surface ?? null,
        echo: options.echo ?? metaEcho,
        reduced: options.reduced ?? isReduced,
        output: options.bus,
        volume: options.volume,
        damp: surface?.damp,
        lowpass: surface?.lowpass
      }, options.event === 'break' || options.event === 'prop_break');
    }
    if (preset === 'eat') {
      return playEatSound(ctx, options.offset ?? ZERO_OFFSET, {
        reduced: options.reduced ?? isReduced,
        output: options.bus,
        volume: options.volume
      });
    }
    if (preset === 'venue') {
      return playVenueTone(ctx, options.offset ?? ZERO_OFFSET, options.kind ?? options.event, {
        output: options.bus,
        reduced: options.reduced ?? isReduced,
        echo: options.echo ?? 0,
        volumeScale: options.volume,
        qteActive: options.qteActive
      });
    }
    const handler = handlers[preset];
    if (!handler) return false;
    return handler(ctx, options.offset ?? ZERO_OFFSET, options) !== false;
  }

  function playCue(cue, options = {}) {
    if (!cue) return false;
    if (cue.source === 'todo') {
      logTodo(options.objectId ? `${options.objectId}:${options.event}` : (options.event ?? cue.notes), cue);
      return false;
    }
    if (!ctx) return false;
    const layer = LAYER_NAMES.includes(cue.layer) ? cue.layer : 'diegetic';
    const bus = options.bus ?? layerBus(ctx, layer);
    if (!bus) return false;
    const volume = clamp(Number(cue.volume ?? 1), 0, 1) * (options.volume ?? 1);
    const resolved = {
      ...options, cue, layer, bus, volume,
      kind: options.kind ?? cue.kind ?? options.event,
      offset: layer === 'diegetic' ? options.offset ?? ZERO_OFFSET : ZERO_OFFSET,
      reduced: options.reduced ?? isReduced,
      echo: options.echo ?? (layer === 'metadiegetic' ? metaEcho : 0)
    };
    if (cue.source.startsWith('file:')) return playFile(cue, resolved);
    if (cue.source.startsWith('synth:'))
      return playSynth(cue.source.slice('synth:'.length), cue, resolved);
    return false;
  }

  function playPropImpact(breaking, offset = ZERO_OFFSET, options = {}) {
    const event = breaking ? 'break' : 'hit';
    let cue = null;
    let material = options.material ?? null;
    let surfaceProfile = options.surfaceProfile ?? null;
    if (options.objectId) {
      const resolved = resolveCue(catalog, options.objectId, event, { surface: options.surface });
      cue = resolved.cue;
      material = resolved.material ?? material;
      surfaceProfile = resolved.surface ?? surfaceProfile;
    } else if (material && catalog?.materials?.[material]) {
      cue = catalog.materials[material][event] ?? catalog.defaults?.[event];
    } else {
      cue = catalog.defaults?.[event];
    }
    return playCue(cue, { ...options, event, offset, material, surfaceProfile });
  }

  function playObject(objectId, event, options = {}) {
    const resolved = resolveCue(catalog, objectId, event, { surface: options.surface });
    if (!resolved.cue) return false;
    return playCue(resolved.cue, {
      ...options, objectId, event,
      material: resolved.material ?? options.material,
      surfaceProfile: resolved.surface ?? options.surfaceProfile
    });
  }

  function playEvent(event, offset = ZERO_OFFSET, options = {}) {
    if (event === 'prop_impact' || event === 'prop_break')
      return playPropImpact(event === 'prop_break', offset, options);
    const cue = catalog?.events?.[event] ?? catalog?.defaults?.[event] ?? catalog?.defaults?.default;
    return playCue(cue, { ...options, event, offset });
  }

  /** Maps the old venue-sound signature (eat / prop_impact / prop_break / kind). */
  function playLegacy(kind, offset = ZERO_OFFSET, options = {}) {
    if (kind === 'eat') return playEvent('eat', offset, options);
    if (kind === 'prop_impact' || kind === 'prop_break')
      return playPropImpact(kind === 'prop_break', offset, options);
    return playEvent(kind, offset, options);
  }

  return {
    get context() { return ctx; },
    get catalog() { return catalog; },
    setContext(next) { ctx = next; return this; },
    setReduced(value) { isReduced = Boolean(value); return this; },
    setEcho(value) {
      metaEcho = clamp(Number(value) || 0, 0, 1);
      if (ctx) setMetaEcho(ctx, metaEcho);
      return this;
    },
    get echo() { return metaEcho; },
    duck(level) { if (ctx) duck(ctx, level); return this; },
    buses: currentBuses,
    registerSynth(name, handler) {
      if (typeof handler === 'function') handlers[name] = handler;
      return this;
    },
    resolve(objectId, event, options) { return resolveCue(catalog, objectId, event, options); },
    playCue: (cue, options) => playCue(cue, options),
    playObject,
    playEvent,
    playPropImpact,
    playLegacy,
    playAmbience(venueId, offset, options = {}) {
      let played = false;
      for (const cue of resolveAmbience(venueId, catalog))
        if (playCue(cue, { ...options, event: `ambience:${venueId}`, offset })) played = true;
      return played;
    },
    playMusic(venueId) {
      const profile = resolveMusic(venueId, catalog);
      return profile ? { ...profile } : null;
    }
  };
}
