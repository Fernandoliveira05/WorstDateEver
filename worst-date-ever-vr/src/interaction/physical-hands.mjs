import { Body, Box, Constraint, Vec3 } from 'cannon-es';
import { clampMagnitude, driveBody, guardMotion } from './body-drive.mjs';
import { trackPoseVelocity } from './grab-motion.mjs';

const RECOVERY_DISTANCE = .35;
const STUCK_SECONDS = .5;
const TRACKING_TIMEOUT = .18;

export function createPhysicalHands(world, contacts, { prepareBody, profile, forceScale = 1 } = {}) {
  const hands = new Map();
  const handBodies = new Set();
  // Linear drive: critically damped (velocity gain 25/s, damping 100/s; 0.83
  // per 1/120 s step) with the tracked hand velocity as feedforward, so the
  // proxy keeps up with a fast swing. The error-driven part is capped at
  // 0.5 m/s (maxCorrection) so a hand pushed into a wall presses gently and
  // rests without jitter. The angular drive keeps its soft gains: a stiff one
  // fights the wall contact torque and makes the resting hand chatter.
  const limits = { gain: 2500, damping: 100, angularGain: 215, angularDamping: 28,
    maxForce: 55 * forceScale, maxTorque: 4 * forceScale, maxSpeed: 8, maxSpin: 16, gravity: world.gravity,
    maxCorrection: .5 };

  function remove(hand) {
    for (const constraint of hand.ignored.values()) world.removeConstraint(constraint);
    world.removeBody(hand.body);
    hands.delete(hand.side);
    handBodies.delete(hand.body);
  }

  function setPose(id, position, rotation, time, origin, { open = true } = {}) {
    const side = id.endsWith('left') ? 'left' : 'right';
    let hand = hands.get(side);
    if (hand && hand.id !== id) {
      remove(hand);
      hand = null;
    }
    if (!hand) {
      const body = new Body({ mass: profile?.modules.PhysicsBody.mass ?? .38, allowSleep: false,
        position: new Vec3().copy(origin ?? position), quaternion: rotation });
      body.addShape(new Box(new Vec3(.035, .021, .044)), new Vec3(0, 0, -.044));
      body.addShape(new Box(new Vec3(.032, .014, .035)), new Vec3(-.002, 0, -.106));
      body.addShape(new Box(new Vec3(.014, .016, .028)), new Vec3(.038, side === 'left' ? -.009 : .009, -.055));
      prepareBody?.(body, side);
      body.userData = { ...body.userData, hand: side, interactionId: id };
      const start = contacts.motion(body, position, rotation, new Set([body, ...handBodies]));
      body.position.copy(start.next);
      body.quaternion.copy(start.rotation);
      if (contacts.overlaps(body, new Set([body, ...handBodies]), .008)) return null;
      body.previousPosition.copy(body.position);
      body.interpolatedPosition.copy(body.position);
      world.addBody(body);
      hand = { id, side, body, age: 0, stuck: 0, recoveryIn: 0, position: position.clone(), rotation: rotation.clone(),
        open, time, ignored: new Map(), sample: null };
      hand.clipProbes = (points, includeMovable = false) => contacts.particles(
        points[0].clone().copy(body.position), points, handBodies, obstacle => includeMovable || obstacle.type === Body.STATIC);
      hands.set(side, hand);
      handBodies.add(body);
    } else {
      const delta = time - hand.time;
      if (delta > 0) hand.sample = trackPoseVelocity(hand, position, rotation, delta);
      hand.position.copy(position);
      hand.rotation.copy(rotation);
      Object.assign(hand, { open, time, age: 0 });
    }
    return hand;
  }

  function get(id) {
    const hand = hands.get(id.endsWith('left') ? 'left' : 'right');
    return hand?.id === id ? hand : null;
  }

  // Empty constraint excludes just this hand/object pair from Cannon's
  // narrow phase. Other bodies, including the off hand, still collide.
  function ignore(hand, bodies) {
    if (!hand) return;
    for (const [body, constraint] of hand.ignored) {
      if (bodies.includes(body) || contacts.overlaps(hand.body, new Set([hand.body]), .002, item => item === body))
        continue;
      world.removeConstraint(constraint);
      hand.ignored.delete(body);
    }
    for (const body of bodies) {
      if (hand.ignored.has(body)) continue;
      const constraint = new Constraint(hand.body, body, { collideConnected: false, wakeUpBodies: false });
      constraint.update = () => {};
      world.addConstraint(constraint);
      hand.ignored.set(body, constraint);
    }
  }

  function step(dt, gripFor) {
    for (const hand of hands.values()) {
      hand.age += dt;
      if (hand.age > TRACKING_TIMEOUT) { remove(hand); continue; }
      const { body } = hand;
      const grip = gripFor(hand.id);
      ignore(hand, grip?.ignore ?? []);
      const exclusions = new Set([body, ...hand.ignored.keys()]);
      const target = grip?.position ?? hand.position;
      const rotation = grip?.rotation ?? hand.rotation;
      const distance = body.position.distanceTo(target);
      hand.stuck = distance > .12 && body.velocity.lengthSquared() < .25 ? hand.stuck + dt : 0;
      hand.recoveryIn -= dt;
      if (!grip && hand.recoveryIn <= 0 && (distance > RECOVERY_DISTANCE || hand.stuck >= STUCK_SECONDS)) {
        hand.recoveryIn = .07;
        const safe = contacts.motion(body, target, rotation, exclusions);
        if (safe.next.distanceToSquared(target) < .002 ** 2 && safe.rotation.angleTo(rotation) < .02) {
          body.position.copy(safe.next);
          body.quaternion.copy(safe.rotation);
          body.previousPosition.copy(body.position);
          body.previousQuaternion.copy(body.quaternion);
          body.velocity.setZero();
          body.angularVelocity.setZero();
          body.updateInertiaWorld(true);
          body.aabbNeedsUpdate = true;
          hand.stuck = 0;
          hand.sample = null;
        }
      }
      const velocity = hand.sample && distance < .14 ? hand.sample.linear : Vec3.ZERO;
      driveBody(body, target, rotation, { ...limits, velocity, angularVelocity: hand.sample?.angular ?? Vec3.ZERO });
      clampMagnitude(body.velocity, limits.maxSpeed);
      clampMagnitude(body.angularVelocity, limits.maxSpin);
      guardMotion(body, dt, world.gravity,
        (next, facing) => contacts.motion(body, next, facing, exclusions, obstacle => obstacle.type !== Body.DYNAMIC));
    }
  }

  return { get, setPose, step, handBodies,
    clear() { for (const hand of hands.values()) remove(hand); } };
}
