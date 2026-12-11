/**
 * ImpactEvent: the single, documented record of "something physically hit an
 * actor". The physics layer (npc-physical/npc-ragdoll) emits one per
 * registered hit; audio, VFX, the reaction controller and the director only
 * consume it. Nothing here touches the simulation: the solver has already
 * resolved momentum by the time an event exists.
 *
 * Pure module (no three.js / cannon-es imports) so the server and tests can
 * share the formatting and the schema checks.
 *
 * @typedef {'head'|'torso'|'armL'|'armR'|'legL'|'legR'|'pelvis'} ImpactRegion
 * @typedef {'front'|'back'|'left'|'right'|'up'} ImpactSide
 * @typedef {'thrown'|'held'|'hand'|'env'} ImpactSource
 *
 * @typedef {object} ImpactEvent
 * @property {string} id           Unique per page session ("imp-<n>").
 * @property {number} t            Physics world time in seconds.
 * @property {string|null} objectId    Prop id, hand id or null for env.
 * @property {string} objectKind   Prop kind/profile ("strawberry", "hand", "env"...).
 * @property {string} material     Interaction material ("ceramic", "cloth", "skin"...).
 * @property {number} mass         Mass of the striking object in kg (0 if unknown).
 * @property {number} speed        Closing speed along the contact normal, m/s.
 * @property {number} impulse      Scalar impulse estimate, N·s (speed × reduced mass).
 * @property {[number,number,number]} worldDir   Unit travel direction of the striker, world space.
 * @property {ImpactSide} localDir Side of the actor the hit came FROM, in actor space.
 * @property {[number,number,number]} localVector worldDir expressed in actor space (+x left, +y up, +z front).
 * @property {ImpactRegion} region Coarse body region that was struck.
 * @property {string|null} bone    Rig bone name (e.g. "LowerArmL") when known.
 * @property {[number,number,number]} point  World contact point.
 * @property {number} severity     0..1, monotone in the rig's balance-relative severity.
 * @property {ImpactSource} source Who delivered the hit.
 * @property {string} actorState   Rig state after the hit was classified
 *                                 (active|partial|staggering|ragdoll|recovery|seated|downed|animated).
 * @property {string} [actor]      Optional actor label ("date" | "guest").
 * @property {string} [kind]       Legacy social class (tap|push|slap|punch).
 */

export const IMPACT_REGIONS = Object.freeze(['head', 'torso', 'armL', 'armR', 'legL', 'legR', 'pelvis']);
export const IMPACT_SIDES = Object.freeze(['front', 'back', 'left', 'right', 'up']);
export const IMPACT_SOURCES = Object.freeze(['thrown', 'held', 'hand', 'env']);

const REGION_BY_PART = Object.freeze({
  // Ragdoll body keys (npc-ragdoll SPECS).
  head: 'head', neck: 'head', chest: 'torso', pelvis: 'pelvis',
  upperArmL: 'armL', lowerArmL: 'armL', handL: 'armL',
  upperArmR: 'armR', lowerArmR: 'armR', handR: 'armR',
  thighL: 'legL', shinL: 'legL', footL: 'legL',
  thighR: 'legR', shinR: 'legR', footR: 'legR',
  // Sensor keys (npc-physical SENSOR_PARTS).
  abdomen: 'torso', hips: 'pelvis',
  shoulderL: 'armL', elbowL: 'armL', shoulderR: 'armR', elbowR: 'armR',
  legL: 'legL', kneeL: 'legL', legR: 'legR', kneeR: 'legR'
});

/** Coarse region for a ragdoll/sensor part key. Unknown keys count as torso. */
export function impactRegion(part) {
  return REGION_BY_PART[part] ?? 'torso';
}

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const round = (value, digits = 4) => {
  const scale = 10 ** digits;
  return Math.round(finite(value) * scale) / scale;
};
const triple = value => {
  const x = value?.x ?? value?.[0];
  const y = value?.y ?? value?.[1];
  const z = value?.z ?? value?.[2];
  return [round(x), round(y), round(z)];
};

function normalized([x, y, z]) {
  const length = Math.hypot(x, y, z);
  return length > 1e-9 ? [x / length, y / length, z / length] : [0, 0, 0];
}

