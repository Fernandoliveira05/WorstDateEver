import { Box3, Quaternion, Vector3 } from 'three';
import { HAND_ACTION_THRESHOLDS } from './hand-actions.mjs';

/**
 * Adaptive grasp model for tracked hands.
 *
 * The object prior (what kind of thing it is) is only a hint. At the moment a
 * hand closes we score what the hand is actually doing: which fingers touch the
 * real model surface, how thick the object is between the thumb and the finger
 * that touches it, whether the palm has wrapped it, and whether a finger is
 * through a handle. The best-scoring grip wins and is allowed to change while
 * the object is held (pinch -> power as the fingers close, power -> pinch as
 * they open) without dropping it.
 *
 * Distances are measured against a visual oriented box cached in body-local
 * space from the loaded geometry, not against the coarse physics collider.
 * Physics shapes are cached as sub-boxes so the thickness at a neck, cap or
 * handle can differ from the body.
 */

export const GRASP = Object.freeze({
  // A fingertip within 1.5 cm of the surface plus 0.5 cm of tracking noise.
  contactRadius: .015,
  noise: .005,
  threshold: .020,
  // Release adds hysteresis so a fingertip hovering on the boundary does not
  // flicker the hold off.
  releaseMargin: .012,
  // A pinch only fits around something at most 4 cm thick. This is what keeps
  // a 7 cm bottle body from being pinch-grabbed while its neck still can be.
  pinchThickness: .040,
  // A thumb/index gap larger than this cannot be a precision pinch.
  pinchGap: .085,
  // Palm/power wrap keeps the old bare-hand threshold.
  palmRadius: .100,
  palmRelease: .030,
  // Fingers within this of an authored handle anchor are "through" it.
  hookRadius: .045,
  // Broad phase for candidate props around the contacting hand.
  broadPhase: .30,
  // Fingers count as curled at the existing grab enter threshold.
  curl: HAND_ACTION_THRESHOLDS.grab.enter,
  minCurls: HAND_ACTION_THRESHOLDS.grab.minFingers,
  // A flat-enough object can be carried on an open palm or lateral rim grip.
  flatThickness: .050,
  flatRatio: 2.4,
  // Score margins. Re-scoring while held must beat the current grip by this
  // much before switching, except power -> pinch when the palm has opened.
  upgrade: .070,
  priorBonus: .080,
  stickiness: .020
});

export const GRIP_PROFILE = Object.freeze({
  pinch: 'pinch',
  tripod: 'precision',
  power: 'wrap',
  hook: 'hook',
  lateral: 'rim',
  support: 'support'
});

const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const CURLED_FINGERS = ['index', 'middle', 'ring', 'pinky'];

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _local = new Vector3();
const _closest = new Vector3();
const _normal = new Vector3();
const _handleAnchor = new Vector3();
const _invQ = new Quaternion();
const _invR = new Quaternion();

function isVector(value) {
  return value && typeof value.x === 'number' && typeof value.y === 'number';
}

function readVector(value, target = new Vector3()) {
  if (!value) return target.set(0, 0, 0);
  if (isVector(value)) return target.set(value.x, value.y, value.z);
  return target.set(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
}

function readQuaternion(value, target = new Quaternion()) {
  if (!value) return target.identity();
  if (typeof value.w === 'number') return target.set(value.x, value.y, value.z, value.w);
  return target.set(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0, value[3] ?? 1);
}

function makeObb(center, half, rotation = null) {
  return {
    center: readVector(center),
    half: readVector(half),
    rotation: rotation ? readQuaternion(rotation) : new Quaternion()
  };
}

/**
 * Bounds of the rendered meshes in the body frame. Traversing the vertices
 * once (at load) gives the real visual extents, including scale and rotation.
 */
export function localBounds(object, pose) {
  const bounds = new Box3();
  if (!object?.traverse) return bounds;
  const position = new Vector3();
  const origin = readVector(pose?.position ?? pose?.body?.position);
  const inverse = readQuaternion(pose?.quaternion ?? pose?.rotation ?? pose?.body?.quaternion).invert();
  object.updateWorldMatrix(true, true);
  object.traverse(child => {
    const vertices = child.isMesh && child.geometry?.attributes?.position;
    if (!vertices) return;
    for (let i = 0; i < vertices.count; i++) {
      position.fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld);
      // Express the point in the body frame so the box turns with the prop.
      position.sub(origin).applyQuaternion(inverse);
      bounds.expandByPoint(position);
    }
  });
  return bounds;
}

