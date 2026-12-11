/**
 * Pure physics-impact audio resolver.
 *
 * The catalog (`content/shared/audio-design.json`) is still the only source of
 * cues. This module adds the material interaction matrix and the per-object
 * acoustic overrides on top of it, then turns a raw physics event
 * (`normalSpeed`, `impulse`, masses, materials, object ids) into a playable
 * request. It imports no three.js, cannon-es, A-Frame or Web Audio so the
 * thresholds, cooldowns, contact grouping, voice limit and scatterer can be
 * tested with `node --test`.
 *
 * Reference ideas adopted:
 * - Half-Life: Alyx commentary `a3_02_physics_sounds`: per-object sound sets
 *   with a material fallback, size/assumed weight, content layering and
 *   runtime modification by impact velocity and surface hardness.
 * - Steam Audio `direct_effect.cpp`: separate gain (attenuation) from a
 *   frequency response (EQ) instead of only lowering the volume.
 * - FMOD instruments: soft/medium/hard layers crossfaded with equal power and
 *   a scatterer with no immediate repeat.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };
import {
  MATERIALS, MATERIAL_NAMES, hasInteractable, interactableProfile
} from './profiles.mjs';

export const IMPACT_LAYERS = Object.freeze(['soft', 'medium', 'hard']);
export const DEFAULT_SURFACE_MATERIAL = 'wood';
export const SURFACE_MATERIALS = Object.freeze({
  carpet: 'cloth', grass: 'cloth', stone: 'tile', tile: 'tile'
});
// Audio-only materials have their own recorded impact bank but borrow the
// physics numbers of a nearby game material. They must survive
// `normalizeSurfaceMaterial`, so they are listed apart from the aliases.
const AUDIO_ONLY_MATERIALS = new Set(['produce']);
const ACOUSTIC_ALIASES = Object.freeze({ produce: 'cloth' });

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const round = (value, digits = 4) => Number(value.toFixed(digits));

function dataBlock(catalog) {
  return catalog?.physicsAudio ?? audioCatalog?.physicsAudio ?? {};
}

/** Turns the compact 8x8 JSON matrix into a lookup keyed by material pair. */
export function impactCharacterTable(catalog = audioCatalog) {
  const data = dataBlock(catalog);
  const order = Array.isArray(data.materialOrder) && data.materialOrder.length
    ? data.materialOrder
    : MATERIAL_NAMES;
  const rows = Array.isArray(data.matrix) ? data.matrix : [];
  const characters = data.characters ?? {};
  const table = {};
  for (let row = 0; row < rows.length && row < order.length; row++) {
    const cells = rows[row];
    if (!Array.isArray(cells)) continue;
    const materialA = order[row];
    table[materialA] = {};
    for (let column = 0; column < cells.length && column < order.length; column++) {
      const character = cells[column];
      if (!character) continue;
      table[materialA][order[column]] = characters[character] ?? { id: character };
    }
  }
  return table;
}

/** Character id + acoustic modifiers for an object/surface material pair. */
export function impactCharacter(materialA, materialB, catalog = audioCatalog) {
  const table = impactCharacterTable(catalog);
  const rowA = table[materialA] ?? table[ACOUSTIC_ALIASES[materialA]] ?? table[DEFAULT_SURFACE_MATERIAL] ?? {};
  const colB = ACOUSTIC_ALIASES[materialB] ?? materialB;
  const direct = rowA[colB];
  if (direct) return { ...direct, materialA, materialB, mirrored: false };
  const mirror = table[colB]?.[materialA] ?? table[colB]?.[ACOUSTIC_ALIASES[materialA]];
  if (mirror) return { ...mirror, materialA, materialB, mirrored: true };
  return {
    id: 'dull-tap', brightness: .8, decay: .5, gain: .8,
    materialA, materialB, mirrored: false, fallback: true
  };
}

/**
 * Surfaces that do not have their own catalog material share the nearest
 * audible material. Grass is now a first-class material (own physics row and
 * audio-density/lowpass data), so it passes through unchanged; the alias below
 * remains for callers using a catalog that predates it.
 */
