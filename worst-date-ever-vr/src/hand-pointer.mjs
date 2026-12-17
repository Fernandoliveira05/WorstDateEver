import { Quaternion, Vector3 } from 'three';
import { shoulderAim } from './hand-aim.mjs';

// The pointer of a tracked bare hand. It is always derived from the live hand
// sample, never cached or anchored to a menu: the ray leaves the index
// fingertip and points along the headset's native hand target ray (or, when
// the runtime gives none, from an estimated shoulder through the palm), so the
// virtual hand and its beam move freely with the real hand.

const FORWARD = new Vector3(0, 0, -1);

/**
 * Picks the input source that drives a menu pointer for `side`. A tracked hand
 * always wins over any controller-class source of the same handedness, so a
 * controller lying on a table (or listed first by the runtime) can never pin
 * the pointer to a fixed pose while the hand is the thing the player moves.
 */
export function pickPointerSource(sources, side, handActive) {
  const candidates = Array.from(sources ?? []).filter(item => item.handedness === side && item.targetRayMode !== 'gaze');
  if (handActive) {
    const hand = candidates.find(item => item.hand);
    if (hand) return hand;
  }
  return candidates[0];
}

/**
 * Pointer pose {position, orientation} of a tracked hand. `nativeOrientation`
 * is the world orientation of the runtime's target ray (optional).
 */
export function handPointerPose(hand, nativeOrientation, head, headQuaternion, side) {
  if (!hand?.active) return null;
  const position = hand.indexTipWorld.clone();
  if (nativeOrientation) return { position, orientation: nativeOrientation.clone() };
  const palm = hand.wristPosition.clone().lerp(hand.pinchPosition, .6);
  const { direction } = shoulderAim(head, palm, side, headQuaternion);
  return { position, orientation: new Quaternion().setFromUnitVectors(FORWARD, direction) };
}
