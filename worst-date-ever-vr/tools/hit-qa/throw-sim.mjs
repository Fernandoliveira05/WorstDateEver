/**
 * Deterministic thrown-prop vs NPC simulation (Node, no browser).
 *
 * Builds a humanoid skeleton with the venue bone names, the real cannon world
 * (createPhysicsWorld: release sweep, 1/72 step, 3 substeps), the real NPC
 * physical system (sensors -> ragdoll rig -> ImpactEvent) and a park prop body
 * built exactly like venue.js builds it (boxes from park-layout.json, linear
 * damping .35). A throw is released through releaseProp with the venue's
 * release flags (owner cleared, releasedAt, npcImpactUntil = t + 2).
 *
 * The ground truth ("the prop visually hits") is an oracle run: the same throw
 * against the same rig created up front and stepped at 1/1440 s, so the
 * discrete solver cannot tunnel and the sensor gate cannot skip it.
 */
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { readFileSync } from 'node:fs';
import { createPhysicsWorld, releaseProp } from '../../src/physics-world.mjs';
import { createNpcPhysicalSystem } from '../../src/date/npc-physical.mjs';
import { createRagdollRig } from '../../src/date/npc-ragdoll.mjs';

const layout = JSON.parse(readFileSync(new URL('../../content/shared/park-layout.json', import.meta.url)));
export const PARK_PROPS = Object.fromEntries(layout.props.map(entry => [entry.id, entry]));

export const STEP = 1 / 72;
const GRAVITY = -9.82;
const DAMPING = .35;

/**
 * Venue bone names (sanitised like character.bones). `pose` 'floor' is the
 * park floor-sit (legs straight out in front, arms hanging); 'standing' is a
 * standing actor. The actor faces +Z, towards the thrower.
 */
export function makeCharacter(pose = 'floor', { z = 0, yaw = 0 } = {}) {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, zz) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, zz);
    parent?.add(b);
    return b;
  };
  const floor = pose === 'floor';
  const hips = bone('Hips', actor, 0, floor ? .30 : .95, 0);
  const chest = bone('Chest', hips, 0, .28, 0);
  const neck = bone('Neck', chest, 0, .22, 0);
  const head = bone('Head', neck, 0, .13, 0);
  bone('Head_end', head, 0, .15, 0);
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = bone('Shoulder.' + side, chest, sign * .13, .17, 0);
    const upper = bone('UpperArm.' + side, shoulder, sign * .07, 0, 0);
    const lower = bone('LowerArm.' + side, upper, 0, -.26, 0);
    // Seated forearms angle forward over the lap.
    if (floor) lower.rotation.x = -.9;
    const wrist = bone('Wrist.' + side, lower, 0, -.24, 0);
    bone('Middle2.' + side, wrist, 0, -.07, 0);
    const thigh = bone('UpperLeg.' + side, hips, sign * .09, -.06, 0);
    if (floor) thigh.rotation.x = -Math.PI / 2;
    const shin = bone('LowerLeg.' + side, thigh, 0, -.40, 0);
    const foot = bone('Foot.' + side, shin, 0, -.38, 0);
    if (floor) foot.rotation.x = Math.PI / 2;
    bone('Foot.' + side + '_end', foot, 0, .02, .10);
  }
  actor.position.z = z;
  actor.rotation.y = yaw;
  actor.updateMatrixWorld(true);
  actor.userData.activity = floor ? 'seated' : 'idle';
  actor.visible = true;
  const bones = {};
  actor.traverse(object => {
    if (object.isBone) bones[object.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = object;
  });
  const bind = [];
  actor.traverse(object => {
    if (object.isBone) bind.push([object, object.quaternion.clone(), object.position.clone()]);
  });
  return { actor, bones, bind, name: 'date' };
}

export function resetPose(character) {
  for (const [bone, quaternion, position] of character.bind) {
    bone.quaternion.copy(quaternion);
    bone.position.copy(position);
  }
  character.actor.updateMatrixWorld(true);
}

/** Ragdoll body centres at rest: the aim targets. */
export function restTargets(pose = 'floor') {
  const character = makeCharacter(pose);
  const world = new CANNON.World();
  const rig = createRagdollRig(THREE, { character, world, rigIndex: 0 });
  const out = Object.fromEntries(rig.entries.map(entry => [entry.key, {
    position: new THREE.Vector3(entry.body.position.x, entry.body.position.y, entry.body.position.z),
    radius: entry.spec.radius ?? Math.min(...(entry.spec.size ?? [.1])) / 2
  }]));
  rig.dispose();
  return out;
}

export function makeProp(id, world) {
  const entry = PARK_PROPS[id];
  if (!entry) throw new Error('unknown park prop ' + id);
  const body = new CANNON.Body({ mass: entry.mass, position: new CANNON.Vec3(0, -10, 0),
    linearDamping: DAMPING, angularDamping: .4 });
  for (const { size, position } of entry.shapes)
    body.addShape(new CANNON.Box(new CANNON.Vec3(...size.map(value => value / 2))), new CANNON.Vec3(...position));
  world.addBody(body);
  body.sleep();
  const prop = { id, kind: id.replace(/^park-|^picnic_|-\d+$/g, ''), material: entry.material,
    body, owner: 'right', releasedAt: null, npcImpactUntil: 0 };
  body.userData = { prop };
  return prop;
}

