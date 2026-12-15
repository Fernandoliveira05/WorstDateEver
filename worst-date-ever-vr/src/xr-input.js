export function currentXrFrame(scene) {
  return scene.renderer?.xr?.getFrame?.() ?? scene.frame;
}

const viewerSamples = new WeakMap();

export function sampleViewerPose(frame, reference, sceneTime) {
  if (!frame || !reference) return null;
  const time = frame.predictedDisplayTime ?? sceneTime;
  const cached = viewerSamples.get(frame);
  if (cached?.reference === reference && cached.time === time) return cached.pose;
  let pose = null;
  try { pose = frame.getViewerPose?.(reference) ?? null; }
  catch { /* An input event can reference a frame that has already ended. */ }
  viewerSamples.set(frame, { reference, time, pose });
  return pose;
}

export function sampleSpace(THREE, scene, rig, space, frame = currentXrFrame(scene)) {
  const reference = scene.renderer.xr.getReferenceSpace();
  if (!space || !reference || !frame) return null;
  let pose;
  try { pose = frame.getPose(space, reference); }
  catch { return null; }
  if (!pose) return null;
  const matrix = new THREE.Matrix4().fromArray(pose.transform.matrix);
  rig.updateWorldMatrix(true, false);
  matrix.premultiply(rig.matrixWorld);
  const position = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  matrix.decompose(position, orientation, new THREE.Vector3());
  return { position, orientation };
}

// Transform a tracked-space contact point along with the collision wrist.
export function physicalProbe(THREE, hand, point) {
  if (!hand) return point;
  const rotation = new THREE.Quaternion().copy(hand.body.quaternion).multiply(hand.rotation.clone().invert());
  const corrected = point.clone().sub(hand.position).applyQuaternion(rotation).add(hand.body.position);
  return hand.clipProbes ? hand.clipProbes([corrected])[0] : corrected;
}

export function pointRay(THREE, ray, pose) {
  ray.set(pose.position, new THREE.Vector3(0, 0, -1).applyQuaternion(pose.orientation).normalize());
}

export function controllerSpaces(THREE, scene, rig, source, side, tracked = {}) {
  if (!source) return null;
  const grip = sampleSpace(THREE, scene, rig, source.gripSpace) ?? tracked.grip;
  const pointer = sampleSpace(THREE, scene, rig, source.targetRaySpace) ?? tracked.pointer;
  const anchor = grip ?? pointer;
  if (!anchor) return null;
  // The grip origin is inside the curled fingers. Place the avatar wrist
  // behind it and toward the back of the hand, mirrored by handedness.
  const offset = grip ? new THREE.Vector3(side === 'left' ? -.023 : .023, .108, 0) :
    new THREE.Vector3(0, -.018, .09);
  const wrist = anchor.position.clone().add(offset.applyQuaternion(anchor.orientation));
  const basis = grip ? new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0,0,-1), new THREE.Vector3(-1,0,0), new THREE.Vector3(0,1,0))) :
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1), side === 'right' ? Math.PI : 0);
  const orientation = anchor.orientation.clone().multiply(basis);
  return { aim: pointer ?? grip, position: wrist, orientation, contact: anchor.position, hasGrip: Boolean(grip) };
}

export function trackedObjectPose(THREE, object) {
  if (!object?.visible) return null;
  return { position: object.getWorldPosition(new THREE.Vector3()),
    orientation: object.getWorldQuaternion(new THREE.Quaternion()) };
}

export function nativeControllerButtons(session) {
  const states = new WeakMap();
  const types = {'selectstart':[0,true], 'selectend':[0,false], 'squeezestart':[1,true], 'squeezeend':[1,false]};
  const listeners = Object.entries(types).map(([type, [index, held]]) => {
    const listener = ({ inputSource }) => {
      if (!inputSource) return;
      let state = states.get(inputSource);
      if (!state) states.set(inputSource, state = { held: [false,false], pending: [false,false] });
      state.held[index] = held;
      if (held) state.pending[index] = true;
    };
    session.addEventListener(type, listener);
    return [type, listener];
  });
  return {
    read(source) {
      const state = source && states.get(source);
      if (!state) return [false,false];
      const result = state.held.map((held, index) => held || state.pending[index]);
      state.pending.fill(false);
      return result;
    },
    dispose() {
      for (const [type, listener] of listeners) session.removeEventListener(type, listener);
    }
  };
}

export function createXRWeddingShortcut() {
  let held = 0;
  let fired = false;

  return function update(sources, delta, available) {
    const stickPressed = side => sources.some(source => source.handedness === side &&
      !source.hand && source.gamepad?.mapping === 'xr-standard' && source.gamepad.buttons[3]?.pressed);
    if (!stickPressed('left') || !stickPressed('right')) {
      held = 0;
      fired = false;
      return false;
    }
    if (!available) {
      held = 0;
      return false;
    }
    if (fired) return false;
    held += delta;
    if (held < .45) return false;
    fired = true;
    return true;
  };
}
