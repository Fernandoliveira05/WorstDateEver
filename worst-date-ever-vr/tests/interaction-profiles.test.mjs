import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as CANNON from 'cannon-es';
import {
  DEFAULT_STRENGTH, HEAVY_ONE_HAND_SECONDS, INTERACTABLE_IDS, JOINT_TYPES,
  MATERIALS, MATERIAL_NAMES, ONE_HAND_CAPACITY_KG, PROFILE_DATA,
  PROFILE_MODULE_NAMES, cannonContactMaterial, cannonMaterialPair,
  createCannonMaterialSet, handCapacityKg, hasInteractable, interactableEntry,
  interactableProfile, interactableProfiles, materialProfile, normalizeStrength,
  oneHandHoldSeconds, profileDataProblems, profileProblems, requiresTwoHands,
  shouldDropOneHand, validateInteractableProfile, validateProfileData
} from '../src/interaction/profiles.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const scene = JSON.parse(readFileSync(root + 'public/assets/bedroom/scene.json', 'utf8'));
const SCENE_IDS = scene.props.map(prop => prop.id);
const CODE_IDS = [
  'bedside-clock', 'Luminária de lava', 'Notebook dobrável',
  'wardrobe-box-plum', 'wardrobe-box-rose', 'laundry-basket',
  'desk-headphones', 'desk-water-bottle', 'desk-chair', 'desk-monitor',
  'shelf-book-1', 'shelf-book-2', 'shelf-book-3', 'shelf-book-4', 'shelf-book-5',
  'shelf-plant', 'wardrobe', 'wardrobe-door-left', 'wardrobe-door-right',
  'wardrobe-drawer', 'wde_187', 'wde_32', 'wde_34', 'wde_35',
  'picture-1', 'picture-2', 'picture-3', 'ceiling-fan',
  'wde_181', 'wde_182', 'wde_183', 'wde_184', 'wde_185', 'wde_186'
];
const CANDY_IDS = ['candy-pacoca', 'candy-tamarindo', 'candy-morango', 'candy-hortela'];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('catalog has complete materials and validates without problems', () => {
  assert.deepEqual([...MATERIAL_NAMES].sort(),
    ['ceramic', 'cloth', 'glass', 'grass', 'metal', 'paper', 'plastic', 'tile', 'wood']);
  for (const name of MATERIAL_NAMES) {
    const material = MATERIALS[name];
    for (const key of ['density', 'staticFriction', 'dynamicFriction', 'restitution',
      'hardness', 'brittleness', 'acousticResonance', 'impactSoundBank',
      'scrapeSoundBank', 'breakSoundBank'])
      assert.ok(material[key] !== undefined, `${name}.${key}`);
    assert.ok(material.density > 0, `${name} density`);
    assert.ok(material.staticFriction >= material.dynamicFriction, `${name} friction order`);
    assert.equal(material.impactSoundBank, `materials.${name}.hit`);
    assert.equal(material.scrapeSoundBank, `materials.${name}.scrape`);
    assert.equal(material.breakSoundBank, `materials.${name}.break`);
  }
  assert.deepEqual(profileDataProblems(), []);
  assert.deepEqual(validateProfileData(), []);
  assert.equal(PROFILE_DATA.schemaVersion, 1);
});

test('every bedroom scene prop and every code-built bedroom object resolves', () => {
  assert.equal(SCENE_IDS.length, 67);
  for (const id of SCENE_IDS) {
    assert.equal(hasInteractable(id), true, `scene prop ${id}`);
    assert.doesNotThrow(() => interactableProfile(id), id);
  }
  for (const id of [...CODE_IDS, ...CANDY_IDS]) {
    assert.equal(hasInteractable(id), true, `code object ${id}`);
    assert.doesNotThrow(() => interactableProfile(id), id);
  }
  assert.deepEqual(new Set(INTERACTABLE_IDS).size, INTERACTABLE_IDS.length);
});

