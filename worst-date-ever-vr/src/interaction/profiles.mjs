/**
 * Pure, data-driven interaction profiles.
 *
 * The JSON catalog is the single source of truth for materials and the
 * optional modules every interactable can compose: PhysicsBody,
 * MaterialProfile, GrabProfile, MechanicalJoint, DamageProfile, Container,
 * LiquidContainer and HapticProfile. Nothing here imports three.js, cannon-es,
 * A-Frame or Web Audio, so the rules can be tested with `node --test` and the
 * scene runtime only has to read the resolved objects.
 *
 * Runtime code should treat a resolved profile as immutable. Clone it if a
 * mechanic genuinely needs to mutate state (liquid fill, joint angle, damage).
 */
import raw from '../../content/shared/interaction-profiles.json' with { type: 'json' };

export const INTERACTION_PROFILE_SCHEMA_VERSION = 1;
export const PROFILE_DATA = deepFreeze(clone(raw));
export const MATERIALS = PROFILE_DATA.materials;
export const MATERIAL_NAMES = Object.freeze(Object.keys(MATERIALS));
export const DEFAULT_STRENGTH = PROFILE_DATA.strength.default;
export const ONE_HAND_CAPACITY_KG = PROFILE_DATA.strength.oneHandCapacityKg;
export const HEAVY_ONE_HAND_SECONDS = PROFILE_DATA.strength.heavyOneHandSeconds;
export const INTERACTABLE_IDS = Object.freeze(Object.keys(PROFILE_DATA.objects));

export const PROFILE_MODULE_NAMES = Object.freeze([
  'PhysicsBody', 'MaterialProfile', 'GrabProfile', 'MechanicalJoint',
  'DamageProfile', 'Container', 'LiquidContainer', 'HapticProfile'
]);

export const JOINT_TYPES = Object.freeze([
  'hinge', 'slider', 'knob', 'pull', 'rotor', 'ball', 'lock', 'fixed'
]);

export const DAMAGE_COMPONENT_TYPES = Object.freeze([
  'crack', 'fracture', 'detach', 'bend', 'burn', 'electrical'
]);

const TEMPLATE_NAMES = Object.freeze(Object.keys(PROFILE_DATA.templates));
const entryCache = new Map();
const templateCache = new Map();
const profileCache = new Map();
const ALLOWED_GRIP_TYPES = Object.freeze([
  'wrap', 'power', 'pinch', 'precision', 'handle', 'hook', 'flat_edge',
  'support', 'palm_support', 'cloth', 'none'
]);
const SOURCE_KINDS = Object.freeze(['scene', 'scene-prop', 'code']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function merge(base, override) {
  const out = isPlainObject(base) ? clone(base) : {};
  if (!isPlainObject(override)) return out;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key])
      ? merge(out[key], value)
      : clone(value);
  }
  return out;
}

function withoutExtends(entry) {
  const out = { ...entry };
  delete out.extends;
  return out;
}

function resolveTemplate(name, seen = new Set()) {
  if (!name) return {};
  if (templateCache.has(name)) return clone(templateCache.get(name));
  if (seen.has(name)) throw new Error(`interaction profile template cycle: ${[...seen, name].join(' -> ')}`);
  const template = PROFILE_DATA.templates[name];
  if (!template) throw new Error(`unknown interaction profile template: ${name}`);
  const nextSeen = new Set(seen).add(name);
  const base = template.extends ? resolveTemplate(template.extends, nextSeen) : {};
  const resolved = withoutExtends(merge(base, template));
  templateCache.set(name, clone(resolved));
  return clone(resolved);
}

/** Resolves template inheritance and fills the source id. */
export function interactableEntry(id) {
  if (typeof id !== 'string' || !id) throw new TypeError('interactable id must be a non-empty string');
  if (entryCache.has(id)) return clone(entryCache.get(id));
  const entry = PROFILE_DATA.objects[id];
  if (!entry) throw new RangeError(`unknown interactable profile: ${id}`);
  const base = entry.extends ? resolveTemplate(entry.extends) : {};
  const resolved = withoutExtends(merge(base, entry));
  resolved.source = { ...(resolved.source ?? {}), id: resolved.source?.id ?? id };
  entryCache.set(id, clone(resolved));
  return clone(resolved);
}

