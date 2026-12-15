/**
 * Systemic NPC contact layer for WebXR.
 *
 * Impacts are now resolved by Cannon-es between dynamic NPC rigid bodies,
 * tracked hand proxies and thrown props. This module only orchestrates rigs,
 * hands, emotional reactions, sound and debug data. It never turns an impact
 * into a canned bone animation.
 */
import * as CANNON from 'cannon-es';
import { createRagdollRig, RAGDOLL_LIMITS, RAGDOLL_PART_GEOMETRY } from './npc-ragdoll.mjs';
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
  head: { part: 'head', bones: ['Head', 'Neck'], radius: .135 },
  chest: { part: 'chest', bones: ['Chest', 'Torso'], radius: .215 },
  // No separate ragdoll torso collider between chest and pelvis; keep a
  // live-bone abdomen sensor bridging the gap.
  abdomen: { bones: ['Abdomen', 'Torso', 'Spine'], radius: .19 },
  hips: { part: 'pelvis', bones: ['Hips', 'Pelvis'], radius: .195 },
  shoulderL: { part: 'upperArmL', bones: ['UpperArmL'], radius: .105 },
  shoulderR: { part: 'upperArmR', bones: ['UpperArmR'], radius: .105 },
  elbowL: { part: 'lowerArmL', bones: ['LowerArmL'], radius: .085 },
  elbowR: { part: 'lowerArmR', bones: ['LowerArmR'], radius: .085 },
  handL: { part: 'handL', bones: ['WristL'], radius: .072 },
  handR: { part: 'handR', bones: ['WristR'], radius: .072 },
  legL: { part: 'thighL', bones: ['UpperLegL'], radius: .115 },
  legR: { part: 'thighR', bones: ['UpperLegR'], radius: .115 },
  kneeL: { part: 'shinL', bones: ['LowerLegL'], radius: .095 },
  kneeR: { part: 'shinR', bones: ['LowerLegR'], radius: .095 },
  footL: { part: 'footL', bones: ['FootL'], radius: .085 },
  footR: { part: 'footR', bones: ['FootR'], radius: .085 }
};

// --- Continuous (swept) prop-vs-ragdoll collision -----------------------
// Fast light props (strawberry at 14 m/s, papaya at 8 m/s) can cross an
// entire chest box or graze the head between two 1/72 s solver steps, so the
// discrete narrowphase either never sees the front face or reports a
// separating contact with a negative normal velocity. Before the world step,
// rewind such a prop to the exact time-of-impact against the live ragdoll
// collider so the solver itself resolves the hit with the right normal/speed.
const IDENTITY_QUAT = new CANNON.Quaternion();

function bodyShapeDescriptors(body) {
  const descriptors = [];
  for (let index = 0; index < body.shapes.length; index++) {
    const shape = body.shapes[index];
    const offset = body.shapeOffsets?.[index];
    const orientation = body.shapeOrientations?.[index] ?? IDENTITY_QUAT;
    const centre = body.quaternion.vmult(offset ?? ZERO_VEC3).vadd(body.position);
    const quat = body.quaternion.mult(orientation, new CANNON.Quaternion());
    const axes = [new CANNON.Vec3(1, 0, 0), new CANNON.Vec3(0, 1, 0), new CANNON.Vec3(0, 0, 1)]
      .map(axis => quat.vmult(axis));
    if (shape instanceof CANNON.Sphere) {
      descriptors.push({ kind: 'sphere', radius: shape.radius, radiusMax: shape.radius,
        centre, axes: null, half: null });
    } else if (shape instanceof CANNON.Box) {
      const h = shape.halfExtents;
      descriptors.push({ kind: 'box', half: [h.x, h.y, h.z],
        radiusMax: Math.hypot(h.x, h.y, h.z), centre, axes });
    } else if (shape instanceof CANNON.Cylinder) {
      const radius = Math.max(shape.radiusTop ?? 0, shape.radiusBottom ?? 0) || .05;
      const half = [radius, (shape.height ?? radius * 2) / 2, radius];
      descriptors.push({ kind: 'box', half, radiusMax: Math.hypot(half[0], half[1], half[2]),
        centre, axes });
    } else {
      const radius = shape.boundingSphereRadius ?? .05;
      descriptors.push({ kind: 'sphere', radius, radiusMax: radius, centre, axes: null, half: null });
    }
  }
  return descriptors;
}
const ZERO_VEC3 = new CANNON.Vec3(0, 0, 0);