export function normalizeSurfaceMaterial(material) {
  if (!material) return DEFAULT_SURFACE_MATERIAL;
  if (MATERIALS[material] || AUDIO_ONLY_MATERIALS.has(material)) return material;
  return SURFACE_MATERIALS[material] ?? DEFAULT_SURFACE_MATERIAL;
}

export function materialAcoustics(material, catalog = audioCatalog) {
  const profile = MATERIALS[material] ?? MATERIALS[ACOUSTIC_ALIASES[material]] ??
    MATERIALS[DEFAULT_SURFACE_MATERIAL];
  const surface = catalog?.surfaces[material] ?? catalog?.surfaces[ACOUSTIC_ALIASES[material]] ?? null;
  return {
    material,
    hardness: finite(profile?.hardness, .5),
    brittleness: finite(profile?.brittleness, .3),
    resonance: finite(profile?.acousticResonance, .4),
    density: finite(profile?.density, 800),
    surfaceDamp: finite(surface?.damp, 0),
    surfaceLowpass: finite(surface?.lowpass, 12000)
  };
}

function profileModules(objectId, profileFor) {
  if (!objectId || !hasInteractable(objectId)) return null;
  try { return profileFor(objectId)?.modules ?? null; } catch { return null; }
}

/**
 * Merges, in order: material character, interaction profile (mass/material,
 * damage, container contents, liquid) and the catalog's per-object override.
 * The override is what gives Alyx-style per-object sound sets while every
 * object still falls back to `materials.<material>.*`.
 */
export function objectAcoustics(objectId, { catalog = audioCatalog, profileFor = interactableProfile } = {}) {
  const override = objectId ? dataBlock(catalog).objects?.[objectId] ?? null : null;
  const modules = profileModules(objectId, profileFor);
  const audioObject = objectEntry(catalog, objectId);
  const material = override?.material ?? modules?.MaterialProfile?.material ??
    modules?.PhysicsBody?.material ?? audioObject?.material ?? null;
  const mass = finite(override?.massKg,
    finite(modules?.PhysicsBody?.mass, 0));
  const damage = modules?.DamageProfile ?? null;
  const liquid = modules?.LiquidContainer ?? null;
  const container = modules?.Container ?? null;
  const resolved = {
    id: objectId ?? null,
    material: material ?? DEFAULT_SURFACE_MATERIAL,
    massKg: mass,
    sizeM: finite(override?.sizeM, sizeFromMass(mass)),
    resonanceScale: clamp(finite(override?.resonanceScale, 1), .35, 2),
    lowFrequency: Boolean(override?.lowFrequency),
    breakable: override?.breakable ?? Boolean(damage?.enabled),
    breakStyle: override?.breakStyle ?? null,
    breakEnergyJ: finite(override?.breakEnergyJ, breakEnergy(damage, material, mass)),
    soundSet: override?.sounds ?? null,
    contents: override?.contents ?? (liquid?.enabled
      ? { kind: 'liquid', fill: liquid.fillL / Math.max(.0001, liquid.capacityL) }
      : container?.contents?.length
        ? { kind: 'items', count: container.contents.length }
        : null),
    components: damage?.components ?? null,
    source: override ? 'override' : modules ? 'profile' : 'material'
  };
  return resolved;
}

function sizeFromMass(mass) {
  if (!(mass > 0)) return .18;
  return clamp(Math.cbrt(mass / 600) * 1.6, .05, 2.4);
}

/**
 * Energy (J) needed to break this object. A DamageProfile threshold is a
 * normal speed, so it is converted with the object's own mass; without a
 * profile the value is a small material-derived default and callers still
 * require `breakable` before breaking anything.
 */
