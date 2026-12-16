import * as CANNON from 'cannon-es';
import { Quaternion as Rotation, Vector3 } from 'three';
import { createSolidContact } from './bedroom-solid-contact.js';

// The headset presents at 72 Hz. Simulating at the display cadence avoids the
// extra solver work of a 90 Hz fixed step while still giving the props and the
// ragdoll muscles a stable substep. Three substeps cover a dropped frame.
export const PHYSICS_STEP = 1 / 72;
export const MAX_SUB_STEPS = 3;

function toVec3(value, fallback = new CANNON.Vec3()) {
  if (value instanceof CANNON.Vec3) { return value.clone(); }
  if (Array.isArray(value)) { return new CANNON.Vec3(value[0], value[1], value[2]); }
  return fallback;
}

function toQuaternion(value) {
  if (value instanceof CANNON.Quaternion) { return value.clone(); }
  if (Array.isArray(value)) { return new CANNON.Quaternion(value[0], value[1], value[2], value[3]); }
  return new CANNON.Quaternion();
}

const authoredMass = new WeakMap();
const releasedProps = new WeakMap();

/** Record the mass and local inertia after the authored collider is built. */
export function authorBodyMass(body, mass = body.mass, allowSleep = body.allowSleep) {
  const local = new CANNON.AABB();
  const shapeBounds = new CANNON.AABB();
  body.shapes.forEach((shape, index) => {
    shape.calculateWorldAABB(body.shapeOffsets[index], body.shapeOrientations[index],
      shapeBounds.lowerBound, shapeBounds.upperBound);
    if (index === 0) local.copy(shapeBounds);
    else local.extend(shapeBounds);
  });
  const half = local.upperBound.vsub(local.lowerBound).scale(.5);
  const inertia = new CANNON.Vec3();
  const minExtent = Math.min(half.x, half.y, half.z) * 2;
  CANNON.Box.calculateInertia(half, mass, inertia);
  const values = Object.freeze({
    mass,
    invMass: mass > 0 ? 1 / mass : 0,
    inertia: Object.freeze(inertia),
    invInertia: Object.freeze(new CANNON.Vec3(...inertia.toArray().map(
      value => value > 0 && !body.fixedRotation ? 1 / value : 0))),
    allowSleep,
    minExtent
  });
  authoredMass.set(body, values);
  applyMass(body, body.type === CANNON.Body.DYNAMIC ? values : null);
  return values;
}

function bodyMass(body) {
  return authoredMass.get(body) ??
    authorBodyMass(body, body.mass || body.userData?.dynamicMass || 0);
}

function applyMass(body, values) {
  body.mass = values?.mass ?? 0;
  body.invMass = values?.invMass ?? 0;
  if (values) {
    body.inertia.copy(values.inertia);
    body.invInertia.copy(values.invInertia);
  } else {
    body.inertia.setZero();
    body.invInertia.setZero();
  }
  body.updateInertiaWorld(true);
  body.updateSolveMassProperties();
  body.aabbNeedsUpdate = true;
}

export function createPhysicsWorld() {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.solver.iterations = 12;
  world.solver.tolerance = 0.001;
  world.defaultContactMaterial.friction = 0.42;
  world.defaultContactMaterial.restitution = 0.04;
  installReleaseSweep(world);
  return world;
}

export function addStaticBox(world, size, position, quaternion = null) {
  const body = new CANNON.Body({
    mass: 0,
    type: CANNON.Body.STATIC,
    shape: new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)),
    position: toVec3(position),
    quaternion: toQuaternion(quaternion)
  });
  world.addBody(body);
  return body;
}

export function addDynamicBox(world, { size, mass, position, quaternion = null, linearDamping = 0.12, angularDamping = 0.2 }) {
  const body = new CANNON.Body({
    mass,
    type: CANNON.Body.DYNAMIC,
    shape: new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)),
    position: toVec3(position),
    quaternion: toQuaternion(quaternion),
    linearDamping,
    angularDamping
  });
  body.allowSleep = true;
  body.sleepSpeedLimit = 0.12;
  body.sleepTimeLimit = 0.7;
  body.userData = { size: size.slice() };
  authorBodyMass(body);
  world.addBody(body);
  return body;
}

export function makeStatic(body) {
  bodyMass(body);
  body.type = CANNON.Body.STATIC;
  body.velocity.setZero();
  body.angularVelocity.setZero();
  body.sleep();
  applyMass(body, null);
}

export function makeKinematic(body) {
  bodyMass(body);
  body.type = CANNON.Body.KINEMATIC;
  body.allowSleep = false;
  body.wakeUp();
  applyMass(body, null);
}

/**
 * A placement discards the hand drive's residual speed. Throws use sampled
 * velocities, while an involuntary drop can retain the body's current motion.
 */
