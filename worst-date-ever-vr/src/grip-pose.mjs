import { grabPointScore } from './interaction/grab-motion.mjs';
import { Box, Cylinder, Sphere } from 'cannon-es';
import { contactSurface, fitThumb } from './interaction/finger-contact.mjs';

// Hand basis: +X toward the thumb, +Z toward the wrist. +Y is palmar on
// the right hand and dorsal on the left.
export function palmSign(side) {
  return side === 'left' || side === 'L' ? -1 : 1;
}

export function flexionAngle(neutral, direction, axis) {
  const start = neutral.clone().projectOnPlane(axis).normalize();
  const end = direction.clone().projectOnPlane(axis).normalize();
  return Math.atan2(axis.dot(start.clone().cross(end)), start.dot(end));
}

// --- Phone hold -------------------------------------------------------------
// The held phone uses one authored hold per hand. The phone is attached to the
// hand at a fixed transform (mirrored for the left hand), the drawn hand is
// placed back on the phone body from that same transform, and the fingers use
// one solved pose per hand size. Nothing depends on where the phone was
// grabbed, on the eye position, or on the previous frame.

// The rendered iClona case (bedroom-phone.js stylePhoneCase) in the phone
// body frame, in metres. The screen is on local -Z; seen from the front, local
// +X is on the viewer's left.
export const PHONE_CASE = Object.freeze({
  halfX: .056, halfY: .1025, front: -.0155, back: .0115,
  screenHalfX: .0498, screenHalfY: .0948
});

// The right hand's wrist in the phone frame. The palm rests on the back face,
// the thumb runs up the viewer's right rail (-X) and the fingers cross the back
// and close on the opposite rail (+X). `roll` turns the hand about the screen
// normal so the forearm comes from below, as in a one-handed reading grip.
export const PHONE_HOLD = Object.freeze({ wrist: Object.freeze([-.068, -.030, .057]), roll: .12 });

function boxDistance(x, y, z, hx, hy, hz) {
  const qx = Math.abs(x) - hx, qy = Math.abs(y) - hy, qz = Math.abs(z) - hz;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}

// Signed distance from a phone-local point to the case. A 3 cm guard volume in
// front of the display counts as solid, so no digit can rest over the screen.
export function phoneCaseDistance(x, y, z) {
  const c = PHONE_CASE;
  const solid = boxDistance(x, y, z - (c.front + c.back) / 2, c.halfX, c.halfY, (c.back - c.front) / 2);
  const guard = boxDistance(x, y, z - (c.front - .015), c.screenHalfX, c.screenHalfY, .015);
  return Math.min(solid, guard);
}

// The hand's wrist position and basis in the phone frame. The left hand is the
// mirror image of the right one across the phone's YZ plane. `scale` is the
// avatar hand scale: the hand grows away from the thumb-side edge of the back
// face, so the palm stays on the case for every avatar height.
export function phoneHold(THREE, side, scale = 1) {
  const mirror = palmSign(side);
  const [x, y, z] = PHONE_HOLD.wrist;
  const edge = -PHONE_CASE.halfX, back = PHONE_CASE.back;
  const position = new THREE.Vector3(mirror * (edge + (x - edge) * scale), y * scale, back + (z - back) * scale);
  const c = Math.cos(PHONE_HOLD.roll), s = Math.sin(PHONE_HOLD.roll);
  // Hand basis: +X toward the thumb, +Y palmar on the right hand (dorsal on
  // the left), +Z toward the wrist.
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(-s * mirror, c, 0), new THREE.Vector3(0, 0, -mirror), new THREE.Vector3(-c * mirror, -s, 0)));
  return { position, quaternion };
}

// Hand scales are quantised to 4 % steps so the attachment and the solved
// finger pose are computed for exactly the same size.
export function phoneHandScale(scale = 1) {
  return Math.round((Number.isFinite(scale) && scale > 0 ? scale : 1) * 25) / 25;
}

// Where the phone goes for a hand at `wrist` with hand basis `basis`.
export function phoneGrip(THREE, wrist, basis, side, scale = 1) {
  const hold = phoneHold(THREE, side, phoneHandScale(scale));
  const orientation = basis.clone().multiply(hold.quaternion.clone().invert());
  const position = wrist.clone().sub(hold.position.clone().applyQuaternion(orientation));
  return { position, orientation, hold };
}

