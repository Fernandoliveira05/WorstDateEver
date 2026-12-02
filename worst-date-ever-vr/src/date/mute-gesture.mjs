/**
 * "Shh" mute gesture: hold the index fingertip a few centimetres from the
 * mouth for a moment and the microphone toggles. Pure so it can be tested
 * without a headset or three.js; callers pass plain {x, y, z} points.
 *
 * The gesture re-arms only after the finger leaves the mouth, so resting a
 * hand near the face cannot toggle the microphone repeatedly.
 */

export const SHH_GESTURE_DEFAULTS = Object.freeze({
  // Distance (m) from the fingertip to the mouth that counts as "at the lips".
  reach: .055,
  // How long (s) the fingertip must stay there.
  dwell: .25,
  // Minimum time (s) between two toggles.
  cooldown: 1
});

const distanceTo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function createShhGesture(options = {}) {
  const reach = options.reach ?? SHH_GESTURE_DEFAULTS.reach;
  const dwell = options.dwell ?? SHH_GESTURE_DEFAULTS.dwell;
  const cooldown = options.cooldown ?? SHH_GESTURE_DEFAULTS.cooldown;
  let nearSince = null;
  let lastToggle = -Infinity;
  let armed = true;

  function reset() {
    nearSince = null;
    armed = true;
  }

  function update(tip, mouth, now) {
    const time = Number.isFinite(now) ? now : 0;
    const valid = tip && mouth && [tip.x, tip.y, tip.z, mouth.x, mouth.y, mouth.z]
      .every(value => Number.isFinite(value));
    const distance = valid ? distanceTo(tip, mouth) : Infinity;
    const near = valid && distance <= reach;

    if (!near) {
      nearSince = null;
      armed = true;
      return { near: false, armed, progress: 0, distance, toggle: false };
    }
    if (!armed) return { near: true, armed, progress: 1, distance, toggle: false };
    if (nearSince === null) nearSince = time;
    const held = Math.max(0, time - nearSince);
    if (held < dwell || time - lastToggle < cooldown)
      return { near: true, armed, progress: Math.min(1, held / dwell), distance, toggle: false };
    armed = false;
    nearSince = null;
    lastToggle = time;
    return { near: true, armed, progress: 1, distance, toggle: true };
  }

  return { update, reset, reach, dwell, cooldown };
}
