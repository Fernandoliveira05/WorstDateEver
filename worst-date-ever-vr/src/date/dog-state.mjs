/**
 * Pure state machine for the park's dalmatian.
 *
 * The GLB wrapper (park-scene.js) only owns the mixer and the meshes; this
 * module owns where the dog is and what it is doing, so the later dog-poop
 * event can drive it without touching three.js. Modes:
 *   - walkWithOwner: follow a leash-length behind the walker's right shoulder;
 *   - idle: stand still and play Idle;
 *   - scripted: walk to a point, then fall back to idle.
 *
 * `play(clip)` is a forced pose/facial-ish override (Sit, Wag, ...) that wins
 * over the locomotion clip until `resume()`. Kept free of three.js so the
 * transitions can be unit tested headlessly.
 */

export const DOG_MODES = Object.freeze({
  idle: 'idle',
  walkWithOwner: 'walkWithOwner',
  scripted: 'scripted'
});

const DEFAULTS = Object.freeze({
  speed: 1.7,
  ownerGap: .95,
  ownerSide: .30,
  leashMax: 2.4,
  turnRate: 7
});

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const pointOf = point => {
  if (Array.isArray(point)) return { x: Number(point[0]) || 0, z: Number(point[2]) || 0 };
  return { x: Number(point?.x) || 0, z: Number(point?.z) || 0 };
};

export function createDogState({
  x = 0, z = 0, yaw = 0,
  speed = DEFAULTS.speed,
  ownerGap = DEFAULTS.ownerGap,
  ownerSide = DEFAULTS.ownerSide,
  leashMax = DEFAULTS.leashMax,
  turnRate = DEFAULTS.turnRate
} = {}) {
  const state = {
    mode: DOG_MODES.idle,
    x, z, yaw,
    clip: 'Idle',
    forcedClip: null,
    target: null,
    scriptSpeed: null,
    ownerAttached: false,
    distanceToOwner: 0,
    justArrived: false
  };
  let ownerPose = null;

  function faceToward(dx, dz, dt, moved) {
    if (!(moved > 1e-6) || !(dt > 0)) return;
    const wanted = Math.atan2(dx, dz);
    state.yaw += wrap(wanted - state.yaw) * Math.min(1, dt * turnRate);
  }

  function behindOwner(pose) {
    const forwardX = Math.sin(pose.yaw), forwardZ = Math.cos(pose.yaw);
    const rightX = Math.cos(pose.yaw), rightZ = -Math.sin(pose.yaw);
    return {
      x: pose.x - forwardX * ownerGap + rightX * ownerSide,
      z: pose.z - forwardZ * ownerGap + rightZ * ownerSide
    };
  }

  function step(target, dt, speedScale = 1) {
    const dx = target.x - state.x, dz = target.z - state.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-5 || !(dt > 0)) return { distance, moved: 0 };
    const stepLength = Math.min(distance, speed * Math.max(0, speedScale) * dt);
    state.x += dx / distance * stepLength;
    state.z += dz / distance * stepLength;
    faceToward(dx, dz, dt, stepLength);
    return { distance, moved: stepLength };
  }

  function update(dt, pose = null) {
    const delta = dt > 0 ? dt : 0;
    if (pose) ownerPose = { x: pose.x, z: pose.z, yaw: pose.yaw };
    state.justArrived = false;
    let moving = false;
    if (state.mode === DOG_MODES.walkWithOwner && ownerPose) {
      const target = behindOwner(ownerPose);
      // The dog may run faster than the walker to catch up, but never faster
      // than ~2.2x its walk speed (a jog on the leash, not a teleport).
      const gap = Math.hypot(target.x - state.x, target.z - state.z);
      const catchUp = gap > ownerGap ? Math.min(2.2, gap / ownerGap) : 1;
      const result = step(target, delta, catchUp);
      moving = result.moved > 1e-4;
      state.distanceToOwner = Math.hypot(ownerPose.x - state.x, ownerPose.z - state.z);
      // A sharp turn can leave the dog past the leash: reel it to the collar
      // point rather than stretch the line.
      if (state.distanceToOwner > leashMax) {
        state.x = target.x;
        state.z = target.z;
        state.distanceToOwner = Math.hypot(ownerPose.x - state.x, ownerPose.z - state.z);
        moving = false;
      }
    } else if (state.mode === DOG_MODES.scripted && state.target) {
      const result = step(state.target, delta,
        state.scriptSpeed ? state.scriptSpeed / speed : 1);
      moving = result.moved > 1e-4;
      state.distanceToOwner = ownerPose ?
        Math.hypot(ownerPose.x - state.x, ownerPose.z - state.z) : state.distanceToOwner;
      if (result.distance <= .06) {
        state.mode = DOG_MODES.idle;
        state.target = null;
        state.scriptSpeed = null;
        state.justArrived = true;
        moving = false;
      }
    } else {
      state.distanceToOwner = ownerPose ?
        Math.hypot(ownerPose.x - state.x, ownerPose.z - state.z) : state.distanceToOwner;
    }
    state.clip = state.forcedClip ?? (moving ? 'Walk' : 'Idle');
    return state;
  }

  return {
    state,
    get mode() { return state.mode; },
    get clip() { return state.clip; },
    /** Snap behind the walker and follow it from now on. */
    attachOwner(pose) {
      ownerPose = pose ? { x: pose.x, z: pose.z, yaw: pose.yaw } : null;
      state.ownerAttached = Boolean(pose);
      state.forcedClip = null;
      state.target = null;
      state.scriptSpeed = null;
      if (pose) {
        const target = behindOwner(ownerPose);
        state.x = target.x;
        state.z = target.z;
        state.yaw = pose.yaw;
        state.distanceToOwner = Math.hypot(pose.x - state.x, pose.z - state.z);
        state.mode = DOG_MODES.walkWithOwner;
      } else {
        state.mode = DOG_MODES.idle;
      }
      state.clip = 'Idle';
      return state;
    },
    /** Leave the walker and go to a world point (dog-poop event hook). */
    goTo(point, { speed: scriptedSpeed } = {}) {
      const target = pointOf(point);
      state.target = target;
      state.scriptSpeed = Number(scriptedSpeed) > 0 ? Number(scriptedSpeed) : null;
      state.mode = DOG_MODES.scripted;
      state.forcedClip = null;
      return state;
    },
    /** Force a clip (Sit, Wag, ...) until resume(). */
    play(clip) {
      if (!clip) return state;
      state.forcedClip = clip;
      state.clip = clip;
      return state;
    },
    /** Return to walkWithOwner (or idle when there is no owner). */
    resume() {
      state.forcedClip = null;
      state.target = null;
      state.scriptSpeed = null;
      state.mode = ownerPose ? DOG_MODES.walkWithOwner : DOG_MODES.idle;
      state.clip = 'Idle';
      return state;
    },
    update
  };
}
