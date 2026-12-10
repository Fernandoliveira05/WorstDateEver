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
import {
  SAMPLE_BASE, SAMPLE_CATALOG, createSamplePicker, cueSampleBank,
  sampleBankCrossfade, sampleBankFiles, sampleBankGainDb, sampleBankLoop,
  sampleBanksForScope, sampleFileSource
} from './interaction/sample-library.mjs';

export const DEFAULT_AUDIO_CATALOG = audioCatalog;

const LAYER_NAMES = ['diegetic', 'metadiegetic', 'nondiegetic'];
const SYNTH_SOURCE = /^synth:[a-z0-9][a-z0-9-]*$/;
const FILE_SOURCE = /^file:assets\/audio\/[^\s]+\.(ogg|mp3|wav|m4a|aac|flac)$/i;
const EVENT_ALIASES = Object.freeze({
  impact: 'hit', collision: 'hit', dropped: 'drop',
  prop_impact: 'hit', prop_break: 'break'
});
const ZERO_OFFSET = Object.freeze({ x: 0, y: 0, z: 0, length: () => 0 });

// Four ways a cue can reach the ears. `spatial` is optional per cue; when it
// is absent the section (objects/ambience/music/events) and the layer decide.
export const SPATIAL_MODES = Object.freeze(['object', 'emitter', 'room', 'head']);
export const MAX_SPATIAL_VOICES = 16;
const DISTANCE_DEFAULTS = Object.freeze({
  object: { refDistance: .6, rolloff: 1.1, maxDistance: 18 },
  emitter: { refDistance: 1.6, rolloff: .85, maxDistance: 32 },
  room: { refDistance: 1, rolloff: 0, maxDistance: 1000 },
  head: { refDistance: 1, rolloff: 0, maxDistance: 1000 }
});

const busCache = new WeakMap();
const bufferCache = new WeakMap();
const decodedCache = new WeakMap();
const spatialCache = new WeakMap();
const listenerContexts = new Set();
const loggedTodos = new Set();
let currentListenerPose = null;

// Presets implemented by this module or registered by the bedroom layer.
// `synth:<name>` in the catalog must use one of these names.
export const SYNTH_PRESETS = Object.freeze([
  'prop', 'eat', 'venue',
  'bedroom-room-tone', 'bedroom-hall-tone', 'bedroom-buzz',
  'bedroom-match', 'bedroom-tone', 'bedroom-mint', 'bedroom-latch',
  'bedroom-locked-rattle', 'bedroom-shatter', 'bedroom-creature-sting',
  'bedroom-teleport', 'bedroom-croak',
  // Agent C procedural presets, registered by src/interaction/audio-runtime.mjs.
  'physics-impact', 'physics-continuous', 'continuous',
  'horror-ambient', 'horror-stinger', 'horror-tell'
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finiteValue = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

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
  if (cue.spatial !== undefined && !SPATIAL_MODES.includes(cue.spatial))
    problems.push(`spatial inválido: ${cue.spatial}`);
  for (const key of ['refDistance', 'rolloff', 'maxDistance'])
    if (cue[key] !== undefined && (!Number.isFinite(cue[key]) || cue[key] < 0))
      problems.push(`${key} inválido: ${cue[key]}`);
  if (cue.position !== undefined && !toPositionArray(cue.position))
    problems.push('position precisa ser [x,y,z]');
  if (cue.anchor !== undefined && typeof cue.anchor !== 'string')
    problems.push('anchor precisa ser texto');
  if (cue.emitters !== undefined && !Array.isArray(cue.emitters))
    problems.push('emitters precisa ser lista');
  if (!cue.notes || typeof cue.notes !== 'string') problems.push('missing pt-BR notes');
  return problems;
}

/**
 * Default spatial mode when a cue does not declare one.
 * - objects/materials are the object that produced the sound;
 * - an ambience entry with a position/anchor (or nested emitters) is a room
 *   emitter, otherwise it is the room-wide bed;
 * - diegetic music with a source anchor comes from that anchor, any other
 *   music is score in the head;
 * - diegetic events use the event position (object) when the caller sends one,
 *   otherwise they are room sound; the other two layers are always head-locked.
 */
export function defaultSpatial(cue, { section, layer = cue?.layer, hasPosition = false, hasAnchor = false } = {}) {
  const anchored = hasPosition || hasAnchor || Boolean(cue?.position) || Boolean(cue?.anchor);
  if (section === 'objects' || section === 'materials') return 'object';
  if (section === 'ambience')
    return anchored || (Array.isArray(cue?.emitters) && cue.emitters.length) ? 'emitter' : 'room';
  if (section === 'music')
    return layer === 'diegetic' && anchored ? 'emitter' : 'head';
  if (layer === 'diegetic')
    return section === 'events' || section === 'defaults' ? (hasPosition ? 'object' : 'room') : 'object';
  return 'head';
}

/** Explicit `spatial` wins; otherwise the section/layer defaults apply. */
export function cueSpatial(cue, context = {}) {
  if (!cue) return 'head';
  if (SPATIAL_MODES.includes(cue.spatial)) return cue.spatial;
  return defaultSpatial(cue, context);
}

/** Normalises a Vector3-like or [x,y,z] into a fresh array (or null). */
export function toPositionArray(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    if (value.length < 3) return null;
    const [x, y, z] = value.map(Number);
    return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
  }
  if (typeof value === 'object') {
    const x = Number(value.x), y = Number(value.y), z = Number(value.z);
    return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
  }
  return null;
}

