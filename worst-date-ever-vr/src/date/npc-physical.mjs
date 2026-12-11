/**
 * Systemic NPC contact layer for WebXR.
 *
 * Impacts are now resolved by Cannon-es between dynamic NPC rigid bodies,
 * tracked hand proxies and thrown props. This module only orchestrates rigs,
 * hands, emotional reactions, sound and debug data. It never turns an impact
 * into a canned bone animation.
 */
import * as CANNON from 'cannon-es';
import { createRagdollRig, RAGDOLL_LIMITS } from './npc-ragdoll.mjs';
import { createRagdollDebugger } from './npc-ragdoll-debug.mjs';
import { buildImpactEvent } from './impact-event.mjs';

const PROFILES = {
  caio: { sensitivity: .92, patience: 2, tolerance: .30, name: 'Caio' },
  rafa: { sensitivity: 1.08, patience: 2, tolerance: .26, name: 'Rafa' },
  bia: { sensitivity: .86, patience: 3, tolerance: .35, name: 'Bia' },
  luiza: { sensitivity: 1.14, patience: 1, tolerance: .22, name: 'Luiza' },
  guest: { sensitivity: .78, patience: 3, tolerance: .34, name: 'Convidado' },
  staff: { sensitivity: .72, patience: 4, tolerance: .40, name: 'Equipe' }
};

const SENSOR_PARTS = {
  head: { bones: ['Head', 'Neck'], radius: .135 },
  chest: { bones: ['Chest', 'Torso'], radius: .215 },
  abdomen: { bones: ['Abdomen', 'Spine'], radius: .19 },
  hips: { bones: ['Hips', 'Pelvis'], radius: .195 },
  shoulderL: { bones: ['UpperArmL'], radius: .105 },
  shoulderR: { bones: ['UpperArmR'], radius: .105 },
  elbowL: { bones: ['LowerArmL'], radius: .085 },
  elbowR: { bones: ['LowerArmR'], radius: .085 },
  handL: { bones: ['WristL'], radius: .072 },
  handR: { bones: ['WristR'], radius: .072 },
  legL: { bones: ['UpperLegL'], radius: .115 },
  legR: { bones: ['UpperLegR'], radius: .115 },
  kneeL: { bones: ['LowerLegL'], radius: .095 },
  kneeR: { bones: ['LowerLegR'], radius: .095 }
};

function segmentSphere(a, b, centre, radius, out) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = centre.x - a.x, acy = centre.y - a.y, acz = centre.z - a.z;
  const denom = abx * abx + aby * aby + abz * abz;
  const t = denom > 1e-8 ? Math.max(0, Math.min(1,
    (acx * abx + acy * aby + acz * abz) / denom)) : 0;
  const x = a.x + abx * t, y = a.y + aby * t, z = a.z + abz * t;
  const dx = x - centre.x, dy = y - centre.y, dz = z - centre.z;
  if (dx * dx + dy * dy + dz * dz > radius * radius) return null;
  out.set(x, y, z);
  return t;
}

export function handImpactKind(speed) {
  if (!Number.isFinite(speed) || speed < 1.15) return null;
  if (speed < 2.2) return 'tap';
  if (speed < 4.2) return 'push';
  if (speed < 6.8) return 'slap';
  return 'punch';
}

export function objectImpactKind(speed, mass) {
  const impulse = Math.max(0, speed) * Math.max(.01, mass);
  if (impulse < .35) return null;
  if (impulse < 1.1) return 'tap';
  if (impulse < 2.8) return 'push';
  if (impulse < 5.4) return 'slap';
  return 'punch';
}

/**
 * Drive speed limit for a tracked-hand proxy. The proxy is a dynamic body so
 * the solver can resolve it against the ragdoll, but it must never move much
 * faster than the real hand: a hand resting on an NPC used to be pushed out by
 * the contact and pulled back at up to 9 m/s, hammering the limb it rested on
 * (registered as pushes/slaps, which made the date leave).
 */
export function handDriveLimit(trackedSpeed) {
  const speed = Number.isFinite(trackedSpeed) ? Math.max(0, trackedSpeed) : 0;
  return Math.min(9, Math.max(HAND_DRIVE_FLOOR, speed * 1.6));
}
const HAND_DRIVE_FLOOR = .8;

/**
 * Hysteresis for a hand near a rig: the rig is created on contact and kept
 * while the hand stays within this margin of any body part, so a hand
 * hovering or resting at the edge of the contact zone cannot create and
 * destroy a rig several times a second.
 */