// The drawn hand for a phone body: the inverse of phoneGrip(), so the hand and
// the case never move relative to each other.
export function phoneHandPose(THREE, body, hold) {
  const rotation = new THREE.Quaternion().copy(body.quaternion);
  return {
    position: hold.position.clone().applyQuaternion(rotation).add(new THREE.Vector3().copy(body.position)),
    orientation: rotation.multiply(hold.quaternion)
  };
}

const CURL_RANGE = [[-.30, 1.40], [-.10, 1.70], [-.10, 1.30]];

// One finger closing on the far rail. Inputs are in the phone frame: the
// knuckle, the three open phalanges (proximal, middle, distal) and the
// flexion axis. Returns the joint angles about that axis. A coarse grid
// search followed by a fine one around its best cell: the same hand always
// gets the same pose.
export function phoneFingerCurl(THREE, side, knuckle, segments, axis, radii = [.0105, .0095, .0085]) {
  const far = palmSign(side);
  const railX = far * (PHONE_CASE.halfX + radii[2] + .0015);
  const middle = (PHONE_CASE.front + PHONE_CASE.back) / 2;
  const point = new THREE.Vector3(), joint = new THREE.Vector3(), pad = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  function blocked(from, vector, radius) {
    let depth = 0, gap = Infinity;
    for (const t of [.25, .5, .75, 1]) {
      point.copy(from).addScaledVector(vector, t);
      const clearance = phoneCaseDistance(point.x, point.y, point.z) - radius;
      depth += Math.max(0, .001 - clearance);
      gap = Math.min(gap, clearance);
    }
    return { depth, gap };
  }
  let best = [0, 0, 0], score = Infinity;
  function search(ranges, step) {
    const counts = ranges.map(([low, high]) => Math.max(0, Math.round((high - low) / step)));
    // Phalanx k turns by the sum of the first k + 1 joint angles.
    const rotated = segments.map((segment, k) => {
      const low = ranges.slice(0, k + 1).reduce((sum, range) => sum + range[0], 0);
      const count = counts.slice(0, k + 1).reduce((sum, value) => sum + value, 0);
      return Array.from({ length: count + 1 }, (_, i) =>
        segment.clone().applyQuaternion(rotation.setFromAxisAngle(axis, low + i * step)));
    });
    for (let a = 0; a <= counts[0]; a++) {
      const first = rotated[0][a];
      const proximal = blocked(knuckle, first, radii[0]);
      if (proximal.depth * 40 >= score) continue;
      joint.copy(knuckle).add(first);
      for (let b = 0; b <= counts[1]; b++) {
        const second = rotated[1][a + b];
        const middlePhalanx = blocked(joint, second, radii[1]);
        const partial = (proximal.depth + middlePhalanx.depth) * 40;
        if (partial >= score) continue;
        pad.copy(joint).add(second);
        for (let c = 0; c <= counts[2]; c++) {
          const third = rotated[2][a + b + c];
          const distal = blocked(pad, third, radii[2]);
          const angles = [ranges[0][0] + a * step, ranges[1][0] + b * step, ranges[2][0] + c * step];
          // The pad rests on the rail, the middle phalanx wraps the corner and
          // the distal joint follows the middle one as in a relaxed grip.
          const value = partial + distal.depth * 40 +
            Math.hypot(pad.x + third.x - railX, pad.z + third.z - middle) +
            .25 * Math.max(0, middlePhalanx.gap - .004) +
            .006 * Math.abs(angles[2] - .7 * angles[1]) + .002 * Math.abs(angles[0]);
          if (value < score) { score = value; best = angles; }
        }
      }
    }
  }
  search(CURL_RANGE, .1);
  search(best.map((angle, k) => [Math.max(CURL_RANGE[k][0], angle - .1), Math.min(CURL_RANGE[k][1], angle + .1)]), .025);
  return best;
}