export function hasInteractable(id) {
  return typeof id === 'string' && Object.hasOwn(PROFILE_DATA.objects, id);
}

export function normalizeStrength(strength = DEFAULT_STRENGTH) {
  const value = Number(strength);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_STRENGTH;
  return Math.max(.1, Math.min(4, value));
}

export function handCapacityKg(strength = DEFAULT_STRENGTH) {
  return ONE_HAND_CAPACITY_KG * normalizeStrength(strength);
}

/**
 * A heavy object can still be lifted with one hand for a short grace period.
 * `requiresTwoHands` describes the stable grip, not an immediate prohibition.
 */
export function requiresTwoHands(mass, strength = DEFAULT_STRENGTH) {
  const value = Number(mass);
  return Number.isFinite(value) && value > handCapacityKg(strength) + 1e-9;
}

export function oneHandHoldSeconds(mass, strength = DEFAULT_STRENGTH) {
  return requiresTwoHands(mass, strength) ? HEAVY_ONE_HAND_SECONDS : null;
}

export function shouldDropOneHand(mass, strength, heldSeconds) {
  if (!requiresTwoHands(mass, strength)) return false;
  const held = Number(heldSeconds);
  return Number.isFinite(held) && held >= HEAVY_ONE_HAND_SECONDS;
}

export function materialProfile(name) {
  return typeof name === 'string' && Object.hasOwn(MATERIALS, name) ? MATERIALS[name] : null;
}

function resolvePairMaterial(value) {
  if (typeof value === 'string') {
    const material = MATERIALS[value];
    if (!material) throw new RangeError(`unknown material: ${value}`);
    return { name: value, material };
  }
  if (isPlainObject(value) && Number.isFinite(value.dynamicFriction) && Number.isFinite(value.restitution))
    return { name: value.material ?? value.name ?? 'custom', material: value };
  throw new TypeError('material must be a known material name or a material-like object');
}

/**
 * Combines two materials into the numbers cannon-es ContactMaterial wants.
 * Friction uses the geometric mean of the dynamic values; restitution uses
 * the livelier of the two surfaces unless one surface absorbs energy
 * (`restitutionCombine: "min"`, e.g. grass). The absorbing ground must win
 * even against a bouncy prop, otherwise max/plastic restitution dominates.
 * Both rules are intentionally simple and documented so future work can tune
 * them in one place.
 */
export function cannonMaterialPair(materialA, materialB, {
  frictionScale = 1, restitutionScale = 1
} = {}) {
  const a = resolvePairMaterial(materialA);
  const b = resolvePairMaterial(materialB);
  const scale = value => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : 1;
  };
  const dynamicFriction = Math.sqrt(a.material.dynamicFriction * b.material.dynamicFriction);
  const staticFriction = Math.sqrt(a.material.staticFriction * b.material.staticFriction);
  const absorbing = a.material.restitutionCombine === 'min' ||
    b.material.restitutionCombine === 'min';
  const restitution = absorbing
    ? Math.min(a.material.restitution, b.material.restitution)
    : Math.max(a.material.restitution, b.material.restitution);
  return deepFreeze({
    materialA: a.name,
    materialB: b.name,
    staticFriction: staticFriction * scale(frictionScale),
    dynamicFriction: dynamicFriction * scale(frictionScale),
    friction: dynamicFriction * scale(frictionScale),
    restitution: restitution * scale(restitutionScale)
  });
}

/** Alias with the name runtime code tends to look for first. */
export const cannonContactMaterial = cannonMaterialPair;

/**
 * Optional convenience for a scene bootstrap: accepts the caller's cannon-es
 * namespace so this module stays free of a runtime dependency.
 */
