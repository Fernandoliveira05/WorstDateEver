import * as CANNON from 'cannon-es';
import { onSubstep } from '../physics-substep.mjs';
import { MATERIALS } from '../interaction/profiles.mjs';

/**
 * Articulated active ragdoll for the venue NPCs.
 *
 * Fifteen dynamic bodies are connected with cone-twist / hinge constraints.
 * The existing animation machinery is sampled as a reference pose; bounded
 * quaternion PD "muscles" pull the rigid bodies toward that reference while
 * contacts, gravity and inertia own the resulting pose. The rendered skeleton
 * is written from the physics bodies at the end of the frame, so no later
 * animation pass can overwrite the physical pose.
 */

export const RAGDOLL_STATES = Object.freeze([
  'animated', 'active', 'partial', 'staggering', 'ragdoll', 'recovery', 'seated'
]);

export const RAGDOLL_LIMITS = Object.freeze({
  partialImpulse: 0.32,
  staggerImpulse: 1.25,
  ragdollImpulse: 3.9,
  instabilityRagdoll: 1.35,
  settleSpeed: 0.55,
  settleTime: 0.75,
  recoverySeconds: 2.4,
  settleTimeout: 8,
  recoveryTimeout: 8,
  // A knockdown lasts at least this long. The deadline is set once when the
  // rig enters `ragdoll`; further hits while down still move the body but
  // never push the deadline back (settleTimeout stays the hard cap).
  knockdownSeconds: 3,
  // A body that cannot get up stays on the floor this long, then hands the
  // pose back to animation through a blend instead of sleeping forever.
  downedHoldSeconds: 4,
  // Thrown/held props register a hit down to this impulse (N·s). A .008 kg
  // strawberry at 3 m/s is .024 N·s: it barely moves the body but is reported.
  propImpulseFloor: .004
});

/**
 * Anatomical elbow/knee range, measured from a straight limb (radians).
 * Enforced by a hard one-sided limit equation in every rig state.
 */
export const HINGE_RANGES = Object.freeze({
  elbow: Object.freeze({ extension: .06, flexion: 2.55 }),
  knee: Object.freeze({ extension: .04, flexion: 2.45 })
});

/**
 * Asymmetric swing/twist ranges for the ball joints, in the parent trunk
 * frame (U up along the trunk segment, F forward, O outward for that side).
 * `centre` is [flexion, abduction] of the cone axis from the limb hanging
 * straight down; half-angles are per tangent direction (forward/back,
 * outward-or-up/inward-or-down), so the cone is not symmetric about the
 * creation pose. Twist is [internal, external] about the limb, mirrored per side.
 */
export const SWING_RANGES = Object.freeze({
  hip: Object.freeze({ centre: [.87, .17], tangent: 'out', forward: 1.31, back: 1.19,
    outward: .66, inward: .56, twist: [-.6, .75] }),
  shoulder: Object.freeze({ centre: [.61, .96], tangent: 'up', forward: 2.0, back: 1.48,
    outward: 2.09, inward: 1.48, twist: [-1.1, 1.3] })
});

const JOINT_LIMITS = {
  torso: { angle: 0.34, twist: 0.55 },
  neck: { angle: 0.48, twist: 0.65 },
  head: { angle: 0.52, twist: 0.72 },
  shoulder: { angle: 1.55, twist: 1.05 },
  wrist: { angle: 0.62, twist: 0.55 },
  hip: { angle: 1.92, twist: 0.85 },
  ankle: { angle: 0.48, twist: 0.38 }
};

const SPECS = [
  { key: 'pelvis', bone: 'Hips', child: 'Chest', mass: 5.0, kind: 'box',
    size: [.285, .155, .195], center: .20, parent: null },
  { key: 'chest', bone: 'Chest', child: 'Neck', mass: 8.0, kind: 'box',
    size: [.305, .285, .195], center: .45, parent: 'pelvis', joint: 'chest' },
  { key: 'neck', bone: 'Neck', child: 'Head', mass: .6, kind: 'cylinder',
    radius: .050, parent: 'chest', joint: 'neck', limit: 'neck' },
  { key: 'head', bone: 'Head', child: 'Headend', mass: 2.6, kind: 'sphere',
    radius: .115, center: .55, parent: 'neck', joint: 'head', limit: 'head' },
  { key: 'upperArmL', bone: 'UpperArmL', child: 'LowerArmL', mass: 1.2, kind: 'cylinder',
    radius: .054, parent: 'chest', joint: 'shoulder', side: 'left', limit: 'shoulder' },
  { key: 'lowerArmL', bone: 'LowerArmL', child: 'WristL', mass: .85, kind: 'cylinder',
    radius: .043, parent: 'upperArmL', joint: 'elbow', side: 'left', limit: 'elbow' },
  { key: 'handL', bone: 'WristL', child: 'Middle2L', mass: .5, kind: 'sphere',
    radius: .055, center: .55, parent: 'lowerArmL', joint: 'wrist', side: 'left', limit: 'wrist' },
  { key: 'upperArmR', bone: 'UpperArmR', child: 'LowerArmR', mass: 1.2, kind: 'cylinder',
    radius: .054, parent: 'chest', joint: 'shoulder', side: 'right', limit: 'shoulder' },
  { key: 'lowerArmR', bone: 'LowerArmR', child: 'WristR', mass: .85, kind: 'cylinder',
    radius: .043, parent: 'upperArmR', joint: 'elbow', side: 'right', limit: 'elbow' },
  { key: 'handR', bone: 'WristR', child: 'Middle2R', mass: .5, kind: 'sphere',
    radius: .055, center: .55, parent: 'lowerArmR', joint: 'wrist', side: 'right', limit: 'wrist' },
  { key: 'thighL', bone: 'UpperLegL', child: 'LowerLegL', mass: 3.4, kind: 'cylinder',
    radius: .078, parent: 'pelvis', joint: 'hip', side: 'left', limit: 'hip' },
  { key: 'shinL', bone: 'LowerLegL', child: 'FootL', mass: 1.9, kind: 'cylinder',
    radius: .061, parent: 'thighL', joint: 'knee', side: 'left', limit: 'knee' },
  { key: 'footL', bone: 'FootL', child: 'FootLend', mass: 1.1, kind: 'sphere',
    radius: .070, parent: 'shinL', joint: 'ankle', side: 'left', limit: 'ankle' },
  { key: 'thighR', bone: 'UpperLegR', child: 'LowerLegR', mass: 3.4, kind: 'cylinder',
    radius: .078, parent: 'pelvis', joint: 'hip', side: 'right', limit: 'hip' },
  { key: 'shinR', bone: 'LowerLegR', child: 'FootR', mass: 1.9, kind: 'cylinder',
    radius: .061, parent: 'thighR', joint: 'knee', side: 'right', limit: 'knee' },
  { key: 'footR', bone: 'FootR', child: 'FootRend', mass: 1.1, kind: 'sphere',
    radius: .070, parent: 'shinR', joint: 'ankle', side: 'right', limit: 'ankle' }
];

export const RAGDOLL_BODY_KEYS = Object.freeze(SPECS.map(spec => spec.key));

// Sensor activation spheres mirror the articulated bodies' bone-derived
// centres (bone -> child lerp) instead of sitting at raw bone origins. Roxo's
// Head bone is at the neck and Head_end is ~0.5 m above it, so a sensor at the
// bone origin missed the actual head collider entirely. Radii are sized to
// each body part with a small margin over its collider.
const SENSOR_RADII = Object.freeze({
  pelvis: .195, chest: .215, neck: .075, head: .135,
  upperArmL: .105, upperArmR: .105, lowerArmL: .085, lowerArmR: .085,
  handL: .072, handR: .072,
  thighL: .115, thighR: .115, shinL: .095, shinR: .095,
  footL: .085, footR: .085
});

export const RAGDOLL_PART_GEOMETRY = Object.freeze(Object.fromEntries(SPECS.map(spec =>
  [spec.key, Object.freeze({
    key: spec.key,
    bone: spec.bone,
    child: spec.child,
    center: spec.center ?? .5,
    kind: spec.kind,
    radius: spec.radius ?? null,
    size: spec.size ?? null,
    sensorRadius: SENSOR_RADII[spec.key] ?? .09
  })])));

// A thrown prop counts once per throw; every venue release stamps a new
// releasedAt. A held prop can be swung in again after it has been clear for
// the cooldown, but pressing/resting against the body never re-emits.
const PROP_REHIT_SECONDS = .6;
const PROP_REHIT_SPEED_RATIO = .75;

function propEpisodeToken(prop) {
  if (prop?.owner) return 'held:' + prop.owner;
  return 'thrown:' + (prop?.releasedAt ?? '') + ':' + (prop?.npcImpactUntil ?? '');
}

// Episode memory lives on the shared world, keyed by actor character and prop
// id, so a rig that settles and hands the pose back mid-throw still remembers
// that this throw already emitted its one ImpactEvent.
function propEpisodeMap(world, character) {
  if (!world.userData) world.userData = {};
  let byCharacter = world.userData.propEpisodes;
  if (!byCharacter) world.userData.propEpisodes = byCharacter = new WeakMap();
  let map = byCharacter.get(character);
  if (!map) byCharacter.set(character, map = new Map());
  return map;
}

