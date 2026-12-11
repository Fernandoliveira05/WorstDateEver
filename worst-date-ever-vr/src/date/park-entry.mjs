// Client helpers for the fixed park picnic entry point. They are pure and
// exported so the coordinator test can verify the park path without booting
// the full A-Frame venue.
export const PARK_MATCH_ID = 'caio';
export const PARK_VENUE_ID = 'cafe';
export const PARK_SCENE_VARIANT = 'picnic';
export const DATE_DRAFT_KEY = 'worst-date-ever-first-date-progress-v1';

export function isParkDate(handoff, venue) {
  return venue?.sceneVariant === PARK_SCENE_VARIANT || handoff?.matchId === PARK_MATCH_ID;
}

export function voiceBase() {
  return new URL(import.meta.env?.VITE_DATE_VOICE_URL || '/', location.href);
}

export async function openParkDateTicket({
  avatarGender = 'female', fetchImpl = globalThis.fetch, base = voiceBase()
} = {}) {
  const response = await fetchImpl(new URL('api/dates/park/start', base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarGender })
  });
  if (response.ok === false) {
    const error = new Error('park_start_' + response.status);
    error.status = response.status;
    throw error;
  }
  return { ...(await response.json()), next: 1 };
}

/**
 * Whether a failed park ticket request must stop the date from opening.
 * Unreachable backends (no HTTP status) and a backend that is up but has no
 * voice provider configured (503 `voice_disabled`) both fall back to the lazy
 * voice session, exactly like every other venue: the park still opens and is
 * playable without voice. Any other HTTP error (403 origin, 4xx/5xx) is a real
 * misconfiguration and still fails the date loudly.
 */
export function parkTicketFailureIsFatal(error) {
  const status = error?.status;
  return Boolean(status) && status !== 503;
}

export function draftCheckpoint({ park = false, draft = null, attempt } = {}) {
  if (park) return undefined;
  if (draft?.attempt !== attempt || !Number.isInteger(draft.snapshot?.session?.eventSeed)) return undefined;
  return draft.snapshot;
}

export function loadDraftCheckpoint({ park = false, attempt, storage = globalThis.localStorage } = {}) {
  // A park date must not even read the previous date's checkpoint.
  if (park) return undefined;
  try {
    return draftCheckpoint({ draft: JSON.parse(storage?.getItem?.(DATE_DRAFT_KEY) ?? 'null'), attempt });
  } catch { return undefined; }
}