export function createCannonMaterialSet(CANNON, names = MATERIAL_NAMES) {
  if (!CANNON?.Material || !CANNON?.ContactMaterial)
    throw new TypeError('createCannonMaterialSet needs a cannon-es namespace');
  const materials = {};
  for (const name of names) {
    const definition = MATERIALS[name];
    if (!definition) throw new RangeError(`unknown material: ${name}`);
    // Cannon multiplies coefficients set on both bodies and bypasses the
    // ContactMaterial. Leave the coefficients at the engine's unset value.
    materials[name] = new CANNON.Material(name);
  }
  const contacts = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i; j < names.length; j++) {
      const pair = cannonMaterialPair(names[i], names[j]);
      contacts.push(new CANNON.ContactMaterial(materials[names[i]], materials[names[j]], {
        friction: pair.friction,
        restitution: pair.restitution
      }));
    }
  }
  return { materials, contacts };
}

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function composePhysics(entry, material, defaults) {
  if (!entry.physics) return null;
  const source = merge(defaults.physics, entry.physics);
  const dynamic = source.dynamic !== false;
  return {
    mass: finiteNumber(source.mass, 0),
    material: entry.material,
    dynamic,
    kinematic: source.kinematic ?? !dynamic,
    collider: source.collider ?? 'source',
    shapes: source.shapes ? clone(source.shapes) : null,
    linearDamping: finiteNumber(source.linearDamping, .14),
    angularDamping: finiteNumber(source.angularDamping, .25),
    allowSleep: source.allowSleep !== false,
    inertia: source.inertia ?? 'auto',
    densityKgM3: material.density,
    nominalVolumeM3: Number.isFinite(Number(source.volumeM3)) ? Number(source.volumeM3) : null
  };
}

function composeMaterialProfile(name, material) {
  return { material: name, ...clone(material) };
}

function composeGrab(entry, mass, strength, defaults) {
  const source = merge(defaults.grab, entry.grab ?? {});
  if (source.enabled === false) return null;
  const heavy = requiresTwoHands(mass, strength);
  const requestedHands = clamp(Math.trunc(finiteNumber(source.hands, 1)), 1, 2);
  const twoHandMode = heavy || source.twoHandedOnly ? 'required'
    : source.twoHandMode ?? (requestedHands === 2 ? 'required' : 'auto');
  const hands = twoHandMode === 'never' ? 1 : Math.max(requestedHands, twoHandMode === 'required' ? 2 : 1);
  return {
    enabled: true,
    gripType: source.gripType ?? 'wrap',
    hands,
    twoHanded: hands === 2,
    twoHandMode,
    requiresTwoHands: twoHandMode === 'required',
    heavy,
    oneHandSeconds: heavy ? HEAVY_ONE_HAND_SECONDS : null,
    capacityKg: handCapacityKg(strength),
    assistRadiusM: Math.max(0, finiteNumber(source.assistRadiusM, .12)),
    throwScale: Math.max(0, finiteNumber(source.throwScale, 1)),
    maxForceN: Math.max(0, finiteNumber(source.maxForceN, 220) * normalizeStrength(strength)),
    maxTorqueNm: Math.max(0, finiteNumber(source.maxTorqueNm, 28) * normalizeStrength(strength)),
    soft: Boolean(source.soft ?? entry.tags?.includes('soft')),
    gripZonesRef: source.gripZonesRef ?? null,
    points: Array.isArray(source.points) ? clone(source.points) : null
  };
}

function composeJoint(entry) {
  if (!entry.joint) return null;
  const joint = entry.joint;
  return {
    type: joint.type ?? 'fixed',
    role: joint.role ?? 'generic',
    axis: Array.isArray(joint.axis) ? joint.axis.map(Number) : [0, 1, 0],
    limitsDeg: Array.isArray(joint.limitsDeg) ? joint.limitsDeg.map(Number) : null,
    limitsM: Array.isArray(joint.limitsM) ? joint.limitsM.map(Number) : null,
    travelM: Number.isFinite(Number(joint.travelM)) ? Number(joint.travelM) : null,
    latch: joint.latch ?? 'none',
    handleId: joint.handleId ?? null,
    linkedId: joint.linkedId ?? null,
    damping: Math.max(0, finiteNumber(joint.damping, .2)),
    friction: Math.max(0, finiteNumber(joint.friction, 0)),
    spring: Math.max(0, finiteNumber(joint.spring, 0)),
    springDamping: Math.max(0, finiteNumber(joint.springDamping, 0)),
    softStopStiffness: Math.max(0, finiteNumber(joint.softStopStiffness, 0)),
    softStopDamping: Math.max(0, finiteNumber(joint.softStopDamping, 0)),
    softStopMargin: Math.max(0, finiteNumber(joint.softStopMargin, 0)),
    unlatchDeg: Number.isFinite(Number(joint.unlatchDeg)) ? Number(joint.unlatchDeg) : null,
    relatchDeg: Number.isFinite(Number(joint.relatchDeg)) ? Number(joint.relatchDeg) : null,
    breakForceN: Number.isFinite(Number(joint.breakForceN)) ? Number(joint.breakForceN) : null,
    breakTorqueNm: Number.isFinite(Number(joint.breakTorqueNm)) ? Number(joint.breakTorqueNm) : null
  };
}

