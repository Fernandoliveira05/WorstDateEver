/**
 * Pure sample-library helpers.
 *
 * The recorded sound bank lives in `content/shared/audio-design.json`
 * (`samples.files` + `samples.banks`). This module decides *which bank* a
 * physical interaction or cue should use and picks a variation without
 * repeating the previous file. It never touches Web Audio, so the mapping and
 * the anti-repeat window can be tested with `node --test`.
 *
 * The runtime keeps the old procedural generators as fallback: a missing bank,
 * a missing file or a buffer that has not finished decoding still produces the
 * synthesized sound, never silence.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };

export const SAMPLE_CATALOG = audioCatalog?.samples ?? null;
export const SAMPLE_BASE = audioCatalog?.samples?.base ?? 'assets/audio/sfx';
export const SAMPLE_PICK_WINDOW = 2;

const MATERIAL_ALIASES = Object.freeze({
  tile: 'ceramic', stone: 'tile', cardboard: 'paper',
  carpet: 'cloth', grass: 'cloth', fabric: 'cloth'
});
const BREAK_ALIASES = Object.freeze({
  tile: 'ceramic', cardboard: 'paper', cloth: 'paper'
});
const IMPACT_ALIASES = Object.freeze({
  stone: 'tile', cardboard: 'paper', carpet: 'cloth', grass: 'cloth', fabric: 'cloth'
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

/** `impact/wood-soft-01.ogg` -> `file:assets/audio/sfx/impact/wood-soft-01.ogg`. */
export function sampleFileSource(file, base = SAMPLE_BASE) {
  if (typeof file !== 'string' || !file) return null;
  const clean = file.replace(/^\/+/, '');
  return `file:${base}/${clean}`;
}

export function sampleBank(catalog, bank) {
  return catalog?.banks?.[bank] ?? null;
}

export function sampleBankFiles(catalog, bank) {
  const entry = sampleBank(catalog, bank);
  if (!entry) return [];
  return Array.isArray(entry.files) ? entry.files.filter(file => typeof file === 'string') : [];
}

export function sampleBankLoop(catalog, bank, fallback = false) {
  return Boolean(sampleBank(catalog, bank)?.loop ?? fallback);
}

export function sampleBankCrossfade(catalog, bank) {
  return Math.max(0, finite(sampleBank(catalog, bank)?.crossfadeSeconds, 0));
}

export function sampleBankGainDb(catalog, bank) {
  return clamp(finite(sampleBank(catalog, bank)?.gainDb, 0), -12, 12);
}

export function sampleHasBank(catalog, bank) {
  return sampleBankFiles(catalog, bank).length > 0;
}

/**
 * Weighted-ish picker with a no-immediate-repeat window (FMOD-style scatterer).
 * History is per bank and survives across events, so hitting the same mug
 * twice never plays the exact same recording twice in a row.
 */
export function createSamplePicker({ rng = Math.random, window = SAMPLE_PICK_WINDOW } = {}) {
  const history = new Map();
  return {
    pick(bank, files) {
      const list = Array.isArray(files) ? files.filter(file => typeof file === 'string') : [];
      if (!list.length) return null;
      if (list.length === 1) return list[0];
      const past = history.get(bank) ?? [];
      const blocked = new Set(past.slice(-Math.max(1, window)));
      const eligible = list.filter((_, index) => !blocked.has(index));
      const pool = eligible.length ? eligible : list;
      const chosenIndex = Math.floor(rng() * pool.length) % pool.length;
      const chosen = pool[chosenIndex];
      past.push(list.indexOf(chosen));
      if (past.length > 16) past.splice(0, past.length - 16);
      history.set(bank, past);
      return chosen;
    },
    reset(bank = null) {
      if (bank == null) history.clear(); else history.delete(bank);
    }
  };
}

function normalizeMaterial(material) {
  return MATERIAL_ALIASES[material] ?? material ?? 'wood';
}