function sphereBoxOverlap(sphere, box) {
  const dx = sphere.centre.x - box.centre.x;
  const dy = sphere.centre.y - box.centre.y;
  const dz = sphere.centre.z - box.centre.z;
  let ox = 0, oy = 0, oz = 0;
  for (let i = 0; i < 3; i++) {
    const axis = box.axes[i];
    const local = dx * axis.x + dy * axis.y + dz * axis.z;
    const clamped = Math.max(-box.half[i], Math.min(box.half[i], local)) - local;
    ox += axis.x * clamped; oy += axis.y * clamped; oz += axis.z * clamped;
  }
  const cx = dx + ox, cy = dy + oy, cz = dz + oz;
  return cx * cx + cy * cy + cz * cz <= sphere.radius * sphere.radius + 1e-9;
}

function boxBoxOverlap(a, b) {
  const dx = b.centre.x - a.centre.x;
  const dy = b.centre.y - a.centre.y;
  const dz = b.centre.z - a.centre.z;
  const axesA = a.axes, axesB = b.axes, halfA = a.half, halfB = b.half;
  const separated = (ax, ay, az) => {
    const length = Math.hypot(ax, ay, az);
    if (length < 1e-6) return false;
    ax /= length; ay /= length; az /= length;
    const distance = Math.abs(dx * ax + dy * ay + dz * az);
    let ra = 0, rb = 0;
    for (let i = 0; i < 3; i++) {
      ra += halfA[i] * Math.abs(axesA[i].x * ax + axesA[i].y * ay + axesA[i].z * az);
      rb += halfB[i] * Math.abs(axesB[i].x * ax + axesB[i].y * ay + axesB[i].z * az);
    }
    return distance > ra + rb + 1e-6;
  };
  for (const axis of axesA) if (separated(axis.x, axis.y, axis.z)) return false;
  for (const axis of axesB) if (separated(axis.x, axis.y, axis.z)) return false;
  for (const axisA of axesA) for (const axisB of axesB) {
    const cx = axisA.y * axisB.z - axisA.z * axisB.y;
    const cy = axisA.z * axisB.x - axisA.x * axisB.z;
    const cz = axisA.x * axisB.y - axisA.y * axisB.x;
    if (separated(cx, cy, cz)) return false;
  }
  return true;
}

function shapesOverlap(a, b) {
  if (a.kind === 'sphere' && b.kind === 'sphere') {
    const dx = a.centre.x - b.centre.x;
    const dy = a.centre.y - b.centre.y;
    const dz = a.centre.z - b.centre.z;
    const radius = a.radius + b.radius;
    return dx * dx + dy * dy + dz * dz <= radius * radius + 1e-9;
  }
  if (a.kind === 'sphere') return sphereBoxOverlap(a, b);
  if (b.kind === 'sphere') return sphereBoxOverlap(b, a);
  return boxBoxOverlap(a, b);
}