test('resolved profile composes all optional modules and is immutable', () => {
  const mug = interactableProfile('wde_78');
  assert.deepEqual(Object.keys(mug.modules), PROFILE_MODULE_NAMES);
  assert.equal(mug.id, 'wde_78');
  assert.equal(mug.name, 'Caneca de cerâmica');
  assert.equal(mug.scene, 'bedroom');
  assert.equal(mug.source.kind, 'scene-prop');
  assert.equal(mug.source.id, 'wde_78');
  assert.equal(mug.modules.PhysicsBody.mass, .23);
  assert.equal(mug.modules.PhysicsBody.material, 'ceramic');
  assert.equal(mug.modules.MaterialProfile.material, 'ceramic');
  assert.equal(mug.modules.MaterialProfile.density, MATERIALS.ceramic.density);
  assert.equal(mug.modules.GrabProfile.gripType, 'handle');
  assert.equal(mug.modules.GrabProfile.hands, 1);
  assert.equal(mug.modules.DamageProfile.breakSpeed, 3.1);
  assert.equal(mug.modules.Container.kind, 'cup');
  assert.equal(mug.modules.LiquidContainer.liquid, 'coffee');
  assert.equal(mug.modules.LiquidContainer.fillL, .16);
  assert.equal(mug.modules.HapticProfile.heavy, false);
  assert.equal(Object.isFrozen(mug), true);
  assert.equal(Object.isFrozen(mug.modules), true);
  assert.equal(Object.isFrozen(mug.modules.GrabProfile), true);
  assert.equal(interactableProfile('wde_78'), mug, 'same id and strength is cached');
});

test('template inheritance shares the ball profile but keeps instance identity', () => {
  const first = interactableProfile('wde_57');
  const last = interactableProfile('wde_76');
  assert.equal(first.name, 'Bolinha de borracha');
  assert.equal(last.name, first.name);
  assert.equal(first.modules.PhysicsBody.mass, .035);
  assert.equal(first.modules.PhysicsBody.collider, 'sphere');
  assert.equal(first.modules.GrabProfile.assistRadiusM, .13);
  assert.equal(first.source.id, 'wde_57');
  assert.equal(last.source.id, 'wde_76');
  assert.notEqual(first, last);
  assert.equal(PROFILE_DATA.objects.wde_57.extends, 'rubber-ball');
});

test('every profile is valid and material/audio modules are internally consistent', () => {
  for (const id of INTERACTABLE_IDS) {
    const profile = interactableProfile(id);
    assert.deepEqual(profileProblems(profile), [], id);
    assert.deepEqual(validateInteractableProfile(profile), [], id);
    const body = profile.modules.PhysicsBody;
    const material = profile.modules.MaterialProfile;
    assert.ok(body, `${id} PhysicsBody`);
    assert.ok(material, `${id} MaterialProfile`);
    assert.equal(body.material, material.material, id);
    assert.equal(body.densityKgM3, MATERIALS[material.material].density, id);
    assert.equal(material.impactSoundBank, MATERIALS[material.material].impactSoundBank, id);
    assert.ok(profile.modules.HapticProfile, `${id} HapticProfile`);
  }
});

test('heavy objects use the documented one-hand grace period and two-hand grip', () => {
  assert.equal(ONE_HAND_CAPACITY_KG, 4);
  assert.equal(HEAVY_ONE_HAND_SECONDS, 2);
  assert.equal(requiresTwoHands(3.99, 1), false);
  assert.equal(requiresTwoHands(4.01, 1), true);
  assert.equal(requiresTwoHands(4.01, 2), false);
  assert.equal(requiresTwoHands(8.01, 2), true);
  assert.equal(oneHandHoldSeconds(3.99, 1), null);
  assert.equal(oneHandHoldSeconds(4.5, 1), 2);
  assert.equal(handCapacityKg(1), 4);
  assert.equal(handCapacityKg(2), 8);
  assert.equal(normalizeStrength(2), 2);
  assert.equal(normalizeStrength(0), DEFAULT_STRENGTH);
  assert.equal(shouldDropOneHand(4.5, 1, 1.99), false);
  assert.equal(shouldDropOneHand(4.5, 1, 2), true);
  assert.equal(shouldDropOneHand(2, 1, 20), false);

  const monitor = interactableProfile('desk-monitor');
  assert.equal(monitor.modules.PhysicsBody.mass, 4.5);
  assert.equal(monitor.modules.GrabProfile.heavy, true);
  assert.equal(monitor.modules.GrabProfile.hands, 2);
  assert.equal(monitor.modules.GrabProfile.requiresTwoHands, true);
  assert.equal(monitor.modules.GrabProfile.oneHandSeconds, 2);
  assert.ok(monitor.modules.GrabProfile.maxForceN >= 460);
  assert.equal(monitor.modules.HapticProfile.heavy, true);

  const stronger = interactableProfile('desk-monitor', { strength: 2 });
  assert.equal(stronger.modules.GrabProfile.heavy, false);
  assert.equal(stronger.modules.GrabProfile.oneHandSeconds, null);
  assert.equal(stronger.modules.GrabProfile.hands, 2, 'explicit two-hand object stays two-hand');

  for (const id of INTERACTABLE_IDS) {
    const profile = interactableProfile(id);
    const grab = profile.modules.GrabProfile;
    if (!grab) continue;
    if (grab.heavy) {
      assert.equal(grab.hands, 2, `${id} heavy hands`);
      assert.equal(grab.oneHandSeconds, 2, `${id} heavy budget`);
      assert.equal(profile.modules.PhysicsBody.mass > handCapacityKg(1), true, id);
    }
  }
});