/**
 * Resolves an emitter declaration to world coordinates. `resolveAnchor` is
 * supplied by the scene (it knows its nodes); `position` is the portable
 * fallback so the JSON keeps working even if a scene is re-authored.
 */
export function resolveEmitterPosition(entry, resolveAnchor) {
  if (!entry) return null;
  if (entry.anchor && typeof resolveAnchor === 'function') {
    try {
      const resolved = toPositionArray(resolveAnchor(entry.anchor));
      if (resolved) return resolved;
    } catch { /* a missing node must not break the room */ }
  }
  return toPositionArray(entry.position ?? entry);
}

// --- listener / panner plumbing ------------------------------------------

/**
 * Reads a THREE.Object3D world matrix without importing three. The audio
 * listener forward axis is -Z (same as a camera), so the matrix's third
 * column is negated. Arrays only: no allocation per frame beyond the result.
 */
export function cameraListenerPose(camera) {
  try { camera?.updateWorldMatrix?.(true, false); } catch { /* read-only pose */ }
  const m = camera?.matrixWorld?.elements;
  if (!m) return null;
  const norm = (x, y, z) => {
    const length = Math.hypot(x, y, z) || 1;
    return [x / length + 0, y / length + 0, z / length + 0];
  };
  return {
    position: [m[12], m[13], m[14]],
    forward: norm(-m[8], -m[9], -m[10]),
    up: norm(m[4], m[5], m[6])
  };
}

/** Writes a listener pose into an AudioContext, using AudioParams if present. */
export function updateListener(context, pose) {
  const listener = context?.listener;
  if (!listener || !pose) return false;
  const position = toPositionArray(pose.position ?? pose);
  const forward = toPositionArray(pose.forward) ?? [0, 0, -1];
  const up = toPositionArray(pose.up) ?? [0, 1, 0];
  if (!position) return false;
  const write = (param, value) => {
    if (param && typeof param === 'object' && 'value' in param) {
      try { param.value = value; return true; } catch { return false; }
    }
    return false;
  };
  let written = true;
  if (listener.positionX) {
    written = write(listener.positionX, position[0]) && write(listener.positionY, position[1]) &&
      write(listener.positionZ, position[2]) && write(listener.forwardX, forward[0]) &&
      write(listener.forwardY, forward[1]) && write(listener.forwardZ, forward[2]) &&
      write(listener.upX, up[0]) && write(listener.upY, up[1]) && write(listener.upZ, up[2]);
  } else if (typeof listener.setPosition === 'function') {
    listener.setPosition(position[0], position[1], position[2]);
    listener.setOrientation?.(forward[0], forward[1], forward[2], up[0], up[1], up[2]);
  } else written = false;
  return written;
}

/** Registers a context so its listener follows the head every frame. */
export function registerSpatialContext(context) {
  if (!context) return null;
  listenerContexts.add(context);
  if (currentListenerPose) updateListener(context, currentListenerPose);
  return context;
}

/** Called once per frame from the main loop (desktop and XR use the same path). */
export function setListenerPose(pose) {
  if (!pose) return false;
  currentListenerPose = pose;
  for (const context of [...listenerContexts]) {
    if (context.state === 'closed') { listenerContexts.delete(context); continue; }
    updateListener(context, pose);
  }
  return true;
}

export function getListenerPose() { return currentListenerPose; }

/**
 * Converts the legacy camera-local offset (x right, y up, z backwards) into a
 * world position using the current listener orientation. Keeping this path is
 * what lets old call sites keep using `offset` only.
 */
export function offsetToWorld(offset, pose = currentListenerPose) {
  const x = Number(offset?.x) || 0;
  const y = Number(offset?.y) || 0;
  const z = Number(offset?.z) || 0;
  const p = toPositionArray(pose?.position) ?? [0, 0, 0];
  const f = toPositionArray(pose?.forward) ?? [0, 0, -1];
  const u = toPositionArray(pose?.up) ?? [0, 1, 0];
  // right = forward × up (identity: (0,0,-1) × (0,1,0) = (1,0,0)).
  const r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  return [
    p[0] + r[0] * x + u[0] * y - f[0] * z,
    p[1] + r[1] * x + u[1] * y - f[1] * z,
    p[2] + r[2] * x + u[2] * y - f[2] * z
  ];
}

function spatialStateFor(context) {
  let state = spatialCache.get(context);
  if (!state) {
    state = { pool: [], active: [], sustained: [], rooms: new Map() };
    spatialCache.set(context, state);
    registerSpatialContext(context);
  }
  return state;
}

