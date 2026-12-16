// Generic cinematic camera rail: keyframes of position / look-at target / fov,
// sampled along a centripetal Catmull-Rom spline by arc length with easing.
// Rails are built from anchor names or raw vectors, so the city/bird shots can
// reuse the same code with their own anchors.
//
//   const rail = createCameraRail(THREE, [
//     { position: 'opening.window_interior', target: 'opening.bed_focus#target' },
//     { position: [x, y, z], target: [x, y, z], fov: 50, hold: .3 }
//   ], { anchors, ease: 'inOutSine' });
//   const pose = rail.sample(u);           // u in 0..1 → { position, target, fov, up }
//   applyCameraPose(THREE, cameraObject3D, pose, threeCamera);
//
// `blendPoses(a, b, t)` gives smooth hand-offs between two shots.

export const EASINGS = Object.freeze({
  linear: t => t,
  inOutSine: t => .5 - .5 * Math.cos(Math.PI * t),
  inOutCubic: t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
  outCubic: t => 1 - (1 - t) ** 3,
  inCubic: t => t * t * t,
  inOutQuint: t => t < .5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2,
  // Slow-in/slow-out that still moves at the ends — reads as a dolly, not a stop.
  dolly: t => {
    const s = .5 - .5 * Math.cos(Math.PI * t);
    return s * .85 + t * .15;
  }
});

export const ease = (name, t) => (typeof name === 'function' ? name : EASINGS[name] ?? EASINGS.inOutSine)(Math.min(1, Math.max(0, t)));

function resolveVector(THREE, value, anchors, field) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3().fromArray(value);
  if (typeof value === 'string') {
    const [name, key = field] = value.split('#');
    const anchor = anchors?.get(name);
    if (!anchor) throw new Error(`Camera rail: unknown anchor ${name}`);
    const source = anchor[key] ?? anchor.position;
    return Array.isArray(source) ? new THREE.Vector3().fromArray(source) : source.clone();
  }
  if (value && typeof value === 'object' && 'anchor' in value) {
    const base = resolveVector(THREE, value.anchor, anchors, field);
    if (value.offset) base.add(new THREE.Vector3().fromArray(value.offset));
    return base;
  }
  throw new Error('Camera rail: bad vector ' + JSON.stringify(value));
}

/**
 * @param THREE
 * @param {Array<{position, target, fov?, up?}>} keyframes  at least 2
 * @param {{ anchors?, ease?, tension?: number }} [options]
 */
export function createCameraRail(THREE, keyframes, options = {}) {
  if (!Array.isArray(keyframes) || keyframes.length < 2) throw new Error('Camera rail needs at least two keyframes');
  const { anchors, ease: easing = 'inOutSine' } = options;
  const positions = keyframes.map(k => resolveVector(THREE, k.position, anchors, 'position'));
  const targets = keyframes.map(k => resolveVector(THREE, k.target, anchors, 'target'));
  const fovs = keyframes.map(k => k.fov ?? options.fov ?? null);
  const positionCurve = new THREE.CatmullRomCurve3(positions, false, 'centripetal', options.tension ?? .5);
  const targetCurve = new THREE.CatmullRomCurve3(targets, false, 'centripetal', options.tension ?? .5);
  positionCurve.arcLengthDivisions = targetCurve.arcLengthDivisions = 240;
  // Map arc-length progress on the position path to the keyframe parameter, so
  // the look-at target stays matched to the camera keyframes.
  const lengths = positionCurve.getLengths(240);
  const total = lengths.at(-1);
  const pose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: null };

  function keyParameter(u) {
    // `getUtoTmapping` returns the curve parameter for an arc-length fraction.
    return total > 1e-5 ? positionCurve.getUtoTmapping(u) : u;
  }

  return {
    positions, targets, length: total,
    sample(u, out = pose) {
      const t = ease(easing, u);
      const k = keyParameter(t);
      positionCurve.getPoint(k, out.position);
      // When the camera barely moves (an orbit/pan), arc length collapses; use
      // the eased parameter for the target instead.
      targetCurve.getPoint(total > .02 ? k : t, out.target);
      const span = k * (keyframes.length - 1);
      const i = Math.min(keyframes.length - 2, Math.floor(span));
      const f = span - i;
      const a = fovs[i], b = fovs[i + 1];
      out.fov = a == null && b == null ? null : (a ?? b) + ((b ?? a) - (a ?? b)) * ease('inOutSine', f);
      return out;
    }
  };
}

/** Linear-in-space, eased blend between two poses (for shot hand-offs). */
export function blendPoses(THREE, a, b, t, out = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: null }) {
  const s = ease('inOutSine', t);
  out.position.lerpVectors(a.position, b.position, s);
  out.target.lerpVectors(a.target, b.target, s);
  out.fov = a.fov == null ? b.fov : b.fov == null ? a.fov : a.fov + (b.fov - a.fov) * s;
  return out;
}

const lookMatrix = new Map();
/** Points an Object3D (A-Frame camera entity or a Three camera) along the pose. */
export function applyCameraPose(THREE, object, pose, camera = null, roll = 0) {
  let matrix = lookMatrix.get(THREE);
  if (!matrix) { matrix = { m: new THREE.Matrix4(), up: new THREE.Vector3(0, 1, 0), q: new THREE.Quaternion(), z: new THREE.Vector3(0, 0, 1) }; lookMatrix.set(THREE, matrix); }
  object.position.copy(pose.position);
  // Matrix4.lookAt(eye, target, up) builds the camera convention (-Z forward).
  // A pose may carry its own `up` (shots looking straight down).
  matrix.m.lookAt(pose.position, pose.target, pose.up ?? matrix.up);
  object.quaternion.setFromRotationMatrix(matrix.m);
  if (roll) object.quaternion.multiply(matrix.q.setFromAxisAngle(matrix.z, roll));
  if (camera && pose.fov && Math.abs(camera.fov - pose.fov) > 1e-3) {
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
  }
  object.updateMatrixWorld(true);
}

/** Reads the current pose of a camera object (for seamless hand-offs). */
export function readCameraPose(THREE, object, camera = null, distance = 2) {
  object.updateMatrixWorld(true);
  const position = object.getWorldPosition(new THREE.Vector3());
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion()));
  return { position, target: position.clone().addScaledVector(forward, distance), fov: camera?.fov ?? null };
}
