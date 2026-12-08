/**
 * Distance-based animation cadence for the street walkers seen through the
 * bedroom window.
 *
 * A walker is a small silhouette at 8-25 m behind the glass, so a full-rate
 * AnimationMixer update (bone transform + skeleton recompute every frame) is
 * wasted on it. Beyond ~10 m the walk cycle is quantised to 20 Hz, and the far
 * end of the street drops to 12 Hz; only a walker that somehow reaches the
 * window itself is animated every frame. The walker keeps moving along its
 * route every frame regardless — only the limb cycle is throttled.
 *
 * Kept free of three.js imports so the cadence can be unit tested.
 */

/**
 * Seconds between walk-cycle updates for a walker at `distanceMeters` from the
 * viewer. `0` means "every frame".
 */
export function walkerAnimationInterval(distanceMeters) {
  const distance = Number(distanceMeters);
  if (!Number.isFinite(distance) || distance < 0) return 0;
  if (distance < 8) return 0;      // at/near the window: full rate
  if (distance < 16) return 1 / 20; // mid street: ~20 Hz
  return 1 / 12;                    // far end of the street: ~12 Hz
}

/**
 * True when the walker's mixer is due for a setTime at `clock`, given its last
 * applied time and the cadence above. `interval` is `walkerAnimationInterval`.
 */
export function walkerUpdateDue(clock, lastApplied, interval) {
  if (!Number.isFinite(interval) || interval <= 0) return true;
  return !Number.isFinite(lastApplied) || clock - lastApplied >= interval;
}