// The thumb lies along the near rail with its pad on the side of the case.
// Each bone in turn takes the direction (on a fixed 6 degree grid) that keeps
// it clear of the case and closest to the rail line, preferring to run up the
// rail. The base of the thumb sits on the back of the case, so the first bone
// is only checked from its middle outward.
export function phoneThumbDirections(THREE, side, root, segments, radius = .0095) {
  const near = -palmSign(side);
  const railX = near * (PHONE_CASE.halfX + radius + .0015);
  const railZ = (PHONE_CASE.front + PHONE_CASE.back) / 2;
  const step = Math.PI / 30;
  const trial = new THREE.Vector3(), end = new THREE.Vector3(), point = new THREE.Vector3();
  const origin = root.clone();
  let previous = segments[0].clone().normalize();
  const rest = previous.clone();
  return segments.map((segment, k) => {
    const length = segment.length();
    const samples = k === 0 ? [.25, .5, .75, 1] : [.25, .5, .75, 1];
    const thickness = k === 0 ? radius * 1.3 : radius;
    let best = previous.clone(), score = Infinity;
    for (let pitch = -15; pitch <= 15; pitch++) {
      for (let yaw = 0; yaw < 60; yaw++) {
        const p = pitch * step, y = yaw * step;
        trial.set(Math.cos(p) * Math.cos(y), Math.sin(p), Math.cos(p) * Math.sin(y));
        const bend = trial.angleTo(previous);
        if (k === 0 ? trial.angleTo(rest) > 1.25 : bend > .95) continue;
        let depth = 0;
        for (const t of samples) {
          point.copy(origin).addScaledVector(trial, length * t);
          depth += Math.max(0, .001 - (phoneCaseDistance(point.x, point.y, point.z) - thickness));
        }
        end.copy(origin).addScaledVector(trial, length);
        const value = depth * 40 + Math.hypot(end.x - railX, end.z - railZ) +
          .012 * (1 - trial.y) + .004 * bend;
        if (value < score) { score = value; best = trial.clone(); }
      }
    }
    origin.addScaledVector(best, length);
    previous = best;
    return best.multiplyScalar(length);
  });
}

// Stable local grips on each collider face (including handles or limbs with
// their own collider). Choose the nearest preset once, when the grab starts.
export function closestGripAnchor(THREE, body, contact) {
  const { anchor } = localGripFace(THREE, body, contact);
  return anchor.applyQuaternion(new THREE.Quaternion().copy(body.quaternion)).add(body.position);
}

function localGripFace(THREE, body, contact) {
  const rotation = new THREE.Quaternion().copy(body.quaternion);
  const position = new THREE.Vector3().copy(body.position);
  const local = contact.clone().sub(position).applyQuaternion(rotation.clone().invert());
  const surface = gripSurface(THREE, body);
  let best = { anchor: local, normal: new THREE.Vector3(0, 1, 0), index: 0 };
  let distance = Infinity;

  function consider(point, normal, orientation, center, index) {
    point.applyQuaternion(orientation).add(center);
    normal.applyQuaternion(orientation);
    const outside = point.clone().addScaledVector(normal, .006).applyQuaternion(rotation).add(position);
    // Prefer exposed faces of a compound collider over seams inside the prop.
    const buried = Math.max(0, -surface(outside));
    const gap = point.distanceToSquared(local) + buried ** 2 * 16;
    if (gap >= distance) return;
    best = { anchor: point, normal, index };
    distance = gap;
  }

  for (const [index, shape] of body.shapes.entries()) {
    const center = body.shapeOffsets[index];
    const orientation = new THREE.Quaternion().copy(body.shapeOrientations[index]);
    const sample = local.clone().sub(center).applyQuaternion(orientation.clone().invert());
    if (shape instanceof Sphere) {
      const direction = sample.clone().divideScalar(sample.length() || 1).multiplyScalar(1.5).round();
      if (!direction.lengthSq()) direction.y = 1;
      direction.normalize();
      consider(direction.clone().multiplyScalar(shape.radius), direction, orientation, center, index);
    } else if (shape instanceof Cylinder) {
      const half = shape.height / 2;
      const radial = new THREE.Vector3(sample.x, 0, sample.z);
      if (!radial.lengthSq()) radial.x = 1;
      radial.normalize();
      const y = THREE.MathUtils.clamp(sample.y, -half, half);
      const radius = THREE.MathUtils.lerp(shape.radiusBottom, shape.radiusTop, (y + half) / shape.height);
      const normal = radial.clone().setY((shape.radiusBottom - shape.radiusTop) / shape.height).normalize();
      consider(radial.clone().multiplyScalar(radius).setY(y), normal, orientation, center, index);
      for (const sign of [-1, 1]) {
        const cap = sign > 0 ? shape.radiusTop : shape.radiusBottom;
        const point = radial.clone().multiplyScalar(Math.min(cap, Math.hypot(sample.x, sample.z)));
        consider(point.setY(sign * half), new THREE.Vector3(0, sign, 0), orientation, center, index);
      }
    } else if (shape instanceof Box) {
      const half = shape.halfExtents.toArray();
      const anchor = new THREE.Vector3(...half.map((extent, axis) =>
        extent * Math.round(THREE.MathUtils.clamp(sample.getComponent(axis) / extent, -1, 1) * 2) / 2));
      for (let axis = 0; axis < 3; axis++) {
        for (const sign of [-1, 1])
          consider(anchor.clone().setComponent(axis, sign * half[axis]),
            new THREE.Vector3().setComponent(axis, sign), orientation, center, index);
      }
    }
  }
  return best;
}