function boundsFromShapes(shapes) {
  const bounds = new Box3();
  if (!shapes?.length) return bounds;
  const point = new Vector3();
  const quaternion = new Quaternion();
  for (const shape of shapes) {
    const half = readVector(shape.size).multiplyScalar(.5);
    const center = readVector(shape.position);
    readQuaternion(shape.rotation, quaternion);
    for (let x = -1; x <= 1; x += 2)
      for (let y = -1; y <= 1; y += 2)
        for (let z = -1; z <= 1; z += 2) {
          point.set(half.x * x, half.y * y, half.z * z).applyQuaternion(quaternion).add(center);
          bounds.expandByPoint(point);
        }
  }
  return bounds;
}

const PINCH_CATEGORY = /phone|card|menu|chopstick|cutlery|fork|knife|spoon|napkin|blanket|cloth|towel|candy|sushi|nigiri|onigiri|fortune|receipt|keys|keyring|pencil|pen|string|lantern|shoyu|bill|paper|needle|joint|lsd|dmt|origami|straw|match/i;
const HOOK_CATEGORY = /handle|strap|basket|bag\b|cradle|loop|kettle|jug|bucket/i;
const LATERAL_CATEGORY = /plate|platter|tray|bento|board|dish|butter|wasabi|ginger|frisbee|book|notebook|keyboard/i;
const POWER_CATEGORY = /bottle|kombucha|beer|glass|cup|jar|thermos|vase|flask|mug|produce|mushroom|ramen|bowl|soup|can\b|coconut|fruit/i;

/**
 * Category prior from an id/name. Explicit per-asset categories win. This is
 * only a prior: the contact scorer can still choose a different grip.
 */
export function gripCategory(id = '') {
  const name = String(id).toLowerCase();
  // A menu/card is a precision slab even though it is also flat like a book.
  if (/menu|card|phone/.test(name)) return 'pinch';
  // Plates/trays before generic "sushi", and handles before containers.
  if (HOOK_CATEGORY.test(name)) return 'hook';
  if (LATERAL_CATEGORY.test(name)) return 'lateral';
  if (POWER_CATEGORY.test(name)) return 'power';
  if (PINCH_CATEGORY.test(name)) return 'pinch';
  return 'generic';
}

function normalizeGrip(type) {
  if (!type) return null;
  const value = String(type).toLowerCase();
  if (value === 'precision' || value === 'pinch') return 'pinch';
  if (value === 'tripod') return 'tripod';
  if (value === 'power' || value === 'wrap' || value === 'palm') return 'power';
  if (value === 'hook' || value === 'handle_hook') return 'hook';
  if (value === 'lateral' || value === 'rim' || value === 'flat_edge') return 'lateral';
  return null;
}

/**
 * Object prior from size/shape/category. A handle or a flat plate is a strong
 * prior; otherwise thin/small objects start as pinch and chunky cylinders as
 * power. The contact scorer may still override this.
 */