test('mechanisms, damage, containers and liquids are described by data', () => {
  const door = interactableProfile('wde_187');
  assert.equal(door.modules.MechanicalJoint.type, 'hinge');
  assert.equal(door.modules.MechanicalJoint.role, 'door');
  assert.equal(door.modules.MechanicalJoint.handleId, 'wde_36');
  assert.equal(door.modules.GrabProfile, null);
  assert.ok(JOINT_TYPES.includes(door.modules.MechanicalJoint.type));

  const knob = interactableProfile('wde_36');
  assert.equal(knob.modules.MechanicalJoint.type, 'knob');
  assert.equal(knob.modules.MechanicalJoint.latch, 'spring');

  const drawer = interactableProfile('wde_46');
  assert.equal(drawer.modules.MechanicalJoint.type, 'slider');
  assert.equal(drawer.modules.MechanicalJoint.travelM, .31);
  assert.equal(drawer.modules.Container.kind, 'drawer');
  assert.equal(drawer.modules.GrabProfile.throwScale, 0);

  const laptop = interactableProfile('Notebook dobrável');
  assert.equal(laptop.modules.MechanicalJoint.role, 'laptop-lid');
  assert.deepEqual(laptop.modules.MechanicalJoint.limitsDeg, [0, 125]);
  assert.equal(laptop.modules.DamageProfile.components.length, 4);
  assert.equal(laptop.modules.DamageProfile.components[0].id, 'screen');

  const plate = interactableProfile('wde_106');
  assert.equal(plate.modules.Container.supportSurface, true);
  assert.equal(plate.modules.Container.hollow, false);
  assert.equal(plate.modules.GrabProfile.hands, 2);

  const bottle = interactableProfile('desk-water-bottle');
  assert.equal(bottle.modules.LiquidContainer.fillL, .3);
  assert.equal(bottle.modules.LiquidContainer.capacityL, .5);
  assert.equal(bottle.modules.LiquidContainer.drinkable, true);
  assert.equal(bottle.modules.LiquidContainer.surface, 'gravity');

  for (const id of INTERACTABLE_IDS) {
    const liquid = interactableProfile(id).modules.LiquidContainer;
    if (!liquid) continue;
    assert.ok(liquid.capacityL > 0, `${id} capacity`);
    assert.ok(liquid.fillL >= 0 && liquid.fillL <= liquid.capacityL, `${id} fill`);
    assert.ok(['gravity', 'local', 'none'].includes(liquid.surface), `${id} surface`);
  }
});

test('cannon material pairs expose symmetric friction and restitution', () => {
  const pair = cannonMaterialPair('ceramic', 'wood');
  assert.equal(pair.materialA, 'ceramic');
  assert.equal(pair.materialB, 'wood');
  assert.equal(pair.staticFriction, Math.sqrt(MATERIALS.ceramic.staticFriction * MATERIALS.wood.staticFriction));
  assert.equal(pair.dynamicFriction, Math.sqrt(MATERIALS.ceramic.dynamicFriction * MATERIALS.wood.dynamicFriction));
  assert.equal(pair.friction, pair.dynamicFriction);
  assert.equal(pair.restitution, Math.max(MATERIALS.ceramic.restitution, MATERIALS.wood.restitution));
  assert.deepEqual(cannonContactMaterial('wood', 'ceramic'), {
    materialA: 'wood', materialB: 'ceramic',
    staticFriction: pair.staticFriction, dynamicFriction: pair.dynamicFriction,
    friction: pair.friction, restitution: pair.restitution
  });
  const scaled = cannonMaterialPair('ceramic', 'wood', { frictionScale: .5, restitutionScale: 2 });
  assert.equal(scaled.friction, pair.friction * .5);
  assert.equal(scaled.restitution, pair.restitution * 2);
  // Grass absorbs energy: its low restitution wins against a bouncy prop.
  const grassPair = cannonMaterialPair('plastic', 'grass');
  assert.equal(grassPair.restitution, Math.min(MATERIALS.plastic.restitution, MATERIALS.grass.restitution));
  assert.ok(grassPair.restitution <= .05, `grass pair restitution ${grassPair.restitution}`);
  assert.equal(cannonMaterialPair('grass', 'plastic').restitution, grassPair.restitution);
  assert.throws(() => cannonMaterialPair('unobtainium', 'wood'), /unknown material/);
  assert.equal(materialProfile('unobtainium'), null);
});