export function gripSurface(THREE, body) {
  return body ? contactSurface(THREE, [body]) : null;
}

// Find a pad contact along the opposing half of the feature. The nearest
// geometric point can be beyond the thumb's reach or hidden behind a panel.
export function fitOpposingThumb(THREE, root, segments, center, axis, direction, station, feature, surface, clearance, radius) {
  const opposite = direction.clone().projectOnPlane(axis).normalize();
  const reach = segments.reduce((length, segment) => length + segment.length(), 0);
  const point = new THREE.Vector3(), ray = new THREE.Vector3();
  const candidates = [];
  for (const offset of [0, -.012, .012, -.024, .024, -.038, .038]) {
    for (const angle of [0, -.38, .38, -.76, .76, -1.12, 1.12]) {
      ray.copy(opposite).applyAxisAngle(axis, angle);
      const base = point.copy(center).addScaledVector(axis, station + offset).clone();
      let outside = .095;
      for (let inside = .092; inside >= 0; inside -= .003) {
        if (feature(point.copy(base).addScaledVector(ray, inside)) > radius + .0025) {
          outside = inside;
          continue;
        }
        for (let step = 0; step < 7; step++) {
          const mid = (outside + inside) / 2;
          if (feature(point.copy(base).addScaledVector(ray, mid)) > radius + .0025) outside = mid;
          else inside = mid;
        }
        point.copy(base).addScaledVector(ray, outside);
        const distance = point.distanceTo(root);
        if (surface(point) >= radius + .002 && distance <= reach + .002) {
          const preference = Math.abs(offset) * .19 + Math.abs(angle) * .010 +
            Math.max(0, distance - reach * .93) * .35;
          candidates.push({ point: point.clone(), preference });
        }
        break;
      }
    }
  }

  candidates.sort((a, b) => a.preference - b.preference);
  let best, score = Infinity;
  for (const candidate of candidates.slice(0, 16)) {
    if (candidate.preference >= score) break;
    const directions = fitThumb(THREE, root, segments, candidate.point, clearance, radius);
    if (directions === segments) continue;
    const tip = directions.reduce((position, segment) => position.add(segment), root.clone());
    const error = tip.distanceTo(candidate.point);
    const cost = error + candidate.preference;
    if (cost < score) {
      best = directions;
      score = cost;
    }
  }
  return best;
}

