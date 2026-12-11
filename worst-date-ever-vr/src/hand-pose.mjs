import * as THREE from 'three';
import { currentXrFrame, sampleViewerPose } from './xr-input.js';
import { HAND_ACTION_THRESHOLDS, classifyHandActions, emptyHandActions } from './hand-actions.mjs';

// WebXR hand joint order used by XRHand and A-Frame 1.8.
export const HAND_JOINTS = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-metacarpal',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-metacarpal',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-metacarpal',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-metacarpal',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip'
];

// Resolve the joints we consume by name. XRHand is a maplike interface and
// callers must not rely on values() iteration order matching this list.
export const WRIST_INDEX = HAND_JOINTS.indexOf('wrist');
export const THUMB_TIP_INDEX = HAND_JOINTS.indexOf('thumb-tip');
export const INDEX_TIP_INDEX = HAND_JOINTS.indexOf('index-finger-tip');

const MIN_PINCH_CONTACT_M = 0.010;
const MAX_PINCH_CONTACT_M = 0.026;
const MAX_WRIST_FROM_VIEWER = 2.5;
const MAX_JOINT_FROM_WRIST = .5;

/**
 * A pinch starts at roughly 92% of the sum of both fingertip radii and ends
 * at 130%. Using the radii supplied by XRFrame.fillJointRadii avoids a
 * guessed hand-scale constant and adapts to the headset's hand mesh.
 */
export function pinchThresholds(thumbRadius, indexRadius) {
  const contact = THREE.MathUtils.clamp(
    (thumbRadius + indexRadius) * HAND_ACTION_THRESHOLDS.pinch.enter,
    MIN_PINCH_CONTACT_M,
    MAX_PINCH_CONTACT_M
  );
  return { start: contact, end: contact * HAND_ACTION_THRESHOLDS.pinch.exit };
}

/**
 * The pose a free hand is drawn with. While a controller hand aims its laser
 * at the phone screen it is drawn from the same raw grip pose the laser and
 * the click are computed from (avatar-hands.js pointerRay), not from the
 * physics proxy: the proxy is stepped after the input pass and trails the
 * grip, so the drawn index pointed a few degrees off the beam and the button
 * that got clicked. Held props, tracked hands and the date keep `onObject`.
 */
export function drawnHandPose(pose, { aimingAtPhone = false, holding = false } = {}, onObject = value => value) {
  if (aimingAtPhone && pose && !pose.tracked && !holding) return pose;
  return onObject(pose);
}

export const HAND_TRACKING_GRACE = .18;

// Only the rendered pose is retained. Input continues to require fresh XR data.
export function createHandVisibility() {
  const last = new Map();
  return {
    pose(side, current, now) {
      const previous = last.get(side);
      if (previous?.pose.tracked && !current?.tracked && now - previous.at <= HAND_TRACKING_GRACE)
        return previous.pose;
      if (current) {
        last.set(side, { pose: current, at: now });
        return current;
      }
      if (previous && now - previous.at <= HAND_TRACKING_GRACE) return previous.pose;
      last.delete(side);
      return null;
    },
    clear() { last.clear(); }
  };
}

function createHandState(name) {
  return {
    name,
    active: false,
    rejected: false,
    hasPoses: false,
    source: null,
    hand: null,
    jointCount: 0,
    jointMatrices: Array.from({ length: HAND_JOINTS.length }, () => new THREE.Matrix4()),
    jointSpaces: new Array(HAND_JOINTS.length),
    worldMatrices: Array.from({ length: HAND_JOINTS.length }, () => new THREE.Matrix4()),
    visualMatrices: Array.from({ length: HAND_JOINTS.length }, () => new THREE.Matrix4()),
    jointPoses: new Float32Array(HAND_JOINTS.length * 16),
    jointRadii: new Float32Array(HAND_JOINTS.length),
    wristWorld: new THREE.Matrix4(),
    wristPosition: new THREE.Vector3(),
    indexTipWorld: new THREE.Vector3(),
    thumbTipWorld: new THREE.Vector3(),
    pinchPosition: new THREE.Vector3(),
    pinchRadius: 0.015,
    pinched: false,
    wasPinched: false,
    justPinched: false,
    justReleased: false,
    actions: emptyHandActions()
  };
}

/**
 * Resolve the 25 joints into HAND_JOINTS order. XRHand is maplike in current
 * WebXR implementations, but fall back to iterating jointName values so a
 * partial or non-maplike implementation still renders rather than dropping
 * the whole hand.
 */