export function releaseProp(body, {
  throwIt = false, velocity = null, angularVelocity = null, preserveMotion = false,
  maxLinearSpeed = 6, maxAngularSpeed = 20
} = {}) {
  if (throwIt) {
    if (velocity) body.velocity.copy(velocity);
    if (angularVelocity) body.angularVelocity.copy(angularVelocity);
  } else if (!preserveMotion) {
    body.velocity.setZero();
    body.angularVelocity.setZero();
  }
  releaseDynamic(body, { maxLinearSpeed, maxAngularSpeed });
  releasedProps.get(body.world)?.add(body);
}

// Cannon's discrete solver misses thin geometry crossed between steps. Sweep
// fast free props against solid boxes/spheres, keeping the incoming velocity
// so the next solver step still delivers the impact (including breakage).
function installReleaseSweep(world) {
  const free = new Set();
  releasedProps.set(world, free);
  const contacts = createSolidContact(world);
  const excluded = new Set();
  const target = new Vector3();
  const rotation = new Rotation();
  world.addEventListener('removeBody', ({ body }) => free.delete(body));
  world.addEventListener('postStep', () => {
    for (const body of free) {
      if (body.type !== CANNON.Body.DYNAMIC || body.sleepState === CANNON.Body.SLEEPING) {
        free.delete(body);
        continue;
      }
      const extent = bodyMass(body).minExtent;
      if (!body.collisionResponse || !extent ||
          body.position.distanceSquared(body.previousPosition) <= (extent * .5) ** 2 ||
          body.shapes.some(shape => !(shape instanceof CANNON.Box || shape instanceof CANNON.Sphere ||
            shape instanceof CANNON.Cylinder))) continue;
      excluded.clear();
      excluded.add(body);
      target.copy(body.position);
      rotation.copy(body.previousQuaternion);
      body.position.copy(body.previousPosition);
      const { next } = contacts.motion(body, target, rotation, excluded, obstacle =>
        obstacle.type !== CANNON.Body.DYNAMIC && world.broadphase.needBroadphaseCollision(body, obstacle));
      if (next.distanceToSquared(target) > .0025 ** 2) {
        // Stop just inside contact instead of suspending the prop short of it.
        target.sub(next).setLength(.0025);
        next.add(target);
        body.position.copy(next);
        body.aabbNeedsUpdate = true;
      } else {
        body.position.copy(target);
      }
    }
  });
}

export function releaseDynamic(body, { maxLinearSpeed = 6, maxAngularSpeed = 20 } = {}) {
  releasedProps.get(body.world)?.delete(body);
  const values = bodyMass(body);
  body.type = CANNON.Body.DYNAMIC;
  body.allowSleep = values.allowSleep;
  body.wakeUp();
  applyMass(body, values);

  const linearSpeed = body.velocity.length();
  if (linearSpeed > maxLinearSpeed) {
    body.velocity.scale(maxLinearSpeed / linearSpeed, body.velocity);
  }
  const angularSpeed = body.angularVelocity.length();
  if (angularSpeed > maxAngularSpeed) {
    body.angularVelocity.scale(maxAngularSpeed / angularSpeed, body.angularVelocity);
  }
}

const previousQuaternion = new CANNON.Quaternion();
const inversePrevious = new CANNON.Quaternion();
const targetQuaternion = new CANNON.Quaternion();
const deltaQuaternion = new CANNON.Quaternion();

/**
 * Move a kinematic body to a world pose and derive the linear/angular
 * velocity from the pose delta. On release those derived velocities become
 * the dynamic body's throw velocity, so a toss is continuous with the hand.
 */
export function moveKinematic(body, position, quaternion, deltaSeconds) {
  const dt = Math.max(deltaSeconds, 1 / 240);
  const px = body.position.x;
  const py = body.position.y;
  const pz = body.position.z;

  previousQuaternion.copy(body.quaternion);
  body.position.set(position.x, position.y, position.z);
  targetQuaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  body.quaternion.copy(targetQuaternion);
  body.aabbNeedsUpdate = true;

  body.velocity.set((body.position.x - px) / dt, (body.position.y - py) / dt, (body.position.z - pz) / dt);

  inversePrevious.copy(previousQuaternion);
  inversePrevious.conjugate();
  deltaQuaternion.copy(targetQuaternion);
  deltaQuaternion.mult(inversePrevious, deltaQuaternion);
  if (deltaQuaternion.w < 0) {
    deltaQuaternion.set(-deltaQuaternion.x, -deltaQuaternion.y, -deltaQuaternion.z, -deltaQuaternion.w);
  }
  const sinHalf = Math.sqrt(Math.max(0, 1 - deltaQuaternion.w * deltaQuaternion.w));
  if (sinHalf > 1e-6) {
    const angle = 2 * Math.acos(Math.min(1, Math.max(-1, deltaQuaternion.w)));
    const scale = angle / (sinHalf * dt);
    body.angularVelocity.set(deltaQuaternion.x * scale, deltaQuaternion.y * scale, deltaQuaternion.z * scale);
  } else {
    body.angularVelocity.setZero();
  }
}

