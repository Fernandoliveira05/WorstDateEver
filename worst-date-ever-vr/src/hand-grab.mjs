import { Vector3 } from 'three';

/**
 * Bare-hand grabbing is driven by the palm, not by a thumb/index pinch. The
 * palm centre sits between the wrist and the middle-finger metacarpal, which
 * is the part of the hand that actually makes contact when you close your
 * fingers around an object.
 */
export const HAND_GRAB = Object.freeze({
  // Wrist -> middle-finger MCP. 0.66 keeps the probe inside the palm pad
  // instead of drifting toward the fingertips.
  palmBlend: .66,
  // A closed hand may start a grab when the palm is this close to a surface.
  palmRadius: .10,
  // Fingertips are a secondary probe for small props that sit just outside
  // the palm radius.
  fingertipRadius: .035,
  // Quest hand tracking routinely drops out for 100-150 ms. Keep the object
  // through that (about 0.17 s at 72 Hz) and then drop it without a throw.
  dropoutFrames: 12,
  // Players often close the hand a moment before the palm reaches the
  // object. A closed hand that arrives within this window still grabs.
  closeGrace: .6,
  // A bare hand moving slower than this (m/s) is reaching for a prop, so it
  // passes into the prop instead of pushing it away.
  reachSpeed: .75
});

/**
 * Where a tracked hand reaches from: 10 cm behind the back of the hand. Grip
 * zones are ranked by approach direction, and a closing palm approaches the
 * object it faces, so the approach comes from the dorsal side. Basis: +Y is
 * palmar on the right hand and dorsal on the left.
 */
export function approachPoint(palm, basis, side, distance = .10) {
  const palmar = new Vector3(0, side === 'left' ? -1 : 1, 0).applyQuaternion(basis);
  return new Vector3().copy(palm).addScaledVector(palmar, -distance);
}

export function palmCenter(wrist, middleMcp, blend = HAND_GRAB.palmBlend) {
  return new Vector3().copy(wrist).lerp(middleMcp, blend);
}

export function createHandGrabState() {
  return {
    holding: false,
    missing: 0,
    closed: false,
    closedAt: -Infinity,
    palm: new Vector3(),
    target: null
  };
}

export function resetHandGrab(state) {
  if (!state) return;
  state.holding = false;
  state.missing = 0;
  state.target = null;
}

/**
 * Per-hand grab state machine.
 *
 * A grab starts on the closing edge (`closed` becoming true) while a target
 * is under the palm, or within `closeGrace` seconds after it. A hand that has
 * been closed for longer (a fist resting on furniture) does not grab. Holding
 * continues for as long as the closed pose stays above the grab exit
 * threshold, and a pinch never starts or keeps a grab.
 *
 * `sample`:
 *   active     tracked hand data exists this frame
 *   closed     actions.grab (3+ curled fingers plus thumb, with hysteresis)
 *   open       actions.open
 *   palm       palm-centre position (Vector3)
 *   findTarget optional () => prop|null, called only on the closing edge
 *   target     explicit prop override (used by tests)
 *
 * Returns `{ grab, hold, release }` where `grab` is the prop to start
 * holding, `hold` is the palm goal for this frame, and `release` asks the
 * caller to finish the existing hold.
 */
export function updateHandGrab(state, {
  active = true,
  closed = false,
  open = false,
  palm = null,
  findTarget = null,
  target = null,
  now = 0
} = {}) {
  if (!active) {
    state.missing += 1;
    if (state.holding && state.missing > HAND_GRAB.dropoutFrames) {
      resetHandGrab(state);
      return { grab: null, hold: null, release: true };
    }
    return { grab: null, hold: state.holding ? state.palm : null, release: false };
  }

  state.missing = 0;
  if (palm) state.palm.copy(palm);
  const justClosed = closed && !state.closed;
  if (justClosed) state.closedAt = now;
  state.closed = closed;

  if (!state.holding) {
    // The closing edge grabs, and so does a hand that closed only moments
    // before its palm reached the object.
    const closing = justClosed || (closed && now - state.closedAt <= HAND_GRAB.closeGrace);
    if (closing && !open) {
      const candidate = target ?? findTarget?.() ?? null;
      if (candidate) {
        state.holding = true;
        state.target = candidate;
        return { grab: candidate, hold: palm, release: false };
      }
    }
    return { grab: null, hold: null, release: false };
  }

  // Below the grab exit threshold (or an explicit open pose) lets go.
  if (open || !closed) {
    resetHandGrab(state);
    return { grab: null, hold: null, release: true };
  }

  return { grab: null, hold: palm, release: false };
}
