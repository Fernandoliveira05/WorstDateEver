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
  const rigs = new Map();
  const events = [];
  const musclesEnabledDefault = !(typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('ragdollMuscles') === '0');
  const hands = new Map();
  const bodyToProp = new WeakMap();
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

  function ensureRig(character, index) {
    if (rigs.has(character)) return rigs.get(character);
    if (!eligible(character, index)) return null;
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

  function handleRigImpact(character, { entry, impulse, point, source, sourceMass, other }) {
    const kind = kindForImpulse(impulse);
    const dateRig = character === date;
    const side = point && character.actor
      ? Math.sign(temp.copy(point).sub(character.actor.position).x) || 1
      : 1;
    const handId = other?.userData?.hand;
    if (handId) onHaptic(String(handId).replace(/^controller-|^hand-/, ''),
      Math.min(1, impulse / 4.5));
    audio('impact', point, { intensity: Math.min(2.2, impulse), kind, source });
    events.push({ character, rig: character === date ? 'date' : 'guest', part: entry.key,
      point: point.clone(), impulse, kind, source, sourceMass, hand: handId ?? null });
    if (events.length > 48) events.shift();
    if (dateRig) {
      onSocial(kind === 'punch' || kind === 'slap' ? 'impact_hard' : 'impact_light',
        Math.min(9, 1 + impulse * 1.5), side);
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

  function prepare(dt) {
    for (const [index, character] of actors.entries()) ensureRig(character, index);
    detachLeavingRigs();
    updateHands(dt);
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
    setMusclesEnabled, setState, rigFor, debugState, setDebug, dispose,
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
