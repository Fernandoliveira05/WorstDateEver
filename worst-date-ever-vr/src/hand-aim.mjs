import { Vector3 } from 'three';

/**
 * Bare-hand aim and teleport maths. Kept free of A-Frame/XR objects so the
 * latency-heavy parts (smoothing, arc landing, pinch debounce) can be tested
 * without a headset.
 */
export const HAND_AIM_LIMITS = Object.freeze({
  // Horizontal teleport reach from the aim origin.
  reach: 4.0,
  // A pinch only starts teleport aiming when the ray points at least this
  // much downward (y of the unit direction).
  beginMinDown: -.05,
  minHorizontal: .12,
  shoulderSide: .17,
  shoulderDrop: .15,
  freezeSeconds: .10,
  releaseSeconds: .08,
  directionHalfLife: .055,
  positionHalfLife: .035
});

/**
 * Shoulder -> palm fallback when the native hand target-ray pose is missing.
 * The shoulder is estimated from the head pose: about 17 cm sideways toward
 * the hand and 15 cm down. The ray always starts at the palm/pinch point so it
 * still feels attached to the hand.
 */
export function shoulderAim(head, palm, side, headQuaternion = null) {
  const right = new Vector3(1, 0, 0);
  if (headQuaternion) right.applyQuaternion(headQuaternion);
  if (side === 'left') right.negate();
  const shoulder = head.clone()
    .addScaledVector(right, HAND_AIM_LIMITS.shoulderSide);
  shoulder.y -= HAND_AIM_LIMITS.shoulderDrop;
  const direction = palm.clone().sub(shoulder);
  if (direction.lengthSq() < 1e-8) direction.set(0, 0, -1);
  else direction.normalize();
  return { position: palm.clone(), direction };
}

/**
 * Exponential direction/position filter. `freeze(now)` holds the current aim
 * for the tracking-flicker window around a pinch so curled fingers cannot
 * swing the ray while the gesture is being recognised.
 */
export function createAimFilter({
  directionHalfLife = HAND_AIM_LIMITS.directionHalfLife,
  positionHalfLife = HAND_AIM_LIMITS.positionHalfLife,
  freezeSeconds = HAND_AIM_LIMITS.freezeSeconds
} = {}) {
  const position = new Vector3();
  const direction = new Vector3(0, 0, -1);
  const heldPosition = new Vector3();
  const heldDirection = new Vector3(0, 0, -1);
  const nextPosition = new Vector3();
  const nextDirection = new Vector3();
  let ready = false;
  let heldUntil = -Infinity;

  function update(origin, targetDirection, delta = 0, now = 0) {
    nextPosition.copy(origin);
    nextDirection.copy(targetDirection);
    if (nextDirection.lengthSq() < 1e-8) nextDirection.set(0, 0, -1);
    else nextDirection.normalize();

    if (!ready) {
      position.copy(nextPosition);
      direction.copy(nextDirection);
      ready = true;
      return { position, direction };
    }
    if (now < heldUntil) {
      position.copy(heldPosition);
      direction.copy(heldDirection);
      return { position, direction };
    }

    const step = Math.max(0, Math.min(.1, delta || 0));
    const directionAlpha = 1 - Math.exp(-step / Math.max(.001, directionHalfLife));
    const positionAlpha = 1 - Math.exp(-step / Math.max(.001, positionHalfLife));
    position.lerp(nextPosition, positionAlpha);
    direction.lerp(nextDirection, directionAlpha);
    if (direction.lengthSq() < 1e-8) direction.copy(nextDirection);
    else direction.normalize();
    return { position, direction };
  }

  function freeze(now = 0) {
    heldUntil = now + freezeSeconds;
    if (!ready) return;
    heldPosition.copy(position);
    heldDirection.copy(direction);
  }

  function reset() {
    ready = false;
    heldUntil = -Infinity;
    position.set(0, 0, 0);
    direction.set(0, 0, -1);
  }

  return {
    update, freeze, reset,
    isFrozen: now => now < heldUntil,
    get position() { return position; },
    get direction() { return direction; },
    get ready() { return ready; }
  };
}