test('cannon material set accepts the caller namespace without importing it', () => {
  const set = createCannonMaterialSet(CANNON);
  assert.deepEqual(Object.keys(set.materials).sort(), [...MATERIAL_NAMES].sort());
  assert.equal(set.contacts.length, MATERIAL_NAMES.length * (MATERIAL_NAMES.length + 1) / 2);
  assert.ok(set.materials.glass instanceof CANNON.Material);
  assert.ok(set.contacts[0] instanceof CANNON.ContactMaterial);
  assert.throws(() => createCannonMaterialSet({}), /cannon-es namespace/);
});

test('validation catches malformed resolved profiles and catalog mutations', () => {
  const badProfile = clone(interactableProfile('wde_57'));
  badProfile.modules.GrabProfile.hands = 3;
  badProfile.modules.GrabProfile.heavy = true;
  badProfile.modules.GrabProfile.oneHandSeconds = 1;
  badProfile.modules.MaterialProfile.material = 'unobtainium';
  badProfile.modules.HapticProfile.impact = 2;
  const profileIssues = profileProblems(badProfile);
  assert.ok(profileIssues.some(issue => /hands/.test(issue)));
  assert.ok(profileIssues.some(issue => /one-hand budget/.test(issue)));
  assert.ok(profileIssues.some(issue => /MaterialProfile.material/.test(issue)));
  assert.ok(profileIssues.some(issue => /impact/.test(issue)));

  const badLiquidProfile = clone(interactableProfile('wde_78'));
  badLiquidProfile.modules.LiquidContainer.fillL = 1;
  assert.ok(profileProblems(badLiquidProfile).some(issue => /fillL/.test(issue)));

  const badData = clone(PROFILE_DATA);
  badData.schemaVersion = 99;
  badData.materials.empty = { label: 'Empty' };
  badData.objects.wde_36.extends = 'missing-template';
  const dataIssues = profileDataProblems(badData);
  assert.ok(dataIssues.some(issue => /schemaVersion/.test(issue)));
  assert.ok(dataIssues.some(issue => /materials\.empty/.test(issue)));
  assert.ok(dataIssues.some(issue => /missing-template/.test(issue)));
});

test('unknown ids fail loudly and helper APIs have stable names', () => {
  assert.throws(() => interactableProfile('missing'), /unknown interactable profile/);
  assert.throws(() => interactableEntry('missing'), /unknown interactable profile/);
  assert.throws(() => interactableProfile(''), /non-empty string/);
  assert.equal(hasInteractable('missing'), false);
  assert.equal(hasInteractable(42), false);
  assert.equal(interactableProfiles().length, INTERACTABLE_IDS.length);
  assert.equal(interactableProfiles({ strength: 2 })[0].strength.value, 2);
});

test('haptic curves are bounded and vary with material and mass', () => {
  const ball = interactableProfile('wde_57').modules.HapticProfile;
  const monitor = interactableProfile('desk-monitor').modules.HapticProfile;
  const pillow = interactableProfile('wde_37').modules.HapticProfile;
  for (const profile of [ball, monitor, pillow]) {
    for (const key of ['touch', 'impact', 'resistance'])
      assert.ok(profile[key] >= 0 && profile[key] <= 1, key);
    assert.ok(profile.frequencyHz >= 20 && profile.frequencyHz <= 400);
  }
  assert.ok(monitor.impact > ball.impact);
  assert.ok(monitor.resistance > ball.resistance);
  assert.ok(pillow.frequencyHz < monitor.frequencyHz);
});