function resolveJointSpaces(hand, target) {
  let complete = typeof hand.get === 'function';
  if (complete) {
    for (let i = 0; i < HAND_JOINTS.length; i++) {
      const space = hand.get(HAND_JOINTS[i]);
      target[i] = space || null;
      if (!space) { complete = false; }
    }
  }
  if (complete) { return true; }

  const byName = new Map();
  for (const joint of hand.values?.() ?? []) {
    if (joint?.jointName) { byName.set(joint.jointName, joint); }
  }
  complete = true;
  for (let i = 0; i < HAND_JOINTS.length; i++) {
    const space = byName.get(HAND_JOINTS[i]) || null;
    target[i] = space;
    if (!space) { complete = false; }
  }
  return complete;
}

function plausibleHandTransforms(poses, viewerPosition) {
  if (!poses.every(Number.isFinite)) return false;
  const wrist = WRIST_INDEX * 16;
  const x = poses[wrist + 12], y = poses[wrist + 13], z = poses[wrist + 14];
  if (viewerPosition &&
      Math.hypot(x - viewerPosition.x, y - viewerPosition.y, z - viewerPosition.z) > MAX_WRIST_FROM_VIEWER) return false;

  for (let i = 0; i < poses.length; i += 16) {
    const dx = poses[i + 12] - x, dy = poses[i + 13] - y, dz = poses[i + 14] - z;
    if (dx * dx + dy * dy + dz * dz > MAX_JOINT_FROM_WRIST ** 2) return false;
    // XR joint poses are rigid transforms. Reject collapsed or blown-up axes
    // before decomposing the matrix or feeding it to hand skinning.
    for (let axis = i; axis < i + 12; axis += 4) {
      const length = poses[axis] ** 2 + poses[axis + 1] ** 2 + poses[axis + 2] ** 2;
      if (length < .25 || length > 2.25) return false;
    }
  }
  return true;
}

/**
 * Same-frame WebXR pose source shared by hand visuals, grabs and fingertip
 * taps. XR joint poses are expressed in the Three.js XR reference space and
 * are mapped into A-Frame world space through the actual XR camera parent
 * (the tracking rig), exactly matching Three's WebXRManager camera update.
 */
export class HandPosePipeline {
  constructor(sceneEl, { individualJoints = false } = {}) {
    this.sceneEl = sceneEl;
    this.individualJoints = individualJoints;
    this.frame = null;
    this.frameTime = undefined;
    this.referenceSpace = null;
    this.rigWorld = new THREE.Matrix4();
    this.hands = {
      left: createHandState('left'),
      right: createHandState('right')
    };
    this._position = new THREE.Vector3();
    this._quaternion = new THREE.Quaternion();
    this._scale = new THREE.Vector3();
    this._radiusScale = new THREE.Vector3();
  }

  resetPinch(name) {
    const hand = this.hands[name];
    hand.pinched = hand.wasPinched = hand.justPinched = hand.justReleased = false;
  }

  getHand(name) {
    return this.hands[name];
  }

  /**
   * Sample the current XR frame before reading a hand for rendering. This is
   * intentionally separate from getHand(), which only reads the last sample.
   * A-Frame components tick in one global order; making the render path ask
   * for a sample avoids drawing the previous frame's joints regardless of
   * where the interaction component happens to be ordered.
   */
  sampleHand(name) {
    this.update();
    return this.hands[name];
  }