function allowPropHit(rig, prop, now, speed, world) {
  const id = prop?.id ?? prop;
  if (id == null) return true;
  const episodes = propEpisodeMap(world, rig.character);
  rig.propEpisodes = episodes;
  const token = propEpisodeToken(prop);
  const prior = episodes.get(id);
  if (prior && prior.token === token) {
    if (prop?.owner && now - prior.at >= PROP_REHIT_SECONDS &&
        speed >= prior.speed * PROP_REHIT_SPEED_RATIO) {
      prior.at = now;
      prior.speed = speed;
      return true;
    }
    return false;
  }
  episodes.set(id, { token, at: now, speed });
  if (episodes.size > 64) {
    const oldest = episodes.keys().next().value;
    episodes.delete(oldest);
  }
  return true;
}

const HINGE_JOINTS = new Set(['elbow', 'knee']);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const vec3 = (x, y, z) => new CANNON.Vec3(x, y, z);
const zero = () => new CANNON.Vec3();

/**
 * Elbow/knee hinge axis in world space at rig creation.
 *
 * The old derivation used limb × forearm, which is ~0 for a straight limb and
 * then fell back to the actor's X axis with an arbitrary sign, so a straight
 * knee could "flex" forwards. The axis now comes from the rig's bend plane:
 * when the bind pose is visibly bent (≥ ~10°) the measured plane is used,
 * oriented to agree with anatomy; otherwise the anatomical plane (elbows flex
 * toward the actor's front, knees toward its back); and only when the limb
 * lies in that plane, the actor's lateral axis with the anatomical sign.
 * A positive rotation about the returned axis is always flexion.
 */
export function hingeAxisWorld(joint, limbDir, childDir, actorQuaternion) {
  const limb = limbDir.clone();
  if (limb.length() < 1e-6) limb.set(0, -1, 0);
  limb.normalize();
  const forward = actorQuaternion.vmult(vec3(0, 0, 1));
  const left = actorQuaternion.vmult(vec3(1, 0, 0));
  const bend = joint === 'knee' ? forward.negate() : forward;
  const anatomical = limb.cross(bend);
  const anatomicalStrong = anatomical.length() > .3;
  const measured = childDir.length() > 1e-6 ? limb.cross(childDir.unit()) : zero();
  if (measured.length() > .17) {
    measured.normalize();
    if (anatomicalStrong && measured.dot(anatomical) < 0) measured.negate(measured);
    return measured;
  }
  if (anatomicalStrong) return anatomical.unit();
  return joint === 'knee' ? left.unit() : left.negate().unit();
}

/** Swing deviation of child limb direction `d` (parent frame) from a swing limit. */
function swingMeasure(limit, d) {
  const cos = clamp(limit.centre.dot(d), -1, 1);
  const theta = Math.acos(cos);
  const tx = d.x - limit.centre.x * cos, ty = d.y - limit.centre.y * cos, tz = d.z - limit.centre.z * cos;
  const length = Math.hypot(tx, ty, tz);
  if (length < 1e-7) return { theta, limit: Math.min(limit.uPos, limit.uNeg, limit.vPos, limit.vNeg),
    tu: 0, tv: 0, tangent: null };
  const tu = (tx * limit.u.x + ty * limit.u.y + tz * limit.u.z) / length;
  const tv = (tx * limit.v.x + ty * limit.v.y + tz * limit.v.z) / length;
  const au = tu >= 0 ? limit.uPos : limit.uNeg;
  const av = tv >= 0 ? limit.vPos : limit.vNeg;
  // Quadrant-wise ellipse: a different half-angle on each side of each axis.
  const bound = 1 / Math.sqrt((tu / au) ** 2 + (tv / av) ** 2);
  return { theta, limit: bound, tu, tv, tangent: [tx / length, ty / length, tz / length] };
}

/**
 * One-sided angular limit row: C ≥ 0 is admissible. Built like a contact
 * (SPOOK, force ≥ 0) so it only ever pushes the joint back into range, and it
 * is speculative: the row is active a little before the limit so a fast limb
 * is stopped at the bound instead of after passing it.
 */
class AngularLimitEquation extends CANNON.Equation {
  constructor(bi, bj, maxForce) {
    super(bi, bj, 0, maxForce);
    this.C = 0;
    this.enabled = false;
  }

  computeB(h) {
    return -this.C * this.a - this.computeGW() * this.b - h * this.computeGiMf();
  }
}

const LIMIT_MARGIN = .08;

/**
 * Hard anatomical limits between two ragdoll bodies, active in every rig
 * state (the soft reference-tracking limit only runs while muscles are on).
 * Limits are expressed relative to the creation pose, where both bodies share
 * the actor frame, so the bind relative rotation is the identity.
 *   hinge: { axis (parent local), lower, upper }  rotation about the hinge
 *   swing: { centre, u, v (parent local), limb (child local), uPos..vNeg }
 *   twist: { axis (child local), lower, upper }   swing-twist decomposition
 */
export class JointLimitConstraint extends CANNON.Constraint {
  constructor(parentBody, childBody, limits, maxForce = 2e4) {
    super(parentBody, childBody, { collideConnected: false, wakeUpBodies: false });
    this.limits = limits.map(limit => ({ ...limit,
      rows: limit.kind === 'swing' ? [new AngularLimitEquation(parentBody, childBody, maxForce)] :
        [new AngularLimitEquation(parentBody, childBody, maxForce),
          new AngularLimitEquation(parentBody, childBody, maxForce)] }));
    this.equations.push(...this.limits.flatMap(limit => limit.rows));
    this.relative = new CANNON.Quaternion();
    this.axis = new CANNON.Vec3();
    this.direction = new CANNON.Vec3();
    this.dt = 0;
  }

  relativeRotation() {
    const rel = this.bodyA.quaternion.conjugate(this.relative).mult(this.bodyB.quaternion, this.relative);
    if (rel.w < 0) { rel.x = -rel.x; rel.y = -rel.y; rel.z = -rel.z; rel.w = -rel.w; }
    return rel;
  }

  /** Current value of every limit, for tests, debug and tuning. */
  measure() {
    const rel = this.relativeRotation();
    return this.limits.map(limit => {
      if (limit.kind === 'swing') {
        const d = rel.vmult(limit.limb, this.direction);
        const { theta, limit: bound } = swingMeasure(limit, d);
        return { name: limit.name, kind: 'swing', value: theta, lower: 0, upper: bound };
      }
      const value = 2 * Math.atan2(rel.x * limit.axis.x + rel.y * limit.axis.y + rel.z * limit.axis.z, rel.w);
      return { name: limit.name, kind: limit.kind, value, lower: limit.lower, upper: limit.upper };
    });
  }

  update() {
    const dt = this.bodyA.world?.dt || 1 / 72;
    if (dt !== this.dt) {
      this.dt = dt;
      for (const eq of this.equations) eq.setSpookParams(1e7, 4, dt);
    }
    const rel = this.relativeRotation();
    const qa = this.bodyA.quaternion;
    for (const limit of this.limits) {
      if (limit.kind === 'swing') {
        const row = limit.rows[0];
        const d = rel.vmult(limit.limb, this.direction);
        const { theta, limit: bound, tangent } = swingMeasure(limit, d);
        row.C = bound - theta;
        row.enabled = row.C < LIMIT_MARGIN && Boolean(tangent);
        if (!row.enabled) continue;
        // Rotating the child about centre × tangent increases the swing angle.
        const c = limit.centre;
        this.axis.set(c.y * tangent[2] - c.z * tangent[1], c.z * tangent[0] - c.x * tangent[2],
          c.x * tangent[1] - c.y * tangent[0]);
        if (this.axis.length() < 1e-7) { row.enabled = false; continue; }
        this.axis.normalize();
        qa.vmult(this.axis, this.axis);
        setRow(row, this.axis);
        continue;
      }
      const local = limit.axis;
      const value = 2 * Math.atan2(rel.x * local.x + rel.y * local.y + rel.z * local.z, rel.w);
      // Twist is measured about the child's axis; hinge about the parent's.
      // At the bind pose they coincide, and the hinge keeps them aligned.
      (limit.kind === 'twist' ? this.bodyB.quaternion : qa).vmult(local, this.axis);
      const [upper, lower] = limit.rows;
      upper.C = limit.upper - value;
      upper.enabled = upper.C < LIMIT_MARGIN;
      if (upper.enabled) setRow(upper, this.axis);
      lower.C = value - limit.lower;
      lower.enabled = lower.C < LIMIT_MARGIN;
      if (lower.enabled) setRow(lower, this.axis.negate(this.direction));
    }
  }
}

// C decreases when the child spins about +axis relative to the parent.
function setRow(row, axis) {
  row.jacobianElementA.spatial.setZero();
  row.jacobianElementB.spatial.setZero();
  row.jacobianElementA.rotational.copy(axis);
  axis.negate(row.jacobianElementB.rotational);
}

const ragdollPaired = new WeakMap();

/**
 * The ragdoll material used to be paired with `world.defaultMaterial` only,
 * which no body carries, so every ragdoll contact fell back to the world's
 * default contact. Pair it with every material actually present instead. The
 * authored ragdoll friction (.23 against a .42 surface) is scaled by the
 * catalog friction of the other material so cloth grips more than plastic.
 * Bodies with no material at all still use the world default contact.
 */