/** Cannon's integration (damping, then gravity, then position) for aiming. */
function flight(start, velocity, until = 1.2, dt = 1 / 720) {
  const p = start.clone();
  const v = velocity.clone();
  const path = [p.clone()];
  const damp = Math.pow(1 - DAMPING, dt);
  for (let t = 0; t < until; t += dt) {
    v.multiplyScalar(damp);
    v.y += GRAVITY * dt;
    p.addScaledVector(v, dt);
    path.push(p.clone());
  }
  return path;
}

function closest(path, target) {
  let best = Infinity;
  let point = null;
  for (const p of path) {
    const d = p.distanceToSquared(target);
    if (d < best) { best = d; point = p; }
  }
  return point;
}

/** Launch velocity of the given speed whose damped ballistic path passes through target. */
export function aimVelocity(start, target, speed) {
  const toward = target.clone().sub(start);
  let azimuth = Math.atan2(toward.x, toward.z);
  let elevation = Math.atan2(toward.y, Math.hypot(toward.x, toward.z));
  const velocity = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el),
    Math.cos(az) * Math.cos(el)).multiplyScalar(speed);
  for (let i = 0; i < 40; i++) {
    const miss = closest(flight(start, velocity(azimuth, elevation)), target).sub(target);
    if (miss.length() < .002) break;
    elevation -= Math.atan2(miss.y, toward.length()) * .9;
    const lateral = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    azimuth -= Math.atan2(miss.dot(lateral), toward.length()) * .9;
    elevation = Math.max(-1.2, Math.min(1.3, elevation));
  }
  return velocity(azimuth, elevation);
}

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
}

function rigBodies(world) {
  return world.bodies.filter(body => body.userData?.ragdollRig);
}

function touching(world, prop) {
  for (const contact of world.contacts) {
    const other = contact.bi === prop.body ? contact.bj : contact.bj === prop.body ? contact.bi : null;
    if (other?.userData?.ragdollRig) return other.userData.ragdollKey;
  }
  return null;
}

function placeThrow(prop, start, velocity, spin, world) {
  prop.body.position.set(start.x, start.y, start.z);
  prop.body.previousPosition.copy(prop.body.position);
  prop.body.quaternion.setFromEuler(spin.ex, spin.ey, spin.ez);
  prop.body.previousQuaternion.copy(prop.body.quaternion);
  prop.body.angularVelocity.set(spin.wx, spin.wy, spin.wz);
  prop.body.aabbNeedsUpdate = true;
  // venue.js release(): owner cleared, release window opened, then releaseProp.
  prop.owner = null;
  prop.releasedAt = world.time;
  prop.npcImpactUntil = world.time + 2;
  releaseProp(prop.body, { throwIt: true, velocity: new CANNON.Vec3(velocity.x, velocity.y, velocity.z),
    angularVelocity: new CANNON.Vec3(spin.wx, spin.wy, spin.wz) });
}

function spinFor(seed) {
  const random = seeded(seed);
  const r = () => random() * 2 - 1;
  return { ex: r() * Math.PI, ey: r() * Math.PI, ez: r() * Math.PI, wx: r() * 12, wy: r() * 12, wz: r() * 12 };
}

/**
 * The oracle: does this throw touch the date's body at all? Rig exists before
 * the throw, 1/1440 s steps, no sensor gate.
 */
export function oracleThrow({ prop: id, pose = 'floor', start, velocity, seed = 1, seconds = 1.2 }) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const character = makeCharacter(pose);
  const rig = createRagdollRig(THREE, { character, world, rigIndex: 0 });
  const prop = makeProp(id, world);
  placeThrow(prop, start, velocity, spinFor(seed), world);
  const dt = 1 / 1440;
  for (let t = 0; t < seconds; t += dt) {
    world.step(dt);
    const part = touching(world, prop);
    if (part) { rig.dispose(); return { hit: true, part, at: t }; }
    if (prop.body.position.y < 0) break;
  }
  rig.dispose();
  return { hit: false };
}

/**
 * The game path: rig created only by the sensor, 1/72 substeps, frame order
 * as venue.js (restoreAnimation/pose, prepare, step, commit).
 */
