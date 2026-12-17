import { Matrix4, Quaternion, Vector3 } from 'three';
import { palmSign } from './grip-pose.mjs';

// Quest-style menu gesture: look at the open palm of the left hand, facing the
// headset, and pinch thumb + index. The palm normal has to point back toward
// the viewer so grabbing a prop or pinching something in front of the player
// never opens the menu.
export const PALM_MENU_GESTURE = Object.freeze({
  hand: 'left',
  facing: 0.55,
  openFingerMax: 0.45
});

const WRIST = 0;
const INDEX_KNUCKLE = 6;
const MIDDLE_KNUCKLE = 11;
const PINKY_KNUCKLE = 21;
const position = matrix => new Vector3().setFromMatrixPosition(matrix);

/**
 * Palm frame of a tracked hand in world space. Mirrors trackedHandBasis in
 * avatar-hands.js: +X toward the thumb, +Z toward the wrist, and the palm
 * normal is +Y on the right hand / -Y on the left hand.
 */
export function handPalmPose(hand, side) {
  const matrices = hand?.worldMatrices;
  if (!hand?.active || !matrices?.length) return null;
  if (matrices.length <= PINKY_KNUCKLE) return null;
  const wrist = position(matrices[WRIST]);
  const index = position(matrices[INDEX_KNUCKLE]);
  const pinky = position(matrices[PINKY_KNUCKLE]);
  let basis = null;
  if (index.distanceToSquared(pinky) > .0004) {
    const x = index.clone().sub(pinky).normalize();
    const z = wrist.clone().sub(index.clone().lerp(pinky, .5));
    z.addScaledVector(x, -z.dot(x));
    if (z.lengthSq() > 1e-8) {
      z.normalize();
      const y = z.clone().cross(x).normalize();
      basis = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
    }
  }
  if (!basis && hand.wristWorld?.elements) {
    basis = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(hand.wristWorld));
    if (side === 'right') basis.multiply(new Quaternion(0, 0, 1, 0));
  }
  if (!basis) return null;
  const normal = new Vector3(0, palmSign(side), 0).applyQuaternion(basis).normalize();
  const knuckle = matrices.length > MIDDLE_KNUCKLE ? position(matrices[MIDDLE_KNUCKLE]) : index;
  const palm = wrist.clone().lerp(knuckle, .66);
  return { wrist, palm, normal, basis };
}

/**
 * Returns the palm frame with `facing` (dot product of the palm normal and the
 * direction from the palm to the viewer) and `faces` against the threshold.
 * Accepts plain {x, y, z} so tests do not need a live XR viewer pose.
 */
export function palmFacingViewer(hand, side, viewerPosition, options = {}) {
  const pose = handPalmPose(hand, side);
  if (!pose || !viewerPosition) return null;
  const toViewer = new Vector3(viewerPosition.x, viewerPosition.y, viewerPosition.z)
    .sub(pose.palm);
  if (toViewer.lengthSq() < 1e-8) return { ...pose, facing: 0, faces: false };
  toViewer.normalize();
  const facing = pose.normal.dot(toViewer);
  const threshold = options.facing ?? PALM_MENU_GESTURE.facing;
  return { ...pose, toViewer, facing, faces: facing >= threshold };
}

export function palmMenuGesture(hand, side, viewerPosition, options = {}) {
  const gestureHand = options.hand ?? PALM_MENU_GESTURE.hand;
  if (side !== gestureHand || options.holding) return null;
  if (!hand?.active || !hand.justPinched) return null;
  const pose = palmFacingViewer(hand, side, viewerPosition, options);
  if (!pose?.faces) return null;
  const actions = hand.actions ?? {};
  if (actions.grab || actions.fist) return null;
  const curls = actions.curls;
  const openMax = options.openFingerMax ?? PALM_MENU_GESTURE.openFingerMax;
  if (curls && (curls.middle > openMax || curls.ring > openMax || curls.pinky > openMax))
    return null;
  return pose;
}