function configurePanner(panner, cue, mode) {
  const defaults = DISTANCE_DEFAULTS[mode] ?? DISTANCE_DEFAULTS.object;
  try {
    panner.panningModel = mode === 'object' ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = Number(cue?.refDistance) > 0 ? Number(cue.refDistance) : defaults.refDistance;
    panner.rolloffFactor = Number.isFinite(Number(cue?.rolloff)) ? Math.max(0, Number(cue.rolloff)) : defaults.rolloff;
    panner.maxDistance = Number(cue?.maxDistance) > 0 ? Number(cue.maxDistance) : defaults.maxDistance;
    const cone = cue?.directional;
    if (cone && panner.coneInnerAngle !== undefined) {
      const spec = typeof cone === 'object' ? cone : {};
      panner.coneInnerAngle = Number(spec.inner ?? spec.innerDegrees ?? 90);
      panner.coneOuterAngle = Number(spec.outer ?? spec.outerDegrees ?? 180);
      panner.coneOuterGain = Number.isFinite(Number(spec.gain)) ? Number(spec.gain) : .3;
    }
  } catch { /* older panner implementations keep their defaults */ }
}

function setPannerPosition(panner, position) {
  const p = toPositionArray(position);
  if (!p) return;
  try {
    if (panner.positionX) {
      panner.positionX.value = p[0];
      panner.positionY.value = p[1];
      panner.positionZ.value = p[2];
    } else panner.setPosition?.(p[0], p[1], p[2]);
  } catch { /* context may be closing */ }
}

/**
 * Borrows a panner from the per-context pool. The cap keeps HRTF cost bounded:
 * when full, the oldest voice is disconnected (its tail is cut) and reused.
 */
export function acquireSpatialVoice(context, { position, cue, mode = 'object', provider = null } = {}) {
  if (!context?.createPanner) return null;
  const state = spatialStateFor(context);
  while (state.active.length >= MAX_SPATIAL_VOICES) releaseSpatialVoice(state.active[0]);
  let panner = state.pool.pop();
  if (!panner) {
    panner = context.createPanner();
    state.created = (state.created ?? 0) + 1;
  }
  configurePanner(panner, cue, mode);
  const p = toPositionArray(position) ?? [0, 0, 0];
  setPannerPosition(panner, p);
  const voice = {
    context, panner, position: p, provider, mode, released: false,
    release() { releaseSpatialVoice(voice); }
  };
  state.active.push(voice);
  return voice;
}

/**
 * A fixed, un-pooled panner for sustained sources (music, corridor lamp).
 * These must never be evicted by the short-sound voice cap.
 */
export function createSpatialEmitter(context, { position, cue, mode = 'emitter' } = {}) {
  if (!context?.createPanner) return null;
  spatialStateFor(context);
  const panner = context.createPanner();
  configurePanner(panner, cue, mode);
  setPannerPosition(panner, position ?? [0, 0, 0]);
  return {
    panner,
    setPosition(value) { setPannerPosition(panner, value); },
    disconnect() { try { panner.disconnect(); } catch { /* noop */ } }
  };
}

/**
 * A sustained voice that follows a provider (date's head, a carried object).
 * It lives outside the short-sound pool so other cues can never evict it.
 */
export function createFollowingEmitter(context, {
  position, cue, mode = 'object', provider = null
} = {}) {
  if (!context?.createPanner) return null;
  const state = spatialStateFor(context);
  const panner = context.createPanner();
  configurePanner(panner, cue, mode);
  const start = toPositionArray(position) ?? toPositionArray(provider?.()) ?? [0, 0, 0];
  setPannerPosition(panner, start);
  const voice = {
    context, panner, position: start, provider, mode, released: false,
    release() {
      if (voice.released) return;
      voice.released = true;
      const index = state.sustained.indexOf(voice);
      if (index >= 0) state.sustained.splice(index, 1);
      try { panner.disconnect(); } catch { /* noop */ }
    }
  };
  state.sustained.push(voice);
  return voice;
}

export function releaseSpatialVoice(voice) {
  if (!voice || voice.released) return;
  voice.released = true;
  const state = spatialCache.get(voice.context);
  if (state) {
    const index = state.active.indexOf(voice);
    if (index >= 0) state.active.splice(index, 1);
  }
  try { voice.panner.disconnect(); } catch { /* already gone */ }
  if (state && state.pool.length < MAX_SPATIAL_VOICES) state.pool.push(voice.panner);
}

/** Updates every sustained/following source. No allocations in the hot path. */
export function advanceSpatialVoices() {
  for (const context of listenerContexts) {
    const state = spatialCache.get(context);
    if (!state) continue;
    for (const voice of [...state.active, ...state.sustained]) {
      if (!voice.provider) continue;
      try {
        const next = voice.provider();
        if (next) setPannerPosition(voice.panner, next);
      } catch { /* provider may reference a disposed object */ }
    }
  }
}

export function activeSpatialVoices(context) {
  return spatialCache.get(context)?.active.length ?? 0;
}

export function setRoomGain(context, room, value) {
  const gain = spatialCache.get(context)?.rooms.get(room);
  if (!gain) return false;
  try { gain.gain.value = clamp(Number(value) || 0, 0, 1); } catch { return false; }
  return true;
}

function roomGainFor(context, room, bus) {
  const state = spatialStateFor(context);
  if (!state.rooms.has(room)) {
    const gain = context.createGain();
    gain.gain.value = 1;
    gain.connect(bus);
    state.rooms.set(room, gain);
  }
  return state.rooms.get(room);
}