function breakEnergy(damage, material, mass = 1) {
  const hardness = MATERIALS[material]?.hardness ?? .5;
  const brittleness = MATERIALS[material]?.brittleness ?? .3;
  if (!damage?.enabled) return clamp(.55 + hardness * .7 - brittleness * .35, .15, 2.2);
  const speed = Math.max(.5, finite(damage.breakSpeed, 3));
  const weight = Math.max(.05, finite(mass, 1));
  return .5 * weight * speed * speed * (.55 + brittleness * .45);
}

function resolveCuePath(path, catalog) {
  if (!path || typeof path !== 'string') return null;
  let target = catalog;
  for (const part of path.split('.')) {
    if (!target || typeof target !== 'object') return null;
    target = target[part];
  }
  return target && typeof target === 'object' ? target : null;
}

function objectEntry(catalog, objectId) {
  if (!objectId) return null;
  return catalog?.objects?.[objectId] ?? audioCatalog?.objects?.[objectId] ?? null;
}

/** Object-specific cue path when the catalog has one; null means fall back. */
export function objectCuePath(objectId, event, catalog = audioCatalog) {
  const entry = objectEntry(catalog, objectId);
  if (!entry || !Object.prototype.hasOwnProperty.call(entry, event)) return null;
  return `objects.${objectId}.${event}`;
}

/**
 * Cue path for one impact layer. Order: per-object override sound set,
 * object-specific catalog cue (Alyx per-object set), material bank
 * (`MaterialProfile.impactSoundBank`), legacy material path.
 */
export function impactCuePath(material, layer, objectAcousticsValue = null, catalog = audioCatalog) {
  const soundSet = objectAcousticsValue?.soundSet;
  if (soundSet) {
    if (typeof soundSet[layer] === 'string') return soundSet[layer];
    if (typeof soundSet.hit === 'string') return soundSet.hit;
  }
  return objectCuePath(objectAcousticsValue?.id, 'hit', catalog) ??
    MATERIALS[material]?.impactSoundBank ?? `materials.${material}.hit`;
}

/** Break cue path, including material-specific break style fallbacks. */
export function breakCuePath(material, objectAcousticsValue = null, catalog = audioCatalog) {
  const soundSet = objectAcousticsValue?.soundSet;
  if (soundSet && typeof soundSet.break === 'string') return soundSet.break;
  return objectCuePath(objectAcousticsValue?.id, 'break', catalog) ??
    MATERIALS[material]?.breakSoundBank ?? `materials.${material}.break`;
}

/** Reduced mass of a collision; static bodies (mass 0) use the moving body. */
export function effectiveMass(massA, massB) {
  const a = Math.max(0, finite(massA, 0));
  const b = Math.max(0, finite(massB, 0));
  if (a > 0 && b > 0) return (a * b) / (a + b);
  if (a > 0) return a;
  if (b > 0) return b;
  return 1;
}

/**
 * Impact energy in joules. `impulse` (N.s) is preferred when present because
 * it already contains the solver's contact response; otherwise the kinetic
 * estimate from the normal speed is used.
 */
export function impactEnergy({ normalSpeed = 0, impulse = 0, massA = 0, massB = 0 } = {}) {
  const mass = effectiveMass(massA, massB);
  const speed = Math.abs(finite(normalSpeed, 0));
  const push = Math.abs(finite(impulse, 0));
  if (push > 0) return (push * push) / (2 * Math.max(.001, mass));
  return .5 * mass * speed * speed;
}

/** Equal-power three-band crossfade used for soft/medium/hard layers. */
export function equalPowerLayers(position) {
  const t = clamp(finite(position, 0), 0, 1);
  if (t <= .5) {
    const x = t * 2;
    return { soft: round(Math.cos(x * Math.PI / 2)), medium: round(Math.sin(x * Math.PI / 2)), hard: 0 };
  }
  const x = (t - .5) * 2;
  return { soft: 0, medium: round(Math.cos(x * Math.PI / 2)), hard: round(Math.sin(x * Math.PI / 2)) };
}