/** One-shot banks for a resolved impact/break request. */
export function impactSampleBanks(resolved, catalog = SAMPLE_CATALOG) {
  if (!resolved?.play) return [];
  const material = IMPACT_ALIASES[resolved.material] ?? resolved.material ?? 'wood';
  if (resolved.break) {
    let bank = null;
    const id = String(resolved.objectId ?? '');
    const component = String(resolved.component ?? '');
    if (resolved.breakClass === 'electronics' ||
        /notebook|laptop|teclado|keyboard|monitor|eletr[oô]nic|electronic/i.test(id + ' ' + component))
      bank = 'break.electronics';
    else bank = `break.${BREAK_ALIASES[resolved.material] ?? material}`;
    return bank && sampleHasBank(catalog, bank) ? [{ bank, gain: 1, loop: false }] : [];
  }

  // Mechanism one-shots are resolved as impacts by the interaction bus.
  if (resolved.kind === 'latch')
    return sampleHasBank(catalog, 'mechanism.door-latch')
      ? [{ bank: 'mechanism.door-latch', gain: 1, loop: false }] : [];
  if (resolved.kind === 'detent')
    return sampleHasBank(catalog, 'mechanism.door-knob')
      ? [{ bank: 'mechanism.door-knob', gain: .8, loop: false }] : [];
  if (resolved.kind === 'lid-close')
    return sampleHasBank(catalog, 'mechanism.laptop-lid-close')
      ? [{ bank: 'mechanism.laptop-lid-close', gain: 1, loop: false }] : [];
  if (resolved.kind === 'lid-open')
    return sampleHasBank(catalog, 'mechanism.laptop-lid-open')
      ? [{ bank: 'mechanism.laptop-lid-open', gain: .9, loop: false }] : [];
  if (resolved.kind === 'end-stop') {
    const id = String(resolved.objectId ?? '');
    const drawer = resolved.drawer === true ||
      /drawer|gaveta|criado|nightstand|wardrobe|arm[aá]rio|c[oô]moda/i.test(id);
    // An end stop is heard as opening only while the joint still moves
    // outward; otherwise it is the closing thunk.
    const bank = drawer
      ? (resolved.direction === 'open' ? 'mechanism.drawer-open' : 'mechanism.drawer-close')
      : `impact.${material}.hard`;
    return sampleHasBank(catalog, bank) ? [{ bank, gain: .9, loop: false }] : [];
  }

  const layers = resolved.layers ?? { soft: 0, medium: 0, hard: 1 };
  const banks = [];
  for (const [layer, weight] of Object.entries(layers)) {
    const gain = clamp(finite(weight, 0), 0, 1);
    if (gain < .12) continue;
    let bank = `impact.${material}.${layer}`;
    if (!sampleHasBank(catalog, bank)) bank = `impact.wood.${layer}`;
    if (!sampleHasBank(catalog, bank)) continue;
    banks.push({ bank, gain, loop: false });
  }
  // Keep at most two overlapping layers (the equal-power crossfade never needs
  // three sample voices; playing all three just doubles the transient).
  return banks.sort((a, b) => b.gain - a.gain).slice(0, 2);
}

/** Continuous-loop bank for a mixer command. */
export function continuousSampleBank(kind, mapping = {}, command = {}, catalog = SAMPLE_CATALOG) {
  const material = normalizeMaterial(mapping.material ?? mapping.surface ?? 'wood');
  switch (kind) {
    case 'scrape': {
      const texture = normalizeMaterial(mapping.texture ?? material);
      const bank = `continuous.scrape.${texture}`;
      return sampleHasBank(catalog, bank) ? bank : `continuous.scrape.${material}`;
    }
    case 'rolling':
      return `continuous.rolling.${material}`;
    case 'hinge': {
      const id = String(command.id ?? command.key ?? '');
      const wardrobe = /wardrobe|arm[aá]rio|closet/i.test(id);
      return wardrobe && sampleHasBank(catalog, 'continuous.wardrobe')
        ? 'continuous.wardrobe' : 'continuous.hinge';
    }
    case 'slider': return 'continuous.slider';
    case 'knob': return 'continuous.knob';
    case 'lid': return 'continuous.lid';
    case 'cloth': return 'continuous.cloth';
    case 'liquid':
      return `continuous.liquid.${mapping.liquidKind ?? 'slosh'}`;
    default: return null;
  }
}

/** Map a catalogue cue's optional `sample` field. */
export function cueSampleBank(cue) {
  return typeof cue?.sample === 'string' && cue.sample ? cue.sample : null;
}

/** Map a horror-director sound name to its recorded bank. */
export function horrorSampleBank(sound, kind = 'ambient') {
  if (kind === 'stinger') return 'horror.stinger';
  if (kind === 'scare') return 'horror.jumpscare';
  if (kind === 'tell') return 'horror.tell';
  const map = { creak: 'horror.creak', knock: 'horror.knock', step: 'horror.step', scrape: 'continuous.scrape.cloth' };
  return map[sound] ?? null;
}

/** Human-readable fallback used by tests and the docs. */
export function sampleFallbackFor(kind, catalog = SAMPLE_CATALOG) {
  return catalog?.fallbacks?.[kind] ?? null;
}

/**
 * Scene preload sets. The bedroom boots with physical interactions, horror and
 * the room/night beds; venues add their mechanisms/liquid/street beds when the
 * date loads. Decoding is async and bounded by `preloadAudioBuffers`.
 */
export const SAMPLE_SCOPES = Object.freeze({
  bedroom: Object.freeze([
    'impact', 'break', 'continuous', 'mechanism', 'liquid', 'horror', 'ui',
    'throw', 'footsteps', 'character',
    'ambience.bedroom', 'ambience.night', 'ambience.street', 'ambience.wind'
  ]),
  venue: Object.freeze([
    'impact', 'break', 'continuous', 'mechanism', 'liquid', 'ui',
    'throw', 'footsteps', 'character', 'ambience.park', 'ambience.street', 'ambience.wind'
  ])
});

/** Expands a scope prefix list into concrete bank names. */
export function sampleBanksForScope(scope, catalog = SAMPLE_CATALOG) {
  const prefixes = SAMPLE_SCOPES[scope] ?? SAMPLE_SCOPES.bedroom;
  return Object.keys(catalog?.banks ?? {}).filter(bank =>
    prefixes.some(prefix => bank === prefix || bank.startsWith(prefix + '.')));
}
