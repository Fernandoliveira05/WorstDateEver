/**
 * Pushable/draggable chair rig for the date scenes.
 *
 * The authored venue furniture used to be static so the dated NPC, ragdoll and
 * QTE could rely on a stable seat pad. This module keeps a chair a real dynamic
 * compound body (seat, back, legs) but exposes an occupancy gate: while the
 * player, the date or an NPC owns the seat the body is kinematic (a solid,
 * immovable chair); when the seat is free it becomes dynamic again, slides on
 * the floor with friction and can be pushed/grabbed.
 *
 * Seating anchors are derived from the body pose, so a chair moved before the
 * date sits down carries the seat with it instead of leaving the character
 * hovering over an empty spot.
 *
 * No three.js/A-Frame import: the runtime passes its CANNON namespace and the
 * test suite simulates the same bodies headlessly.
 */

import { touchesBody } from './scene-contact.mjs';

export const CHAIR_MASS = 7.5;

function vec(CANNON, x, y, z) {
  return new CANNON.Vec3(x, y, z);
}

/**
 * Build the compound collider. The body origin is the floor centre, matching
 * the authored chair root, so syncing the visual is a direct position copy.
 */
export function buildChairBody(CANNON, world, {
  position = [0, 0, 0], yaw = 0, padTop = .5075, mass = CHAIR_MASS
} = {}) {
  const body = new CANNON.Body({ mass, allowSleep: true, position: vec(CANNON, ...position) });
  const rotation = new CANNON.Quaternion();
  rotation.setFromAxisAngle(vec(CANNON, 0, 1, 0), yaw);
  body.quaternion.copy(rotation);
  const seatHeight = Math.max(.06, padTop - .025);
  const add = (size, offset, quaternion = null) => body.addShape(
    new CANNON.Box(vec(CANNON, size[0] / 2, size[1] / 2, size[2] / 2)),
    vec(CANNON, ...offset), quaternion);
  add([.49, .05, .47], [0, seatHeight, 0]);
  add([.49, .37, .075], [0, .76, -.215]);
  for (const x of [-.19, .19]) {
    for (const z of [-.17, .17]) add([.045, .44, .045], [x, .22, z]);
    add([.05, .53, .047], [x, .65, -.215]);
  }
  body.linearDamping = .38;
  body.angularDamping = .55;
  body.sleepSpeedLimit = .12;
  body.sleepTimeLimit = .6;
  body.userData = {
    ...(body.userData ?? {}),
    dynamicMass: mass,
    soundMaterial: 'wood',
    profileId: 'venue-chair-dynamic',
    interactionId: 'chair',
    // A settled, seated NPC rests *through* its own chair; the ragdoll's
    // muscle controller and the seat collider must not fight each other. The
    // broadphase filter in npc-physical.mjs skips this pair while the actor is
    // seated (state active/seated) and re-enables it on ragdoll/recovery.
    seatCollider: true
  };
  world.addBody(body);
  return body;
}

/**
 * Runtime wrapper around a chair body. `seat` is the authored anchor object
 * (`{ position: [x, y, z], yaw }`) mutated in place so every NPC route and the
 * seat IK read the moved chair without a second anchor table.
 */
export function createChairRig({ body, seat, object = null, seatId = 'chair', mass = CHAIR_MASS, CANNON }) {
  let occupied = false;
  body.userData.interactionId = 'chair-' + seatId;

  function setOccupied(next) {
    const value = Boolean(next);
    if (value === occupied) return false;
    occupied = value;
    if (occupied) {
      body.type = CANNON.Body.KINEMATIC;
      body.mass = 0;
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.allowSleep = false;
    } else {
      body.type = CANNON.Body.DYNAMIC;
      body.mass = mass;
      body.allowSleep = true;
    }
    body.updateMassProperties();
    body.wakeUp();
    body.aabbNeedsUpdate = true;
    return true;
  }

  function syncVisual() {
    if (!object) return;
    object.position.copy(body.position);
    object.quaternion.copy(body.quaternion);
    object.updateMatrixWorld(true);
  }

  function syncSeat() {
    if (!seat) return;
    seat.position[0] = body.position.x;
    seat.position[2] = body.position.z;
    if (Number.isFinite(seat.yaw)) {
      const q = body.quaternion;
      seat.yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
    }
  }

  /** Horizontal player push at a world point. Returns true when applied. */
  function push(point, previous, { strength = 1 } = {}) {
    if (occupied || !point || !previous) return false;
    const dx = point.x - previous.x, dz = point.z - previous.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-4 || distance > .35 || !touchesBody(body, previous, point, .09)) return false;
    // Cap the chair speed so a hand sampling every frame cannot pump unbounded
    // energy into the solver (which is what lets a thin wall be tunnelled).
    if (Math.hypot(body.velocity.x, body.velocity.z) >= 1.6) return false;
    const scale = Math.min(1.35, distance * 20) * strength;
    const impulse = new CANNON.Vec3(dx / distance * mass * scale, 0, dz / distance * mass * scale);
    const relative = new CANNON.Vec3(point.x - body.position.x, 0, point.z - body.position.z);
    body.applyImpulse(impulse, relative);
    body.wakeUp();
    return true;
  }

  /** Heavy rule: one hand drags along the floor, two hands can lift. */
  function canLift(hands = 1) {
    return !occupied && hands >= 2;
  }

  return {
    body, seatId, seat, object,
    get occupied() { return occupied; },
    setOccupied, syncVisual, syncSeat, push, canLift,
    /** Chair moved far enough that the authored anchor is stale. */
    dirty(anchor) {
      return Boolean(anchor) && Math.hypot(body.position.x - anchor[0], body.position.z - anchor[2]) > .002;
    }
  };
}
