/**
 * Bedroom state reset after a date.
 *
 * `newGame` is a full reset (pause-menu "Reiniciar jogo"): leave the phone
 * reader, reset the phone story to its intro, recover the phone prop and
 * recenter the player at the authored start.
 *
 * A normal return from a finished/abandoned date (`newGame` false) must NOT
 * reset the phone story: doing so transitions the game back to `intro`, where
 * `choosingMatch()` is true, which disables bedroom thumbstick movement and
 * hand teleport (the player was stuck after every date). Keep the hub phase
 * and the player pose untouched so locomotion works exactly as before.
 */
export function resetBedroomOnReturn({ newGame, leavePhone, phone, recoverPhone, reposition }) {
  if (!newGame) return false;
  leavePhone?.();
  phone?.reset?.();
  recoverPhone?.();
  reposition?.();
  return true;
}