/**
 * Floor landing of the aim ray. The ring lands exactly where the ray meets
 * the floor, so what the player points at is where they go. A level or raised
 * aim, which never meets the floor inside the reach, lands at the full reach
 * in the pointed direction. The distance therefore grows smoothly as the hand
 * rises and never jumps.
 */
export function rayFloorLanding(origin, direction, {
  maxRange = HAND_AIM_LIMITS.reach
} = {}) {
  const dir = new Vector3().copy(direction);
  if (dir.lengthSq() < 1e-8) return null;
  dir.normalize();
  const horizontal = Math.hypot(dir.x, dir.z);
  if (horizontal < HAND_AIM_LIMITS.minHorizontal) {
    // Pointing almost straight down still means "here, under my hand".
    if (dir.y < 0 && origin.y > 0) return new Vector3(origin.x, 0, origin.z);
    return null;
  }
  let distance = maxRange;
  if (dir.y < -1e-4 && origin.y > 0) {
    const along = origin.y / -dir.y;
    distance = Math.min(maxRange, along * horizontal);
  }
  return new Vector3(
    origin.x + dir.x / horizontal * distance,
    0,
    origin.z + dir.z / horizontal * distance
  );
}

// Kept as the name the rest of the code and tests know.
export const ballisticLanding = rayFloorLanding;

/**
 * Walk back along the floor projection of the arc until `reachable` accepts a
 * point. Keeps a near-wall aim usable instead of failing the whole gesture.
 */
export function clampToReachable(landing, origin, reachable, { steps = 6, minDistance = .2 } = {}) {
  const safe = reachable(landing);
  if (safe) return safe;
  const dx = landing.x - origin.x;
  const dz = landing.z - origin.z;
  const total = Math.hypot(dx, dz);
  if (total < minDistance) return null;
  for (let i = 1; i <= steps; i++) {
    const fraction = 1 - i / steps;
    const candidate = new Vector3(
      origin.x + dx * fraction,
      0,
      origin.z + dz * fraction
    );
    const point = reachable(candidate);
    if (point) return point;
  }
  return null;
}

export function resolveTeleportLanding(origin, direction, reachable, options = {}) {
  const landing = ballisticLanding(origin, direction, options);
  if (!landing) return null;
  return clampToReachable(landing, origin, reachable, options);
}

/**
 * Pinch teleport state machine. A pinch enters aim mode even if the first
 * frame has no valid landing; the last valid spot is kept until release. The
 * release is debounced so a one-frame tracking dropout neither cancels nor
 * fires the teleport early. Re-pinching inside the debounce resumes aiming.
 */
export function createTeleportGesture({ releaseSeconds = HAND_AIM_LIMITS.releaseSeconds } = {}) {
  let aiming = false;
  let spot = null;
  let releasedAt = null;

  function begin(now = 0) {
    aiming = true;
    spot = null;
    releasedAt = null;
  }

  function target(next) {
    if (!next) return;
    spot = new Vector3(next.x, next.y, next.z);
  }

  function release(now = 0) {
    if (!aiming || releasedAt !== null) return;
    releasedAt = now;
  }

  function press(now = 0) {
    if (!aiming) begin(now);
    else releasedAt = null;
  }

  function update(now = 0) {
    if (!aiming || releasedAt === null) return null;
    if (now - releasedAt < releaseSeconds) return null;
    const result = { fire: Boolean(spot), spot: spot ? spot.clone() : null };
    cancel();
    return result;
  }

  function cancel() {
    aiming = false;
    spot = null;
    releasedAt = null;
  }

  return {
    begin, target, release, press, update, cancel,
    get aiming() { return aiming; },
    get spot() { return spot; },
    get pendingRelease() { return releasedAt !== null; }
  };
}