export function gameThrow({ prop: id, pose = 'floor', start, velocity, seed = 1, seconds = 2.4,
  frames = [1 / 72], preHold = 0, trace = null }) {
  const world = createPhysicsWorld();
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const character = makeCharacter(pose);
  const prop = makeProp(id, world);
  const sounds = [];
  const social = [];
  const system = createNpcPhysicalSystem(THREE, {
    world, actors: [character], date: character, props: [prop],
    viewerPosition: () => new THREE.Vector3(0, 1.1, 1.2),
    audio: (kind, point, data) => { if (kind === 'impact') sounds.push({ t: world.time, part: data?.event?.region }); },
    onSocial: (action, speed, side, event) => social.push({ t: world.time, action, part: event?.region })
  });
  // Frames before the throw (the hand carrying the prop in).
  let frame = 0;
  const tick = dt => {
    system.restoreAnimation();
    resetPose(character);
    system.prepare(dt);
    world.step(STEP, dt, 3);
    system.commit(dt);
    frame++;
  };
  for (let i = 0; i < preHold; i++) tick(frames[i % frames.length]);
  placeThrow(prop, start, velocity, spinFor(seed), world);
  const startTime = world.time;
  let contact = null;
  let rigged = false;
  let first = null;
  const begin = ({ bodyA, bodyB }) => {
    if (first || (bodyA !== prop.body && bodyB !== prop.body)) return;
    const other = bodyA === prop.body ? bodyB : bodyA;
    if (!other?.userData?.ragdollRig) return;
    const equation = world.contacts.find(c => (c.bi === prop.body && c.bj === other) || (c.bj === prop.body && c.bi === other));
    first = { part: other.userData.ragdollKey, t: world.time - startTime,
      normalSpeed: equation ? Math.abs(equation.getImpactVelocityAlongNormal()) : null,
      speed: prop.body.velocity.length(), window: world.time <= prop.npcImpactUntil };
  };
  world.addEventListener('beginContact', begin);
  const remove = (() => {
    const listener = () => { contact ??= touching(world, prop); };
    world.addEventListener('postStep', listener);
    return () => { world.removeEventListener('postStep', listener); world.removeEventListener('beginContact', begin); };
  })();
  while (world.time - startTime < seconds) {
    tick(frames[frame % frames.length]);
    rigged ||= system.rigs.size > 0;
    if (trace) {
      const rig = system.rigs.values().next().value;
      const near = rig?.entries.reduce((best, entry) => {
        const d = entry.body.position.distanceTo(prop.body.position);
        return d < best.d ? { d, key: entry.key } : best;
      }, { d: Infinity });
      trace.push({ t: +(world.time - startTime).toFixed(4), p: prop.body.position.toArray().map(v => +v.toFixed(3)),
        v: +prop.body.velocity.length().toFixed(2), rig: rig?.state ?? null, near: near ? near.key + ':' + near.d.toFixed(3) : null });
    }
  }
  remove();
  const impacts = system.impacts.filter(event => event.objectId === id);
  const result = { contact: Boolean(contact), contactPart: contact, rigged, first,
    events: impacts.length, parts: impacts.map(event => event.region), sounds: sounds.length,
    reactions: social.length, bodies: rigBodies(world).length };
  system.dispose();
  return result;
}

/** One deterministic matrix of throws (targets x distances x speeds x props x offsets). */
export function throwMatrix({ pose = 'floor', props, targets, distances, speeds, offsets = [0],
  frames = [1 / 72], heights = null } = {}) {
  const rest = restTargets(pose);
  const rows = [];
  let seed = 1;
  for (const id of props) for (const key of targets) for (const distance of distances)
    for (const speed of speeds) for (const offset of offsets) {
      const target = rest[key].position.clone().add(new THREE.Vector3(offset * rest[key].radius * 2, 0, 0));
      // The thrower's hand: in front of the date (+Z), at chest/shoulder height
      // for a seated player, slightly to the right.
      const start = new THREE.Vector3(.18, heights?.[key] ?? (pose === 'floor' ? .85 : 1.3),
        target.z + distance);
      const velocity = aimVelocity(start, target, speed);
      const spec = { prop: id, pose, start, velocity, seed: seed++, frames };
      const oracle = oracleThrow(spec);
      const game = gameThrow(spec);
      rows.push({ prop: id, target: key, distance, speed, offset, oracle, game });
    }
  return rows;
}

export function summarise(list) {
  const attempts = list.filter(row => row.oracle.hit);
  const by = (key, value) => attempts.filter(row => row[key] === value);
  const line = group => ({
    attempts: group.length,
    oneEvent: group.filter(row => row.game.events === 1).length,
    noEvent: group.filter(row => row.game.events === 0).length,
    several: group.filter(row => row.game.events > 1).length,
    noRig: group.filter(row => !row.game.rigged).length,
    rigNoContact: group.filter(row => row.game.rigged && !row.game.contact).length,
    contactNoEvent: group.filter(row => row.game.contact && row.game.events === 0).length
  });
  return {
    total: line(attempts),
    misses: list.filter(row => !row.oracle.hit).length,
    falseHits: list.filter(row => !row.oracle.hit && row.game.events > 0).length,
    byProp: Object.fromEntries([...new Set(list.map(row => row.prop))].map(value => [value, line(by('prop', value))])),
    byTarget: Object.fromEntries([...new Set(list.map(row => row.target))].map(value => [value, line(by('target', value))])),
    bySpeed: Object.fromEntries([...new Set(list.map(row => row.speed))].map(value => [value, line(by('speed', value))])),
    byDistance: Object.fromEntries([...new Set(list.map(row => row.distance))].map(value => [value, line(by('distance', value))]))
  };
}

