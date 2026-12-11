/**
 * Pure region/severity mapping for character (flesh) impact audio.
 *
 * The physics layer emits one authoritative ImpactEvent per registered hit
 * (`src/date/impact-event.mjs`), carrying `region` (head|torso|armL|armR|legL|legR)
 * and a normalised 0..1 `severity` that is already monotone in the contact
 * impulse. This module turns that event into a recorded sample bank
 * (`character.<region>.<tier>`) plus a playback gain, so the audio runtime
 * never has to guess intensity from speed again. It also names the ragdoll
 * fall / recovery banks.
 *
 * Pure module (no three.js / Web Audio / cannon-es), shared by the runtime and
 * the tests. The only data dependency is the injected sample catalog, so a
 * missing bank can be tested without touching the shipped JSON.
 */

export const CHARACTER_REGIONS = Object.freeze(['head', 'torso', 'arm', 'leg']);
export const SEVERITY_TIERS = Object.freeze(['light', 'medium', 'hard']);

export const CHARACTER_FALL_BANK = 'character.fall';
export const CHARACTER_RECOVERY_BANK = 'character.recovery';
/** Bank used when a region/tier bank is absent from the catalog. */
export const CHARACTER_FALLBACK_BANK = 'character.torso.medium';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

/**
 * Collapses the six actor regions onto the four recorded banks: the two arms
 * share a bank, the two legs share a bank. Unknown regions count as torso, so
 * a malformed event still produces a sane sound instead of throwing.
 */
export function regionGroup(region) {
  if (region === 'armL' || region === 'armR') return 'arm';
  if (region === 'legL' || region === 'legR') return 'leg';
  return region === 'head' ? 'head' : 'torso';
}

/**
 * Severity tier from the normalised 0..1 severity. Equal thirds: < 1/3 light,
 * < 2/3 medium, else hard. Monotone, and the same thresholds everywhere so the
 * reaction machine, VFX and audio agree on what "hard" means.
 */
export function severityTier(severity) {
  const value = clamp(finite(severity), 0, 1);
  if (value >= 2 / 3) return 'hard';
  if (value >= 1 / 3) return 'medium';
  return 'light';
}

/** Recorded bank name for a coarse region and a severity tier. */
export function characterHitBank(region, tier = 'medium') {
  const group = CHARACTER_REGIONS.includes(region) ? region : regionGroup(region);
  const level = SEVERITY_TIERS.includes(tier) ? tier : 'medium';
  return `character.${group}.${level}`;
}

/**
 * Playback gain for a hit, 0..1, monotone in the event severity. Severity is
 * already impulse-scaled upstream (`normalizeSeverity(rawSeverity)` where
 * rawSeverity is the balance-relative impulse), so the curve here is a
 * perceptual taper, not a second physics integration. A floor keeps a light
 * tap audible without letting a resting hand rumble; the exponent compresses
 * the top end so hard hits read as "thud" rather than clipping.
 */
export function characterHitGain(severity) {
  const value = clamp(finite(severity), 0, 1);
  return clamp(.30 + .70 * Math.pow(value, .70), 0, 1);
}

/**
 * Resolves a full ImpactEvent to the concrete audio bank + gain the runtime
 * should play. When the region/tier bank is missing from the catalog, it
 * returns the torso medium fallback and sets `fallback: true` so the runtime
 * can log the gap and substitute a procedural voice instead of going silent.
 *
 * @param {{region?: string, severity?: number}} event
 * @param {{banks?: Record<string, {files?: unknown[]}>}} catalog
 * @returns {{region: string, tier: string, bank: string, gain: number, fallback: boolean}}
 */
export function resolveCharacterHit(event = {}, catalog = null) {
  const region = regionGroup(event?.region);
  const tier = severityTier(event?.severity);
  const gain = characterHitGain(event?.severity);
  const bank = characterHitBank(region, tier);
  const present = Boolean(catalog?.banks?.[bank]?.files?.length);
  if (present) return { region, tier, bank, gain, fallback: false };
  return { region, tier, bank: CHARACTER_FALLBACK_BANK, gain, fallback: true };
}