export function classifyGrip({ dimensions = [0, 0, 0], category = 'generic', hasHandle = false, override = null } = {}) {
  const forced = normalizeGrip(override);
  if (forced) return forced;
  const [min, , max] = [...dimensions].sort((a, b) => a - b);
  if (hasHandle || category === 'hook') return 'hook';
  if (category === 'lateral') return 'lateral';
  // A phone or card keeps a precision prior even though its long edge is
  // large; the contact scorer may still upgrade it to a power wrap.
  if (category === 'pinch') return 'pinch';
  if (category === 'power') return max <= .048 && min <= .020 ? 'pinch' : 'power';
  const ratio = min > 1e-5 ? max / min : Infinity;
  // A wide, thin plate/tray is lateral even though its thickness is small;
  // a small card stays a precision pinch.
  if (min <= GRASP.flatThickness && max >= .12 && ratio >= GRASP.flatRatio) return 'lateral';
  if (min <= .025 || max <= .060) return 'pinch';
  return 'power';
}

function obbExtents(obb, axis, target = new Vector3()) {
  // Rotate the world direction into the box frame, then project the half
  // extents. The result is the full thickness through the box along the axis.
  _a.copy(axis).normalize();
  _invR.copy(obb.rotation).invert();
  _a.applyQuaternion(_invR);
  return 2 * (obb.half.x * Math.abs(_a.x) + obb.half.y * Math.abs(_a.y) + obb.half.z * Math.abs(_a.z));
}

function partLocal(part, point, target = new Vector3()) {
  target.copy(point).sub(part.center);
  if (part.rotation.w !== 1) {
    _invR.copy(part.rotation).invert();
    target.applyQuaternion(_invR);
  }
  return target;
}

function closestOnPart(part, point, out = new Vector3()) {
  partLocal(part, point, _local);
  _local.x = Math.max(-part.half.x, Math.min(part.half.x, _local.x));
  _local.y = Math.max(-part.half.y, Math.min(part.half.y, _local.y));
  _local.z = Math.max(-part.half.z, Math.min(part.half.z, _local.z));
  if (part.rotation.w !== 1) _local.applyQuaternion(part.rotation);
  return out.copy(_local).add(part.center);
}

function signedDistanceOnPart(part, point) {
  partLocal(part, point, _local);
  const dx = Math.abs(_local.x) - part.half.x;
  const dy = Math.abs(_local.y) - part.half.y;
  const dz = Math.abs(_local.z) - part.half.z;
  const ox = Math.max(0, dx), oy = Math.max(0, dy), oz = Math.max(0, dz);
  // sqrt of the squares: Math.hypot is several times slower and this runs
  // thousands of times per finger fit.
  const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
  if (outside > 0) return outside;
  return Math.max(dx, dy, dz);
}

/**
 * Visual grasp proxy. The primary box is the real model bounds in body-local
 * space; `parts` are the physics shapes used for local thickness (a bottle
 * neck can be thin while its body is not) and authored handle anchors.
 */