/**
 * Visits every cue in the catalog with a stable path such as
 * `objects/wine-glass/use/drink`. Null cues (an object that cannot break) are
 * visited too so callers can decide whether to allow them.
 */
export function eachCue(catalog = audioCatalog, visit) {
  const walk = (value, path, allowNull = false, section = '') => {
    if (value == null) {
      if (allowNull) visit(path, value, { allowNull, section });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, false, section));
      return;
    }
    if (typeof value !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(value, 'source')) {
      visit(path, value, { allowNull, section });
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const next = path ? `${path}/${key}` : key;
      walk(child, next, key === 'break', section || key);
    }
  };
  for (const section of ['materials', 'defaults', 'objects', 'ambience', 'events'])
    walk(catalog?.[section] ?? {}, section, false, section);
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
  output = context.destination, reduced = false, echo = 0, volumeScale = 1, qteActive = false, spatial = false
} = {}) {
  const pan = spatial ? null : context.createStereoPanner();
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
  if (pan) pan.pan.value = clamp(offset.x / Math.max(offset.length(), .1), -1, 1);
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
  oscillator.connect(gain).connect(filter);
  if (pan) filter.connect(pan).connect(output);
  else filter.connect(output);
  echoRoomSound(context, filter, echo, output);
  oscillator.start(now);
  oscillator.stop(now + duration + .02);
  oscillator.onended = () => {
    oscillator.disconnect(); gain.disconnect(); filter.disconnect(); pan?.disconnect();
  };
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
      .then(data => context.decodeAudioData(data))
      .then(buffer => { decodedFor(context).set(url, buffer); return buffer; }));
  }
  return cache.get(url);
}

/** Synchronous peek at an already-decoded buffer; null while still pending. */
export function peekAudioBuffer(context, source) {
  const url = assetUrl(source);
  return decodedCache.get(context)?.get(url) ?? null;
}

function decodedFor(context) {
  let cache = decodedCache.get(context);
  if (!cache) { cache = new Map(); decodedCache.set(context, cache); }
  return cache;
}

/**
 * Eagerly fetches/decodes a list of `file:` sources with bounded concurrency.
 * `decodeAudioData` is async, so the caller never blocks; failures are kept as
 * rejected cache entries and simply leave the procedural fallback in place.
 */
export function preloadAudioBuffers(context, sources, { concurrency = 4, fetchImpl } = {}) {
  if (!context) return Promise.resolve([]);
  const list = [...new Set((sources ?? []).filter(source =>
    typeof source === 'string' && source.startsWith('file:')))];
  if (!list.length) return Promise.resolve([]);
  const results = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const index = next++;
      const source = list[index];
      try {
        results[index] = await loadAudioBuffer(context, source, fetchImpl);
      } catch (error) {
        results[index] = null;
      }
    }
  };
  return Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker))
    .then(() => results);
}

// --- runtime --------------------------------------------------------------

/**
 * Creates a catalog runtime bound to one AudioContext (which may be attached
 * later with setContext). Synth handlers can be registered by the bedroom
 * layer; unknown presets fall back to silence instead of throwing.
 */