function composeDamage(entry, material) {
  if (!entry.damage || entry.damage.enabled === false) return null;
  const damage = entry.damage;
  const breakSpeed = Math.max(0, finiteNumber(damage.breakSpeed, 0));
  const components = Array.isArray(damage.components) && damage.components.length
    ? damage.components.map(component => ({
      id: component.id ?? 'body',
      type: component.type ?? 'fracture',
      threshold: Math.max(0, finiteNumber(component.threshold, breakSpeed)),
      energyJ: component.energyJ,
      impulseNs: component.impulseNs,
      minimumRatio: component.minimumRatio,
      crackAt: component.crackAt,
      material: component.material,
      pieces: Math.max(0, Math.trunc(finiteNumber(component.pieces, 0)))
    }))
    : [{ id: 'body', type: 'fracture', threshold: breakSpeed, pieces: 0 }];
  return {
    enabled: true,
    breakSpeed,
    health: Math.max(0, finiteNumber(damage.health, 1)),
    components,
    fracturePieces: Math.max(0, Math.trunc(finiteNumber(damage.fracturePieces, 0))),
    soundBank: damage.soundBank ?? material.breakSoundBank,
    impactSoundBank: material.impactSoundBank
  };
}

function composeContainer(entry) {
  if (!entry.container || entry.container.enabled === false) return null;
  const container = entry.container;
  return {
    enabled: true,
    kind: container.kind ?? 'box',
    capacity: Math.max(0, Math.trunc(finiteNumber(container.capacity, 1))),
    supportSurface: container.supportSurface !== false,
    hollow: container.hollow !== false,
    open: container.open !== false,
    contents: Array.isArray(container.contents) ? clone(container.contents) : [],
    linkedFront: container.linkedFront ?? null
  };
}

function composeLiquid(entry) {
  if (!entry.liquid || entry.liquid.enabled === false) return null;
  const liquid = entry.liquid;
  const capacityL = Math.max(0, finiteNumber(liquid.capacityL, 0));
  const fillL = clamp(finiteNumber(liquid.fillL, 0), 0, capacityL);
  return {
    enabled: true,
    capacityL,
    fillL,
    liquid: liquid.liquid ?? 'water',
    drinkable: Boolean(liquid.drinkable),
    pourable: liquid.pourable !== false,
    surface: liquid.surface ?? 'gravity',
    slosh: liquid.slosh !== false,
    interior: Array.isArray(liquid.interior) ? clone(liquid.interior) : null,
    center: Array.isArray(liquid.center) ? clone(liquid.center) : [0, 0, 0],
    // Optional quaternion for vessels authored leaning in their own mesh (the
    // boteco 600 ml bottle).  The rings are still a lathe around local +Y.
    rotation: Array.isArray(liquid.rotation) && liquid.rotation.length === 4
      ? clone(liquid.rotation) : null,
    color: liquid.color,
    flowLps: liquid.flowLps,
    outlet: Array.isArray(liquid.outlet) ? clone(liquid.outlet) : undefined,
    openingCover: Array.isArray(liquid.openingCover) ? clone(liquid.openingCover) : liquid.openingCover,
    shellOpacity: liquid.shellOpacity,
    shellColor: liquid.shellColor,
    shellMaterials: Array.isArray(liquid.shellMaterials) ? clone(liquid.shellMaterials) : undefined
  };
}