/** Rotate a world vector into a frame given by a unit quaternion {x,y,z,w} (applies q⁻¹). */
function intoFrame([x, y, z], q) {
  if (!q) return [x, y, z];
  const qx = -finite(q.x ?? q[0]), qy = -finite(q.y ?? q[1]), qz = -finite(q.z ?? q[2]);
  const qw = finite(q.w ?? q[3], 1);
  // v' = v + 2w(q×v) + 2q×(q×v)
  const cx = qy * z - qz * y, cy = qz * x - qx * z, cz = qx * y - qy * x;
  const dx = qy * cz - qz * cy, dy = qz * cx - qx * cz, dz = qx * cy - qy * cx;
  return [x + 2 * (qw * cx + dx), y + 2 * (qw * cy + dy), z + 2 * (qw * cz + dz)];
}

/**
 * Side of the actor a hit came from. `worldDir` is the striker's travel
 * direction; `actorQuaternion` is the actor's world orientation (the actor
 * faces local +Z with +X on its left, three.js character convention).
 * A strawberry flying at the date's face travels along his -Z, so it came from
 * his front. Rotating the actor 180° about Y flips front/back and left/right.
 */
export function impactLocalDir(worldDir, actorQuaternion = null) {
  const local = normalized(intoFrame(normalized(triple(worldDir)), actorQuaternion));
  const [x, y, z] = local.map(value => -value); // where it came from
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (y > 0 && ay >= ax && ay >= az) return { side: 'up', local };
  if (az >= ax) return { side: z >= 0 ? 'front' : 'back', local };
  return { side: x >= 0 ? 'left' : 'right', local };
}

/**
 * Map the rig's unbounded, balance-relative severity (npc-ragdoll
 * impactSeverity; 3.9 is a knockdown) onto 0..1. Monotone, ~0.78 at the
 * knockdown threshold and saturating towards 1 for brutal hits.
 */
export function normalizeSeverity(raw) {
  const value = Math.max(0, finite(raw));
  return Math.min(1, 1 - Math.exp(-value / 2.6));
}

export function impactSourceFor(raw) {
  if (raw === 'object' || raw === 'thrown') return 'thrown';
  if (raw === 'held') return 'held';
  if (raw === 'hand') return 'hand';
  return 'env';
}

let sequence = 0;

/**
 * Build a frozen ImpactEvent from loose physics data. Every field is
 * normalised so consumers never need to guard: vectors become 3-tuples,
 * numbers are finite, enums are clamped to their documented values.
 *
 * @param {object} input
 * @param {number} input.t
 * @param {string} [input.id]
 * @param {object} [input.prop]       Venue prop ({ id, kind, material, body }).
 * @param {string} [input.objectId]
 * @param {string} [input.objectKind]
 * @param {string} [input.material]
 * @param {number} [input.mass]
 * @param {number} input.speed
 * @param {number} input.impulse
 * @param {*} input.worldDir          Striker travel direction (Vec3-like or tuple).
 * @param {*} [input.actorQuaternion] Actor world orientation at the hit.
 * @param {string} input.part         Ragdoll/sensor key ("lowerArmL", "head"...).
 * @param {string} [input.bone]
 * @param {*} input.point
 * @param {number} [input.rawSeverity] Rig severity, normalised with normalizeSeverity().
 * @param {number} [input.severity]    Already-normalised 0..1 severity.
 * @param {string} input.source        thrown|held|hand|env (legacy "object" → thrown).
 * @param {string} [input.actorState]
 * @returns {Readonly<ImpactEvent>}
 */