// Curl the whole digit around a narrow bar. Scoring the tip after all three
// bends avoids using up the proximal segment's travel on the near face.
export function wrapBarFinger(THREE, knuckle, segments, flexion, center, axis, behind, feature, surface, clearance, radius) {
  const station = knuckle.clone().sub(center).dot(axis);
  const targets = [];
  for (const angle of [0, -.55, .55, -1.10, 1.10, -1.53, 1.53]) {
    const direction = behind.clone().applyAxisAngle(axis, angle);
    const target = center.clone().addScaledVector(axis, station);
    for (let i = 0; i < 24 && feature(target) < radius + .003; i++) target.addScaledVector(direction, .003);
    if (surface(target) < radius + .0015) continue;
    targets.push(target);
    if (!angle) break;
  }
  if (!targets.length) return null;
  const bend = new THREE.Quaternion();
  const vectors = segments.map(() => new THREE.Vector3());
  const joints = segments.map(() => new THREE.Vector3());
  let best, score = Infinity;
  const options = [[-.20, 0, .18, .36, .54, .72, .90, 1.08, 1.26, 1.44],
    [0, .20, .40, .60, .80, 1, 1.20, 1.40, 1.60, 1.78],
    [0, .20, .40, .60, .80, 1, 1.20, 1.40, 1.60, 1.78]];

  function search(index, origin, curl) {
    for (const angle of options[index]) {
      const total = curl + angle;
      const vector = vectors[index].copy(segments[index]).applyQuaternion(bend.setFromAxisAngle(flexion, total));
      if (clearance(origin, vector, radius) < radius) continue;
      const end = joints[index].copy(origin).add(vector);
      if (index < 2) {
        search(index + 1, end, total);
      } else {
        const contact = targets.reduce((min, target) => Math.min(min, end.distanceTo(target)), Infinity);
        const cost = contact + .009 * Math.abs(total - 2.7);
        if (cost >= score) continue;
        best = vectors.map(vector => vector.clone());
        score = cost;
      }
    }
  }

  search(0, knuckle, 0);
  return best;
}

// Search close to the tracked or controller-driven joint, changing rotations only.
export function conformJoint(THREE, origin, next, axis, rotation, surface, radius, minAngle = -Infinity, avoidOnly = false) {
  const direction = next.clone().sub(origin);
  if (direction.lengthSq() < 1e-6 || surface(origin) > direction.length() + .036) return rotation;
  const angleRotation = new THREE.Quaternion();
  const end = new THREE.Vector3(), sample = new THREE.Vector3();
  let bestScore = Infinity, bestAngle = 0;
  for (const angle of [0, .18, -.18, .36, -.36, .55, -.55, .78, -.78, 1, -1]) {
    if (angle < minAngle) continue;
    angleRotation.setFromAxisAngle(axis, angle);
    end.copy(direction).applyQuaternion(angleRotation).add(origin);
    const tip = surface(end) - radius;
    let penetration = Math.min(0, tip);
    for (const fraction of [.25, .5, .75])
      penetration = Math.min(penetration, surface(sample.copy(origin).lerp(end, fraction)) - radius);
    if (avoidOnly && angle === 0 && penetration >= 0) return rotation;
    const score = (avoidOnly ? 0 : Math.abs(tip)) - penetration * 4 + Math.abs(angle) * .003;
    if (score < bestScore) { bestScore = score; bestAngle = angle; }
  }
  return rotation.premultiply(angleRotation.setFromAxisAngle(axis, bestAngle));
}

export const gripCurls = {
  phone: [.29, .64, .84, .86, .88],
  rim: [.40, .015, .025, .04, .055],
  support: [.22, .035, .055, .075, .09],
  handle: [.42, .98, 1.12, 1.12, .92],
  wrap: [.35, .51, .68, .78, .84],
  pinch: [.48, .54, .86, .91, .91],
  precision: [.37, .32, .48, .53, .58],
  fabric: [.20, .30, .42, .46, .44],
  hook: [.32, .62, .70, .71, .64],
  power: [.51, .85, 1.02, 1.03, 1.06]
};

