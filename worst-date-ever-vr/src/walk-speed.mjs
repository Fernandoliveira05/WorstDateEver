/**
 * Authored ground speed of each character's Walk clip, in metres per second.
 *
 * Measured by tools/character-audit.mjs on the shipped GLBs, which are at
 * real-world scale (tools/character-spec.json): the median backward speed of
 * the planted foot relative to the hips over one in-place cycle.
 * tests/character-spec.test.mjs re-measures every entry, so keep this list in
 * step with the GLBs when a model or its Walk clip changes. The venue-rig
 * characters share the teammate gait mapped onto their skeleton, so their
 * speed follows their leg length.
 */
export const AUTHORED_WALK_SPEED = Object.freeze({
  topete: 1.274,
  roxo: 1.274,
  cowgirl: 1.192,
  bia: 0.932,
  tiago: 1.001,
  kenji: 1.001,
  barguest: 1.001,
  parkcap: 1.001,
  biawaitress: 0.936,
  yuki: 0.936,
  barblond: 0.936,
  parkredhead: 0.94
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