// Drive velocity before the solver step. Contact normals remove motion into
// an existing obstacle while allowing the grip to slide along or withdraw.
// Pure position servo: the trailing distance is speed / gain, so 48 keeps a
// 2 m/s hand swing within ~4 cm (32 trailed ~6 cm) and 8 m/s matches a throw.
// `carried` bodies (riders resting on the held body, see collectRiders) are
// not obstacles: zeroing the lift into the cheese on a board pinned the board
// until the servo error built up and launched the cheese. Their contacts stay
// in the solver, so the rider is lifted by contact and carried by friction.
export function driveHeldBody(body, position, rotation, contacts, maxSpeed = 8, carried = null) {
  body.velocity.set((position.x - body.position.x) * 48,
    (position.y - body.position.y) * 48, (position.z - body.position.z) * 48);
  const speed = body.velocity.length();
  if (speed > maxSpeed) body.velocity.scale(maxSpeed / speed, body.velocity);
  for (const hit of contacts) {
    const sign = hit.bi === body ? 1 : hit.bj === body ? -1 : 0;
    if (!sign || !hit.enabled || carried?.has(sign > 0 ? hit.bj : hit.bi)) continue;
    const inward = body.velocity.dot(hit.ni);
    if (inward * sign > 0) body.velocity.addScaledVector(-inward, hit.ni, body.velocity);
  }
  body.quaternion.conjugate(inversePrevious);
  targetQuaternion.copy(rotation).mult(inversePrevious, deltaQuaternion);
  const q = deltaQuaternion;
  const sin = Math.hypot(q.x, q.y, q.z);
  const gain = sin ? Math.sign(q.w || 1) * Math.min(14, 64 * Math.atan2(sin, Math.abs(q.w))) / sin : 0;
  body.angularVelocity.set(q.x * gain, q.y * gain, q.z * gain);
  body.wakeUp();
}

export function stepPhysics(world, deltaSeconds) {
  if (!(deltaSeconds > 0)) { return; }
  world.step(PHYSICS_STEP, Math.min(deltaSeconds, 0.05), MAX_SUB_STEPS);
}

export function syncObjectFromBody(body, object3D) {
  object3D.position.set(body.position.x, body.position.y, body.position.z);
  object3D.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
  object3D.updateMatrixWorld(true);
}

export function isOutsideBounds(body, bounds) {
  const p = body.position;
  return (
    !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) ||
    p.x < bounds.minX || p.x > bounds.maxX ||
    p.y < bounds.minY || p.y > bounds.maxY ||
    p.z < bounds.minZ || p.z > bounds.maxZ
  );
}

export function isSleeping(body) {
  return body.sleepState === CANNON.Body.SLEEPING;
}

export function buildBedroomColliders(world) {
  // Pietra bedroom shell (MAPPING.md): interior x[-2.25, 2.25], y[0, 2.70],
  // z[-2.50, 2.50], north wall at -z with the window/door gap.
  const room = {
    minX: -2.25,
    maxX: 2.25,
    minY: 0,
    maxY: 2.7,
    minZ: -2.5,
    maxZ: 2.5
  };

  addStaticBox(world, [4.74, 0.10, 5.24], [0, -0.05, 0]);        // floor slab
  addStaticBox(world, [4.74, 0.10, 5.24], [0, 2.75, 0]);         // ceiling slab
  addStaticBox(world, [0.12, 2.7, 5.0], [-2.31, 1.35, 0]);       // west wall
  addStaticBox(world, [0.12, 2.7, 5.0], [2.31, 1.35, 0]);        // east wall
  addStaticBox(world, [4.74, 2.7, 0.12], [0, 1.35, 2.56]);       // south wall
  // North wall pieces around the window (x[-1.70,-0.30]) and door (x[1.15,2.05]).
  addStaticBox(world, [0.55, 2.7, 0.12], [-1.975, 1.35, -2.56]);
  addStaticBox(world, [1.45, 2.7, 0.12], [0.425, 1.35, -2.56]);
  addStaticBox(world, [0.20, 2.7, 0.12], [2.15, 1.35, -2.56]);
  addStaticBox(world, [1.40, 1.0, 0.12], [-1.0, 0.5, -2.56]);
  addStaticBox(world, [1.40, 0.5, 0.12], [-1.0, 2.45, -2.56]);
  addStaticBox(world, [0.90, 0.6, 0.12], [1.6, 2.4, -2.56]);

  // Bed, desk top/legs, nightstand, dresser and wardrobe (new-room placement).
  addStaticBox(world, [1.19, 0.6, 2.0], [1.15, 0.3, 1.42]);
  addStaticBox(world, [1.5, 0.07, 0.65], [-1.0, 0.735, -2.155]);
  addStaticBox(world, [0.42, 0.7, 0.60], [-1.51, 0.35, -2.16]);
  addStaticBox(world, [0.30, 0.70, 0.60], [-0.30, 0.35, -2.16]);
  addStaticBox(world, [0.5, 0.66, 0.42], [0.3, 0.33, 2.29]);
  addStaticBox(world, [0.83, 0.855, 0.46], [0.55, 0.4275, -2.25]);
  addStaticBox(world, [1.26, 2.09, 0.62], [-0.85, 1.045, 2.19]);

  return room;
}