export function objectGrip(THREE, body, kind, contact, basis, side) {
  const position = new THREE.Vector3().copy(body.position);
  const rotation = new THREE.Quaternion().copy(body.quaternion);
  const inverse = rotation.clone().invert();
  let { anchor, normal, index } = localGripFace(THREE, body, contact);
  let profile = kind;
  let wrist = basis.clone().premultiply(inverse);
  if (kind === 'plate') {
    const at = contact.clone().sub(position).applyQuaternion(inverse);
    const angle = Math.round(Math.atan2(at.z, at.x) / (Math.PI / 4)) * Math.PI / 4;
    const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    profile = at.y < -.014 && Math.hypot(at.x, at.z) < .075 ? 'support' : 'rim';
    anchor = outward.clone().multiplyScalar(profile === 'rim' ? .097 : .047);
    anchor.y = profile === 'rim' ? 0 : -.014;
    const backward = outward.clone().add(new THREE.Vector3(0, profile === 'rim' ? .10 : 0, 0)).normalize();
    const thumb = new THREE.Vector3(0, palmSign(side), 0).cross(backward).normalize();
    const normal = backward.clone().cross(thumb);
    wrist = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, normal, backward));
  } else if (kind === 'mug') {
    profile = index > 0 ? 'handle' : 'wrap';
  }
  if (kind !== 'plate' && kind !== 'drawer') {
    const backward = new THREE.Vector3(0, 0, 1).applyQuaternion(wrist).projectOnPlane(normal);
    if (backward.lengthSq() < .12)
      backward.crossVectors(new THREE.Vector3(palmSign(side), 0, 0).applyQuaternion(wrist), normal);
    if (backward.lengthSq() < .01)
      backward.set(0, 1, 0).projectOnPlane(normal);
    if (backward.lengthSq() < .01) backward.set(1, 0, 0).projectOnPlane(normal);
    backward.normalize().addScaledVector(normal, .23).normalize();
    const palm = normal.clone().multiplyScalar(-palmSign(side)).projectOnPlane(backward).normalize();
    const thumb = palm.clone().cross(backward);
    wrist.setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, palm, backward));
  }
  if (kind === 'drawer') profile = 'pinch';
  const back = profile === 'rim' ? .129 : profile === 'handle' ? .092 : profile === 'pinch' ? .090 : .108;
  const clearance = profile === 'rim' ? .049 : profile === 'support' ? .038 : .022;
  const offset = new THREE.Vector3(0, -clearance * palmSign(side), back).applyQuaternion(wrist);
  return { anchor, position: anchor.clone().add(offset), orientation: wrist, profile };
}

export function heldGripPose(THREE, body, grip, pose, maxReach = .19) {
  if (!grip || !pose.position) return { ...pose, heldBody: body };
  if (pose.tracked || pose.anchored) return { ...pose, heldBody: body };
  const rotation = new THREE.Quaternion().copy(body.quaternion);
  const wrist = grip.position.clone().applyQuaternion(rotation).add(body.position);
  const orientation = rotation.multiply(grip.orientation);
  if (grip.wristOffset) {
    for (const axis of [2, 0, 1]) {
      const offset = new THREE.Vector3().setComponent(axis, grip.wristOffset[axis]);
      wrist.add(offset.applyQuaternion(orientation));
    }
  }
  if (wrist.distanceToSquared(pose.position) > maxReach ** 2) return pose;
  return { ...pose, heldBody: body, preset: grip.profile, contactGrip: grip.contactGrip,
    position: wrist, orientation };
}

export function twoHandPose(THREE, first, second, orientation) {
  const span = second.anchor.clone().sub(first.anchor).applyQuaternion(orientation);
  const desired = second.point.clone().sub(first.point);
  const rotation = orientation.clone();
  if (desired.lengthSq() > .0025 && span.lengthSq() > .0025)
    rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(span.normalize(), desired.normalize()));
  const midpoint = first.anchor.clone().lerp(second.anchor, .5).applyQuaternion(rotation);
  return { position: first.point.clone().lerp(second.point, .5).sub(midpoint), orientation: rotation };
}

const fingerProfiles = {
  power: 'wrap', handle: 'handle', pinch: 'pinch', precision: 'precision', handle_hook: 'hook',
  palm_support: 'support', soft_pinch: 'fabric', flat_edge: 'rim'
};