/** Normalised energy position (0 soft .. 1 hard) with a material hardness bias. */
export function energyPosition(energy, { material = DEFAULT_SURFACE_MATERIAL, catalog = audioCatalog } = {}) {
  const settings = dataBlock(catalog).impact ?? {};
  const hardness = MATERIALS[material]?.hardness ?? .5;
  const bias = .65 + (1 - hardness) * .8;
  const soft = Math.max(1e-6, finite(settings.softEnergyJ, .012) * bias);
  const hard = Math.max(soft * 1.01, finite(settings.hardEnergyJ, .55) * bias);
  if (!(energy > 0)) return 0;
  return clamp(Math.log(energy / soft) / Math.log(hard / soft), 0, 1);
}

export function impactLayerFromEnergy(energy, options) {
  const position = energyPosition(energy, options);
  if (position < 1 / 3) return 'soft';
  if (position < 2 / 3) return 'medium';
  return 'hard';
}

/** Weighted scatterer with no immediate repeat, like an FMOD scatterer. */
export function createScatterer({ rng = Math.random, window = 2, weights = null } = {}) {
  const history = new Map();
  return {
    pick(items, key = 'default') {
      const list = Array.isArray(items) ? items.filter(item => item !== undefined) : [];
      if (!list.length) return null;
      if (list.length === 1) return list[0];
      const past = history.get(key) ?? [];
      const blocked = new Set(past.slice(-Math.max(1, window)));
      const eligible = list.filter((_, index) => !blocked.has(index));
      const pool = eligible.length ? eligible : list;
      const weight = item => {
        if (!weights) return 1;
        const value = weights(item);
        return Number.isFinite(value) && value > 0 ? value : 1;
      };
      const total = pool.reduce((sum, item) => sum + weight(item), 0);
      let roll = rng() * total;
      let chosen = pool[pool.length - 1];
      let chosenIndex = list.indexOf(chosen);
      for (const item of pool) {
        roll -= weight(item);
        if (roll <= 0) { chosen = item; chosenIndex = list.indexOf(item); break; }
      }
      past.push(chosenIndex);
      if (past.length > 12) past.splice(0, past.length - 12);
      history.set(key, past);
      return chosen;
    },
    reset() { history.clear(); }
  };
}

const VARIANT_BANKS = Object.freeze({
  ceramic: 'ceramic-impact', glass: 'glass-impact', wood: 'wood-impact',
  metal: 'metal-impact', plastic: 'plastic-impact', paper: 'paper-impact',
  cloth: 'cloth-impact', tile: 'tile-impact'
});

function defaultRng() { return Math.random(); }

/**
 * Stateful impact resolver. One instance per AudioContext/room.
 *
 * `resolve()` never plays anything; it returns a request the runtime can
 * schedule. This keeps the thresholds testable and lets the same decisions
 * drive haptics or gameplay noise later.
 */