function composeHaptic(entry, material, mass, strength, defaults) {
  const source = merge(defaults.haptic, entry.haptic ?? {});
  const capacity = handCapacityKg(strength);
  const derivedTouch = clamp(.05 + material.hardness * .14, .02, .40);
  const derivedImpact = clamp(.12 + material.hardness * .35 + Math.min(1, mass / 8) * .28, .05, 1);
  const derivedResistance = clamp(mass / Math.max(.001, capacity * 1.5), 0, .98);
  return {
    touch: clamp(finiteNumber(source.touch, derivedTouch), 0, 1),
    impact: clamp(finiteNumber(source.impact, derivedImpact), 0, 1),
    resistance: clamp(finiteNumber(source.resistance, derivedResistance), 0, 1),
    frequencyHz: clamp(finiteNumber(source.frequencyHz, 70), 20, 400),
    heavy: requiresTwoHands(mass, strength)
  };
}

/**
 * Resolves one id into the canonical profile shape:
 * `{ id, name, scene, category, tags, source, strength, modules }`.
 * The result is deeply frozen and cached per (id, strength).
 */
export function interactableProfile(id, { strength = DEFAULT_STRENGTH } = {}) {
  const normalizedStrength = normalizeStrength(strength);
  const key = `${id}:${normalizedStrength}`;
  if (profileCache.has(key)) return profileCache.get(key);
  const entry = interactableEntry(id);
  const materialName = entry.material ?? entry.physics?.material;
  const material = MATERIALS[materialName];
  if (!material) throw new Error(`interactable ${id} has unknown material: ${materialName}`);
  const defaults = PROFILE_DATA.defaults;
  const mass = finiteNumber(entry.physics?.mass, 0);
  const modules = {
    PhysicsBody: composePhysics(entry, material, defaults),
    MaterialProfile: composeMaterialProfile(materialName, material),
    GrabProfile: composeGrab(entry, mass, normalizedStrength, defaults),
    MechanicalJoint: composeJoint(entry),
    DamageProfile: composeDamage(entry, material),
    Container: composeContainer(entry),
    LiquidContainer: composeLiquid(entry),
    HapticProfile: composeHaptic(entry, material, mass, normalizedStrength, defaults)
  };
  const profile = deepFreeze({
    id,
    name: entry.name ?? id,
    scene: entry.scene ?? 'unknown',
    category: entry.category ?? 'prop',
    tags: Array.isArray(entry.tags) ? [...entry.tags] : [],
    source: clone(entry.source),
    strength: {
      value: normalizedStrength,
      oneHandCapacityKg: handCapacityKg(normalizedStrength),
      heavyOneHandSeconds: HEAVY_ONE_HAND_SECONDS
    },
    modules
  });
  profileCache.set(key, profile);
  return profile;
}

export function interactableProfiles({ strength = DEFAULT_STRENGTH } = {}) {
  return INTERACTABLE_IDS.map(id => interactableProfile(id, { strength }));
}

function checkArrayPair(value, path, problems) {
  if (value == null) return;
  if (!Array.isArray(value) || value.length !== 2 || value.some(item => !Number.isFinite(Number(item))))
    problems.push(`${path} must be [min, max]`);
}

