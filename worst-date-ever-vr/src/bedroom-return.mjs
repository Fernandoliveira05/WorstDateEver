import { PHASES } from './game-machine.mjs';

/**
 * Bedroom state reset after a date.
 *
 * Both a normal return and a new game reset the phone story to its intro so
 * the player can pick another match. `newGame` (pause-menu "Reiniciar jogo")
 * additionally leaves the phone reader and recenters the player at the
 * authored start.
 *
 * A normal return recovers the phone prop to its home spot (it may have been
 * left anywhere before the date) and keeps the player's pose. It returns
 * `true` for "free roam": the intro screen must not lock movement then, or
 * the player is stuck wherever the date dropped them (see phoneLocksMovement).
 */
export function resetBedroomOnReturn({ newGame, leavePhone, phone, recoverPhone, reposition }) {
  if (newGame) leavePhone?.();
  phone?.reset?.();
  recoverPhone?.();
  if (newGame) reposition?.();
  return !newGame;
}

/**
 * Whether the phone flow freezes bedroom locomotion (thumbstick + teleport).
 * Choosing a match (preference/browse/match screens) always does. The intro
 * screen only does at the start of a game; after a date (freeRoam) the player
 * walks freely until they open the app again.
 */
export function phoneLocksMovement(phase, hasOverlay, freeRoam = false) {
  return phase === PHASES.PREFERENCE || phase === PHASES.BROWSE || phase === PHASES.MATCH ||
    (phase === PHASES.INTRO && !hasOverlay && !freeRoam);
}
