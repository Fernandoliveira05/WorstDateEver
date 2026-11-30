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

function kindForImpulse(impulse) {
  if (impulse >= 5.2) return 'punch';
  if (impulse >= 2.3) return 'slap';
  if (impulse >= .75) return 'push';
  return 'tap';
}

export function createNpcPhysicalSystem(THREE, {
  world, group, actors, date, props = [], profile = 'caio', onHaptic = () => {},
  onSocial = () => {}, viewerPosition = () => new THREE.Vector3(), audio = () => {},
  debug = false, debugGroup = null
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
      return original(a, b);
    };
    world.userData.ragdollSelfFilter = true;
  }
  const rigs = new Map();
  const events = [];
  const musclesEnabledDefault = !(typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('ragdollMuscles') === '0');
  const hands = new Map();
  const bodyToProp = new WeakMap();
  const sensors = new Map();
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
    bodyToProp.set(prop.body, prop);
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

  function eligible(character, index) {
    if (!character?.actor?.visible) return false;
    const activity = character.actor.userData.activity ?? '';
    // Locomotion stays animation/navigation driven. The articulated rig is
    // created once the NPC stops and becomes an interaction target, so the
    // physics bodies never have to fight the pathfinder for the root.
    if (index === 0) return activity.startsWith('seated') || activity === 'recoiling';
    if (activity === 'walking' || activity === 'leaving' || activity === 'away') return false;
    return distanceToViewer(character) < 3.8;
  }

  function ensureRig(character, index, { force = false } = {}) {
    if (rigs.has(character)) return rigs.get(character);
    if (force) {
      if (!character?.actor?.visible || distanceToViewer(character) > 7.0) return null;
    } else if (!eligible(character, index)) return null;
    const rig = createRagdollRig(THREE, {
      character, world, profile: profileFor(character, index), rigIndex: index,
      musclesEnabled: musclesEnabledDefault, debug: debuggerView,
      onImpact: payload => handleRigImpact(character, payload)
    });
    if (!rig) return null;
    rigs.set(character, rig);
    debuggerView?.addRig(rig);
    return rig;
  }

  function handleRigImpact(character, { entry, impulse, point, source, sourceMass, other, severity }) {
    const effective = severity ?? impulse;
    const kind = kindForImpulse(effective);
    const dateRig = character === date;
    const side = point && character.actor
      ? Math.sign(temp.copy(point).sub(character.actor.position).x) || 1
      : 1;
    const handId = other?.userData?.hand;
    if (handId) onHaptic(String(handId).replace(/^controller-|^hand-/, ''),
      Math.min(1, impulse / 4.5));
    audio('impact', point, { intensity: Math.min(2.2, impulse), kind, source });
    events.push({ character, rig: character === date ? 'date' : 'guest', part: entry.key,
      point: point.clone(), impulse, severity: effective, kind, source, sourceMass,
      hand: handId ?? null });
    if (events.length > 48) events.shift();
    if (dateRig) {
      onSocial(kind === 'punch' || kind === 'slap' ? 'impact_hard' : 'impact_light',
        Math.min(9, 1 + effective * 1.5), side);
    }
    // Physical motion has already been resolved by the collision solver. No
    // manual impulse is added here: doing so would double-count momentum.
  }

  function handProxy(id) {
    if (hands.has(id)) return hands.get(id);
    const body = new CANNON.Body({
      mass: 5.0,
      type: CANNON.Body.DYNAMIC,
      shape: new CANNON.Sphere(.068),
      linearDamping: .32,
      angularDamping: .92,
      allowSleep: false
    });
    body.collisionFilterGroup = 8;
    body.collisionFilterMask = 2;
    body.position.set(0, -60, 0);
    body.userData = { hand: id, dynamicMass: 5.0 };
    world.addBody(body);
    const hand = { id, body, target: null, previous: null, speed: 0, active: false };
    hands.set(id, hand);
    return hand;
  }

  function handContact(id, point, dt = 1 / 60) {
    const hand = handProxy(id);
    if (!point) {
      hand.target = null;
      hand.previous = null;
      hand.active = false;
      hand.body.position.set(0, -60, 0);
      hand.body.velocity.setZero();
      return null;
    }
    const next = point.clone();
    if (hand.previous) {
      const travel = next.distanceTo(hand.previous);
      const speed = travel / Math.max(.008, Math.min(.12, dt || 1 / 60));
      if (speed > 12) {
        hand.previous = next;
        hand.speed = 0;
        hand.body.position.set(next.x, next.y, next.z);
        hand.body.velocity.setZero();
        return null;
      }
      hand.speed = speed;
      if (travel > .55) {
        hand.body.position.set(next.x, next.y, next.z);
        hand.body.velocity.setZero();
      }
    } else {
      hand.body.position.set(next.x, next.y, next.z);
      hand.body.velocity.setZero();
    }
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
      hand.previousPosition ??= body.position.clone();
      hand.previousPosition.copy(body.position);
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
      const scale = desiredLength > 9 ? 9 / desiredLength : .72;
      body.velocity.x += (desiredX * scale - body.velocity.x) * .55;
      body.velocity.y += (desiredY * scale - body.velocity.y) * .55;
      body.velocity.z += (desiredZ * scale - body.velocity.z) * .55;
      body.angularVelocity.scale(.6, body.angularVelocity);
      body.wakeUp();
    }
    debuggerView?.tickArrows(dt);
  }

  function activateWalkingRig(character) {
    if (rigs.has(character) || !character?.actor?.visible) return null;
    const index = actors.indexOf(character);
    if (index < 0) return null;
    const rig = ensureRig(character, index, { force: true });
    if (!rig) return null;
    character.referenceFrozen = true;
    character.referenceX ??= character.actor.position.x;
    character.referenceZ ??= character.actor.position.z;
    character.referenceYaw ??= character.actor.rotation.y;
    character.physicsOwned = true;
    return rig;
  }

  function activateSensors(dt) {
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
      for (const hand of hands.values()) {
        if (!hand.target || hand.speed < 1.05) continue;
        const previous = hand.previousPosition ?? hand.body.position;
        for (const collider of sensor.colliders) {
          if (segmentSphere(previous, hand.body.position, collider.centre,
            collider.radius + .16, sensorTemp) != null) { activate = true; break; }
        }
        if (activate) break;
      }
      if (!activate) {
        const previous = sensorPrevious;
        const current = sensorCurrent;
        for (const body of world.bodies) {
          const prop = body.userData?.prop;
          if (!prop || prop.owner || prop.broken || prop.cloth) continue;
          if (body.mass < .02 || body.velocity.length() < .9) continue;
          previous.set(body.position.x - body.velocity.x * Math.max(dt, 1 / 120),
            body.position.y - body.velocity.y * Math.max(dt, 1 / 120),
            body.position.z - body.velocity.z * Math.max(dt, 1 / 120));
          current.set(body.position.x, body.position.y, body.position.z);
          for (const collider of sensor.colliders) {
            if (segmentSphere(previous, current, collider.centre,
              collider.radius + .20, sensorTemp) != null) { activate = true; break; }
          }
          if (activate) break;
        }
      }
      if (activate) activateWalkingRig(character);
    }
  }

  function prepare(dt) {
    for (const [index, character] of actors.entries()) ensureRig(character, index);
    detachLeavingRigs();
    updateHands(dt);
    activateSensors(dt);
    for (const rig of rigs.values()) rig.prepare(dt);
  }

  function detachLeavingRigs() {
    for (const [character, rig] of [...rigs]) {
      if (character !== date) continue;
      if (character.actor.userData.activity !== 'leaving') continue;
      if (rig.state === 'ragdoll' || rig.state === 'recovery') continue;
      for (const { constraint } of rig.constraints) world.removeConstraint(constraint);
      if (rig.seatAnchor) {
        if (rig.seatAnchor.attached) world.removeConstraint(rig.seatAnchor.constraint);
        world.removeBody(rig.seatAnchor.anchor);
      }
      for (const entry of rig.entries) world.removeBody(entry.body);
      rig.detached = true;
      rigs.delete(character);
      debuggerView?.removeRig?.(rig);
    }
  }

  function commit(dt) {
    for (const rig of rigs.values()) rig.commit(dt);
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

  function applyImpulse(target, key, impulse, worldPoint = null) {
    const rig = rigFor(target);
    if (!rig) return false;
    return rig.applyImpulse(key, impulse, worldPoint);
  }

  function setMusclesEnabled(enabled, target = date) {
    const rig = rigFor(target);
    return rig ? rig.setMusclesEnabled(enabled) : false;
  }

  function setState(target, next) {
    const rig = rigFor(target);
    return rig ? rig.setState(next) : false;
  }

  function debugSensors() {
    return [...sensors].map(([character, sensor]) => ({
      name: character.actor?.name, rigged: rigs.has(character),
      colliders: sensor.colliders.map(collider => ({
        key: collider.key,
        centre: collider.centre.toArray(),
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
    for (const rig of rigs.values()) {
      for (const { constraint } of rig.constraints) world.removeConstraint(constraint);
      if (rig.seatAnchor) {
        if (rig.seatAnchor.attached) world.removeConstraint(rig.seatAnchor.constraint);
        world.removeBody(rig.seatAnchor.anchor);
      }
      for (const entry of rig.entries) world.removeBody(entry.body);
    }
    rigs.clear();
    for (const hand of hands.values()) world.removeBody(hand.body);
    hands.clear();
    events.length = 0;
    debuggerView?.dispose();
  }

  if (debug) debuggerView?.setEnabled(true);

  return {
    prepare, commit, tick, objectImpact, handContact, applyImpulse,
    setMusclesEnabled, setState, rigFor, debugState, debugSensors, setDebug, dispose,
    get world() { return world; },
    get events() { return events; },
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