function profileModuleProblems(profile) {
  const problems = [];
  if (!profile || typeof profile !== 'object') return ['profile is null'];
  if (typeof profile.id !== 'string' || !profile.id) problems.push('id must be a non-empty string');
  if (typeof profile.name !== 'string' || !profile.name) problems.push('name must be a non-empty string');
  const modules = profile.modules;
  if (!isPlainObject(modules)) return problems.concat('modules must be an object');

  const body = modules.PhysicsBody;
  if (!body) problems.push('PhysicsBody is required');
  else {
    if (!Number.isFinite(body.mass) || body.mass < 0) problems.push('PhysicsBody.mass must be >= 0');
    if (!MATERIALS[body.material]) problems.push(`PhysicsBody.material unknown: ${body.material}`);
    if (typeof body.dynamic !== 'boolean') problems.push('PhysicsBody.dynamic must be boolean');
    if (typeof body.kinematic !== 'boolean') problems.push('PhysicsBody.kinematic must be boolean');
  }

  const material = modules.MaterialProfile;
  if (!material) problems.push('MaterialProfile is required');
  else if (!MATERIALS[material.material]) problems.push(`MaterialProfile.material unknown: ${material.material}`);

  const grab = modules.GrabProfile;
  if (grab) {
    if (![1, 2].includes(grab.hands)) problems.push('GrabProfile.hands must be 1 or 2');
    if (typeof grab.enabled !== 'boolean') problems.push('GrabProfile.enabled must be boolean');
    if (!['auto', 'never', 'optional', 'required'].includes(grab.twoHandMode))
      problems.push('GrabProfile.twoHandMode must be auto, never, optional or required');
    if (!ALLOWED_GRIP_TYPES.includes(grab.gripType))
      problems.push(`GrabProfile.gripType unknown: ${grab.gripType}`);
    if (!Number.isFinite(grab.assistRadiusM) || grab.assistRadiusM < 0)
      problems.push('GrabProfile.assistRadiusM must be >= 0');
    if (grab.heavy && grab.oneHandSeconds !== HEAVY_ONE_HAND_SECONDS)
      problems.push('heavy GrabProfile must have the documented one-hand budget');
    if (grab.heavy && grab.hands !== 2) problems.push('heavy GrabProfile must settle into two hands');
  }

  const joint = modules.MechanicalJoint;
  if (joint) {
    if (!JOINT_TYPES.includes(joint.type)) problems.push(`MechanicalJoint.type unknown: ${joint.type}`);
    if (!Array.isArray(joint.axis) || joint.axis.length !== 3 || joint.axis.some(value => !Number.isFinite(value)))
      problems.push('MechanicalJoint.axis must be [x,y,z]');
    checkArrayPair(joint.limitsDeg, 'MechanicalJoint.limitsDeg', problems);
    checkArrayPair(joint.limitsM, 'MechanicalJoint.limitsM', problems);
    if (joint.limitsDeg && joint.limitsDeg[0] > joint.limitsDeg[1])
      problems.push('MechanicalJoint.limitsDeg min > max');
    if (joint.limitsM && joint.limitsM[0] > joint.limitsM[1])
      problems.push('MechanicalJoint.limitsM min > max');
  }

  const damage = modules.DamageProfile;
  if (damage) {
    if (!Number.isFinite(damage.breakSpeed) || damage.breakSpeed < 0)
      problems.push('DamageProfile.breakSpeed must be >= 0');
    if (!Array.isArray(damage.components) || !damage.components.length)
      problems.push('DamageProfile.components must not be empty');
    for (const component of damage.components ?? []) {
      if (!DAMAGE_COMPONENT_TYPES.includes(component.type))
        problems.push(`DamageProfile component type unknown: ${component.type}`);
      if (!Number.isFinite(component.threshold) || component.threshold < 0)
        problems.push(`DamageProfile component ${component.id} threshold must be >= 0`);
    }
    if (!damage.soundBank) problems.push('DamageProfile.soundBank is required');
  }

  const container = modules.Container;
  if (container) {
    if (!Number.isInteger(container.capacity) || container.capacity < 0)
      problems.push('Container.capacity must be a non-negative integer');
    if (!Array.isArray(container.contents)) problems.push('Container.contents must be an array');
  }

  const liquid = modules.LiquidContainer;
  if (liquid) {
    if (!Number.isFinite(liquid.capacityL) || liquid.capacityL <= 0)
      problems.push('LiquidContainer.capacityL must be > 0');
    if (!Number.isFinite(liquid.fillL) || liquid.fillL < 0 || liquid.fillL > liquid.capacityL)
      problems.push('LiquidContainer.fillL must be within capacity');
    if (!['gravity', 'local', 'none'].includes(liquid.surface))
      problems.push(`LiquidContainer.surface unknown: ${liquid.surface}`);
    if (liquid.outlet && (liquid.outlet.length !== 3 || !liquid.outlet.every(Number.isFinite)))
      problems.push('LiquidContainer.outlet must contain three finite coordinates');
  }

  const haptic = modules.HapticProfile;
  if (!haptic) problems.push('HapticProfile is required');
  else {
    for (const key of ['touch', 'impact', 'resistance'])
      if (!Number.isFinite(haptic[key]) || haptic[key] < 0 || haptic[key] > 1)
        problems.push(`HapticProfile.${key} must be 0..1`);
    if (!Number.isFinite(haptic.frequencyHz) || haptic.frequencyHz <= 0)
      problems.push('HapticProfile.frequencyHz must be > 0');
  }
  return problems;
}