export function createAudioDesign({
  catalog = audioCatalog, context = null, fetchImpl,
  reduced = false, echo = 0, debug, synths = {},
  samples = SAMPLE_CATALOG
} = {}) {
  let ctx = context;
  if (ctx) registerSpatialContext(ctx);
  let isReduced = reduced;
  let metaEcho = echo;
  const handlers = { ...synths };
  const sampleCatalog = samples ?? catalog?.samples ?? SAMPLE_CATALOG;
  const samplePicker = createSamplePicker();
  const logger = debug === undefined ? (isDev() ? globalThis.console : null) : debug;

  function logTodo(key, cue) {
    if (loggedTodos.has(key)) return;
    loggedTodos.add(key);
    logger?.debug?.('[audio-design] som pendente (todo):', key, cue?.notes ?? '');
  }

  function currentBuses() { return ctx ? busesFor(ctx) : null; }

  function playFile(cue, options) {
    const bus = options.output ?? options.bus;
    if (!bus) return false;
    const gain = ctx.createGain();
    gain.gain.value = options.volume;
    let tail = gain;
    if (options.layer === 'diegetic' && !options.spatial) {
      const pan = ctx.createStereoPanner();
      if (pan) {
        const offset = options.offset ?? ZERO_OFFSET;
        pan.pan.value = clamp(offset.x / Math.max(offset.length(), .15), -1, 1);
        gain.connect(pan).connect(bus);
        tail = pan;
      } else gain.connect(bus);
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

  /**
   * Picks one file from a recorded bank and (re)starts its fetch. The buffer
   * is returned only when it is already decoded; callers fall back to the
   * procedural voice otherwise, so a cold cache never delays a physical hit.
   */
  function pickSample(bank) {
    const files = sampleBankFiles(sampleCatalog, bank);
    const file = samplePicker.pick(bank, files);
    if (!file) return null;
    const source = sampleFileSource(file);
    const buffer = peekAudioBuffer(ctx, source);
    if (!buffer) {
      loadAudioBuffer(ctx, source, fetchImpl).catch(error => {
        logger?.debug?.('[audio-design] falha ao carregar amostra', source, error?.message ?? error);
      });
    }
    return {
      bank, file, source, buffer,
      loop: sampleBankLoop(sampleCatalog, bank),
      crossfadeSeconds: sampleBankCrossfade(sampleCatalog, bank),
      gainDb: sampleBankGainDb(sampleCatalog, bank)
    };
  }

  /**
   * Plays one recorded sample bank. Returns `false` when the bank is missing
   * or the buffer is not decoded yet (caller keeps the synth fallback).
   * A loop returns a handle with `stop()`.
   */
  function playSampleBank(bank, options = {}) {
    if (!ctx || !bank) return false;
    const pick = pickSample(bank);
    if (pick?.buffer) {
      const output = options.output ?? options.bus ?? layerBus(ctx, options.layer ?? 'diegetic') ?? ctx.destination;
      const loop = options.loop !== undefined ? Boolean(options.loop) : pick.loop;
      const gain = ctx.createGain();
      const volume = clamp(Number(options.volume ?? 1), 0, 4);
      const bankGain = 10 ** (clamp(finiteValue(options.gainDb, pick.gainDb), -12, 12) / 20);
      // ±2 dB and ±100 cents, so repeated variations never sound identical.
      const jitterDb = (Math.random() * 2 - 1) * 2;
      const detune = finiteValue(options.detuneCents, 0) + (Math.random() * 2 - 1) * 100;
      const rate = clamp(finiteValue(options.rate, 1) * 2 ** (detune / 1200), .25, 4);
      const at = ctx.currentTime + .004;
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(.0001, volume * bankGain * (10 ** (jitterDb / 20))), at + (loop ? .04 : .006));
      const sourceNode = ctx.createBufferSource();
      sourceNode.buffer = pick.buffer;
      sourceNode.loop = loop;
      sourceNode.playbackRate.setValueAtTime(rate, at);
      sourceNode.connect(gain).connect(output);
      sourceNode.start(at);
      const cleanup = () => {
        try { sourceNode.disconnect(); gain.disconnect(); } catch { /* noop */ }
      };
      if (loop) {
        let stopped = false;
        return {
          bank, file: pick.file, loop: true,
          stop(fadeS = .15) {
            if (stopped) return;
            stopped = true;
            const now = ctx.currentTime;
            const fade = clamp(finiteValue(fadeS, .15), .02, 1);
            try {
              gain.gain.setValueAtTime(gain.gain.value, now);
              gain.gain.exponentialRampToValueAtTime(.0001, now + fade);
              sourceNode.stop(now + fade + .02);
            } catch { /* already stopped */ }
            setTimeout(cleanup, (fade + .1) * 1000);
          }
        };
      }
      const tail = Math.max(.02, (pick.buffer.duration || 0) / Math.max(.25, rate));
      sourceNode.stop(at + tail + .02);
      sourceNode.onended = cleanup;
      return true;
    }
    return false;
  }

  /**
   * Fetches/decodes every bank of a scope without blocking the caller.
   * `map(file => sampleFileSource(file))` matters: passing `sampleFileSource`
   * directly to `map` hands the array index as the URL base, producing
   * `/0/impact/...` URLs that decode to nothing.
   */
  const preloadStats = {
    calls: 0, files: 0, decoded: 0, failed: 0, pending: 0,
    lastScope: null, errors: []
  };
  function preloadSamples(scope = 'bedroom') {
    if (!ctx) return Promise.resolve([]);
    const banks = sampleBanksForScope(scope, sampleCatalog);
    const sources = banks.flatMap(bank =>
      sampleBankFiles(sampleCatalog, bank)
        .map(file => sampleFileSource(file))
        .filter(Boolean));
    preloadStats.calls++;
    preloadStats.lastScope = scope;
    preloadStats.pending++;
    return preloadAudioBuffers(ctx, sources, { fetchImpl, concurrency: 4 })
      .then(results => {
        const failed = results.filter(result => !result).length;
        preloadStats.files += results.length;
        preloadStats.decoded += results.length - failed;
        preloadStats.failed += failed;
        preloadStats.pending--;
        if (failed && preloadStats.errors.length < 20)
          preloadStats.errors.push({ scope, failed, total: results.length });
        return results;
      }, error => {
        preloadStats.pending--;
        if (preloadStats.errors.length < 20)
          preloadStats.errors.push({ scope, failed: sources.length, total: sources.length,
            message: error?.message ?? String(error) });
        throw error;
      });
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
        output: options.output ?? options.bus,
        spatial: options.spatial,
        volume: options.volume,
        damp: surface?.damp,
        lowpass: surface?.lowpass
      }, options.event === 'break' || options.event === 'prop_break');
    }
    if (preset === 'eat') {
      return playEatSound(ctx, options.offset ?? ZERO_OFFSET, {
        reduced: options.reduced ?? isReduced,
        output: options.output ?? options.bus,
        spatial: options.spatial,
        volume: options.volume
      });
    }
    if (preset === 'venue') {
      return playVenueTone(ctx, options.offset ?? ZERO_OFFSET, options.kind ?? options.event, {
        output: options.output ?? options.bus,
        spatial: options.spatial,
        reduced: options.reduced ?? isReduced,
        echo: options.echo ?? 0,
        volumeScale: options.volume,
        qteActive: options.qteActive
      });
    }
    const handler = handlers[preset];
    if (!handler) return false;
    return handler(ctx, options.offset ?? ZERO_OFFSET, {
      ...options, output: options.output ?? options.bus
    }) !== false;
  }

  function playCue(cue, options = {}) {
    if (!cue) return false;
    if (!ctx) return false;
    const layer = LAYER_NAMES.includes(cue.layer) ? cue.layer : 'diegetic';
    const bus = options.bus ?? layerBus(ctx, layer);
    if (!bus) return false;
    const volume = clamp(Number(cue.volume ?? 1), 0, 1) * (options.volume ?? 1);
    const spatial = cueSpatial(cue, {
      section: options.section,
      layer,
      hasPosition: Boolean(options.position),
      hasAnchor: Boolean(options.anchor)
    });
    let voice = null;
    if (spatial === 'object' || spatial === 'emitter') {
      const position = toPositionArray(options.position) ??
        offsetToWorld(options.offset ?? ZERO_OFFSET);
      voice = acquireSpatialVoice(ctx, { position, cue, mode: spatial });
      if (voice) {
        if (typeof options.follow === 'function' || options.follow?.isObject3D) {
          const follow = options.follow;
          if (follow.isObject3D) {
            const out = voice.position;
            voice.provider = () => {
              follow.updateWorldMatrix?.(true, false);
              const m = follow.matrixWorld?.elements;
              if (!m) return null;
              out[0] = m[12]; out[1] = m[13]; out[2] = m[14];
              return out;
            };
          } else voice.provider = follow;
        } else {
          const tail = Number(options.tailSeconds ?? cue.tailSeconds ?? 2.6);
          setTimeout(() => releaseSpatialVoice(voice), Math.max(.2, tail) * 1000);
        }
        voice.panner.connect(bus);
      }
    }
    const resolved = {
      ...options, cue, layer, bus, volume, spatial,
      output: voice?.panner ?? bus,
      offset: layer === 'diegetic' ? options.offset ?? ZERO_OFFSET : ZERO_OFFSET,
      reduced: options.reduced ?? isReduced,
      echo: options.echo ?? (layer === 'metadiegetic' ? metaEcho : 0)
    };
    const sampleBank = cueSampleBank(cue);
    if (sampleBank) {
      const sampleLoop = cue.loop === true;
      if (playSampleBank(sampleBank, {
        ...resolved,
        loop: sampleLoop,
        volume,
        detuneCents: options.detuneCents ?? 0,
        rate: options.rate ?? 1
      })) return true;
    }
    if (cue.source === 'todo') {
      logTodo(options.objectId ? `${options.objectId}:${options.event}` : (options.event ?? cue.notes), cue);
      return false;
    }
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
    return playCue(cue, { ...options, event, offset, material, surfaceProfile, section: 'objects' });
  }

  function playObject(objectId, event, options = {}) {
    const resolved = resolveCue(catalog, objectId, event, { surface: options.surface });
    if (!resolved.cue) return false;
    return playCue(resolved.cue, {
      ...options, objectId, event, section: 'objects',
      material: resolved.material ?? options.material,
      surfaceProfile: resolved.surface ?? options.surfaceProfile
    });
  }

  function playEvent(event, offset = ZERO_OFFSET, options = {}) {
    if (event === 'prop_impact' || event === 'prop_break')
      return playPropImpact(event === 'prop_break', offset, options);
    const cue = catalog?.events?.[event] ?? catalog?.defaults?.[event] ?? catalog?.defaults?.default;
    return playCue(cue, { ...options, event, offset, section: 'events' });
  }

  /** Maps the old venue-sound signature (eat / prop_impact / prop_break / kind). */
  function playLegacy(kind, offset = ZERO_OFFSET, options = {}) {
    if (kind === 'eat') return playEvent('eat', offset, options);
    if (kind === 'prop_impact' || kind === 'prop_break')
      return playPropImpact(kind === 'prop_break', offset, options);
    return playEvent(kind, offset, options);
  }

  /**
   * Starts the looped ambience of one environment. Only `file:` cues are
   * looped here; `synth:` room beds keep their existing bedroom implementation
   * and `todo` entries are logged once. Emitters are true panners at the
   * resolved anchor/position, room beds run through a per-room gain.
   */
  function startAmbience(venueId, options = {}) {
    if (!ctx) return null;
    const layers = LAYER_NAMES;
    const sources = [];
    const state = { stopped: false, started: 0, pending: 0 };
    const baseVolume = clamp(Number(options.volume ?? 1), 0, 4);
    const resolvePosition = entry => resolveEmitterPosition(entry, options.resolveAnchor);
    const busFor = layer => layerBus(ctx, layers.includes(layer) ? layer : 'diegetic');

    const startCue = (cue, entry, position) => {
      if (!cue) return false;
      // A recorded bank wins; `source` is only the procedural fallback.
      let sourceCue = cue;
      if (cue.sample) {
        const files = sampleBankFiles(sampleCatalog, cue.sample);
        const file = samplePicker.pick(cue.sample, files);
        if (file) sourceCue = {
          ...cue,
          source: sampleFileSource(file),
          loop: cue.loop !== false,
          sample: undefined
        };
      }
      if (sourceCue.source === 'todo') {
        logTodo(`ambience:${venueId}:${entry?.anchor ?? entry?.notes ?? cue.notes}`, cue);
        return false;
      }
      if (!sourceCue.source.startsWith('file:')) return false;
      // Per-emitter distance/cone fields override the container cue.
      const config = { ...sourceCue };
      for (const key of ['refDistance', 'rolloff', 'maxDistance', 'directional', 'spatial'])
        if (entry?.[key] !== undefined) config[key] = entry[key];
      const layer = layers.includes(cue.layer) ? cue.layer : 'diegetic';
      const spatial = cueSpatial(config, { section: 'ambience', layer, hasPosition: Boolean(position) });
      const bus = busFor(layer);
      const gain = ctx.createGain();
      const baseGain = clamp(Number(cue.volume ?? 1), 0, 1);
      const cueScale = options.scaleFor
        ? clamp(finiteValue(options.scaleFor(cue, entry), 1), 0, 1)
        : 1;
      gain.gain.value = baseGain * baseVolume * cueScale;
      let voice = null;
      if (spatial === 'object' || spatial === 'emitter') {
        voice = acquireSpatialVoice(ctx, { position, cue: config, mode: spatial });
        if (voice) {
          gain.connect(voice.panner);
          voice.panner.connect(bus);
        } else gain.connect(bus);
      } else if (spatial === 'room') {
        gain.connect(roomGainFor(ctx, options.room ?? venueId, bus));
      } else gain.connect(bus);
      const startCrossfadeLoop = (buffer, output, seconds) => {
        const fade = Math.max(.25, Math.min(4, seconds));
        let current = null, timer = 0, stopped = false;
        const cycle = () => {
          if (stopped || state.stopped) return;
          const at = ctx.currentTime + .02;
          const node = ctx.createBufferSource();
          node.buffer = buffer;
          const fader = ctx.createGain();
          fader.gain.setValueAtTime(0, at);
          fader.gain.linearRampToValueAtTime(1, at + fade);
          node.connect(fader);
          fader.connect(output);
          node.start(at);
          if (current) {
            const previous = current;
            previous.fader.gain.setValueAtTime(1, at);
            previous.fader.gain.linearRampToValueAtTime(0, at + fade);
            try { previous.node.stop(at + fade); } catch { /* already stopped */ }
            previous.node.onended = () => {
              try { previous.node.disconnect(); previous.fader.disconnect(); } catch { /* noop */ }
            };
          }
          current = { node, fader };
          // Next pass starts when this one still has `fade` seconds left.
          timer = setTimeout(cycle, Math.max(1, buffer.duration - fade) * 1000);
        };
        cycle();
        return () => {
          stopped = true;
          clearTimeout(timer);
          if (!current) return;
          try { current.node.stop(); } catch { /* already stopped */ }
          try { current.node.disconnect(); current.fader.disconnect(); } catch { /* noop */ }
          current = null;
        };
      };

      const crossfadeSeconds = Math.max(0, Number(sourceCue.crossfadeSeconds ?? sourceCue.crossfade ?? 0));
      const record = {
        gain, voice, cue: sourceCue, stopLoop: null,
        base: baseGain * baseVolume, scale: cueScale, sample: cue.sample ?? null
      };
      sources.push(record);
      state.pending++;
      loadAudioBuffer(ctx, sourceCue.source, fetchImpl).then(buffer => {
        state.pending--;
        if (state.stopped) {
          try { gain.disconnect(); } catch { /* stopped */ }
          return;
        }
        if (crossfadeSeconds > 0 && sourceCue.loop !== false && buffer.duration > crossfadeSeconds * 2.2) {
          record.stopLoop = startCrossfadeLoop(buffer, gain, crossfadeSeconds);
        } else {
          const source = ctx.createBufferSource();
          source.loop = sourceCue.loop !== false;
          source.buffer = buffer;
          source.connect(gain);
          source.start();
          record.source = source;
        }
        state.started++;
      }).catch(error => {
        state.pending--;
        logger?.debug?.('[audio-design] falha ao carregar ambiência', sourceCue.source, error?.message ?? error);
        try { gain.disconnect(); } catch { /* noop */ }
      });
      return true;
    };

    for (const entry of resolveAmbience(venueId, catalog)) {
      if (!entry) continue;
      const emitters = Array.isArray(entry.emitters) ? entry.emitters : [];
      for (const emitter of emitters) {
        const cue = emitter.cue && typeof emitter.cue === 'object' ? emitter.cue : entry;
        const position = resolvePosition(emitter) ?? resolvePosition(entry);
        startCue(cue, emitter, position);
      }
      // A cue that also lists emitters is a container; its own source would be
      // the room-wide version of the same bed, so only play it when explicit.
      if (emitters.length && entry.source !== 'file:' && !entry.sample) continue;
      startCue(entry, entry, resolvePosition(entry));
    }

    const matches = selector => {
      if (typeof selector === 'function') return selector;
      if (Array.isArray(selector)) return record => selector.includes(record.sample);
      return record => record.sample === selector;
    };
    return {
      venueId,
      get state() { return { ...state, active: sources.length, voices: activeSpatialVoices(ctx) }; },
      /** Fades every cue whose original `sample` matches the selector. */
      setGroupScale(selector, value, seconds = 1.2) {
        const next = clamp(finiteValue(value, 0), 0, 1);
        const match = matches(selector);
        const at = ctx.currentTime;
        const tau = Math.max(.01, finiteValue(seconds, 1.2) / 3);
        for (const record of sources) {
          if (!match(record)) continue;
          record.scale = next;
          try { record.gain.gain.setTargetAtTime(record.base * next, at, tau); }
          catch { record.gain.gain.value = record.base * next; }
        }
        return next;
      },
      stop() {
        if (state.stopped) return;
        state.stopped = true;
        for (const record of sources) {
          record.stopLoop?.();
          try { record.source?.stop(); } catch { /* not started */ }
          try { record.source?.disconnect(); } catch { /* noop */ }
          try { record.gain.disconnect(); } catch { /* noop */ }
          if (record.voice) record.voice.release();
        }
        sources.length = 0;
      }
    };
  }

  return {
    get context() { return ctx; },
    get catalog() { return catalog; },
    setContext(next) {
      ctx = next;
      if (ctx) registerSpatialContext(ctx);
      return this;
    },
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
    spatialFor(cue, context) { return cueSpatial(cue, context); },
    playCue: (cue, options) => playCue(cue, options),
    playSampleBank,
    pickSample,
    preloadSamples,
    get stats() {
      return {
        ...preloadStats,
        pending: preloadStats.pending,
        errors: preloadStats.errors.map(entry => ({ ...entry }))
      };
    },
    get preloadStats() { return this.stats; },
    get samples() { return sampleCatalog; },
    get samplePicker() { return samplePicker; },
    playObject,
    playEvent,
    playPropImpact,
    playLegacy,
    startAmbience,
    setRoomGain(room, value) { return ctx ? setRoomGain(ctx, room, value) : false; },
    get activeSpatialVoices() { return ctx ? activeSpatialVoices(ctx) : 0; },
    spatialState() {
      const state = ctx ? spatialCache.get(ctx) : null;
      return state ? {
        listener: currentListenerPose,
        active: state.active.map(voice => ({
          mode: voice.mode,
          position: [voice.position[0], voice.position[1], voice.position[2]]
        })),
        sustained: state.sustained.length,
        pool: state.pool.length,
        created: state.created ?? 0
      } : null;
    },
    playAmbience(venueId, offset, options = {}) {
      let played = false;
      for (const cue of resolveAmbience(venueId, catalog))
        if (playCue(cue, { ...options, event: `ambience:${venueId}`, section: 'ambience', offset }))
          played = true;
      return played;
    },
    playMusic(venueId) {
      const profile = resolveMusic(venueId, catalog);
      return profile ? { ...profile } : null;
    }
  };
}

