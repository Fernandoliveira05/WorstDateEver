/**
 * Floor-height check for immersive sessions. Some headsets and browsers give
 * a `local-floor` space whose floor sits near the head (an unset boundary, an
 * emulated floor, or plain `local`), which puts the player's eyes near the
 * ground. After entry the head height is sampled for a moment; if the median is
 * not a plausible standing or seated eye height, the rig is lifted (or lowered)
 * so the eyes sit at a standing height.
 */
export const VR_HEIGHT = Object.freeze({
  // Seated players are ~1.1-1.3 m and standing ones ~1.5-1.8 m, so anything
  // outside this band is a broken floor, not a pose.
  min: .95,
  max: 2.3,
  eye: 1.6,
  // Ignore the first frames while the session settles, then sample this long.
  settle: .35,
  window: .8
});

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Rig Y offset that fixes the sampled eye heights; 0 when they are plausible. */
export function floorCorrection(samples, limits = VR_HEIGHT) {
  if (!samples.length) return 0;
  const eye = median(samples);
  if (eye >= limits.min && eye <= limits.max) return 0;
  return limits.eye - eye;
}

/**
 * Collects head heights (in the XR reference space, so the rig offset does
 * not feed back) and returns the correction once, when the window is full.
 */
export function createHeightCheck(limits = VR_HEIGHT) {
  let start = null;
  let done = false;
  const samples = [];
  return {
    reset() { start = null; done = false; samples.length = 0; },
    /** @returns {number|null} the rig offset once decided, otherwise null */
    update(now, headY) {
      if (done || !Number.isFinite(headY)) return null;
      start ??= now;
      const age = now - start;
      if (age < limits.settle) return null;
      samples.push(headY);
      if (age < limits.settle + limits.window) return null;
      done = true;
      return floorCorrection(samples, limits);
    },
    get done() { return done; }
  };
}