/** Returns human-readable problems; an empty array means the profile is valid. */
export function profileProblems(profile) {
  return profileModuleProblems(profile);
}

export const validateInteractableProfile = profileProblems;

function materialProblems(name, material, path) {
  const problems = [];
  if (!isPlainObject(material)) return [`${path} must be an object`];
  for (const key of ['density', 'staticFriction', 'dynamicFriction', 'restitution',
    'hardness', 'brittleness', 'acousticResonance']) {
    if (!Number.isFinite(material[key])) problems.push(`${path}.${key} must be finite`);
  }
  if (Number.isFinite(material.density) && material.density <= 0)
    problems.push(`${path}.density must be > 0`);
  for (const key of ['staticFriction', 'dynamicFriction', 'restitution',
    'hardness', 'brittleness', 'acousticResonance']) {
    if (Number.isFinite(material[key]) && (material[key] < 0 || material[key] > 1))
      problems.push(`${path}.${key} must be 0..1`);
  }
  if (Number.isFinite(material.staticFriction) && Number.isFinite(material.dynamicFriction) &&
      material.staticFriction < material.dynamicFriction)
    problems.push(`${path}.staticFriction must be >= dynamicFriction`);
  for (const [key, suffix] of [['impactSoundBank', 'hit'], ['scrapeSoundBank', 'scrape'], ['breakSoundBank', 'break']]) {
    if (typeof material[key] !== 'string' || !material[key].startsWith(`materials.${name}.`))
      problems.push(`${path}.${key} must start with materials.${name}.`);
    else if (!material[key].endsWith(`.${suffix}`))
      problems.push(`${path}.${key} must end with .${suffix}`);
  }
  if (typeof material.label !== 'string' || !material.label)
    problems.push(`${path}.label is required`);
  return problems;
}

function entryProblems(id, entry, path) {
  const problems = [];
  if (!isPlainObject(entry)) return [`${path} must be an object`];
  if (typeof entry.name !== 'string' || !entry.name) problems.push(`${path}.name is required`);
  if (!MATERIALS[entry.material]) problems.push(`${path}.material unknown: ${entry.material}`);
  if (!isPlainObject(entry.physics)) problems.push(`${path}.physics is required`);
  else if (!Number.isFinite(entry.physics.mass) || entry.physics.mass < 0)
    problems.push(`${path}.physics.mass must be >= 0`);
  if (!isPlainObject(entry.source)) problems.push(`${path}.source is required`);
  else {
    if (!SOURCE_KINDS.includes(entry.source.kind))
      problems.push(`${path}.source.kind unknown: ${entry.source.kind}`);
    if (entry.source.kind === 'code' && (!entry.source.file || !entry.source.builder))
      problems.push(`${path}.source needs file and builder for code objects`);
  }
  if (entry.grab) {
    if (entry.grab.enabled !== false && !ALLOWED_GRIP_TYPES.includes(entry.grab.gripType))
      problems.push(`${path}.grab.gripType unknown: ${entry.grab.gripType}`);
    if (entry.grab.hands !== undefined && ![1, 2].includes(entry.grab.hands))
      problems.push(`${path}.grab.hands must be 1 or 2`);
  }
  if (entry.joint) {
    if (!JOINT_TYPES.includes(entry.joint.type))
      problems.push(`${path}.joint.type unknown: ${entry.joint.type}`);
    if (entry.joint.axis !== undefined &&
      (!Array.isArray(entry.joint.axis) || entry.joint.axis.length !== 3))
      problems.push(`${path}.joint.axis must be [x,y,z]`);
  }
  if (entry.damage?.enabled !== false && entry.damage) {
    if (!Number.isFinite(entry.damage.breakSpeed) || entry.damage.breakSpeed < 0)
      problems.push(`${path}.damage.breakSpeed must be >= 0`);
    if (!Array.isArray(entry.damage.components) || !entry.damage.components.length)
      problems.push(`${path}.damage.components must not be empty`);
    for (const component of entry.damage.components ?? [])
      if (!DAMAGE_COMPONENT_TYPES.includes(component.type))
        problems.push(`${path}.damage component type unknown: ${component.type}`);
  }
  if (entry.liquid && entry.liquid.enabled !== false) {
    if (!Number.isFinite(entry.liquid.capacityL) || entry.liquid.capacityL <= 0)
      problems.push(`${path}.liquid.capacityL must be > 0`);
    if (Number.isFinite(entry.liquid.fillL) && (entry.liquid.fillL < 0 || entry.liquid.fillL > entry.liquid.capacityL))
      problems.push(`${path}.liquid.fillL must be within capacity`);
  }
  if (entry.container && entry.container.enabled !== false) {
    if (!Number.isInteger(entry.container.capacity) || entry.container.capacity < 0)
      problems.push(`${path}.container.capacity must be non-negative integer`);
  }
  if (id && !entry.source.id) problems.push(`${path}.source.id missing`);
  return problems;
}

