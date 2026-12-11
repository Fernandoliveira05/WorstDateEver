/**
 * Departure sound selection.
 *
 * The authored venues end with a door; the park has no door to close, so its
 * picnic variant uses outdoor footsteps on grass that follow the leaving
 * actor. Keeping the choice here (instead of a literal inside the 4k-line
 * venue) lets the audio tests assert the picnic mapping without booting
 * three.js.
 */
export const PICNIC_DEPARTURE_CUE = 'date_leaves_picnic';
export const VENUE_DEPARTURE_CUE = 'date_leaves';

/** @param {{ picnic?: boolean }} options */
export function departureCueFor({ picnic = false } = {}) {
  return picnic ? PICNIC_DEPARTURE_CUE : VENUE_DEPARTURE_CUE;
}