export function buildImpactEvent(input) {
  const prop = input.prop ?? null;
  const source = impactSourceFor(input.source);
  const worldDir = normalized(triple(input.worldDir));
  const { side, local } = impactLocalDir(worldDir, input.actorQuaternion);
  const mass = Math.max(0, finite(input.mass ?? prop?.body?.mass));
  const severity = input.severity != null ? Math.min(1, Math.max(0, finite(input.severity)))
    : normalizeSeverity(input.rawSeverity);
  const event = {
    id: input.id ?? 'imp-' + (++sequence),
    t: round(input.t, 3),
    objectId: input.objectId ?? (prop?.id != null ? String(prop.id) : null),
    objectKind: String(input.objectKind ?? prop?.kind ?? prop?.profileId ?? prop?.id ??
      (source === 'hand' ? 'hand' : source === 'env' ? 'env' : 'object')),
    material: String(input.material ?? (typeof prop?.material === 'string' ? prop.material : null) ??
      prop?.body?.material?.name ?? prop?.body?.userData?.soundMaterial ??
      (source === 'hand' ? 'skin' : 'unknown')),
    mass: round(mass),
    speed: round(Math.max(0, finite(input.speed)), 3),
    impulse: round(Math.max(0, finite(input.impulse))),
    worldDir: worldDir.map(value => round(value)),
    localDir: side,
    localVector: local.map(value => round(value)),
    region: impactRegion(input.part),
    bone: input.bone ?? null,
    point: triple(input.point),
    severity: round(severity, 3),
    source,
    actorState: String(input.actorState ?? 'active')
  };
  if (input.actor) event.actor = String(input.actor);
  if (input.kind) event.kind = String(input.kind);
  return Object.freeze(event);
}

/** Minimal schema check used by tests and the server-side compact path. */
export function isImpactEvent(event) {
  return Boolean(event) && typeof event.id === 'string' && Number.isFinite(event.t) &&
    typeof event.objectKind === 'string' && typeof event.material === 'string' &&
    [event.mass, event.speed, event.impulse, event.severity].every(Number.isFinite) &&
    event.severity >= 0 && event.severity <= 1 &&
    [event.worldDir, event.localVector, event.point].every(v => Array.isArray(v) && v.length === 3 &&
      v.every(Number.isFinite)) &&
    IMPACT_SIDES.includes(event.localDir) && IMPACT_REGIONS.includes(event.region) &&
    IMPACT_SOURCES.includes(event.source) && typeof event.actorState === 'string';
}

/**
 * Compact, wire-safe subset forwarded to the dialogue server (see
 * specs/002-vr-first-date/contracts/date-context.schema.json → impacts).
 */
export function compactImpact(event) {
  return {
    id: String(event.id).slice(0, 32),
    t: round(event.t, 2),
    objectKind: String(event.objectKind).slice(0, 32),
    material: String(event.material).slice(0, 24),
    region: event.region,
    localDir: event.localDir,
    source: event.source,
    severity: round(event.severity, 2),
    actorState: String(event.actorState).slice(0, 16)
  };
}

const REGION_PT = { head: 'a cabeça', torso: 'o peito', armL: 'o braço esquerdo', armR: 'o braço direito',
  legL: 'a perna esquerda', legR: 'a perna direita', pelvis: 'o quadril' };
const SIDE_PT = { front: 'pela frente', back: 'pelas costas', left: 'pela esquerda',
  right: 'pela direita', up: 'por cima' };
const SOURCE_PT = { thrown: 'arremessado', held: 'na mão do jogador', hand: 'a mão do jogador', env: 'o ambiente' };

function severityWord(severity) {
  if (severity >= .75) return 'violento';
  if (severity >= .45) return 'forte';
  if (severity >= .15) return 'moderado';
  return 'leve';
}

/**
 * One-line, prompt-safe description of an impact for the date's event log.
 * Pure; shared by the client and server/src/first-date.mjs.
 */
export function describeImpact(event) {
  if (!event || !IMPACT_REGIONS.includes(event.region)) return '';
  const what = event.source === 'hand' ? 'A mão do jogador' :
    event.source === 'env' ? 'Uma queda' :
    `Um objeto (${String(event.objectKind ?? 'objeto').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 32)}) ` +
      SOURCE_PT[event.source];
  const down = event.actorState === 'ragdoll' || event.actorState === 'downed' ? ' Ele caiu.' : '';
  return `${what} atingiu ${REGION_PT[event.region]} do date ${SIDE_PT[event.localDir] ?? ''}` +
    ` (impacto ${severityWord(Number(event.severity) || 0)}).${down}`.replace(/\s+/g, ' ');
}
