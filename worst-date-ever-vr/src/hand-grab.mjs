import { GRIP_BUFFER_SECONDS, bufferedGrip } from './interaction/grab-motion.mjs';
import { Vector3 } from 'three';

/**
 * The palm remains the probe for a power/wrap grab; the palm centre sits
 * between the wrist and the middle-finger metacarpal, the part of the hand
 * that actually closes around a chunky object. Thin props are picked up by the
 * separate precision-pinch path (see src/grasp.mjs), which passes its own
 * target and hold point into this state machine.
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
    pinched: false,
    wasPinched: false,
    pinchedAt: -Infinity,
    mode: null,
    profile: null,
    thickness: 0,
    score: 0,
    palm: new Vector3(),
    target: null
  };
}

export function resetHandGrab(state) {
  if (!state) return;
  state.holding = false;
  state.missing = 0;
  state.target = null;
  state.mode = null;
  state.profile = null;
  state.thickness = 0;
  state.score = 0;
}

/**
 * Per-hand grab state machine.
 *
 * A power grab starts on the closing edge (`closed` becoming true) while a
 * target is under the palm, or within `closeGrace` seconds after it. A hand
 * that has been closed for longer (a fist resting on furniture) does not grab.
 * Holding continues for as long as the closed pose stays above the grab exit
 * threshold. A precision grab starts on the pinch edge when the caller offers
 * a pinch finder, and releases on the pinch release hysteresis instead.
 *
 * `sample`:
 *   active     tracked hand data exists this frame
 *   closed     actions.grab (3+ curled fingers plus thumb, with hysteresis)
 *   open       actions.open
 *   pinched    thumb/index pinch is closed
 *   pinchHeld  precision hold survives this frame (hysteresis)
 *   palm       palm-centre position (Vector3)
 *   findTarget optional () => prop|null, called only on the closing edge
 *   findPinchTarget optional () => prop|null, called only on the pinch edge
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
  pinched = false,
  pinchHeld = null,
  pinchTarget = null,
  findPinchTarget = null,
  pinchThickness = 0,
  pinchProfile = null,
  holdPoint = null,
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
  const pinchEdge = pinched && !state.wasPinched;
  if (pinchEdge) state.pinchedAt = now;
  state.wasPinched = pinched;
  state.pinched = pinched;

  if (!state.holding) {
    // A precision pinch starts on its own closing edge. It is only offered a
    // target when the caller supplies a pinch finder, so the old power-only
    // path and its tests keep their behaviour.
    if (bufferedGrip(pinched, now, state.pinchedAt, GRIP_BUFFER_SECONDS) && !open && findPinchTarget) {
      const candidate = pinchTarget ?? findPinchTarget();
      if (candidate) {
        state.holding = true;
        state.target = candidate;
        state.mode = 'pinch';
        state.profile = pinchProfile;
        state.thickness = pinchThickness;
        return { grab: candidate, hold: holdPoint ?? palm, release: false, mode: 'pinch' };
      }
    }
    // The closing edge grabs, and so does a hand that closed only moments
    // before its palm reached the object.
    const closing = justClosed || (closed && now - state.closedAt <= HAND_GRAB.closeGrace);
    if (closing && !open) {
      const candidate = target ?? findTarget?.() ?? null;
      if (candidate) {
        state.holding = true;
        state.target = candidate;
        state.mode = 'power';
        return { grab: candidate, hold: holdPoint ?? palm, release: false, mode: 'power' };
      }
    }
    return { grab: null, hold: null, release: false };
  }

  // A precision pinch releases from its own gap hysteresis, not from the
  // closed-hand action (which a pinch never triggers).
  if (state.mode === 'pinch' || state.mode === 'tripod') {
    const held = pinchHeld ?? pinched;
    if (open || !held) {
      resetHandGrab(state);
      return { grab: null, hold: null, release: true };
    }
    return { grab: null, hold: holdPoint ?? palm, release: false, mode: state.mode };
  }

  // Below the grab exit threshold (or an explicit open pose) lets go.
  if (open || !closed) {
    resetHandGrab(state);
    return { grab: null, hold: null, release: true };
  }

  return { grab: null, hold: holdPoint ?? palm, release: false, mode: state.mode };
}