export function createGraspProxy(object, pose, {
  id = '', category = null, shapes = null, gripZones = null,
  hasHandle = null, override = null, scale = 1
} = {}) {
  let bounds = localBounds(object, pose);
  if (bounds.isEmpty() || !Number.isFinite(bounds.min.x)) bounds = boundsFromShapes(shapes);
  if (bounds.isEmpty()) bounds.expandByPoint(_a.set(0, 0, 0));

  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  // A perfectly flat plane still needs a little thickness for signed distance.
  size.x = Math.max(size.x, .001);
  size.y = Math.max(size.y, .001);
  size.z = Math.max(size.z, .001);
  if (scale !== 1) size.multiplyScalar(scale);
  const half = size.clone().multiplyScalar(.5);
  const primary = makeObb(center, half);
  const dimensions = [size.x, size.y, size.z].sort((a, b) => a - b);

  const parts = [];
  if (shapes?.length) {
    for (const shape of shapes) {
      const partSize = readVector(shape.size);
      if (partSize.lengthSq() < 1e-10) continue;
      parts.push(makeObb(
        readVector(shape.position),
        partSize.multiplyScalar(.5),
        shape.rotation ? readQuaternion(shape.rotation) : null
      ));
    }
  }

  const handleZones = [];
  for (const zone of gripZones ?? []) {
    if (!zone) continue;
    const poseName = String(zone.finger_pose ?? '');
    const zoneName = String(zone.zone_id ?? '');
    if (poseName !== 'handle_hook' && !/handle|strap/i.test(zoneName)) continue;
    const anchor = readVector(zone.local_position_m);
    handleZones.push({ anchor, radius: Math.max(.012, Number(zone.handle_radius_m) || GRASP.hookRadius) });
  }
  if (!handleZones.length && (hasHandle === true || category === 'hook') && parts.length > 1) {
    // A shape offset from the body is a good handle/hook candidate when the
    // asset did not author explicit zones.
    const body = parts[0];
    for (const part of parts.slice(1)) {
      if (part.center.distanceToSquared(body.center) > (Math.max(...dimensions) * .28) ** 2)
        handleZones.push({ anchor: part.center.clone(), radius: GRASP.hookRadius });
    }
  }

  const kind = classifyGrip({
    dimensions,
    category: category ?? gripCategory(id),
    hasHandle: hasHandle ?? handleZones.length > 0,
    override
  });

  const proxy = {
    id,
    primary,
    parts,
    dimensions,
    size,
    center,
    grip: kind,
    handleZones,
    position: readVector(pose?.position ?? pose?.body?.position),
    quaternion: readQuaternion(pose?.quaternion ?? pose?.rotation ?? pose?.body?.quaternion)
  };

  proxy.setPose = (position, quaternion) => {
    readVector(position, proxy.position);
    readQuaternion(quaternion, proxy.quaternion);
    return proxy;
  };

  proxy.partDistance = point => {
    // `point` is world space; move it into the body frame once.
    _b.copy(point).sub(proxy.position).applyQuaternion(_invQ.copy(proxy.quaternion).invert());
    return signedDistanceOnPart(primary, _b);
  };

  proxy.partClosest = (point, out = new Vector3()) => {
    _b.copy(point).sub(proxy.position).applyQuaternion(_invQ.copy(proxy.quaternion).invert());
    closestOnPart(primary, _b, _c);
    return out.copy(_c).applyQuaternion(proxy.quaternion).add(proxy.position);
  };

  // Signed distance to the real visual box in world space.
  proxy.distance = point => proxy.partDistance(point);
  proxy.closest = (point, out = new Vector3()) => proxy.partClosest(point, out);
  proxy.surface = point => proxy.distance(point);

  const thicknessResult = { thickness: 0, part: null };
  proxy.thicknessAt = (point, axis) => {
    _b.copy(point).sub(proxy.position).applyQuaternion(_invQ.copy(proxy.quaternion).invert());
    let thickness = obbExtents(primary, axis);
    let best = null;
    for (const part of parts) {
      const gap = signedDistanceOnPart(part, _b);
      // Only parts that the fingers are actually around constrain thickness.
      if (gap > GRASP.threshold + .006) continue;
      const projected = obbExtents(part, axis);
      if (projected < thickness) {
        thickness = projected;
        best = part;
      }
    }
    thicknessResult.thickness = thickness;
    thicknessResult.part = best;
    return thicknessResult;
  };

  // Handle anchors are transformed into the reusable result. Callers only read
  // the fields immediately, so this stays allocation free in the hot path.
  const handleResult = { distance: Infinity, anchor: new Vector3() };
  proxy.handleDistance = point => {
    let best = Infinity;
    for (const handle of handleZones) {
      _b.copy(handle.anchor).applyQuaternion(proxy.quaternion).add(proxy.position);
      const distance = _b.distanceTo(point);
      if (distance < best) {
        best = distance;
        handleResult.anchor.copy(_b);
      }
    }
    handleResult.distance = best;
    return handleResult;
  };

  proxy.nearestPart = (point, out = new Vector3()) => {
    _b.copy(point).sub(proxy.position).applyQuaternion(_invQ.copy(proxy.quaternion).invert());
    let best = primary, bestDistance = signedDistanceOnPart(primary, _b);
    for (const part of parts) {
      const distance = signedDistanceOnPart(part, _b);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = part;
      }
    }
    closestOnPart(best, _b, _c);
    return out.copy(_c).applyQuaternion(proxy.quaternion).add(proxy.position);
  };

  return proxy;
}