  update() {
    const sceneEl = this.sceneEl;
    const frame = currentXrFrame(sceneEl);
    const renderer = sceneEl.renderer;
    const referenceSpace = renderer?.xr?.getReferenceSpace?.() ?? null;

    if (!frame || !referenceSpace) {
      this.frame = null;
      this.frameTime = undefined;
      this.referenceSpace = null;
      for (const state of Object.values(this.hands)) {
        state.wasPinched = state.pinched;
        state.justPinched = false;
        state.justReleased = false;
        state.active = false;
        state.rejected = false;
        state.hasPoses = false;
        state.jointCount = 0;
        state.actions = { ...state.actions, justPinch: false, justReleased: false,
          justPoint: false, justOpen: false, justFist: false, justGrab: false };
      }
      return this.hands;
    }

    // WebXR can reuse the session's animation-frame object. The timestamp
    // changes even when object identity does not.
    const time = frame.predictedDisplayTime ?? sceneEl.time;
    if (frame === this.frame && time === this.frameTime && referenceSpace === this.referenceSpace) {
      return this.hands;
    }

    this.frame = frame;
    this.frameTime = time;
    this.referenceSpace = referenceSpace;

    const cameraObject = sceneEl.camera?.el?.object3D;
    const rig = cameraObject?.parent;
    if (rig) {
      rig.updateWorldMatrix(true, false);
      this.rigWorld.copy(rig.matrixWorld);
    } else {
      this.rigWorld.identity();
    }

    const session = frame.session ?? sceneEl.xrSession ?? renderer?.xr?.getSession?.();
    const inputSources = session?.inputSources ?? [];

    for (const state of Object.values(this.hands)) {
      state.justPinched = false;
      state.justReleased = false;
      state.wasPinched = state.pinched;
      state.active = false;
      state.rejected = false;
      state.hasPoses = false;
      state.jointCount = 0;
      state.actions = { ...state.actions, justPinch: false, justReleased: false,
        justPoint: false, justOpen: false, justFist: false, justGrab: false };

      let source = null;
      for (const candidate of inputSources) {
        if (candidate.handedness === state.name && candidate.hand) {
          source = candidate;
          break;
        }
      }

      if (!source) {
        state.source = null;
        state.hand = null;
        continue;
      }

      const hand = source.hand;
      const hasNamedJoints = resolveJointSpaces(hand, state.jointSpaces);
      if (!hasNamedJoints) {
        state.source = null;
        state.hand = null;
        continue;
      }

      // fillPoses/fillJointRadii preserve the order of the supplied joint
      // spaces, so both the pose and radius buffers map to HAND_JOINTS.
      let batched = false;
      if (!this.individualJoints || !frame.getJointPose) {
        try {
          batched = frame.fillPoses?.(state.jointSpaces, referenceSpace, state.jointPoses);
        } catch { /* Fall back to the individual joint operation. */ }
      }
      if (batched) {
        try {
          if (!frame.fillJointRadii?.(state.jointSpaces, state.jointRadii)) state.jointRadii.fill(.008);
        } catch { state.jointRadii.fill(.008); }
      } else {
        const sampled = state.jointSpaces.every((joint, i) => {
          let pose;
          try { pose = frame.getJointPose?.(joint, referenceSpace); }
          catch { return false; }
          if (!pose?.transform?.matrix?.every(Number.isFinite)) return false;
          state.jointPoses.set(pose.transform.matrix, i * 16);
          state.jointRadii[i] = pose.radius ?? .008;
          return true;
        });
        if (!sampled) continue;
      }

      const viewerPosition = sampleViewerPose(frame, referenceSpace, sceneEl.time)?.transform?.position;
      if (!plausibleHandTransforms(state.jointPoses, viewerPosition)) {
        state.rejected = true;
        continue;
      }

      state.source = source;
      state.hand = hand;
      state.active = true;
      state.hasPoses = true;
      state.jointCount = HAND_JOINTS.length;

      for (let i = 0; i < state.jointCount; i++) {
        const local = state.jointMatrices[i];
        local.fromArray(state.jointPoses, i * 16);
        state.worldMatrices[i].multiplyMatrices(this.rigWorld, local);

        // Joint visuals are children of the XR rig, so they stay in the
        // reference space that Three's WebXRManager uses for the XR camera.
        // World matrices above are only for scene-space interactions.
        local.decompose(this._position, this._quaternion, this._scale);
        const measuredRadius = state.jointRadii[i];
        const radius = measuredRadius >= .001 && measuredRadius <= .06 ? measuredRadius : .008;
        state.jointRadii[i] = radius;
        this._radiusScale.setScalar(radius);
        state.visualMatrices[i].compose(this._position, this._quaternion, this._radiusScale);
      }

      state.wristWorld.copy(state.worldMatrices[WRIST_INDEX]);
      state.wristWorld.decompose(state.wristPosition, this._quaternion, this._scale);
      state.indexTipWorld.setFromMatrixPosition(state.worldMatrices[INDEX_TIP_INDEX]);
      state.thumbTipWorld.setFromMatrixPosition(state.worldMatrices[THUMB_TIP_INDEX]);

      const thresholds = pinchThresholds(
        state.jointRadii[THUMB_TIP_INDEX] || 0.008,
        state.jointRadii[INDEX_TIP_INDEX] || 0.008
      );
      state.pinchRadius = thresholds.start;
      const distance = state.indexTipWorld.distanceTo(state.thumbTipWorld);
      state.pinchPosition.copy(state.indexTipWorld).add(state.thumbTipWorld).multiplyScalar(0.5);

      const nextPinched = state.pinched ? distance <= thresholds.end : distance <= thresholds.start;
      if (nextPinched && !state.pinched) {
        state.justPinched = true;
      } else if (!nextPinched && state.pinched) {
        state.justReleased = true;
      }
      state.pinched = nextPinched;
      state.actions = classifyHandActions(state, state.actions);
    }

    return this.hands;
  }
}

let sharedPipeline = null;

export function getHandPosePipeline(sceneEl, options) {
  if (!sharedPipeline || sharedPipeline.sceneEl !== sceneEl) {
    sharedPipeline = new HandPosePipeline(sceneEl, options);
  }
  return sharedPipeline;
}