export function createImpactResolver({
  catalog = audioCatalog, data = null, rng = defaultRng,
  profileFor = interactableProfile, now = 0,
  voiceLimit = null
} = {}) {
  const settings = data ?? dataBlock(catalog).impact ?? {};
  const limits = {
    minEnergyJ: finite(settings.minEnergyJ, .0008),
    restingSpeedMps: finite(settings.restingSpeedMps, .16),
    cooldownMs: finite(settings.cooldownMs, 70),
    groupingMs: finite(settings.groupingMs, 260),
    voiceHoldMs: finite(settings.voiceHoldMs, 140),
    voiceLimit: finite(voiceLimit ?? settings.voiceLimit, 20),
    detuneCents: finite(settings.detuneCents, 38),
    gainJitterDb: finite(settings.gainJitterDb, 1.4),
    scatterWindow: finite(settings.scatterWindow, 2)
  };
  const scatterer = createScatterer({ rng, window: limits.scatterWindow });
  const lastBody = new Map();
  const lastContact = new Map();
  const voices = [];
  let clock = finite(now, 0);

  function setNow(value) {
    if (Number.isFinite(Number(value))) clock = Number(value);
    pruneVoices(clock);
    return clock;
  }

  function pruneVoices(at) {
    const cutoff = at - limits.voiceHoldMs / 1000;
    while (voices.length && voices[0].at < cutoff) voices.shift();
  }

  function suppress(reason, extra = {}) {
    return Object.freeze({ play: false, reason, ...extra });
  }

  function resolve(event = {}, at = event.time) {
    setNow(at);
    const time = clock;
    const objectIdA = event.objectIdA ?? event.objectId ?? null;
    const objectIdB = event.objectIdB ?? null;
    const acousticsA = objectAcoustics(objectIdA, { catalog, profileFor });
    const acousticsB = objectIdB
      ? objectAcoustics(objectIdB, { catalog, profileFor })
      : null;
    const materialA = normalizeSurfaceMaterial(
      event.materialA ?? event.material ?? acousticsA.material);
    const materialB = normalizeSurfaceMaterial(
      event.materialB ?? event.surface ?? acousticsB?.material ?? event.defaultSurface);
    const normalSpeed = Math.abs(finite(event.normalSpeed ?? event.speed, 0));
    const impulse = Math.abs(finite(event.impulse, 0));
    const massA = finite(event.massA, acousticsA.massKg);
    const massB = finite(event.massB, acousticsB?.massKg ?? 0);
    const breaking = Boolean(event.break) || event.kind === 'break';
    const energy = impactEnergy({ normalSpeed, impulse, massA, massB });
    const character = impactCharacter(materialA, materialB, catalog);
    const surface = materialAcoustics(materialB, catalog);
    const objectMaterial = materialAcoustics(materialA, catalog);
    const softBias = 1 + surface.surfaceDamp * 1.4;
    const breakEnergyValue = Math.max(.05, acousticsA.breakEnergyJ ?? 1);
    const breaks = breaking || (acousticsA.breakable && event.allowBreak !== false &&
      energy >= breakEnergyValue * (1 - objectMaterial.brittleness * .28));
    const threshold = limits.minEnergyJ * (.8 + objectMaterial.hardness * 1.1) * softBias;
    const contactKey = `${objectIdA ?? materialA}~${objectIdB ?? materialB}`;
    const contact = lastContact.get(contactKey);
    const bodyKey = objectIdA ?? `${materialA}:${massA.toFixed(3)}`;

    if (!breaks && normalSpeed > 0 && normalSpeed < limits.restingSpeedMps &&
        energy < threshold * 2.4) {
      lastContact.set(contactKey, { at: time, energy });
      return suppress('resting', { energy: round(energy), contactKey });
    }
    if (!breaks && energy < threshold) return suppress('below-threshold', { energy: round(energy) });

    if (!breaks && contact && time - contact.at < limits.groupingMs / 1000 &&
        energy <= Math.max(contact.energy * 1.18, threshold * 1.7)) {
      lastContact.set(contactKey, { at: time, energy: Math.max(energy, contact.energy) });
      return suppress('contact-grouped', { energy: round(energy), contactKey });
    }

    const layer = impactLayerFromEnergy(energy, { material: materialA, catalog });
    const layerRank = IMPACT_LAYERS.indexOf(layer);
    const body = lastBody.get(bodyKey);
    if (!breaks && body && time - body.at < limits.cooldownMs / 1000 &&
        layerRank <= body.layerRank) {
      return suppress('cooldown', { energy: round(energy), objectId: objectIdA });
    }

    if (voices.length >= limits.voiceLimit) {
      let weakestIndex = 0;
      for (let index = 1; index < voices.length; index++) {
        if (voices[index].energy < voices[weakestIndex].energy) weakestIndex = index;
      }
      if (energy <= voices[weakestIndex].energy * 1.04)
        return suppress('voice-limit', { energy: round(energy), active: voices.length });
      voices.splice(weakestIndex, 1);
    }

    const positions = energyPosition(energy, { material: materialA, catalog });
    const layers = equalPowerLayers(positions);
    const variant = scatterer.pick(
      [0, 1, 2, 3],
      `${VARIANT_BANKS[materialA] ?? materialA}:${character.id}`
    );
    const detune = (rng() * 2 - 1) * limits.detuneCents;
    const jitterDb = (rng() * 2 - 1) * limits.gainJitterDb;
    const gainJitter = 10 ** (jitterDb / 20);
    const intensity = clamp(.14 + Math.pow(Math.min(1, energy / Math.max(threshold * 22, .04)), .62), 0, 1);
    const characterGain = clamp(finite(character.gain, .9), .2, 1.5);
    const sizeGain = clamp(1 + Math.log2(Math.max(.08, acousticsA.massKg || .2)) * .07, .55, 1.35);
    const resonance = acousticsA.resonanceScale * objectMaterial.resonance;
    const brightness = character.brightness * (0.7 + resonance * .6);
    const surfaceCut = surface.surfaceLowpass * (1 - surface.surfaceDamp * .35);
    const lowpass = clamp(
      surfaceCut * brightness * (.35 + intensity * .85) +
      (character.decay > 1 ? 1800 : 0),
      420, 17000
    );
    const layerGain = IMPACT_LAYERS.reduce((sum, name) => sum + (layers[name] ?? 0), 0) || 1;
    const gain = clamp(
      intensity * characterGain * sizeGain * gainJitter * (breaking ? 1.12 : 1) / layerGain,
      0, 1
    );
    const cuePath = breaks
      ? breakCuePath(materialA, acousticsA, catalog)
      : impactCuePath(materialA, layer, acousticsA, catalog);
    let cue = resolveCuePath(cuePath, catalog);
    if (!cue && breaks) cue = resolveCuePath(`materials.${materialA}.break`, catalog);
    if (!cue) cue = resolveCuePath('defaults.hit', catalog);
    const breakStyle = breaks
      ? (acousticsA.breakStyle ?? dataBlock(catalog).breaks?.[materialA]?.style ?? 'fracture')
      : null;
    const contents = acousticsA.contents
      ? {
        ...acousticsA.contents,
        gain: clamp(intensity * .5 * (acousticsA.contents.kind === 'liquid' ? 1.2 : 1), 0, .55),
        layer: IMPACT_LAYERS[Math.max(0, layerRank - 1)]
      }
      : null;
    const resolved = {
      play: true,
      reason: 'impact',
      time,
      break: breaks,
      objectId: objectIdA,
      objectIdB,
      component: event.component ?? null,
      kind: event.kind ?? null,
      direction: event.direction ?? null,
      drawer: event.drawer ?? null,
      material: materialA,
      surface: materialB,
      energy: round(energy),
      normalSpeed: round(normalSpeed),
      impulse: round(impulse),
      massA: round(massA), massB: round(massB),
      character: { ...character },
      layer,
      layerRank,
      layers,
      gain: round(gain),
      detune: round(detune, 2),
      detuneCents: round(detune, 2),
      filter: {
        type: 'lowpass',
        frequency: round(lowpass, 1),
        q: round(.55 + objectMaterial.hardness * .6, 2)
      },
      variant,
      cuePath,
      cue,
      breakStyle,
      breakLayers: breaks ? dataBlock(catalog).breaks?.[materialA] ?? null : null,
      contents,
      contactKey,
      voice: { index: voices.length, limit: limits.voiceLimit }
    };
    lastBody.set(bodyKey, { at: time, layerRank, energy });
    lastContact.set(contactKey, { at: time, energy });
    voices.push({ at: time, energy: round(energy), key: bodyKey });
    return Object.freeze(resolved);
  }

  function resolveBreak(event = {}, at = event.time) {
    return resolve({ ...event, break: true, kind: event.kind ?? 'break' }, at);
  }

  function state() {
    return {
      now: clock,
      bodies: lastBody.size,
      contacts: lastContact.size,
      voices: voices.map(voice => ({ ...voice }))
    };
  }

  function reset() {
    lastBody.clear();
    lastContact.clear();
    voices.length = 0;
    scatterer.reset();
    clock = 0;
  }

  return {
    resolve,
    resolveBreak,
    setNow,
    state,
    reset,
    get limits() { return { ...limits }; }
  };
}