export function pairRagdollMaterials(world, material) {
  let paired = ragdollPaired.get(world);
  if (!paired) ragdollPaired.set(world, paired = { set: new WeakSet([material]), step: -1 });
  if (paired.step === world.stepnumber) return;
  paired.step = world.stepnumber;
  const consider = other => {
    if (!other || paired.set.has(other)) return;
    paired.set.add(other);
    if (world.getContactMaterial(material, other)) return;
    const catalog = MATERIALS[other.name];
    const base = world.defaultContactMaterial;
    const friction = catalog?.dynamicFriction ?? (other.friction >= 0 ? other.friction : base.friction);
    const restitution = catalog?.restitution ?? (other.restitution >= 0 ? other.restitution : base.restitution);
    world.addContactMaterial(new CANNON.ContactMaterial(material, other, {
      friction: clamp(.55 * friction, .12, .4),
      restitution: Math.min(.06, .02 + restitution * .1),
      contactEquationStiffness: 1e8, contactEquationRelaxation: 3,
      frictionEquationStiffness: 1e8, frictionEquationRelaxation: 3
    }));
  };
  for (const body of world.bodies) {
    consider(body.material);
    for (const shape of body.shapes) consider(shape.material);
  }
}

/**
 * Signed shortest rotation about `axis` that takes the reference frame to the
 * current frame.
 *
 * The previous implementation measured the elbow/knee angle with
 * `atan2(axis · (parentDir × childDir), parentDir · childDir)`. A straight
 * joint sits exactly on the ±π branch cut of that expression, so any numerical
 * noise flipped the sign of the angle and produced a spurious 2π deviation.
 * The bound then fired with roughly 6.3 rad of correction every frame and
 * pumped energy into the rig (visible as 20+ rad/s jitter and stretched
 * joints). Working in the parent frame with the relative quaternion avoids the
 * singularity entirely: a straight joint is 0 rad of deviation.
 */
function relativeTwistAngle(reference, current, axis, out = new CANNON.Quaternion()) {
  // Undo the reference on the right to measure deviation in the parent hinge frame.
  reference.conjugate(out);
  current.mult(out, out);
  let w = out.w;
  if (w < 0) { w = -w; out.x = -out.x; out.y = -out.y; out.z = -out.z; }
  const projection = out.x * axis.x + out.y * axis.y + out.z * axis.z;
  return 2 * Math.atan2(projection, w);
}

/**
 * Bounded elbow/knee deviation from the animated reference pose.
 * Exposed for deterministic tests and tuning tools.
 */
export function jointTwistDeviation(referenceParent, referenceChild, parent, child,
  axis, out = new CANNON.Quaternion()) {
  const reference = referenceParent.conjugate(new CANNON.Quaternion()).mult(referenceChild);
  const current = parent.conjugate(new CANNON.Quaternion()).mult(child);
  return relativeTwistAngle(reference, current, axis, out);
}

function toCannonQuat(value) {
  return new CANNON.Quaternion(value.x, value.y, value.z, value.w);
}

function toThreeQuat(value) {
  return { x: value.x, y: value.y, z: value.z, w: value.w };
}

function quaternionWorldError(current, target, outAxis) {
  const inverse = current.conjugate();
  const error = target.mult(inverse);
  let w = clamp(error.w, -1, 1);
  if (w < 0) { w = -w; error.x = -error.x; error.y = -error.y; error.z = -error.z; }
  const angle = 2 * Math.acos(w);
  const sin = Math.sqrt(Math.max(0, 1 - w * w));
  if (sin < 1e-6) { outAxis.set(0, 0, 0); return 0; }
  outAxis.set(error.x / sin, error.y / sin, error.z / sin);
  return angle;
}

/** Exposed for deterministic tests and tuning tools. */
export function muscleAngularError(current, target, outAxis = new CANNON.Vec3()) {
  return quaternionWorldError(current, target, outAxis);
}

function impactSeverity(impulse, entry, direction = null, point = null) {
  // A light head/arm is easier to compromise than a heavy chest. The physical
  // displacement still comes from the actual impulse vector and body inertia;
  // this factor only gates the muscle/state response. Horizontal impulses are
  // more destabilising than pure vertical ones, and an off-centre contact adds
  // a bounded lever term.
  let severity = Math.max(0, impulse) * Math.sqrt(8 / Math.max(1.5, entry.body.mass));
  if (!direction) return severity;
  const length = Math.hypot(direction.x, direction.y, direction.z);
  if (length < 1e-6) return severity;
  const horizontal = Math.hypot(direction.x, direction.z) / length;
  severity *= .60 + .40 * horizontal;
  if (point) {
    const dx = point.x - entry.body.position.x;
    const dy = point.y - entry.body.position.y;
    const dz = point.z - entry.body.position.z;
    const lever = Math.hypot(dx, dy, dz);
    severity *= 1 + Math.min(.35, lever * .70);
  }
  return severity;
}