function contactScore(distance, threshold) {
  return 1 - Math.max(0, Math.min(1, distance / threshold));
}

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function localCoordinate(proxy, point, axis, target = new Vector3()) {
  target.copy(point).sub(proxy.position).applyQuaternion(_invQ.copy(proxy.quaternion).invert());
  return target.getComponent(axis);
}

function normalAt(proxy, point, out) {
  proxy.nearestPart(point, _closest);
  out.copy(point).sub(_closest);
  if (out.lengthSq() < 1e-12) {
    out.copy(point).sub(proxy.center).applyQuaternion(proxy.quaternion);
    if (out.lengthSq() < 1e-12) out.set(0, 1, 0);
  }
  return out.normalize();
}

function priorBonus(prior, type) {
  if (prior === type) return GRASP.priorBonus;
  if ((prior === 'pinch' && type === 'tripod') || (prior === 'tripod' && type === 'pinch'))
    return GRASP.priorBonus * .7;
  if ((prior === 'lateral' && type === 'support') || (prior === 'support' && type === 'lateral'))
    return GRASP.priorBonus * .7;
  return type === 'power' && prior === 'generic' ? .02 : 0;
}

function resultShape(out) {
  if (!out.point) out.point = new Vector3();
  if (!out.normal) out.normal = new Vector3();
  if (!out.distances) out.distances = { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0, palm: 0 };
  if (!out.contacts) out.contacts = [];
  if (!out.scores) out.scores = { pinch: 0, power: 0, hook: 0, lateral: 0 };
  return out;
}

/**
 * Score every plausible grip for the hand's current configuration.
 *
 * `sample`:
 *   proxy        grasp proxy (pose already synced)
 *   palm         palm-centre Vector3
 *   palmNormal   outward palm normal (world)
 *   tips         { thumb,index,middle,ring,pinky } world fingertip positions
 *   curls        normalized finger curls from hand-actions
 *   pinched      thumb/index pinch currently closed
 *   closing      a grab is starting this frame (closing edge or pinch edge)
 *   closed       closed-hand action is active (hysteresis)
 *   holdType     current grip while held, if any
 *   side         'left' | 'right'
 *
 * Returns the best candidate. `out` is reused by the hot path to avoid
 * per-frame allocations.
 */