function dataTemplateProblems(name, data, seen = new Set()) {
  const problems = [];
  if (seen.has(name)) return [`templates.${name}: cycle`];
  const template = data.templates?.[name];
  if (!template) return [`templates.${name}: missing`];
  if (template.extends && !data.templates?.[template.extends])
    problems.push(`templates.${name}.extends missing: ${template.extends}`);
  if (template.extends) problems.push(...dataTemplateProblems(template.extends, data, new Set(seen).add(name)));
  if (template.material && !data.materials?.[template.material])
    problems.push(`templates.${name}.material unknown: ${template.material}`);
  if (template.physics && (!Number.isFinite(template.physics.mass) || template.physics.mass < 0))
    problems.push(`templates.${name}.physics.mass must be >= 0`);
  return problems;
}

/** Static validation for the JSON catalog (not a resolved profile). */
export function profileDataProblems(data = PROFILE_DATA) {
  const problems = [];
  if (!isPlainObject(data)) return ['catalog must be an object'];
  if (data.schemaVersion !== INTERACTION_PROFILE_SCHEMA_VERSION)
    problems.push(`schemaVersion must be ${INTERACTION_PROFILE_SCHEMA_VERSION}`);
  const strength = data.strength;
  if (!isPlainObject(strength)) problems.push('strength must be an object');
  else {
    if (!Number.isFinite(strength.default) || strength.default <= 0) problems.push('strength.default must be > 0');
    if (!Number.isFinite(strength.oneHandCapacityKg) || strength.oneHandCapacityKg <= 0)
      problems.push('strength.oneHandCapacityKg must be > 0');
    if (!Number.isFinite(strength.heavyOneHandSeconds) || strength.heavyOneHandSeconds <= 0)
      problems.push('strength.heavyOneHandSeconds must be > 0');
  }
  if (!isPlainObject(data.materials) || !Object.keys(data.materials).length)
    problems.push('materials must not be empty');
  for (const [name, material] of Object.entries(data.materials ?? {}))
    problems.push(...materialProblems(name, material, `materials.${name}`));
  for (const name of Object.keys(data.templates ?? {}))
    problems.push(...dataTemplateProblems(name, data));
  if (!isPlainObject(data.objects) || !Object.keys(data.objects).length)
    problems.push('objects must not be empty');
  for (const [id, entry] of Object.entries(data.objects ?? {})) {
    if (entry.extends && !data.templates?.[entry.extends])
      problems.push(`objects.${id}.extends missing: ${entry.extends}`);
  }
  // Resolved entries use the module's own catalog; this check is mostly for
  // the bundled file, which is what the runtime consumes.
  if (data === PROFILE_DATA) {
    for (const id of INTERACTABLE_IDS) {
      try {
        problems.push(...entryProblems(id, interactableEntry(id), `objects.${id}`));
        problems.push(...profileModuleProblems(interactableProfile(id)));
      } catch (error) { problems.push(`${id}: ${error.message}`); }
    }
  }
  return problems;
}

export const validateProfileData = profileDataProblems;