export function createRagdollRig(THREE, {
  character, world, profile = {}, onImpact = () => {}, debug = null, rigIndex = 0,
  musclesEnabled = true, onRagdollSound = () => {}
}) {
  if (!world.userData) world.userData = {};
  // Articulated joints need more than the Cannon default of 10 iterations to
  // keep pivot gaps sub-centimetre at the 1/72 s substep (4 iterations leaves
  // ~5 cm of floor penetration on a hard fall). The floor is idempotent, so
  // creating a rig only ever raises the shared world once.
  if (world.solver && world.solver.iterations < 16) world.solver.iterations = 16;
  if (!world.userData.npcRagdollMaterial) {
    const material = new CANNON.Material('npc-ragdoll');
    world.addContactMaterial(new CANNON.ContactMaterial(material, world.defaultMaterial, {
      friction: .23, restitution: .02,
      contactEquationStiffness: 1e8, contactEquationRelaxation: 3,
      frictionEquationStiffness: 1e8, frictionEquationRelaxation: 3
    }));
    world.addContactMaterial(new CANNON.ContactMaterial(material, material, {
      friction: .28, restitution: .02,
      contactEquationStiffness: 1e8, contactEquationRelaxation: 3,
      frictionEquationStiffness: 1e8, frictionEquationRelaxation: 3
    }));
    world.userData.npcRagdollMaterial = material;
  }
  const ragdollMaterial = world.userData.npcRagdollMaterial;
  const actor = character.actor;
  const bones = character.bones;
  // Every body starts in the actor's frame and the collision shape carries the
  // bone's orientation as a local offset. cannon-es builds a cone-twist joint's
  // twist reference from `axis.tangents()` in each body's local frame; with
  // per-bone body frames (GLB bones are rolled arbitrarily) those references
  // disagreed in the bind pose and the first solver step spun the limbs at up
  // to 100 rad/s whenever a rig was created. A shared bind frame makes the
  // bind pose exactly twist-free. The muscles, the hinge limits and the
  // skeleton sync all work through bone<->body offsets and are unaffected.
  const bindFrame = toCannonQuat(actor.getWorldQuaternion(new THREE.Quaternion()));
  const state = {
    id: 'ragdoll-' + rigIndex,
    name: profile.name ?? actor.name ?? 'NPC',
    character,
    state: 'active',
    stateTime: 0,
    muscle: 1,
    musclesEnabled: Boolean(musclesEnabled),
    seated: Boolean(character.actor.userData.activity?.startsWith('seated')),
    instability: 0,
    com: new THREE.Vector3(),
    support: { centre: new THREE.Vector3(), radius: .22 },
    lastImpact: null,
    // An owner-held knockdown (knockDown()): the body stays down until the
    // owner (the reaction machine) calls releaseKnockdown(). No self-recovery.
    held: false,
    totalImpulse: 0,
    bodies: [],
    byKey: new Map(),
    constraints: [],
    entries: [],
    debug
  };

  for (const spec of SPECS) {
    const bone = bones[spec.bone];
    if (!bone) continue;
    let childBone = bones[spec.child] ?? bone.children.find(child => child.isBone) ?? null;
    bone.updateWorldMatrix(true, false);
    const bonePosition = new THREE.Vector3();
    const boneQuatThree = new THREE.Quaternion();
    bone.getWorldPosition(bonePosition);
    bone.getWorldQuaternion(boneQuatThree);
    const childPosition = new THREE.Vector3();
    if (childBone) childBone.getWorldPosition(childPosition);
    else childPosition.copy(bonePosition).add(new THREE.Vector3(0, .08, 0).applyQuaternion(boneQuatThree));
    const boneQuat = toCannonQuat(boneQuatThree);
    const length = Math.max(.04, bonePosition.distanceTo(childPosition));

    let centre = bonePosition.clone();
    if (spec.key === 'footL' || spec.key === 'footR') {
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(actor.getWorldQuaternion(new THREE.Quaternion()));
      centre.addScaledVector(forward, .048).add(new THREE.Vector3(0, -.012, 0));
    } else if (spec.key === 'handL' || spec.key === 'handR') {
      centre.add(new THREE.Vector3(0, .045, 0).applyQuaternion(boneQuatThree));
    } else if (spec.center) {
      centre.lerp(childPosition, spec.center);
    } else {
      centre.lerp(childPosition, .5);
    }

    const body = new CANNON.Body({
      mass: spec.mass,
      position: vec3(centre.x, centre.y, centre.z),
      quaternion: bindFrame.clone(),
      linearDamping: .045,
      angularDamping: .16,
      allowSleep: true
    });
    body.sleepSpeedLimit = .10;
    body.sleepTimeLimit = .85;
    const distal = spec.key === 'footL' || spec.key === 'footR' ||
      spec.key === 'handL' || spec.key === 'handR';
    body.angularDamping = distal ? .97 : .58;
    body.linearDamping = distal ? .22 : .045;
    body.material = ragdollMaterial;
    body.collisionFilterGroup = 2;
    body.collisionFilterMask = -1;
    body.userData = { ragdollId: state.id, ragdollKey: spec.key, ragdollRig: state, npc: true };
    // The bone's orientation inside the shared body frame.
    const shapeQuat = bindFrame.conjugate().mult(boneQuat);
    if (spec.kind === 'box') {
      body.addShape(new CANNON.Box(vec3(spec.size[0] / 2, spec.size[1] / 2, spec.size[2] / 2)),
        vec3(0, 0, 0), shapeQuat);
    } else if (spec.kind === 'foot') {
      const actorQuat = toCannonQuat(actor.getWorldQuaternion(new THREE.Quaternion()));
      const shapeQuat = body.quaternion.conjugate().mult(actorQuat);
      body.addShape(new CANNON.Box(vec3(.055, .033, .105)), vec3(0, 0, 0), shapeQuat);
    } else if (spec.kind === 'cylinder') {
      // Keep the proximal end of the shoulder/hip collider out of the torso
      // box so connected-body collision can stay enabled without a constant
      // separation impulse at the joint.
      const shapeOffset = spec.key.startsWith('upperArm') ? .045 :
        spec.key.startsWith('thigh') ? .055 : 0;
      body.addShape(new CANNON.Cylinder(spec.radius, spec.radius, Math.max(.06, length * .91), 8),
        shapeQuat.vmult(new CANNON.Vec3(0, shapeOffset, 0)), shapeQuat);
    } else {
      body.addShape(new CANNON.Sphere(spec.radius));
    }
    world.addBody(body);

    const boneOffsetPos = boneQuat.conjugate().vmult(
      vec3(centre.x - bonePosition.x, centre.y - bonePosition.y, centre.z - bonePosition.z));
    const boneOffsetQuat = boneQuat.conjugate().mult(body.quaternion);
    const boneFromBodyPos = body.quaternion.conjugate().vmult(
      vec3(bonePosition.x - centre.x, bonePosition.y - centre.y, bonePosition.z - centre.z));
    const bodyToBoneQuat = body.quaternion.conjugate().mult(boneQuat);
    const leg = spec.key.startsWith('thigh') || spec.key.startsWith('shin') ||
      spec.key.startsWith('foot');
    const trunk = spec.key === 'pelvis' || spec.key === 'chest';
    const gainScale = trunk ? 8 : leg ? 1.18 : 1;
    const inertia = Math.max(.0002,
      (body.inertia.x + body.inertia.y + body.inertia.z) / 3);
    // Target a ~40 rad/s natural frequency at most. The authored trunk gains
    // are 8x the limb gains, which is far beyond what an explicit torque PD
    // can integrate at a 1/72 s substep (kd·dt/I > 2 flips the sign of the
    // angular velocity every step and diverges into the velocity clamp).
    const omega = Math.min(Math.sqrt(520 * gainScale), 40);
    const entry = {
      key: spec.key, spec, body, bone, childBone,
      boneBindWorldPos: bonePosition.clone(),
      boneBindWorldQuat: boneQuatThree.clone(),
      boneBindLocalPos: bone.position.clone(),
      boneOffsetPos, boneOffsetQuat, boneFromBodyPos, bodyToBoneQuat,
      targetPos: new CANNON.Vec3(), targetQuat: new CANNON.Quaternion(),
      refBonePos: new THREE.Vector3(), refBoneQuat: new THREE.Quaternion(),
      depth: boneDepth(bone),
      weakness: 0,
      inertia,
      omega,
      maxTorque: inertia * 2200 * gainScale,
      torqueGain: inertia * omega * omega,
      dampingGain: inertia * 2 * .9 * omega,
      rootForce: 0,
      rootGain: spec.mass * 26,
      rootDamping: spec.mass * 7,
      maxRootForce: spec.mass * 34,
      lastAngularError: 0,
      muscleStrength: 1
    };
    state.entries.push(entry);
    state.bodies.push(body);
    state.byKey.set(spec.key, entry);
  }

  const pelvis = state.byKey.get('pelvis');
  if (!pelvis) return null;
  state.entries.sort((a, b) => a.depth - b.depth);

  // Bind relationship between the actor root and the pelvis bone.
  const actorWorldPos = actor.getWorldPosition(new THREE.Vector3());
  const actorWorldQuat = actor.getWorldQuaternion(new THREE.Quaternion());
  state.actorToPelvisPos = actorWorldPos.clone().negate().add(pelvis.boneBindWorldPos)
    .applyQuaternion(actorWorldQuat.clone().invert());
  state.actorToPelvisQuat = actorWorldQuat.clone().invert().multiply(pelvis.boneBindWorldQuat);
  state.pelvisBindLocalPos = pelvis.bone.position.clone();
  state.pelvisBindLocalQuat = pelvis.bone.quaternion.clone();

  /**
   * Trunk frame of a parent body at creation, expressed in that body's local
   * frame: U along the trunk segment (bone -> child bone), F forward, L left.
   * Built from bone positions, never from bone axes (GLB bones are rolled).
   */
  function trunkFrame(parent) {
    const from = parent.boneBindWorldPos;
    const to = parent.childBone ? parent.childBone.getWorldPosition(new THREE.Vector3()) : null;
    const actorQuat = bindFrame;
    let up = to ? vec3(to.x - from.x, to.y - from.y, to.z - from.z) : actorQuat.vmult(vec3(0, 1, 0));
    if (up.length() < 1e-4) up = actorQuat.vmult(vec3(0, 1, 0));
    up.normalize();
    const leftActor = actorQuat.vmult(vec3(1, 0, 0));
    const left = leftActor.vsub(up.scale(leftActor.dot(up)));
    if (left.length() < 1e-4) left.copy(leftActor);
    left.normalize();
    const forward = left.cross(up).unit();
    const toLocal = parent.body.quaternion.conjugate();
    return { up: toLocal.vmult(up), forward: toLocal.vmult(forward), left: toLocal.vmult(left) };
  }

  function swingTwistLimits(spec, anatomy, parent, axisA, axisB) {
    const frame = trunkFrame(parent);
    const sign = spec.side === 'right' ? -1 : 1;
    const out = frame.left.scale(sign);
    const [flexion, abduction] = anatomy.centre;
    const centre = frame.up.scale(-Math.cos(flexion) * Math.cos(abduction))
      .vadd(frame.forward.scale(Math.sin(flexion) * Math.cos(abduction)))
      .vadd(out.scale(Math.sin(abduction))).unit();
    const u = frame.forward.vsub(centre.scale(frame.forward.dot(centre))).unit();
    const reference = anatomy.tangent === 'up' ? frame.up : out;
    let v = reference.vsub(centre.scale(reference.dot(centre)));
    v = v.vsub(u.scale(v.dot(u))).unit();
    const [internal, external] = anatomy.twist;
    const swing = { kind: 'swing', name: spec.key, centre, u, v, limb: axisB.clone(),
      uPos: anatomy.forward, uNeg: anatomy.back, vPos: anatomy.outward, vNeg: anatomy.inward };
    // Never start outside the anatomical cone: widen the quadrant the
    // creation pose sits in rather than yanking the limb on the first step.
    const start = swingMeasure(swing, axisA);
    if (start.theta > start.limit - .05) {
      const grow = (start.theta + .05) / Math.max(.05, start.limit);
      if (start.tu >= 0) swing.uPos *= grow; else swing.uNeg *= grow;
      if (start.tv >= 0) swing.vPos *= grow; else swing.vNeg *= grow;
    }
    const twist = { kind: 'twist', name: spec.key, axis: axisB.clone(),
      lower: sign > 0 ? internal : -external, upper: sign > 0 ? external : -internal };
    return [swing, twist];
  }

  const limits = [];
  for (const entry of state.entries) {
    const spec = entry.spec;
    if (!spec.parent) continue;
    const parent = state.byKey.get(spec.parent);
    if (!parent) continue;
    const joint = parent.boneBindWorldPos;
    const jointWorld = entry.boneBindWorldPos;
    const pivotA = parent.body.quaternion.conjugate().vmult(
      vec3(jointWorld.x - parent.body.position.x, jointWorld.y - parent.body.position.y,
        jointWorld.z - parent.body.position.z));
    const pivotB = entry.body.quaternion.conjugate().vmult(
      vec3(jointWorld.x - entry.body.position.x, jointWorld.y - entry.body.position.y,
        jointWorld.z - entry.body.position.z));
    const axisWorld = vec3(entry.body.position.x - jointWorld.x, entry.body.position.y - jointWorld.y,
      entry.body.position.z - jointWorld.z);
    if (axisWorld.length() < 1e-5) axisWorld.set(0, 1, 0);
    axisWorld.normalize();
    const axisA = parent.body.quaternion.conjugate().vmult(axisWorld).unit();
    const axisB = entry.body.quaternion.conjugate().vmult(axisWorld).unit();
    const limit = JOINT_LIMITS[spec.limit] ?? JOINT_LIMITS.torso;
    const jointForce = spec.joint === 'wrist' || spec.joint === 'ankle' ? 2500 : 7000;
    const connectedCollision = false; // directly jointed parts overlap at the socket; non-adjacent parts still collide

    let constraint;
    let hinge = null;
    if (HINGE_JOINTS.has(spec.joint)) {
      const parentDir = vec3(parent.body.position.x - jointWorld.x, parent.body.position.y - jointWorld.y,
        parent.body.position.z - jointWorld.z);
      const childDir = vec3(entry.body.position.x - jointWorld.x, entry.body.position.y - jointWorld.y,
        entry.body.position.z - jointWorld.z);
      const hingeWorld = hingeAxisWorld(spec.joint, parentDir.negate(), childDir, bindFrame);
      const hingeA = parent.body.quaternion.conjugate().vmult(hingeWorld).unit();
      const hingeB = entry.body.quaternion.conjugate().vmult(hingeWorld).unit();
      constraint = new CANNON.HingeConstraint(parent.body, entry.body, {
        pivotA, pivotB, axisA: hingeA, axisB: hingeB, maxForce: jointForce,
        collideConnected: connectedCollision
      });
      hinge = { axisA: hingeA, axisB: hingeB, maxDeviation: spec.joint === 'knee' ? .46 : .62,
        stiffness: spec.mass * 16, damping: spec.mass * 3.0 };
      // Bind flexion: the rig is built from the current (animated) pose, so
      // the straight-limb limits are shifted by however bent the limb already is.
      const range = HINGE_RANGES[spec.joint];
      const limb = parentDir.negate().unit();
      const forearm = childDir.unit();
      const bindFlexion = Math.atan2(limb.cross(forearm).dot(hingeWorld), limb.dot(forearm));
      limits.push(new JointLimitConstraint(parent.body, entry.body, [{
        kind: 'hinge', name: spec.key, axis: hingeA,
        lower: Math.min(-.02, -range.extension - bindFlexion),
        upper: Math.max(.02, range.flexion - bindFlexion)
      }]));
    } else {
      constraint = new CANNON.ConeTwistConstraint(parent.body, entry.body, {
        pivotA, pivotB, axisA, axisB,
        angle: limit.angle, twistAngle: limit.twist,
        maxForce: jointForce, collideConnected: connectedCollision
      });
      // The symmetric cone above is only an outer safety bound centred on the
      // creation pose. Hips and shoulders also get an anatomical, asymmetric
      // swing cone plus asymmetric twist in the trunk frame.
      const anatomy = SWING_RANGES[spec.joint];
      if (anatomy) {
        limits.push(new JointLimitConstraint(parent.body, entry.body,
          swingTwistLimits(spec, anatomy, parent, axisA, axisB)));
      }
    }
    world.addConstraint(constraint);
    state.constraints.push({ constraint, parent, child: entry, hinge, joint: jointWorld.clone() });
  }
  for (const limit of limits) world.addConstraint(limit);
  state.limits = limits;

  // Bounded seated support. This is not a weld: it only holds the pelvis
  // against the seat while the character is upright, and is released the
  // moment the rig enters ragdoll or recovery.
  if (state.seated) {
    const anchor = new CANNON.Body({
      mass: 0, type: CANNON.Body.STATIC,
      shape: new CANNON.Sphere(.02),
      position: pelvis.body.position.clone()
    });
    anchor.collisionFilterMask = 0;
    anchor.userData = { seatAnchor: state.id };
    world.addBody(anchor);
    const constraint = new CANNON.PointToPointConstraint(
      pelvis.body, vec3(0, 0, 0), anchor, vec3(0, 0, 0), 1600);
    constraint.collideConnected = false;
    world.addConstraint(constraint);
    state.seatAnchor = { anchor, constraint, attached: true };
  }

  state.entries.forEach(entry => {
    entry.body.addEventListener('collide', event => handleCollision(state, entry, event));
  });

  const temp = {
    pos: new CANNON.Vec3(), quat: new CANNON.Quaternion(), axis: new CANNON.Vec3(),
    inv: new CANNON.Quaternion(), desired: new CANNON.Quaternion(), parentWorld: new CANNON.Quaternion(),
    torque: new CANNON.Vec3(), force: new CANNON.Vec3(), dirA: new CANNON.Vec3(), dirB: new CANNON.Vec3(),
    refA: new CANNON.Vec3(), refB: new CANNON.Vec3(), cross: new CANNON.Vec3(),
    refCross: new CANNON.Vec3(), local: new CANNON.Vec3(), omega: new CANNON.Vec3(),
    hRelRef: new CANNON.Quaternion(), hRelCur: new CANNON.Quaternion(),
    hDelta: new CANNON.Quaternion(), hAxisWorld: new CANNON.Vec3(),
    hTorque: new CANNON.Vec3()
  };

  function handleGroundImpact(rig, entry, other, contact) {
    // Only the heavy trunk bodies read as a "body hitting the ground"; a hand
    // or foot settling onto grass is not a fall. A rig-wide cooldown keeps a
    // multi-body landing from stacking several thuds in the same frame.
    if (entry.key !== 'pelvis' && entry.key !== 'chest') return;
    const now = world.time;
    if (now - (rig.lastFallSoundAt ?? -Infinity) < .6) return;
    const speed = impactSpeed(contact.getImpactVelocityAlongNormal(), other.userData);
    if (speed < 1.4) return;
    rig.lastFallSoundAt = now;
    const point = entry.body.position.vadd(contact.bi === entry.body ? contact.ri : contact.rj);
    onRagdollSound({ kind: 'fall', point, speed, body: entry.key, impulse: speed * entry.body.mass });
  }

  function handleCollision(rig, entry, { body: other, contact }) {
    if (!other || other.userData?.ragdollRig === rig) return;
    const prop = other.userData?.prop;
    const hand = other.userData?.hand;
    if (!prop && !hand) {
      // A static floor/ground (or any non-actor body): report a body-impact
      // thud so a fall is heard, without disturbing the prop/hand hit path.
      handleGroundImpact(rig, entry, other, contact);
      return;
    }
    // A held prop swung into the body is a hit too (source "held"); a thrown
    // one only counts inside its post-release window.
    const held = Boolean(prop?.owner);
    if (prop && (prop.broken || prop.cloth ||
        (!held && (prop.releasedAt == null || !(world.time <= prop.npcImpactUntil))))) return;
    const now = world.time;
    const speed = impactSpeed(contact.getImpactVelocityAlongNormal(), other.userData);
    // Light props register down to a tiny momentum; hands and held props keep
    // a speed floor so resting/pressing contact is not a stream of hits.
    if (speed < (prop && !held ? .5 : held ? 1.0 : .7)) return;
    const otherMass = prop?.body?.mass || other.mass || 1;
    const reduced = (entry.body.mass * otherMass) / (entry.body.mass + otherMass);
    const impulse = speed * reduced;
    if (impulse < (prop ? RAGDOLL_LIMITS.propImpulseFloor : .12)) return;
    const key = entry.key + '|' + (prop?.id ?? hand) + '|' + Math.floor(now / .18);
    if (rig.lastCollisionKey === key) return;
    rig.lastCollisionKey = key;
    if (prop && !allowPropHit(rig, prop, now, speed, world)) return;
    const onFirstBody = contact.bi === entry.body;
    const point = entry.body.position.vadd(onFirstBody ? contact.ri : contact.rj);
    const direction = onFirstBody ? contact.ni.negate() : contact.ni.clone();
    applyPhysicalImpact(rig, entry, impulse, point, prop ? (held ? 'held' : 'object') : 'hand',
      prop?.body?.mass ?? otherMass, other, direction, speed);
  }

  function updateReference() {
    for (const entry of state.entries) {
      entry.bone.updateWorldMatrix(true, false);
      const position = entry.bone.getWorldPosition(entry.refBonePos);
      const quaternion = entry.bone.getWorldQuaternion(entry.refBoneQuat);
      const boneQuat = toCannonQuat(quaternion);
      const targetPos = boneQuat.vmult(entry.boneOffsetPos);
      entry.targetPos.set(position.x + targetPos.x, position.y + targetPos.y, position.z + targetPos.z);
      entry.targetQuat.copy(boneQuat).mult(entry.boneOffsetQuat, entry.targetQuat);
    }
    // The reference is stored on state for debug and tests.
    state.reference = state.entries.map(entry => ({
      key: entry.key, position: entry.refBonePos.clone(), quaternion: entry.refBoneQuat.clone()
    }));
  }

  function applyMuscle(entry, dt) {
    const body = entry.body;
    if (!body.mass) return;
    let strength = state.muscle * (entry.weakness > 0 ? .18 : 1);
    if (state.state === 'ragdoll' && !state.musclesEnabled) strength = 0;
    if (!state.musclesEnabled) strength = 0;
    entry.muscleStrength = strength;
    if (strength <= .0001) return;
    const angle = quaternionWorldError(body.quaternion, entry.targetQuat, temp.axis);
    entry.lastAngularError = angle;
    if (angle < .012 && body.angularVelocity.length() < .10) return;
    // Explicit PD torques are integrated by the solver at the fixed substep.
    // Clamp the effective gains so the discrete update cannot overshoot:
    //   ω' = ω + (kp·θ − kd·ω)·dt/I
    // needs kd·dt/I < 2 and kp·dt²/I < 2. The authored gains already sit
    // inside that envelope; this is the guard for slower timesteps and for
    // future tuning.
    const step = world.dt > 0 ? world.dt : 1 / 72;
    const kp = Math.min(entry.torqueGain, entry.inertia * 1.6 / (step * step)) * strength;
    const kd = Math.min(entry.dampingGain, entry.inertia * 1.2 / step) * strength;
    const maxTorque = entry.maxTorque * strength;
    temp.torque.copy(temp.axis).scale(kp * Math.min(angle, 1.7), temp.torque);
    temp.omega.set(body.angularVelocity.x, body.angularVelocity.y, body.angularVelocity.z);
    temp.torque.vsub(temp.omega.scale(kd, temp.omega), temp.torque);
    const magnitude = temp.torque.length();
    if (magnitude > maxTorque) temp.torque.scale(maxTorque / magnitude, temp.torque);
    body.torque.vadd(temp.torque, body.torque);
    body.wakeUp();
  }

  function applyRootStability(entry, dt) {
    if (!state.musclesEnabled || state.state === 'ragdoll') return;
    const body = entry.body;
    const recovery = state.state === 'recovery';
    const strength = state.state === 'staggering' ? .55 : recovery ? state.recoveryRamp : 1;
    const lift = recovery ? 10 : state.state === 'staggering' ? 1.5 : 1;
    const target = entry.targetPos;
    temp.force.set(target.x - body.position.x, target.y - body.position.y, target.z - body.position.z);
    temp.force.scale(entry.rootGain * strength * lift, temp.force);
    temp.omega.set(body.velocity.x, body.velocity.y, body.velocity.z);
    temp.force.vsub(temp.omega.scale(entry.rootDamping * strength * lift, temp.omega), temp.force);
    const maximum = entry.maxRootForce * strength * lift;
    const magnitude = temp.force.length();
    if (magnitude > maximum) temp.force.scale(maximum / magnitude, temp.force);
    body.force.vadd(temp.force, body.force);
    if (Math.abs(body.force.x) + Math.abs(body.force.z) > 1) body.wakeUp();
  }

  function applyHingeLimits(dt) {
    if (state.state === 'ragdoll' || !state.musclesEnabled) return;
    for (const joint of state.constraints) {
      if (!joint.hinge) continue;
      const { parent, child } = joint;
      // Relative orientation from the animated reference to the simulated
      // body. Both quaternions are expressed in the parent's frame, so the
      // measured angle is the joint's deviation from the reference pose and
      // is exactly 0 when the joint is straight.
      temp.hRelRef.copy(parent.targetQuat).conjugate(temp.hRelRef)
        .mult(child.targetQuat, temp.hRelRef);
      temp.hRelCur.copy(parent.body.quaternion).conjugate(temp.hRelCur)
        .mult(child.body.quaternion, temp.hRelCur);
      const angle = relativeTwistAngle(temp.hRelRef, temp.hRelCur,
        joint.hinge.axisA, temp.hDelta);
      const max = joint.hinge.maxDeviation;
      const correction = clamp(angle, -max, max) - angle;
      if (correction === 0) continue;
      const axisWorld = parent.body.quaternion.vmult(joint.hinge.axisA, temp.hAxisWorld);
      const omega = temp.omega.copy(child.body.angularVelocity).vsub(parent.body.angularVelocity);
      const relative = omega.dot(axisWorld);
      const torque = axisWorld.scale(joint.hinge.stiffness * correction - joint.hinge.damping * relative,
        temp.hTorque);
      child.body.torque.vadd(torque, child.body.torque);
      parent.body.torque.vsub(torque, parent.body.torque);
      child.body.wakeUp();
      parent.body.wakeUp();
    }
  }

  function applyBalance(dt) {
    if (!state.musclesEnabled || state.state === 'ragdoll') return;
    const pelvis = state.byKey.get('pelvis');
    if (!pelvis) return;
    const centre = state.support.centre;
    const dx = centre.x - pelvis.body.position.x;
    const dz = centre.z - pelvis.body.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .02) return;
    const gain = state.state === 'staggering' ? 210 : 60;
    const nx = dx / distance;
    const nz = dz / distance;
    // Critically damp the horizontal spring. Without the velocity term the
    // pelvis oscillates around the support centre forever, which the settle
    // test then interprets as "never settled".
    const damping = 2 * Math.sqrt(gain * Math.max(.5, pelvis.body.mass));
    const along = pelvis.body.velocity.x * nx + pelvis.body.velocity.z * nz;
    const force = clamp(distance * gain - damping * along, -260, 260);
    pelvis.body.force.x += nx * force;
    pelvis.body.force.z += nz * force;
    pelvis.body.wakeUp();
  }

  /**
   * Per-frame bookkeeping only: reference pose, support, state timers and the
   * muscle level. The forces themselves are applied by applyForces() before
   * every physics substep, so a frame with 0, 1, 2 or 3 substeps delivers
   * exactly the impulse its simulated time calls for.
   */
  function prepare(dt) {
    if (!actor.visible) return;
    state.stateTime += dt;
    clampVelocities();
    pairRagdollMaterials(world, ragdollMaterial);
    state.seated = Boolean(actor.userData.activity?.startsWith('seated'));
    updateReference();
    updateSupport();
    for (const entry of state.entries) entry.weakness = Math.max(0, entry.weakness - dt);
    state.muscle = targetMuscle(dt);
    state.armed = true;
  }

  function applyForces(h) {
    if (!state.armed || state.detached || !actor.visible) return;
    for (const entry of state.entries) {
      applyMuscle(entry, h);
      if (entry.key === 'pelvis') applyRootStability(entry, h);
    }
    applyHingeLimits(h);
    applyBalance(h);
  }
  const removeSubstep = onSubstep(world, applyForces);

  function clampVelocities() {
    for (const entry of state.entries) {
      const body = entry.body;
      const distal = entry.key.startsWith('hand') || entry.key.startsWith('foot');
      const angularCap = distal ? 10 : 26;
      const speed = body.angularVelocity.length();
      if (speed > angularCap) body.angularVelocity.scale(angularCap / speed, body.angularVelocity);
      const linear = body.velocity.length();
      if (linear > (distal ? 8 : 13)) body.velocity.scale((distal ? 8 : 13) / linear, body.velocity);
    }
  }

  function targetMuscle(dt) {
    if (!state.musclesEnabled) return 0;
    if (state.state === 'ragdoll') return 0;
    if (state.state === 'recovery') {
      state.recoveryRamp = clamp((state.recoveryRamp ?? 0) + dt / RAGDOLL_LIMITS.recoverySeconds, 0, 1);
      return .08 + .92 * state.recoveryRamp;
    }
    if (state.state === 'staggering') return .55;
    if (state.state === 'partial') return .82;
    if (state.state === 'seated') return .92;
    return 1;
  }

  function updateSupport() {
    const left = state.byKey.get('footL')?.body.position;
    const right = state.byKey.get('footR')?.body.position;
    const pelvisEntry = state.byKey.get('pelvis');
    const pelvis = pelvisEntry?.body.position;
    if (!left || !right || !pelvis) return;
    const centre = state.support.centre;
    centre.set((left.x + right.x) / 2, 0, (left.z + right.z) / 2);
    if (state.seated) {
      centre.x = (centre.x + pelvis.x) / 2;
      centre.z = (centre.z + pelvis.z) / 2;
      state.support.radius = .31;
    } else {
      state.support.radius = Math.max(.16, Math.hypot(left.x - right.x, left.z - right.z) / 2 + .10);
    }
  }

  function commit(dt) {
    if (!actor.visible) return;
    clampVelocities();
    syncSkeleton();
    const com = state.com.set(0, 0, 0);
    let mass = 0;
    let fastest = 0;
    for (const entry of state.entries) {
      const body = entry.body;
      com.addScaledVector(new THREE.Vector3(body.position.x, body.position.y, body.position.z), body.mass);
      mass += body.mass;
    }
    // Distal limb jitter must not prevent a settled torso from recovering.
    for (const key of ['pelvis', 'chest', 'head', 'thighL', 'thighR']) {
      const entry = state.byKey.get(key);
      if (!entry) continue;
      fastest = Math.max(fastest, entry.body.velocity.length(),
        entry.body.angularVelocity.length() * .12);
    }
    if (mass) com.multiplyScalar(1 / mass);
    state.fastest = fastest;
    const offset = Math.hypot(com.x - state.support.centre.x, com.z - state.support.centre.z);
    state.comOffset = offset;
    const excess = Math.max(0, offset - state.support.radius);
    const pelvis = state.byKey.get('pelvis')?.body;
    const pelvisSpeed = pelvis ? pelvis.velocity.length() : 0;
    if (state.state !== 'ragdoll' && state.musclesEnabled) {
      state.instability += (excess * 3.2 + pelvisSpeed * .22 +
        (state.state === 'staggering' ? .18 : 0)) * dt;
      state.instability = Math.max(0, state.instability - dt * (excess > 0 ? .05 : .32));
      // Balance error alone cannot turn sustained pressure into a knockdown.
    }
    state.smoothFastest = state.smoothFastest == null ? fastest :
      state.smoothFastest * .93 + fastest * .07;
    if (state.state === 'ragdoll' && state.downed) {
      // Never sleep on the floor forever: after the hold, ask the owner to
      // blend the pose back to animation (npc-physical returns handoff).
      // A held knockdown is released by its owner only (releaseKnockdown).
      if (!state.held && state.knockdown && world.time >= state.knockdown.downedUntil)
        state.releaseRequested = true;
    } else if (state.state === 'ragdoll' && state.held) {
      // Held knockdown: the body goes down and stays down, wherever the pelvis
      // ended up (a date hit while sitting on the floor barely moves it). It
      // settles once at rest, or at the latest knockdownSeconds after the last
      // thing that woke it, so a re-hit still moves the body before it settles.
      const quiet = state.stateTime > 1.1 && state.smoothFastest < RAGDOLL_LIMITS.settleSpeed;
      state.settleTime = Math.max(0, (state.settleTime ?? 0) + dt * (quiet ? 1 : -2));
      const woken = Math.max(state.knockdown?.startedAt ?? 0, state.lastImpact?.at ?? 0);
      if (state.settleTime > RAGDOLL_LIMITS.settleTime ||
          world.time - woken >= RAGDOLL_LIMITS.knockdownSeconds) settleDowned();
    } else if (state.state === 'ragdoll' && state.musclesEnabled) {
      const quiet = state.stateTime > 1.1 && state.smoothFastest < RAGDOLL_LIMITS.settleSpeed;
      state.settleTime = Math.max(0, (state.settleTime ?? 0) + dt * (quiet ? 1 : -2));
      // Recovery is driven by the single knockdown deadline (set on entering
      // the state, never extended by re-hits); the body must also have come
      // to rest, and settleTimeout since the knockdown is the hard cap.
      const due = !state.knockdown || world.time >= state.knockdown.deadline;
      if ((due && state.settleTime > RAGDOLL_LIMITS.settleTime) ||
          state.stateTime >= RAGDOLL_LIMITS.settleTimeout) {
        // A displaced body stays down. Nearby bodies can attempt recovery
        // even when contact jitter prevents the settle timer from completing.
        if (pelvisTargetError() < .55) enterState('recovery');
        else settleDowned();
      }
    } else if (state.state === 'recovery') {
      const head = state.byKey.get('head')?.body.position;
      if ((state.recoveryRamp ?? 0) >= .999 && state.stateTime > RAGDOLL_LIMITS.recoverySeconds &&
        pelvisTargetError() < .46 && (!head || head.y > .35)) {
        enterState(state.seated ? 'seated' : 'active');
      } else if (state.stateTime >= RAGDOLL_LIMITS.recoveryTimeout) {
        // End an obstructed get-up without pulling the body through geometry.
        settleDowned();
      }
    } else if (state.state === 'partial' || state.state === 'staggering') {
      if (state.stateTime > (state.state === 'partial' ? .55 : 1.25)) {
        enterState(state.seated ? 'seated' : 'active');
      }
    }
    state.debug?.update(state, dt);
  }

  function pelvisTargetError() {
    const entry = state.byKey.get('pelvis');
    return entry ? Math.hypot(entry.body.position.x - entry.targetPos.x,
      entry.body.position.y - entry.targetPos.y, entry.body.position.z - entry.targetPos.z) : 0;
  }

  function settleDowned() {
    enterState('ragdoll');
    state.downed = true;
    state.settleTime = 0;
    if (state.knockdown) {
      state.knockdown.downedUntil ??= world.time + RAGDOLL_LIMITS.downedHoldSeconds;
    }
    for (const entry of state.entries) entry.body.sleep();
  }

  function syncSkeleton() {
    const pelvis = state.byKey.get('pelvis');
    if (!pelvis) return;
    const desiredBonePos = temp.pos.copy(pelvis.body.position)
      .vadd(pelvis.body.quaternion.vmult(pelvis.boneFromBodyPos));
    const desiredBoneQuat = temp.quat.copy(pelvis.body.quaternion).mult(pelvis.bodyToBoneQuat);
    const inversePelvis = temp.inv.copy(state.actorToPelvisQuat).conjugate();
    const actorQuat = desiredBoneQuat.mult(inversePelvis);
    const actorOffset = actorQuat.vmult(state.actorToPelvisPos);
    actor.position.set(desiredBonePos.x - actorOffset.x, desiredBonePos.y - actorOffset.y,
      desiredBonePos.z - actorOffset.z);
    actor.quaternion.set(actorQuat.x, actorQuat.y, actorQuat.z, actorQuat.w);
    actor.updateWorldMatrix(true, false);

    const parentQuaternion = new THREE.Quaternion();
    const desiredPosition = new THREE.Vector3();
    const desiredQuaternion = new CANNON.Quaternion();
    const desiredPositionC = new CANNON.Vec3();
    const parentQuaternionC = new CANNON.Quaternion();
    const localQuaternion = new CANNON.Quaternion();

    // Place every physics-driven bone directly from its rigid body. This is
    // the authoritative skeleton: the rendered hierarchy cannot drift from the
    // simulation, and no later animation pass owns these transforms. The
    // parent's full matrix (including the armature scale) is used so bone-local
    // translations remain in model units.
    for (const entry of state.entries) {
      const body = entry.body;
      const parent = entry.bone.parent;
      // cannon-es vadd/mult only write in place when given a target; without
      // one they return a new object. The untargeted form left every bone at
      // its body's centre (hips +4 cm, head +20 cm the moment a rig took over).
      body.position.vadd(body.quaternion.vmult(entry.boneFromBodyPos), desiredPositionC);
      desiredPosition.set(desiredPositionC.x, desiredPositionC.y, desiredPositionC.z);
      body.quaternion.mult(entry.bodyToBoneQuat, desiredQuaternion);
      if (parent) {
        parent.updateWorldMatrix(true, false);
        parent.worldToLocal(desiredPosition);
        parent.getWorldQuaternion(parentQuaternion);
        parentQuaternionC.set(parentQuaternion.x, parentQuaternion.y, parentQuaternion.z,
          parentQuaternion.w);
      } else {
        parentQuaternionC.set(0, 0, 0, 1);
      }
      parentQuaternionC.conjugate().mult(desiredQuaternion, localQuaternion);
      entry.bone.position.copy(desiredPosition);
      entry.bone.quaternion.set(localQuaternion.x, localQuaternion.y, localQuaternion.z,
        localQuaternion.w);
    }
    actor.updateMatrixWorld(true);
  }

  function enterState(next) {
    if (state.state === next) return;
    state.state = next;
    state.stateTime = 0;
    state.settleTime = 0;
    if (next !== 'ragdoll') {
      state.downed = false;
      state.held = false;
    }
    if (next === 'ragdoll') {
      state.recoveryRamp = 0;
      state.instability = Math.max(state.instability, 1);
      // The one knockdown deadline. Set here, on entering, and nowhere else.
      state.knockdown = { startedAt: world.time,
        deadline: world.time + RAGDOLL_LIMITS.knockdownSeconds, hits: 0, downedUntil: null };
    } else if (next === 'active' || next === 'seated') {
      state.knockdown = null;
    }
    if (next === 'recovery') {
      state.recoveryRamp = 0;
      state.instability = 0;
      // The get-up effort: one short breath/grunt as the body pushes up.
      const pelvis = state.byKey.get('pelvis')?.body.position;
      if (pelvis) onRagdollSound({ kind: 'recovery',
        point: { x: pelvis.x, y: pelvis.y, z: pelvis.z } });
    }
    if (state.seatAnchor) {
      const attached = state.musclesEnabled && next !== 'ragdoll' && next !== 'recovery';
      if (attached && !state.seatAnchor.attached) {
        // Re-seat where the body actually recovered, not at a stale world
        // point. This avoids a constraint snap at the end of recovery.
        state.seatAnchor.anchor.position.copy(state.byKey.get('pelvis').body.position);
        state.seatAnchor.anchor.aabbNeedsUpdate = true;
        state.seatAnchor.constraint.maxForce = next === 'partial' || next === 'staggering' ? 480 : 1600;
        world.addConstraint(state.seatAnchor.constraint);
        state.seatAnchor.attached = true;
      } else if (!attached && state.seatAnchor.attached) {
        world.removeConstraint(state.seatAnchor.constraint);
        state.seatAnchor.attached = false;
      }
    }
    state.debug?.stateChanged(state);
  }

  function applyPhysicalImpact(rig, entry, impulse, point, source, sourceMass, other,
    direction = null, speed = null) {
    // A hit while down wakes the body (the solver applies the impulse) but
    // does not touch stateTime or the knockdown deadline.
    rig.downed = false;
    rig.settleTime = 0;
    if (rig.state === 'ragdoll' && rig.knockdown) rig.knockdown.hits++;
    for (const bodyEntry of rig.entries) bodyEntry.body.wakeUp();
    const severity = impactSeverity(impulse, entry, direction, point);
    rig.totalImpulse += impulse;
    rig.lastImpact = { at: world.time, body: entry.key, impulse, severity, source,
      point: point.clone() };
    const strong = severity > RAGDOLL_LIMITS.ragdollImpulse;
    const stagger = severity > RAGDOLL_LIMITS.staggerImpulse;
    const partial = severity > RAGDOLL_LIMITS.partialImpulse;
    if (partial) entry.weakness = Math.max(entry.weakness, Math.min(.9, .22 + severity * .06));
    rig.instability += severity * .055;
    if (strong) enterState('ragdoll');
    else if (stagger && rig.state !== 'ragdoll') enterState('staggering');
    else if (partial && rig.state !== 'ragdoll' && rig.state !== 'staggering') enterState('partial');
    onImpact({ rig, entry, impulse, severity, point, direction, source, sourceMass, other, speed });
    rig.debug?.impact(entry, severity, point, source);
  }

  function applyImpulse(key, impulse, worldPoint = null) {
    const entry = state.byKey.get(key);
    if (!entry) return false;
    state.downed = false;
    state.settleTime = 0;
    if (state.state === 'ragdoll' && state.knockdown) state.knockdown.hits++;
    for (const bodyEntry of state.entries) bodyEntry.body.wakeUp();
    const point = worldPoint ?? entry.body.position;
    entry.body.wakeUp();
    entry.body.applyImpulse(
      vec3(impulse.x ?? impulse[0] ?? 0, impulse.y ?? impulse[1] ?? 0, impulse.z ?? impulse[2] ?? 0),
      vec3(point.x - entry.body.position.x, point.y - entry.body.position.y,
        point.z - entry.body.position.z));
    state.lastImpact = { at: world.time, body: key, impulse: impulse.length?.() ?? 0, source: 'test',
      point: new CANNON.Vec3(point.x, point.y, point.z) };
    const magnitude = Math.hypot(impulse.x ?? impulse[0] ?? 0, impulse.y ?? impulse[1] ?? 0,
      impulse.z ?? impulse[2] ?? 0);
    const impulseObject = new CANNON.Vec3(impulse.x ?? impulse[0] ?? 0,
      impulse.y ?? impulse[1] ?? 0, impulse.z ?? impulse[2] ?? 0);
    const severity = impactSeverity(impulseObject.length(), entry,
      impulseObject.unit(), point);
    const strong = severity > RAGDOLL_LIMITS.ragdollImpulse;
    const stagger = severity > RAGDOLL_LIMITS.staggerImpulse;
    if (severity > RAGDOLL_LIMITS.partialImpulse) {
      entry.weakness = Math.max(entry.weakness, Math.min(.9, .22 + severity * .06));
    }
    state.instability += severity * .055;
    if (strong) enterState('ragdoll');
    else if (stagger && state.state !== 'ragdoll') enterState('staggering');
    else if (severity > RAGDOLL_LIMITS.partialImpulse && state.state !== 'ragdoll') enterState('partial');
    state.debug?.impact(entry, severity, point, 'impulse');
    return true;
  }

  function setMusclesEnabled(enabled) {
    state.musclesEnabled = Boolean(enabled);
    if (!enabled) {
      state.muscle = 0;
      enterState('ragdoll');
    }
    return state.musclesEnabled;
  }

  /**
   * Owner-held knockdown (the reaction machine's ragdoll): enter `ragdoll`
   * (its deadline is set once, on entering), settle into `downed` wherever the
   * body lies, and stay down until releaseKnockdown(). Idempotent.
   */
  function knockDown() {
    if (!state.musclesEnabled) return false;
    enterState('ragdoll');
    state.held = true;
    state.releaseRequested = false;
    return true;
  }

  /** End a held knockdown: npc-physical blends the pose back to animation. */
  function releaseKnockdown() {
    if (!state.held) return false;
    state.releaseRequested = true;
    return true;
  }

  function setState(next) {
    if (!RAGDOLL_STATES.includes(next)) return false;
    enterState(next);
    // Do not clear `musclesEnabled` here. Forcing the ragdoll state is a
    // debug/demo action, but the rig must still be able to settle and run its
    // recovery ramp; `setMusclesEnabled(false)` is the explicit "no motors"
    // switch and already enters ragdoll on its own.
    return true;
  }

  function snapshot() {
    const body = key => {
      const entry = state.byKey.get(key);
      return entry ? {
        position: [entry.body.position.x, entry.body.position.y, entry.body.position.z],
        velocity: [entry.body.velocity.x, entry.body.velocity.y, entry.body.velocity.z],
        angularVelocity: [entry.body.angularVelocity.x, entry.body.angularVelocity.y,
          entry.body.angularVelocity.z],
        muscle: entry.muscleStrength
      } : null;
    };
    return {
      id: state.id, state: state.state, muscle: state.muscle, seated: state.seated,
      musclesEnabled: state.musclesEnabled, instability: state.instability,
      com: state.com.toArray(), support: state.support.centre.toArray(),
      supportRadius: state.support.radius, settleTime: state.settleTime ?? 0,
      downed: Boolean(state.downed), pelvis: body('pelvis'), chest: body('chest'),
      head: body('head'), handL: body('handL'), handR: body('handR'),
      footL: body('footL'), footR: body('footR'), fastest: state.fastest ?? 0,
      knockdown: state.knockdown ? { ...state.knockdown } : null, held: Boolean(state.held),
      releaseRequested: Boolean(state.releaseRequested)
    };
  }

  /** Current value of every hard joint limit (hinge/swing/twist). */
  function jointLimits() {
    return state.limits.flatMap(limit => limit.measure());
  }

  /** Remove every body, constraint and listener this rig added to the world. */
  function dispose() {
    if (state.detached) return;
    state.detached = true;
    removeSubstep();
    for (const { constraint } of state.constraints) world.removeConstraint(constraint);
    for (const limit of state.limits) world.removeConstraint(limit);
    if (state.seatAnchor) {
      if (state.seatAnchor.attached) world.removeConstraint(state.seatAnchor.constraint);
      world.removeBody(state.seatAnchor.anchor);
    }
    for (const entry of state.entries) world.removeBody(entry.body);
  }

  if (!state.musclesEnabled) {
    state.state = 'ragdoll';
    state.muscle = 0;
    state.instability = 1;
    if (state.seatAnchor?.attached) {
      world.removeConstraint(state.seatAnchor.constraint);
      state.seatAnchor.attached = false;
    }
  }
  state.applyImpulse = applyImpulse;
  state.setMusclesEnabled = setMusclesEnabled;
  state.setState = setState;
  state.knockDown = knockDown;
  state.releaseKnockdown = releaseKnockdown;
  state.prepare = prepare;
  state.commit = commit;
  state.snapshot = snapshot;
  state.enterState = enterState;
  state.applyForces = applyForces;
  state.jointLimits = jointLimits;
  state.dispose = dispose;
  // Swept sensor hits that the discrete solver could not confirm (a grazing
  // light prop just outside the collider) still classify through the same
  // state/ImpactEvent path and still debounce per throw.
  state.hasPropHit = prop => {
    const id = prop?.id ?? prop;
    const prior = propEpisodeMap(world, state.character).get(id);
    return Boolean(prior && prior.token === propEpisodeToken(prop));
  };
  state.applySensorImpact = ({ key, prop, impulse, point, source = 'object', sourceMass, other,
    direction = null, speed = null }) => {
    const entry = state.byKey.get(key);
    if (!entry) return false;
    if (prop && !allowPropHit(state, prop, world.time, speed ?? 0, world)) return false;
    const p = point instanceof CANNON.Vec3 ? point : new CANNON.Vec3(point.x, point.y, point.z);
    applyPhysicalImpact(state, entry, impulse, p, source, sourceMass ?? prop?.body?.mass ?? other?.mass ?? 1,
      other ?? null, direction, speed);
    return true;
  };
  state.updateImpact = (impulse, point, source = 'test') => {
    // Accept a scalar impulse or a vector; classification only.
    const magnitude = typeof impulse === 'number' ? Math.abs(impulse)
      : Math.hypot(impulse?.x ?? impulse?.[0] ?? 0, impulse?.y ?? impulse?.[1] ?? 0,
        impulse?.z ?? impulse?.[2] ?? 0);
    return applyPhysicalImpact(state, pelvis, magnitude,
      point ?? pelvis.body.position, source, 1, null);
  };
  return state;
}

/**
 * Closing speed used to classify a contact. A tracked-hand proxy can never
 * strike harder than the real hand moves: the solver's relative velocity also
 * contains the proxy's own catch-up after being pushed out of a limb and the
 * limb's muscle spring-back, neither of which the player caused.
 */
export function impactSpeed(normalSpeed, userData = null) {
  const tracked = userData?.hand ? userData.trackedSpeed : undefined;
  return Number.isFinite(tracked) ? Math.min(normalSpeed, tracked) : normalSpeed;
}

function boneDepth(bone) {
  let depth = 0;
  for (let node = bone.parent; node; node = node.parent) depth++;
  return depth;
}
