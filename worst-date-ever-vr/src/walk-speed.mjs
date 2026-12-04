/**
 * Authored ground speed of each character's Walk clip, in metres per second.
 *
 * Measured from the GLB by evaluating the clip on the fitted skeleton and
 * taking the backward velocity of the planted foot relative to the hips (the
 * same metric used to audit the old 1.28 divisor). The clips are authored for
 * different sizes, so one shared constant makes some characters slide. Keep
 * this list next to the character loader and extend it when a model is added.
 */
export const AUTHORED_WALK_SPEED = Object.freeze({
  cowgirl: 1.154,
  roxo: 1.143,
  topete: 1.148,
  caio: 1.197,
  bia: 0.978,
  rafa: 1.206,
  luiza: 0.985,
  playerwoman: 0.973,
  playerman: 1.197,
  jacketwoman: 0.918,
  jacketman: 1.136,
  formalwoman: 0.977,
  formalman: 1.205
});

export const DEFAULT_WALK_SPEED = 1.15;

/** Case-insensitive lookup by the loader's character key or GLB basename. */
export function authoredWalkSpeed(key) {
  if (!key) return DEFAULT_WALK_SPEED;
  const name = String(key).split('/').at(-1).replace(/\.glb$/i, '').toLowerCase();
  return AUTHORED_WALK_SPEED[name] ?? DEFAULT_WALK_SPEED;
}

/**
 * Playback rate that makes the clip's legs cover the distance the body is
 * actually moving. The upper clamp is generous because NPC catch-up steps can
 * reach ~2.45 m/s; clamping at the old 1.4 made those steps slide by a third.
 */
export function walkTimeScale(speed, authored = DEFAULT_WALK_SPEED, {
  min = .45, max = 2.8
} = {}) {
  if (!(speed > 0) || !(authored > 0)) return 1;
  return Math.min(max, Math.max(min, speed / authored));
}