export function evaluateGrips(sample, out = {}) {
  resultShape(out);
  const proxy = sample.proxy;
  const threshold = GRASP.threshold;
  out.type = null;
  out.profile = null;
  out.score = 0;
  out.thickness = 0;
  out.gap = 0;
  out.contact = false;
  out.contacts.length = 0;
  out.scores.pinch = 0;
  out.scores.power = 0;
  out.scores.hook = 0;
  out.scores.lateral = 0;
  out.palmDistance = Infinity;
  out.handleDistance = Infinity;

  if (!proxy) return out;

  const tips = sample.tips ?? {};
  const distances = out.distances;
  for (const name of FINGER_NAMES) distances[name] = tips[name] ? proxy.distance(tips[name]) : Infinity;
  distances.palm = sample.palm ? proxy.distance(sample.palm) : Infinity;
  out.palmDistance = distances.palm;

  const contacts = out.contacts;
  for (const name of FINGER_NAMES) if (distances[name] <= threshold) contacts.push(name);
  const has = name => contacts.includes(name);

  const pinchGap = tips.thumb && tips.index ? tips.thumb.distanceTo(tips.index) :
    (sample.pinchGap ?? 0);
  out.gap = pinchGap;
  const axis = _a;
  if (tips.thumb && tips.index) axis.copy(tips.index).sub(tips.thumb);
  else axis.set(0, 0, 1);
  if (axis.lengthSq() < 1e-10) axis.set(0, 0, 1);
  axis.normalize();
  const thicknessAtPinch = proxy.thicknessAt(
    tips.thumb && tips.index ? _b.copy(tips.thumb).add(tips.index).multiplyScalar(.5) : proxy.position,
    axis);
  out.thickness = thicknessAtPinch.thickness;

  const prior = normalizeGrip(sample.prior ?? proxy.grip) ?? proxy.grip ?? 'generic';
  const holding = sample.holdType ?? null;
  const closing = Boolean(sample.closing || sample.pinched || holding);
  const closed = Boolean(sample.closed || sample.holdType === 'power');
  const palmNormal = sample.palmNormal ?? _normal.set(0, 1, 0);
  const curls = sample.curls ?? {};
  let curled = 0;
  for (const name of CURLED_FINGERS) if ((curls[name] ?? 0) >= GRASP.curl) curled++;
  const thumbCurled = (curls.thumb ?? 0) >= HAND_ACTION_THRESHOLDS.grab.thumbEnter;

  let bestScore = 0;
  let bestType = null;
  let bestProfile = null;
  let bestPoint = _c.set(0, 0, 0);

  const pinchThin = out.thickness <= GRASP.pinchThickness;
  const pinchSurround = pinchGap <= out.thickness + 2 * threshold + .001;
  if (has('thumb') && has('index') && pinchThin && pinchSurround && pinchGap <= GRASP.pinchGap && closing) {
    const closeness = (contactScore(distances.thumb, threshold) + contactScore(distances.index, threshold)) * .5;
    const gapFit = 1 - clamp01(Math.abs(pinchGap - out.thickness) /
      (out.thickness + 2 * threshold + .01));
    const tripod = has('middle') && distances.middle <= threshold + .006;
    const score = .64 + priorBonus(prior, tripod ? 'tripod' : 'pinch') +
      closeness * .10 + gapFit * .06 + (tripod ? .045 : 0) +
      (has('ring') ? .015 : 0);
    out.scores.pinch = score;
    if (score > bestScore) {
      bestScore = score;
      bestType = tripod ? 'tripod' : 'pinch';
      bestProfile = GRIP_PROFILE[bestType];
      bestPoint.copy(tips.thumb).add(tips.index).multiplyScalar(.5);
    }
  }

  const palmContact = distances.palm <= GRASP.palmRadius;
  if (palmContact && curled >= GRASP.minCurls && closed) {
    const closeness = 1 - clamp01(distances.palm / GRASP.palmRadius);
    // The palm normal points out of the palm, so it should oppose the outward
    // surface normal at the palm contact.
    normalAt(proxy, sample.palm, _normal);
    const align = sample.palmNormal ? clamp01(-sample.palmNormal.dot(_normal)) : .5;
    const score = .56 + priorBonus(prior, 'power') + closeness * .10 +
      Math.min(curled, 4) * .015 + align * .055 + (thumbCurled ? .01 : 0);
    out.scores.power = score;
    if (score > bestScore) {
      bestScore = score;
      bestType = 'power';
      bestProfile = GRIP_PROFILE.power;
      proxy.nearestPart(sample.palm, bestPoint);
    }
  }

  if (proxy.handleZones.length) {
    const indexHandle = proxy.handleDistance(tips.index ?? sample.palm ?? proxy.position);
    let nearest = indexHandle.distance;
    _handleAnchor.copy(indexHandle.anchor);
    const middleHandle = proxy.handleDistance(tips.middle ?? tips.index ?? proxy.position);
    if (middleHandle.distance < nearest) {
      nearest = middleHandle.distance;
      _handleAnchor.copy(middleHandle.anchor);
    }
    out.handleDistance = nearest;
    if (nearest <= GRASP.hookRadius + (prior === 'hook' ? .010 : 0) && (has('index') || has('middle') || palmContact)) {
      const score = .66 + priorBonus(prior, 'hook') + (1 - clamp01(nearest / GRASP.hookRadius)) * .10 +
        (palmContact ? .02 : 0);
      out.scores.hook = score;
      if (score > bestScore) {
        bestScore = score;
        bestType = 'hook';
        bestProfile = GRIP_PROFILE.hook;
        bestPoint.copy(_handleAnchor);
      }
    }
  }

  const flat = proxy.dimensions[0] <= GRASP.flatThickness;
  if (flat && has('thumb') && (has('index') || has('middle') || has('ring'))) {
    // Opposite faces: the thumb and the opposing finger sit on different
    // sides of the thinnest axis, which is how a plate rim is held.
    const axisIndex = proxy.dimensions[0] === proxy.size.x ? 0 :
      proxy.dimensions[0] === proxy.size.y ? 1 : 2;
    const thumbSide = Math.sign(localCoordinate(proxy, tips.thumb, axisIndex, _d) - proxy.center.getComponent(axisIndex));
    const fingerTip = tips.index ?? tips.middle ?? tips.ring;
    const fingerSide = Math.sign(localCoordinate(proxy, fingerTip, axisIndex, _d) - proxy.center.getComponent(axisIndex));
    const opposite = thumbSide !== 0 && fingerSide !== 0 && thumbSide !== fingerSide;
    const support = palmContact && !opposite && sample.palmNormal &&
      Math.abs(sample.palmNormal.y) > .45 && prior === 'lateral';
    if (opposite || support || prior === 'lateral') {
      const closeness = contactScore(distances.thumb, threshold) * .5 +
        contactScore(distances.index ?? distances.middle ?? threshold, threshold) * .5;
      const score = .62 + priorBonus(prior, 'lateral') + closeness * .08 +
        (opposite ? .035 : 0) + (support ? .025 : 0);
      out.scores.lateral = score;
      if (score > bestScore) {
        bestScore = score;
        bestType = 'lateral';
        bestProfile = support ? GRIP_PROFILE.support : GRIP_PROFILE.lateral;
        bestPoint.copy(tips.thumb).add(fingerTip).multiplyScalar(.5);
      }
    }
  }

  // The current grip gets a small stickiness bonus so tiny pose changes do not
  // flip the mode every frame.
  if (holding && bestType && holding === bestType) bestScore += GRASP.stickiness;
  if (holding && bestType && (holding === 'pinch' && bestType === 'tripod' ||
    holding === 'tripod' && bestType === 'pinch')) bestScore += GRASP.stickiness * .5;

  out.type = bestType;
  out.profile = bestProfile;
  out.score = bestScore;
  out.contact = Boolean(bestType);
  if (bestType) {
    if (bestType === 'hook') {
      // bestPoint already holds the handle anchor.
    } else if (bestType === 'lateral' || bestType === 'pinch' || bestType === 'tripod') {
      // bestPoint already holds the contacting finger midpoint.
    } else if (bestType === 'power') {
      // bestPoint already holds the closest surface point to the palm.
    }
    out.point.copy(bestPoint);
    normalAt(proxy, out.point, out.normal);
  }
  return out;
}

