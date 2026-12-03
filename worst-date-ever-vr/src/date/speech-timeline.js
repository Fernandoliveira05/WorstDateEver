/**
 * Pure helpers shared by the NPC speech player and the lip-sync engine.
 * No DOM access here so the same code runs in the browser and under
 * node --test.
 */

const clamp01 = value => Math.min(1, Math.max(0, value));

/**
 * Decodes a base64 string into bytes. Uses atob in the browser and Node, so
 * no Buffer is required in the Vite bundle.
 */
export function decodeBase64(value) {
  if (typeof value !== 'string' || !value) return new Uint8Array();
  let binary;
  try {
    binary = typeof globalThis.atob === 'function'
      ? globalThis.atob(value)
      : typeof Buffer === 'function' ? Buffer.from(value, 'base64').toString('binary') : '';
  } catch { return new Uint8Array(); }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Normalizes ElevenLabs alignment into { characters, starts, ends }.
 * Accepts both the compact server shape and the raw API field names.
 * Returns null when there is no usable timing data.
 */
export function normalizeAlignment(value) {
  if (!value || typeof value !== 'object') return null;
  const characters = value.characters;
  const starts = value.starts ?? value.character_start_times_seconds;
  const ends = value.ends ?? value.character_end_times_seconds;
  if (!Array.isArray(characters) || !characters.length ||
    !Array.isArray(starts) || !Array.isArray(ends) ||
    starts.length !== characters.length || ends.length !== characters.length) return null;
  return { characters: characters.map(char => String(char)),
    starts: starts.map(Number), ends: ends.map(Number) };
}

/** Total spoken duration of an alignment, or null. */
export function alignmentDuration(alignment) {
  if (!alignment?.ends?.length) return null;
  const last = Number(alignment.ends[alignment.ends.length - 1]);
  return Number.isFinite(last) && last > 0 ? last : null;
}

/**
 * Index of the character being spoken at `time`, or -1. Useful to drive a
 * mouth shape from the same timeline.
 */
export function characterAt(alignment, time) {
  if (!alignment?.starts?.length || !Number.isFinite(time)) return -1;
  for (let i = alignment.starts.length - 1; i >= 0; i--) {
    if (time >= alignment.starts[i]) return time < alignment.ends[i] ? i : -1;
  }
  return -1;
}

/**
 * Exponential smoothing for the loudness meter. Rising levels follow a little
 * faster than falling ones so mouths open on the attack and close gently.
 */
export function smoothLevel(previous, next, { rise = 0.5, fall = 0.12 } = {}) {
  const before = Number.isFinite(previous) ? clamp01(previous) : 0;
  const target = Number.isFinite(next) ? clamp01(next) : 0;
  const factor = target > before ? rise : fall;
  return clamp01(before + (target - before) * factor);
}

/**
 * Plausible loudness envelope for browser speech (no analyser available) or
 * when WebAudio breaks. Deterministic: syllable pulse + slow phrase swell,
 * with short fades at both ends.
 */
export function envelopeLevel(time, duration) {
  const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (!total || !Number.isFinite(time) || time < 0 || time >= total) return 0;
  const fade = Math.min(1, time / 0.08, (total - time) / 0.12);
  const syllable = 0.55 + 0.45 * Math.sin(time * 2 * Math.PI * 4.3);
  const phrase = 0.6 + 0.4 * Math.sin(time * 2 * Math.PI * 0.31 + 1.2);
  return clamp01(Math.max(0, fade) * (0.3 + 0.55 * syllable) * phrase);
}

/** Rough duration estimate for speechSynthesis, in seconds. */
export function estimateSpeechDuration(text, rate = 1) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
  const pace = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return Math.max(0.8, (words * 0.34 + 0.25) / pace);
}