export function authoredGrip(THREE, body, zones, contact, from, basis, side, secondary = false) {
  const inverse = new THREE.Quaternion().copy(body.quaternion).invert();
  const local = contact.clone().sub(body.position).applyQuaternion(inverse);
  const approach = from.clone().sub(contact).applyQuaternion(inverse);
  if (approach.lengthSq() < 1e-6)
    approach.set(0, 0, 1).applyQuaternion(basis).applyQuaternion(inverse);
  approach.normalize();
  let best, score = Infinity;
  for (const entry of zones) {
    if (!entry[side + '_hand_allowed'] || (secondary && !['either', 'secondary'].includes(entry.two_hand_role))) continue;
    const normal = new THREE.Vector3(...entry.local_normal).normalize();
    const alignment = normal.dot(approach);
    if (alignment < Math.cos(THREE.MathUtils.degToRad(entry.approach_half_angle_deg))) continue;
    const anchor = new THREE.Vector3(...entry.local_position_m);
    const tangent = new THREE.Vector3(...entry.local_tangent).projectOnPlane(normal).normalize();
    const backward = tangent.clone();
    if (backward.lengthSq() < .5) continue;
    if (entry.finger_pose === 'soft_pinch') {
      // The blanket's front edge is cut away at the left corner.
      const low = entry.zone_id === 'Front' ? -.20 : -.56;
      anchor.addScaledVector(backward, THREE.MathUtils.clamp(local.clone().sub(anchor).dot(backward), low, .56));
    }
    const priority = Number(entry.priority) || 0;
    const rank = grabPointScore(anchor.distanceToSquared(local), alignment, priority, entry.approach_weight);
    // Mirrored zones (phone rails) tie exactly; rounding noise must not
    // flip the choice between hands or input paths, so the first one wins.
    if (rank >= score - 1e-9) continue;
    const wristBack = new THREE.Vector3(0, 0, 1).applyQuaternion(basis).applyQuaternion(inverse);
    const soft = entry.finger_pose === 'soft_pinch';
    const precision = entry.finger_pose === 'precision';
    if (entry.finger_pose === 'handle_hook') backward.crossVectors(normal, tangent).normalize();
    if (soft || precision) backward.copy(normal);
    else if (!entry.fixed_wrist_tangent && wristBack.dot(backward) < 0) backward.negate();
    const outward = entry.local_palm_normal ? new THREE.Vector3(...entry.local_palm_normal).normalize() :
      soft || precision ? new THREE.Vector3(0, approach.y < -.20 ? -1 : 1, 0) : normal;
    if (entry.local_wrist_direction)
      backward.set(...entry.local_wrist_direction).projectOnPlane(outward).normalize();
    else backward.projectOnPlane(outward).normalize();
    if (backward.lengthSq() < .5) continue;
    const palm = outward.clone().multiplyScalar(-palmSign(side));
    const thumb = palm.clone().cross(backward);
    if (entry.thumb_up && thumb.y < 0) {
      thumb.negate();
      backward.negate();
    }
    const orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, palm, backward));
    const clearance = entry.clearance_m ?? (soft ? .042 : precision ? .043 : entry.finger_pose === 'handle_hook' ? .060 : .052);
    const reach = entry.reach_m ?? (soft ? .112 : precision ? .159 : entry.finger_pose === 'handle_hook' ? .120 : .112);
    const contactGrip = entry.contact_grip && {
      center: entry.contact_grip.center_m ? new THREE.Vector3(...entry.contact_grip.center_m) : anchor.clone(),
      axis: new THREE.Vector3(...(entry.contact_grip.axis ?? entry.local_tangent)).normalize(),
      thumbDirection: entry.contact_grip.thumb_direction && new THREE.Vector3(...entry.contact_grip.thumb_direction).normalize(),
      thumbStation: entry.contact_grip.thumb_station_m,
      thumbCenter: entry.contact_grip.thumb_center_m && new THREE.Vector3(...entry.contact_grip.thumb_center_m),
      thumbAxis: entry.contact_grip.thumb_axis && new THREE.Vector3(...entry.contact_grip.thumb_axis).normalize(),
      fingerRadius: entry.contact_grip.finger_radius_m,
      thumbSearch: entry.contact_grip.thumb_search,
      thumbRadius: entry.contact_grip.thumb_radius_m,
      fingerDirection: entry.contact_grip.finger_direction && new THREE.Vector3(...entry.contact_grip.finger_direction).normalize(),
      barHalfExtents: entry.contact_grip.bar_half_extents_m,
      fit: entry.contact_grip.fit, seedCurl: entry.contact_grip.seed_curl, fitFingers: entry.contact_grip.fit_fingers, pinchLike: entry.contact_grip.pinch_like
    };
    best = { anchor, orientation, contactGrip, wristOffset: entry.wrist_offset_m, profile: fingerProfiles[entry.finger_pose] ?? 'wrap', zone: entry.zone_id,
      position: anchor.clone().addScaledVector(backward, reach)
        .addScaledVector(outward, clearance)
        .addScaledVector(thumb, entry.lateral_m ?? 0) };
    score = rank;
  }
  return best;
}