// --- category volumes ------------------------------------------------------
// Independent player-facing volumes, orthogonal to the diegetic/meta/non-
// diegetic layers above: a category gain sits in front of a layer bus, so the
// opening's phone (interaction), city/room beds (environment), score (music)
// and the narrator (narration) can be balanced separately. Values persist in
// localStorage when available.

export const AUDIO_CATEGORIES = Object.freeze(['narration', 'environment', 'music', 'interaction']);
const CATEGORY_STORAGE_KEY = 'wde.audio.categories.v1';
const categoryVolumes = Object.fromEntries(AUDIO_CATEGORIES.map(name => [name, 1]));
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem(CATEGORY_STORAGE_KEY) ?? 'null');
  for (const name of AUDIO_CATEGORIES) if (Number.isFinite(saved?.[name])) categoryVolumes[name] = clamp(saved[name], 0, 1);
} catch { /* storage may be blocked */ }
const categoryNodes = new Map(); // category -> Set<GainNode>
const categoryCache = new WeakMap(); // context -> Map<key, GainNode>

/** A gain node for `category` feeding `layer` on this context (cached). */
export function categoryBus(context, category = 'interaction', layer = 'diegetic') {
  if (!context) return null;
  const name = AUDIO_CATEGORIES.includes(category) ? category : 'interaction';
  let cache = categoryCache.get(context);
  if (!cache) { cache = new Map(); categoryCache.set(context, cache); }
  const key = name + ':' + layer;
  if (cache.has(key)) return cache.get(key);
  const target = layerBus(context, layer);
  if (!target) return null;
  const gain = context.createGain();
  gain.gain.value = categoryVolumes[name];
  gain.connect(target);
  cache.set(key, gain);
  if (!categoryNodes.has(name)) categoryNodes.set(name, new Set());
  categoryNodes.get(name).add(gain);
  return gain;
}

export function categoryVolume(category) { return categoryVolumes[category] ?? 1; }

export function setCategoryVolume(category, value) {
  if (!AUDIO_CATEGORIES.includes(category)) return false;
  const volume = clamp(Number(value) || 0, 0, 1);
  categoryVolumes[category] = volume;
  for (const node of categoryNodes.get(category) ?? []) {
    try { node.gain.setTargetAtTime(volume, node.context.currentTime, .05); } catch { node.gain.value = volume; }
  }
  try { globalThis.localStorage?.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(categoryVolumes)); } catch { /* noop */ }
  return true;
}