function segmentSphereInterval(origin, direction, centre, radius) {
  const mx = origin.x - centre.x, my = origin.y - centre.y, mz = origin.z - centre.z;
  const a = direction.x * direction.x + direction.y * direction.y + direction.z * direction.z;
  if (a < 1e-12) return null;
  const b = 2 * (mx * direction.x + my * direction.y + mz * direction.z);
  const c = mx * mx + my * my + mz * mz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t0 = (-b - root) / (2 * a);
  const t1 = (-b + root) / (2 * a);
  if (t1 < 0 || t0 > 1) return null;
  return [Math.max(0, t0), Math.min(1, t1)];
}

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
  const sensorBonePos = new THREE.Vector3();
  const sensorChildPos = new THREE.Vector3();
  const sensorBoneQuat = new THREE.Quaternion();
  const sensorActorQuat = new THREE.Quaternion();
  const sensorPending = new Map();

  for (const [index, character] of actors.entries()) {
    if (!character?.bones) continue;
    const colliders = [];
    for (const [key, definition] of Object.entries(SENSOR_PARTS)) {
      const geometry = definition.part ? RAGDOLL_PART_GEOMETRY[definition.part] : null;
      const bone = (geometry && character.bones[geometry.bone]) ??
        definition.bones.map(name => character.bones[name]).find(Boolean);
      if (!bone) continue;
      const childBone = geometry
        ? (character.bones[geometry.child] ?? bone.children.find(child => child.isBone) ?? null)
        : null;
      colliders.push({ key, bone, childBone, geometry,
        ragdollKey: definition.part ?? 'chest', radius: definition.radius,
        centre: new THREE.Vector3(), ready: false });
    }
    if (colliders.length) sensors.set(character, { index, colliders });
  }

  // Centre every sensor on its body part's live, bone-derived collider centre:
  // Roxo's head sphere is 0.55 along Head->Head_end, chest 0.45 along
  // Chest->Neck, limbs at the mid-bone, hands at the palm. Re-evaluated from
  // the current skeleton every frame, so seated poses, knockdowns and get-up
  // all move the sensors with the animated bones.
  function updateSensorCollider(collider, character, actorQuat = null) {
    const geometry = collider.geometry;
    if (!geometry) {
      collider.bone.getWorldPosition(collider.centre);
      collider.ready = true;
      return;
    }
    collider.bone.updateWorldMatrix(true, false);
    collider.bone.getWorldPosition(sensorBonePos);
    if (geometry.key.startsWith('foot')) {
      const quat = actorQuat ?? character.actor.getWorldQuaternion(sensorActorQuat);
      sensorChildPos.set(0, 0, 1).applyQuaternion(quat);
      collider.centre.copy(sensorBonePos).addScaledVector(sensorChildPos, .048);
      collider.centre.y -= .012;
    } else if (geometry.key.startsWith('hand')) {
      collider.bone.getWorldQuaternion(sensorBoneQuat);
      sensorChildPos.set(0, .045, 0).applyQuaternion(sensorBoneQuat);
      collider.centre.copy(sensorBonePos).add(sensorChildPos);
    } else {
      let child = collider.childBone;
      if (!child) {
        child = character.bones?.[geometry.child] ??
          collider.bone.children.find(node => node.isBone) ?? null;
        collider.childBone = child;
      }
      if (child) child.getWorldPosition(sensorChildPos);
      else {
        collider.bone.getWorldQuaternion(sensorBoneQuat);
        sensorChildPos.set(0, .08, 0).applyQuaternion(sensorBoneQuat).add(sensorBonePos);
      }
      collider.centre.copy(sensorBonePos).lerp(sensorChildPos, geometry.center);
    }
    collider.ready = true;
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
    sensorPending.clear();
    // The world steps at 1/72 s with an accumulator (up to 3 substeps), so
    // one rendered frame can advance a prop by dt + one fixed step. Sweep for
    // that full budget or a fast prop can cross a sensor/collider unseen.
    const stepTime = Math.min(3 / 72, dt + 1 / 72);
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
      if (!character.actor.visible) continue;
      if (distanceToViewer(character) > 7.0) continue;
      character.actor.getWorldQuaternion(sensorActorQuat);
      for (const collider of sensor.colliders) updateSensorCollider(collider, character, sensorActorQuat);
      // Record the earliest sensor-sphere crossing for each prop this frame.
      // If the solver confirms a physical hit, that ImpactEvent wins; if a
      // grazing light prop only clipped the sensor margin, commit() uses this
      // swept candidate instead of dropping the hit.
      if (sweptProps.length) {
        const previous = sensorPrevious;
        const current = sensorCurrent;
        for (const prop of sweptProps) {
          const body = prop.body;
          previous.copy(body.position);
          current.copy(previous).addScaledVector(body.velocity, stepTime);
          let best = null;
          for (const collider of sensor.colliders) {
            const t = segmentSphere(previous, current, collider.centre,
              collider.radius + body.boundingRadius, sensorTemp);
            if (t != null && (!best || t < best.t)) best = { collider, t };
          }
          if (!best) continue;
          let list = sensorPending.get(character);
          if (!list) sensorPending.set(character, list = []);
          list.push({ prop, collider: best.collider, t: best.t,
            previous: previous.clone(), current: current.clone(),
            speed: body.velocity.length() });
        }
      }
      if (rigs.has(character)) continue;
      // A fast hand or thrown prop gets a physical rig before the solver step.
      // The sensor never applies the impulse itself: once the rig exists, the
      // real hand proxy/prop collides with it in the same world step.
      let activate = sensorPending.has(character);
      if (!activate) {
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
      }
      if (activate) activateRig(character);
    }
  }

  // Swept prop-vs-live-ragdoll test. Returns the earliest time-of-impact in
  // (0, 1] along the prop's frame displacement, or null when it will not
  // overlap any body this frame (or already overlaps it at t=0, where the
  // solver already owns the contact).
  function sweptPropHit(body, displacement, entryShapes) {
    const propShapes = bodyShapeDescriptors(body);
    if (!propShapes.length) return null;
    for (const shapes of entryShapes.values()) {
      for (const propShape of propShapes) {
        for (const entryShape of shapes) {
          if (shapesOverlap(propShape, entryShape)) return null;
        }
      }
    }
    const length = displacement.length();
    let best = null;
    for (const shapes of entryShapes.values()) {
      for (const propShape of propShapes) {
        for (const entryShape of shapes) {
          const interval = segmentSphereInterval(propShape.centre, displacement,
            entryShape.centre, propShape.radiusMax + entryShape.radiusMax);
          if (!interval) continue;
          const spacing = Math.max(.002, Math.min(.008,
            Math.min(propShape.radiusMax * .5, entryShape.radiusMax * .25)));
          const samples = Math.max(2, Math.min(256,
            Math.ceil(((interval[1] - interval[0]) * length) / spacing)));
          const shifted = { ...propShape, centre: new CANNON.Vec3() };
          const overlapsAt = t => {
            shifted.centre.set(
              propShape.centre.x + displacement.x * t,
              propShape.centre.y + displacement.y * t,
              propShape.centre.z + displacement.z * t);
            return shapesOverlap(shifted, entryShape);
          };
          let previous = interval[0];
          let hit = null;
          for (let i = 0; i <= samples; i++) {
            const t = interval[0] + ((interval[1] - interval[0]) * i) / samples;
            if (overlapsAt(t)) { hit = t; break; }
            previous = t;
          }
          if (hit == null) continue;
          let lo = previous, hi = hit;
          for (let i = 0; i < 12; i++) {
            const mid = (lo + hi) / 2;
            if (overlapsAt(mid)) hi = mid; else lo = mid;
          }
          if (!best || hi < best) best = hi;
        }
      }
    }
    return best;
  }

  function continuousCollisions(dt) {
    if (!rigs.size) return;
    // Match the accumulator's worst-case advance this frame (dt + one fixed
    // substep, capped at three substeps).
    const stepTime = Math.min(3 / 72, dt + 1 / 72);
    const candidates = props.filter(prop => {
      if (!prop?.body || prop.broken || prop.cloth) return false;
      // Held props are steered by the venue after prepare(); only free
      // (released) props have a settled trajectory to sweep before the step.
      if (prop.owner) return false;
      if (prop.releasedAt == null || world.time > prop.npcImpactUntil) return false;
      const speed = prop.body.velocity.length();
      return speed >= .45 && speed * stepTime >= .008;
    });
    if (!candidates.length) return;
    const cells = [];
    for (const rig of rigs.values()) {
      for (const entry of rig.entries) {
        const body = entry.body;
        let near = false;
        for (const prop of candidates) {
          const dx = prop.body.position.x - body.position.x;
          const dy = prop.body.position.y - body.position.y;
          const dz = prop.body.position.z - body.position.z;
          if (dx * dx + dy * dy + dz * dz < 1.44) { near = true; break; }
        }
        if (near) cells.push({ body, shapes: bodyShapeDescriptors(body) });
      }
    }
    if (!cells.length) return;
    const entryShapes = new Map(cells.map(cell => [cell.body, cell.shapes]));
    for (const prop of candidates) {
      const body = prop.body;
      const displacement = new CANNON.Vec3(
        body.velocity.x * stepTime, body.velocity.y * stepTime, body.velocity.z * stepTime);
      const length = displacement.length();
      if (length < .008) continue;
      const tHit = sweptPropHit(body, displacement, entryShapes);
      if (tHit == null) continue;
      // Place the prop a few millimetres inside the live collider along its
      // travel path, keeping its incoming velocity. The solver's narrowphase
      // then sees the front-face contact with a positive closing speed and
      // resolves momentum/ImpactEvent normally in this same world step.
      const advance = tHit + Math.min(.02, .0035 / length);
      body.position.set(
        body.position.x + displacement.x * advance,
        body.position.y + displacement.y * advance,
        body.position.z + displacement.z * advance);
      body.aabbNeedsUpdate = true;
      body.wakeUp();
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
    continuousCollisions(dt);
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
        character.actor.getWorldQuaternion(sensorActorQuat);
        const near = sensor.colliders.some(collider => {
          updateSensorCollider(collider, character, sensorActorQuat);
          return nearHands.some(hand => handNearSensor(hand.target, collider.centre, collider.radius));
        });
        if (near) rig.lastContactAt = world.time;
      }
    }
    // Swept sensor hits that did not produce a solver contact this step (a
    // light prop grazing the sensor margin) still emit exactly one ImpactEvent
    // and exchange a physical impulse with the body part and prop.
    if (sensorPending.size) {
      for (const [character, hits] of sensorPending) {
        const rig = rigs.get(character);
        if (!rig || rig.diagnostic) continue;
        for (const hit of hits) {
          const { prop, collider, previous, current, t } = hit;
          const body = prop?.body;
          if (!body || prop.broken || prop.cloth) continue;
          // A held prop is steered by the venue; its solver contact owns the
          // hit (source "held"). Only free throws use the swept sensor
          // fallback for grazes the discrete collider missed.
          if (prop.owner) continue;
          if (prop.releasedAt == null || world.time > prop.npcImpactUntil) continue;
          if (rig.hasPropHit?.(prop)) continue;
          const entry = rig.byKey.get(collider.ragdollKey);
          if (!entry) continue;
          const speed = body.velocity.length();
          if (speed < .5) continue;
          const propMass = body.mass || .1;
          const reduced = (entry.body.mass * propMass) / (entry.body.mass + propMass);
          const impulse = speed * reduced;
          if (impulse < RAGDOLL_LIMITS.propImpulseFloor) continue;
          const x = previous.x + (current.x - previous.x) * t;
          const y = previous.y + (current.y - previous.y) * t;
          const z = previous.z + (current.z - previous.z) * t;
          const point = new CANNON.Vec3(x, y, z);
          const direction = body.velocity.unit();
          const impulseVec = direction.scale(impulse);
          entry.body.wakeUp();
          entry.body.applyImpulse(impulseVec, point.vsub(entry.body.position));
          body.wakeUp();
          body.applyImpulse(impulseVec.negate(), new CANNON.Vec3(0, 0, 0));
          rig.applySensorImpact({
            key: collider.ragdollKey, prop, impulse, point,
            source: prop.owner ? 'held' : 'object', sourceMass: propMass,
            other: body, direction, speed
          });
        }
      }
      sensorPending.clear();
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
    return [...sensors].map(([character, sensor]) => {
      character.actor.getWorldQuaternion(sensorActorQuat);
      return {
        name: character.actor?.name, rigged: rigs.has(character),
        colliders: sensor.colliders.map(collider => {
          updateSensorCollider(collider, character, sensorActorQuat);
          return { key: collider.key, centre: collider.centre.toArray(), radius: collider.radius };
        })
      };
    });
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
    sensorPending.clear();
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