export const HAND_KEEPALIVE_MARGIN = .09;

export function handNearSensor(handPosition, centre, radius, margin = HAND_KEEPALIVE_MARGIN) {
  const dx = handPosition.x - centre.x, dy = handPosition.y - centre.y, dz = handPosition.z - centre.z;
  const reach = radius + .068 + margin;
  return dx * dx + dy * dy + dz * dz <= reach * reach;
}

function kindForImpulse(impulse) {
  if (impulse >= 5.2) return 'punch';
  if (impulse >= 2.3) return 'slap';
  if (impulse >= .75) return 'push';
  return 'tap';
}

export function createNpcPhysicalSystem(THREE, {
  world, group, actors, date, props = [], profile = 'caio', onHaptic = () => {},
  onSocial = () => {}, viewerPosition = () => new THREE.Vector3(), audio = () => {},
  onRagdollSound = () => {}, debug = false, debugGroup = null
}) {
  world ??= new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = Math.max(world.solver.iterations, 16);
  // Active/seated poses follow the authored reference closely; self-collision
  // there only fights the pose. Once the actor is displaced or knocked over,
  // non-adjacent body parts collide so limbs cannot merge into the torso.
  if (!world.userData) world.userData = {};
  if (!world.userData.ragdollSelfFilter) {
    const original = world.broadphase.needBroadphaseCollision.bind(world.broadphase);
    world.broadphase.needBroadphaseCollision = function needBroadphaseCollision(a, b) {
      const rigA = a.userData?.ragdollRig;
      const rigB = b.userData?.ragdollRig;
      if (rigA && rigA === rigB && (rigA.state === 'active' || rigA.state === 'seated')) {
        return false;
      }
      // A seated actor rests *through* its own chair: the muscle controller
      // pulls the thigh/pelvis bodies to the seated reference (which sits just
      // inside the seat pad) while the pad's collider pushes them back out, a
      // fight that jitters the body and used to trip the ragdoll instability
      // threshold on the sit transition. Skip the pair while the actor is
      // seated and settled; collision resumes as soon as it ragdolls (a slap
      // or a thrown prop), so a knocked-over body still lands on the chair.
      const rig = rigA ?? rigB;
      const seat = rigA ? b.userData : a.userData;
      if (rig && seat?.seatCollider && rig.seated &&
        (rig.state === 'active' || rig.state === 'seated')) {
        // A live thrown chair is still a weapon: only a resting/occupied seat
        // is ignored, never a released prop flying at the NPC.
        if (!seat.prop || seat.prop.releasedAt == null) return false;
      }
      return original(a, b);
    };
    world.userData.ragdollSelfFilter = true;
  }
  const rigs = new Map();
  const events = [];
  const musclesEnabledDefault = !(typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('ragdollMuscles') === '0');
  const hands = new Map();
  const sensors = new Map();
  const returns = new Map();
  const sensorTemp = new THREE.Vector3();
  const sensorPrevious = new THREE.Vector3();
  const sensorCurrent = new THREE.Vector3();

  for (const [index, character] of actors.entries()) {
    if (!character?.bones) continue;
    const colliders = [];
    for (const [key, definition] of Object.entries(SENSOR_PARTS)) {
      const bone = definition.bones.map(name => character.bones[name]).find(Boolean);
      if (!bone) continue;
      colliders.push({ key, bone, radius: definition.radius,
        centre: new THREE.Vector3(), ready: false });
    }
    if (colliders.length) sensors.set(character, { index, colliders });
  }
  const viewer = new THREE.Vector3();
  const temp = new THREE.Vector3();
  const debuggerView = (debug || /ragdoll/i.test(
    typeof location !== 'undefined' ? new URLSearchParams(location.search).get('debug') ?? '' : ''))
    ? createRagdollDebugger(THREE, debugGroup ?? group) : null;

  for (const prop of props) {
    if (!prop?.body) continue;
    prop.body.userData = { ...(prop.body.userData ?? {}), prop };
  }

  const profileFor = (character, index) => {
    const id = index === 0 ? (profile in PROFILES ? profile : 'caio') : 'guest';
    return PROFILES[id] ?? PROFILES.guest;
  };

  function distanceToViewer(character) {
    if (!viewerPosition) return 0;
    viewer.copy(viewerPosition());
    return viewer.distanceTo(character.actor.position);
  }

  function ensureRig(character, index) {
    if (rigs.has(character)) return rigs.get(character);
    if (!character?.actor?.visible || distanceToViewer(character) > 7) return null;
    const rig = createRagdollRig(THREE, {
      character, world, profile: profileFor(character, index), rigIndex: index,
      musclesEnabled: musclesEnabledDefault, debug: debuggerView,
      onImpact: payload => handleRigImpact(character, payload),
      onRagdollSound: payload => onRagdollSound(character, payload)
    });
    if (!rig) return null;
    rigs.set(character, rig);
    debuggerView?.addRig(rig);
    return rig;
  }

  function handleRigImpact(character, { rig, entry, impulse, point, source, sourceMass, other, severity, direction, speed }) {
    const effective = severity ?? impulse;
    const kind = kindForImpulse(effective);
    const dateRig = character === date;
    const handId = other?.userData?.hand;
    const prop = other?.userData?.prop;
    const actorQuaternion = character.actor.getWorldQuaternion(new THREE.Quaternion());
    const impact = buildImpactEvent({
      t: world.time,
      prop,
      objectId: handId ? String(handId) : (prop?.id != null ? String(prop.id) : null),
      mass: sourceMass ?? prop?.body?.mass,
      speed: Number.isFinite(speed) ? speed
        : (direction ? Math.hypot(direction.x, direction.y, direction.z) : 0),
      impulse,
      worldDir: direction,
      actorQuaternion: { x: actorQuaternion.x, y: actorQuaternion.y, z: actorQuaternion.z, w: actorQuaternion.w },
      part: entry.key,
      bone: entry.bone?.name ?? entry.key,
      point,
      rawSeverity: effective,
      source,
      actorState: rig?.state ?? 'active',
      actor: dateRig ? 'date' : 'guest',
      kind
    });
    if (handId) onHaptic(String(handId).replace(/^controller-|^hand-/, ''),
      Math.min(1, impulse / 4.5));
    // The authoritative event is what reaches audio now: region + severity pick
    // the flesh bank and gain, and the hit point is a three.js vector so the
    // HRTF path never trips over a cannon vec3. No speed/intensity guess.
    audio('impact', new THREE.Vector3(point.x, point.y, point.z), { event: impact });
    events.push({ character, rig: character === date ? 'date' : 'guest', part: entry.key,
      point: point.clone(), impulse, severity: effective, kind, source, sourceMass,
      hand: handId ?? null, event: impact });
    if (events.length > 48) events.shift();
    if (dateRig) {
      // The side is actor-local (impact.localDir), never the world X sign.
      onSocial(kind === 'punch' || kind === 'slap' ? 'impact_hard' : 'impact_light',
        Math.min(9, 1 + effective * 1.5), impact.localDir, impact);
    }
    // Physical motion has already been resolved by the collision solver. No
    // manual impulse is added here: doing so would double-count momentum.
  }

  function handProxy(id) {
    if (hands.has(id)) return hands.get(id);
    const body = new CANNON.Body({
      mass: 1.0,
      type: CANNON.Body.DYNAMIC,
      shape: new CANNON.Sphere(.068),
      linearDamping: .32,
      angularDamping: .92,
      allowSleep: false
    });
    body.collisionFilterGroup = 8;
    body.collisionFilterMask = 2;
    body.position.set(0, -60, 0);
    body.userData = { hand: id, dynamicMass: 1.0 };
    world.addBody(body);
    const hand = { id, body, target: null, previous: null, speed: 0, active: false };
    hands.set(id, hand);
    return hand;
  }

  function handContact(id, point, dt = 1 / 60) {
    const hand = point ? handProxy(id) : hands.get(id);
    if (!hand) return null;
    if (!point) {
      hand.target = null;
      hand.previous = null;
      hand.active = false;
      hand.speed = 0;
      hand.body.userData.trackedSpeed = 0;
      hand.sweepPending = false;
      hand.body.position.set(0, -60, 0);
      hand.body.velocity.setZero();
      return null;
    }
    const next = point.clone();
    if (hand.previous) {
      const travel = next.distanceTo(hand.previous);
      const speed = travel / Math.max(.008, Math.min(.12, dt || 1 / 60));
      if (speed > 12 || travel > .55) {
        hand.previous = next;
        hand.target = next;
        hand.speed = 0;
        hand.body.userData.trackedSpeed = 0;
        hand.sweepPending = false;
        hand.body.position.set(next.x, next.y, next.z);
        hand.body.velocity.setZero();
        return null;
      }
      hand.speed = speed;
      hand.body.userData.trackedSpeed = speed;
    } else {
      hand.body.position.set(next.x, next.y, next.z);
      hand.body.velocity.setZero();
    }
    hand.sweepStart = hand.previous;
    hand.sweepPending = Boolean(hand.previous);
    hand.previous = next;
    hand.target = next;
    hand.active = true;
    return handImpactKind(hand.speed);
  }

  function updateHands(dt) {
    const safe = Math.max(1 / 120, Math.min(.05, dt));
    for (const hand of hands.values()) {
      const body = hand.body;
      if (!hand.target) continue;
      body.force.y += body.mass * 9.82;
      const dx = hand.target.x - body.position.x;
      const dy = hand.target.y - body.position.y;
      const dz = hand.target.z - body.position.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > .55) {
        body.position.set(hand.target.x, hand.target.y, hand.target.z);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.aabbNeedsUpdate = true;
        continue;
      }
      const desiredX = dx / safe;
      const desiredY = dy / safe;
      const desiredZ = dz / safe;
      const desiredLength = Math.hypot(desiredX, desiredY, desiredZ);
      const limit = handDriveLimit(hand.speed);
      const scale = desiredLength * .72 > limit ? limit / desiredLength : .72;
      body.velocity.x += (desiredX * scale - body.velocity.x) * .55;
      body.velocity.y += (desiredY * scale - body.velocity.y) * .55;
      body.velocity.z += (desiredZ * scale - body.velocity.z) * .55;
      body.angularVelocity.scale(.6, body.angularVelocity);
      body.wakeUp();
    }
    debuggerView?.tickArrows(dt);
  }

  function activateRig(character) {
    if (rigs.has(character) || !character?.actor?.visible) return null;
    const index = actors.indexOf(character);
    if (index < 0) return null;
    const rig = ensureRig(character, index);
    if (!rig) return null;
    returns.delete(character);
    rig.pose = [character.actor, ...rig.entries.map(entry => entry.bone)].map(node => ({
      node, position: node.position.clone(), rotation: node.quaternion.clone()
    }));
    rig.startedAt = world.time;
    character.referenceFrozen = true;
    character.referenceX ??= character.actor.position.x;
    character.referenceZ ??= character.actor.position.z;
    character.referenceYaw ??= character.actor.rotation.y;
    character.physicsOwned = true;
    return rig;
  }

  function activateSensors(dt) {
    const activeHands = [...hands.values()].filter(hand => hand.active);
    // Light props (a .008 kg strawberry, a biscuit, a napkin) must also wake
    // the rig: the old speed×mass ≥ .35 gate meant they never did. A thrown
    // prop only counts inside its post-release window; a held prop swung into
    // the body counts too (source "held").
    const sweptProps = props.filter(prop => {
      if (!prop.body || prop.broken || prop.cloth) return false;
      if (prop.owner) return prop.body.velocity.length() >= 1.0;
      return prop.releasedAt != null && world.time <= prop.npcImpactUntil &&
        prop.body.velocity.length() >= .9;
    });
    if (!activeHands.length && !sweptProps.length && !debuggerView) return;
    for (const [character, sensor] of sensors) {
      if (rigs.has(character) || !character.actor.visible) continue;
      if (distanceToViewer(character) > 7.0) continue;
      for (const collider of sensor.colliders) {
        collider.bone.getWorldPosition(collider.centre);
        collider.ready = true;
      }
      // A fast hand or thrown prop gets a physical rig before the solver step.
      // The sensor never applies the impulse itself: once the rig exists, the
      // real hand proxy/prop collides with it in the same world step.
      let activate = false;
      for (const hand of activeHands) {
        const fastSweep = hand.sweepPending && hand.sweepStart &&
          handImpactKind(hand.speed);
        for (const collider of sensor.colliders) {
          const hit = fastSweep ?
            segmentSphere(hand.sweepStart, hand.target, collider.centre,
              collider.radius + .068, sensorTemp) != null :
            hand.sweepPending && hand.speed > .015 &&
              hand.body.position.distanceTo(collider.centre) < collider.radius + .055;
          if (hit) { activate = true; break; }
        }
        if (activate) break;
      }
      if (!activate) {
        const previous = sensorPrevious;
        const current = sensorCurrent;
        for (const { body } of sweptProps) {
          previous.copy(body.position);
          current.copy(previous).addScaledVector(body.velocity, dt);
          for (const collider of sensor.colliders) {
            if (segmentSphere(previous, current, collider.centre,
              collider.radius + body.boundingRadius, sensorTemp) != null) { activate = true; break; }
          }
          if (activate) break;
        }
      }
      if (activate) activateRig(character);
    }
  }

  function prepare(dt) {
    for (const [character, rig] of rigs) {
      if (!character.actor.visible ||
        (character === date && character.actor.userData.activity === 'leaving')) {
        detach(character, rig);
      }
    }
    updateHands(dt);
    activateSensors(dt);
    for (const hand of hands.values()) hand.sweepPending = false;
    for (const rig of rigs.values()) rig.prepare(dt);
  }

  function detach(character, rig) {
    // The rig removes its own bodies, constraints (including the hard joint
    // limits) and its per-substep force hook.
    rig.dispose();
    rigs.delete(character);
    debuggerView?.removeRig?.(rig);
    character.referenceFrozen = false;
    character.physicsOwned = false;
  }

  // Animation clips often key rotation only. Restore the sampled local translations
  // too, before the mixer samples another frame, or solver offsets accumulate.
  function restoreAnimation() {
    for (const collection of [rigs, returns]) {
      for (const { pose } of collection.values()) {
        for (const { node, position, rotation } of pose) {
          node.position.copy(position);
          node.quaternion.copy(rotation);
        }
      }
    }
  }

  function samplePose(pose) {
    for (const part of pose) {
      part.position.copy(part.node.position);
      part.rotation.copy(part.node.quaternion);
    }
  }

  function commit(dt) {
    // Cannon emits collide on first contact only. Keep the pose compliant
    // while a tracked hand continues pressing against the same limb.
    for (const contact of world.contacts) {
      const hand = contact.bi.userData?.hand ? contact.bi : contact.bj;
      if (!hands.get(hand.userData?.hand)?.active) continue;
      const limb = hand === contact.bi ? contact.bj : contact.bi;
      if (limb.userData?.ragdollRig) limb.userData.ragdollRig.lastContactAt = world.time;
    }
    // A hand still hovering at the body keeps its rig (see HAND_KEEPALIVE_MARGIN).
    const nearHands = [...hands.values()].filter(hand => hand.active && hand.target);
    if (nearHands.length) {
      for (const [character, rig] of rigs) {
        const sensor = sensors.get(character);
        if (!sensor) continue;
        const near = sensor.colliders.some(collider => {
          collider.bone.getWorldPosition(collider.centre);
          return nearHands.some(hand => handNearSensor(hand.target, collider.centre, collider.radius));
        });
        if (near) rig.lastContactAt = world.time;
      }
    }
    for (const [character, handoff] of returns) {
      samplePose(handoff.pose);
      handoff.elapsed += dt;
      const t = Math.min(1, handoff.elapsed / .4);
      const weight = 1 - t * t * (3 - 2 * t);
      for (const part of handoff.pose) {
        part.node.position.lerp(part.fromPosition, weight);
        part.node.quaternion.slerp(part.fromRotation, weight);
      }
      if (t === 1) returns.delete(character);
    }
    for (const [character, rig] of rigs) {
      if (!character.actor.visible) {
        detach(character, rig);
        continue;
      }
      samplePose(rig.pose);
      rig.commit(dt);
      // A settled active/seated body hands back to animation after a quiet
      // window. A downed body does the same once its hold expires: the rig
      // raises `releaseRequested` when the knockdown deadline has passed and
      // the body cannot get up, and the blend-out hands the pose back to
      // animation (the get-up clip itself is the reaction machine's job).
      const settled = ['active', 'seated'].includes(rig.state) &&
        world.time - Math.max(rig.startedAt, rig.lastImpact?.at ?? 0,
          rig.lastContactAt ?? 0) >= .35;
      if (rig.diagnostic || (!settled && !rig.releaseRequested)) continue;
      for (const part of rig.pose) {
        part.fromPosition = part.node.position.clone();
        part.fromRotation = part.node.quaternion.clone();
      }
      returns.set(character, { pose: rig.pose, elapsed: 0 });
      detach(character, rig);
    }
  }

  function tick(dt) {
    prepare(dt);
    commit(dt);
  }

  /**
   * Compatibility entry point for old sensor-based callers. With the
   * articulated backend the solver already owns momentum transfer, so this
   * records/classifies the impact without applying a second impulse.
   */
  function objectImpact(prop, speed, point) {
    if (!prop?.body || prop.owner || prop.broken || prop.cloth) return null;
    const kind = objectImpactKind(speed, prop.body.mass ?? .2);
    if (!kind) return null;
    let nearest = null;
    let distance = Infinity;
    for (const rig of rigs.values()) {
      for (const entry of rig.entries) {
        const dx = entry.body.position.x - point.x;
        const dy = entry.body.position.y - point.y;
        const dz = entry.body.position.z - point.z;
        const current = dx * dx + dy * dy + dz * dz;
        if (current < distance) { distance = current; nearest = { rig, entry }; }
      }
    }
    if (!nearest) return null;
    const impulse = Math.max(0, speed) * Math.max(.05, prop.body.mass ?? .2);
    events.push({ character: nearest.rig.character, part: nearest.entry.key,
      point: point.clone(), impulse, kind, source: 'object' });
    return { actor: nearest.rig.character, part: nearest.entry.key, group: nearest.entry.spec.joint,
      kind, intensity: Math.min(2.2, impulse) };
  }

  function rigFor(target) {
    if (rigs.has(target)) return rigs.get(target);
    if (typeof target === 'number') return rigs.get(actors[target]) ?? null;
    return null;
  }

  function diagnosticRig(target = 0) {
    const character = typeof target === 'number' ? actors[target] : target;
    const rig = rigFor(character) ?? activateRig(character);
    if (rig) rig.diagnostic = true;
    return rig;
  }

  function applyImpulse(target, key, impulse, worldPoint = null) {
    const rig = diagnosticRig(target);
    if (!rig) return false;
    return rig.applyImpulse(key, impulse, worldPoint);
  }

  function setMusclesEnabled(enabled, target = date) {
    const rig = diagnosticRig(target);
    return rig ? rig.setMusclesEnabled(enabled) : false;
  }

  // The reaction machine's knockdown. Unlike setState() this is not a
  // diagnostic: the rig keeps its normal hand-back, the body stays down until
  // releaseKnockdown(), then the pose blends back to animation.
  function knockDown(target = date) {
    const character = typeof target === 'number' ? actors[target] : target;
    const rig = rigFor(character) ?? activateRig(character);
    return rig ? rig.knockDown() : false;
  }

  function releaseKnockdown(target = date) {
    const rig = rigFor(target);
    return rig ? rig.releaseKnockdown() : false;
  }

  function setState(target, next) {
    const rig = diagnosticRig(target);
    return rig ? rig.setState(next) : false;
  }

  function debugSensors() {
    return [...sensors].map(([character, sensor]) => ({
      name: character.actor?.name, rigged: rigs.has(character),
      colliders: sensor.colliders.map(collider => ({
        key: collider.key,
        centre: collider.bone.getWorldPosition(collider.centre).toArray(),
        radius: collider.radius
      }))
    }));
  }

  function debugState() {
    return {
      enabled: Boolean(debuggerView?.enabled),
      rigs: [...rigs.values()].map(rig => rig.snapshot()),
      hands: [...hands.values()].map(hand => ({
        id: hand.id, active: hand.active,
        position: [hand.body.position.x, hand.body.position.y, hand.body.position.z],
        speed: hand.speed
      })),
      contacts: events.slice(-8).map(event => ({
        part: event.part, impulse: event.impulse, kind: event.kind, source: event.source
      }))
    };
  }

  function setDebug(enabled) {
    return debuggerView ? debuggerView.setEnabled(enabled) : false;
  }

  function dispose() {
    for (const rig of rigs.values()) rig.dispose();
    rigs.clear();
    for (const hand of hands.values()) world.removeBody(hand.body);
    hands.clear();
    events.length = 0;
    debuggerView?.dispose();
  }

  if (debug) debuggerView?.setEnabled(true);

  return {
    restoreAnimation, prepare, commit, tick, diagnosticRig, objectImpact, handContact, applyImpulse,
    setMusclesEnabled, setState, knockDown, releaseKnockdown, rigFor, debugState, debugSensors, setDebug, dispose,
    get world() { return world; },
    get events() { return events; },
    get impacts() { return events.map(entry => entry.event).filter(Boolean); },
    get rigs() { return rigs; },
    get hands() { return hands; },
    get debugger() { return debuggerView; },
    get limits() { return RAGDOLL_LIMITS; },
    get colliders() {
      return [...rigs.values()].flatMap(rig => rig.entries.map(entry => ({
        actor: rig.character, bone: entry.bone, key: entry.key, body: entry.body,
        radius: entry.spec.radius ?? .08
      })));
    }
  };
}