/**
 * Initial mutable state for an adaptive hold. `updateGraspHold` reads
 * `state.mode`, `state.thickness` and `state.profile`; a hold that omits them
 * (as the venue path used to) falls into the `!mode` branch every frame, which
 * disables both the pinch/power switch and the release hysteresis.
 */
export function createGraspHoldState(gripType, thickness = 0) {
  const mode = normalizeGrip(gripType);
  return {
    mode,
    thickness: Math.max(0, Number(thickness) || 0),
    profile: mode ? GRIP_PROFILE[mode] ?? null : null,
    score: 0
  };
}

/**
 * Release/regrip state update for a held object. The caller keeps the object
 * attached; this only decides whether to let go, and whether the grip should
 * change (pinch -> power or power -> pinch) without dropping it.
 */
export function updateGraspHold(state, sample) {
  const out = resultShape(state._result ?? (state._result = {}));
  evaluateGrips(sample, out);
  const mode = normalizeGrip(state.mode ?? state.type) ?? null;
  const threshold = GRASP.threshold;
  const releaseThreshold = threshold + GRASP.releaseMargin;
  const thickness = Math.max(state.thickness ?? 0, out.thickness ?? 0);

  let release = false;
  if (mode === 'pinch' || mode === 'tripod') {
    const thumbDistance = out.distances.thumb;
    const indexDistance = out.distances.index;
    // Hysteresis: a hold survives up to one extra noise margin beyond the
    // contact band, then releases as the thumb-index gap opens.
    const gapLimit = thickness + 2 * threshold + 2 * GRASP.releaseMargin;
    const stillAround = thumbDistance <= releaseThreshold && indexDistance <= releaseThreshold &&
      out.gap <= gapLimit;
    if (sample.open && out.gap > thickness + 2 * threshold + GRASP.releaseMargin) release = true;
    else if (!out.contact && !stillAround) {
      // A pinch may upgrade to a wrap, but if no grip at all remains it drops.
      release = true;
    }
  } else if (mode === 'power') {
    const palmReleased = out.palmDistance > GRASP.palmRadius + GRASP.palmRelease;
    const pinchTransfer = out.type === 'pinch' || out.type === 'tripod' ||
      out.type === 'lateral' || out.type === 'hook';
    if (sample.open) release = true;
    // The existing closed-hand exit threshold releases a wrap, unless the
    // fingers that are still on the object can keep it as a precision hold.
    else if (sample.closed === false && !pinchTransfer) release = true;
    else if (palmReleased && !pinchTransfer) release = true;
  } else if (mode === 'hook') {
    if (sample.open) release = true;
    else if (out.handleDistance > GRASP.hookRadius + GRASP.releaseMargin + .02 && !out.contact) release = true;
  } else if (mode === 'lateral' || mode === 'support') {
    if (sample.open) release = true;
    else if (!out.contact && out.palmDistance > threshold + GRASP.releaseMargin &&
      out.distances.thumb > releaseThreshold) release = true;
  } else if (!mode) {
    release = !out.contact;
  }

  let switched = null;
  if (!release && out.contact && out.type && mode && out.type !== mode) {
    const sameFamily = (mode === 'pinch' && out.type === 'tripod') ||
      (mode === 'tripod' && out.type === 'pinch') ||
      (mode === 'lateral' && out.type === 'support') ||
      (mode === 'support' && out.type === 'lateral');
    const powerToPinch = mode === 'power' && (out.type === 'pinch' || out.type === 'tripod');
    // Score the new grip against the current grip *this frame*. When the
    // current grip is no longer a candidate at all (a pinch that has closed
    // into a wrap, a wrapped hand that has opened onto the thumb and index),
    // the switch is free; otherwise require a clear margin for stability.
    const currentScore = out.scores[mode === 'tripod' ? 'pinch' : mode] ?? 0;
    const currentStillValid = currentScore > 0;
    const margin = sameFamily || powerToPinch || !currentStillValid ? 0 : GRASP.upgrade;
    if (out.score >= currentScore + margin - 1e-9) {
      switched = out.type;
      state.mode = out.type;
      state.profile = out.profile;
      state.score = out.score;
      state.thickness = out.thickness;
    }
  } else if (!release) {
    state.score = out.score;
  }

  if (release) {
    state.mode = null;
    state.profile = null;
    state.score = 0;
  }

  const result = state._holdResult ?? (state._holdResult = {});
  result.release = release;
  result.switched = switched;
  result.type = out.type;
  result.profile = out.profile;
  result.score = out.score;
  result.grip = out;
  result.point = out.point;
  result.distances = out.distances;
  result.thickness = out.thickness;
  result.gap = out.gap;
  return result;
}

// Small helper used by tests and callers that only need a yes/no release.
export function pinchReleased({ gap, thickness, thumbDistance, indexDistance }) {
  const threshold = GRASP.threshold + GRASP.releaseMargin;
  return thumbDistance > threshold || indexDistance > threshold ||
    gap > thickness + 2 * GRASP.threshold + 2 * GRASP.releaseMargin;
}
