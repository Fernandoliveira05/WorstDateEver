import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SURFACE_MATERIAL, SURFACE_MATERIALS, breakCuePath, createImpactResolver,
  createScatterer, effectiveMass, energyPosition, equalPowerLayers,
  impactCharacter, impactCharacterTable, impactCuePath, impactEnergy,
  impactLayerFromEnergy, normalizeSurfaceMaterial, objectAcoustics, objectCuePath
} from '../src/interaction/physics-audio.mjs';
import { MATERIAL_NAMES, MATERIALS } from '../src/interaction/profiles.mjs';
import audioCatalog from '../content/shared/audio-design.json' with { type: 'json' };

const CATALOG = audioCatalog;
const EVENT = {
  objectIdA: 'desk-chair', materialA: 'wood', materialB: 'wood',
  normalSpeed: 2, massA: 8
};

test('the catalog matrix covers every material pair and is symmetric', () => {
  const order = CATALOG.physicsAudio.materialOrder;
  assert.deepEqual(order, MATERIAL_NAMES);
  assert.equal(CATALOG.physicsAudio.matrix.length, order.length);
  const table = impactCharacterTable();
  for (const a of order) {
    assert.equal(Object.keys(table[a]).length, order.length, `${a} row`);
    for (const b of order) {
      const character = table[a][b];
      assert.ok(character && character.id, `${a}/${b} has a character`);
      assert.ok(CATALOG.physicsAudio.characters[character.id], `${a}/${b} references a real character`);
      assert.equal(table[b][a].id, character.id, `${a}/${b} is mirrored`);
    }
  }
});

test('impact character applies object material, mirror and fallback', () => {
  assert.equal(impactCharacter('glass', 'wood').id, 'muted-clink');
  assert.equal(impactCharacter('wood', 'glass').id, 'muted-clink');
  assert.equal(impactCharacter('glass', 'wood').mirrored, false);
  assert.equal(impactCharacter('made-up', 'also-made-up').fallback, true);
  assert.ok(impactCharacter('glass', 'wood').brightness > 0);
});

test('surface aliases map to audible materials and keep known materials', () => {
  assert.equal(normalizeSurfaceMaterial('carpet'), 'cloth');
  assert.equal(normalizeSurfaceMaterial('stone'), 'tile');
  assert.equal(normalizeSurfaceMaterial('glass'), 'glass');
  // Grass is a first-class catalog material now; it must not be folded away
  // before the surface damping/lowpass lookup.
  assert.equal(normalizeSurfaceMaterial('grass'), 'grass');
  assert.equal(normalizeSurfaceMaterial(null), DEFAULT_SURFACE_MATERIAL);
  assert.equal(SURFACE_MATERIALS.grass, 'cloth', 'alias kept for catalogs without grass');
});

test('grass impacts resolve to a soft character and a low-passed filter', () => {
  const resolver = createImpactResolver({ now: 0, rng: () => .5 });
  const grass = resolver.resolve({
    objectIdA: 'park-cup-0', materialA: 'glass', materialB: 'grass',
    normalSpeed: 2.4, massA: .11
  }, 0);
  assert.equal(grass.play, true);
  assert.equal(grass.surface, 'grass');
  assert.equal(grass.character.id, 'muffled-contact');
  assert.ok(grass.filter.frequency < 3000, `grass lowpass ${grass.filter.frequency}`);
  const wood = resolver.resolve({
    objectIdA: 'park-cup-0', materialA: 'glass', materialB: 'wood',
    normalSpeed: 2.4, massA: .11
  }, 1);
  assert.ok(grass.filter.frequency < wood.filter.frequency,
    `grass ${grass.filter.frequency} < wood ${wood.filter.frequency}`);
});

test('object acoustics prefers overrides, then profiles, then the audio object material', () => {
  const monitor = objectAcoustics('desk-monitor');
  assert.equal(monitor.material, 'metal');
  assert.equal(monitor.massKg, 4.2);
  assert.equal(monitor.breakable, true);
  assert.equal(monitor.lowFrequency, true);
  assert.equal(monitor.source, 'override');

  const wardrobe = objectAcoustics('wardrobe');
  assert.equal(wardrobe.material, 'wood');
  assert.equal(wardrobe.massKg, 45);
  assert.equal(wardrobe.contents.kind, 'items');
  assert.equal(wardrobe.contents.count, 11);
  assert.equal(wardrobe.source, 'profile');
  assert.equal(wardrobe.breakable, false);

  // Not every audio-catalog id has an interaction profile; the audio object's
  // material must still win over the generic wood fallback.
  assert.equal(objectAcoustics('coffee-cup').material, 'ceramic');
  assert.equal(objectAcoustics('wine-glass').material, 'glass');
});

test('energy uses effective mass, kinetic speed or solver impulse', () => {
  assert.equal(effectiveMass(2, 2), 1);
  assert.equal(effectiveMass(2, 0), 2);
  assert.equal(effectiveMass(0, 3), 3);
  assert.equal(effectiveMass(0, 0), 1);
  assert.equal(impactEnergy({ normalSpeed: 2, massA: 1 }), 2);
  assert.equal(impactEnergy({ impulse: 2, massA: 1 }), 2);
  assert.equal(impactEnergy({ normalSpeed: 0, massA: 10, impulse: 4 }), .8);
});

test('equal-power layers sum to unity and peak at the intended band', () => {
  for (const position of [0, .2, .5, .8, 1]) {
    const layers = equalPowerLayers(position);
    const power = layers.soft ** 2 + layers.medium ** 2 + layers.hard ** 2;
    assert.ok(Math.abs(power - 1) < .002, `power at ${position}`);
  }
  assert.deepEqual(equalPowerLayers(0), { soft: 1, medium: 0, hard: 0 });
  assert.deepEqual(equalPowerLayers(.5), { soft: 0, medium: 1, hard: 0 });
  assert.deepEqual(equalPowerLayers(1), { soft: 0, medium: 0, hard: 1 });
  assert.equal(impactLayerFromEnergy(.0001, { material: 'cloth' }), 'soft');
  assert.equal(impactLayerFromEnergy(20, { material: 'glass' }), 'hard');
});

test('energy position is monotonic and material aware', () => {
  const wood = [.001, .01, .1, 1].map(energy => energyPosition(energy, { material: 'wood' }));
  for (let index = 1; index < wood.length; index++)
    assert.ok(wood[index] >= wood[index - 1]);
  assert.equal(energyPosition(0), 0);
  const soft = energyPosition(.02, { material: 'cloth' });
  const hard = energyPosition(.02, { material: 'metal' });
  assert.ok(hard > soft, 'hard materials reach the hard layer sooner');
});

test('cue paths prefer object sound sets, then object cues, then material banks', () => {
  const monitor = objectAcoustics('desk-monitor');
  assert.equal(impactCuePath('metal', 'hard', monitor), 'objects.desk-monitor.hit');
  assert.equal(breakCuePath('metal', monitor), 'materials.glass.break');
  assert.equal(objectCuePath('desk-monitor', 'hit'), 'objects.desk-monitor.hit');
  assert.equal(objectCuePath('missing-object', 'hit'), null);
  assert.equal(impactCuePath('glass', 'soft', { id: 'coffee-cup' }), 'materials.glass.hit');
  assert.equal(breakCuePath('glass'), 'materials.glass.break');
  for (const material of MATERIAL_NAMES)
    assert.equal(impactCuePath(material, 'medium'), MATERIALS[material].impactSoundBank);
});

test('resolver suppresses below-threshold, resting, grouped, cooldown and weak voices', () => {
  const resolver = createImpactResolver({ now: 0, rng: () => .5, voiceLimit: 2 });
  const quiet = resolver.resolve({ ...EVENT, normalSpeed: 0, impulse: .001, massA: .1 }, 0);
  assert.equal(quiet.play, false);
  assert.equal(quiet.reason, 'below-threshold');

  const resting = resolver.resolve({ ...EVENT, normalSpeed: .1, massA: .1 }, .01);
  assert.equal(resting.play, false);
  assert.equal(resting.reason, 'resting');

  const first = resolver.resolve({ ...EVENT, normalSpeed: 3 }, 1);
  assert.equal(first.play, true);
  const grouped = resolver.resolve({ ...EVENT, normalSpeed: 3.01 }, 1.1);
  assert.equal(grouped.play, false);
  assert.equal(grouped.reason, 'contact-grouped');

  const cooldown = resolver.resolve({ ...EVENT, normalSpeed: 3 }, 2);
  assert.equal(cooldown.play, true);
  // Louder than the previous contact (so grouping does not absorb it) but the
  // same layer within the 70 ms body cooldown.
  const repeat = resolver.resolve({ ...EVENT, normalSpeed: 4 }, 2.03);
  assert.equal(repeat.play, false);
  assert.equal(repeat.reason, 'cooldown');

  const voiceA = createImpactResolver({ now: 0, voiceLimit: 1, rng: () => .5 });
  assert.equal(voiceA.resolve({ ...EVENT, normalSpeed: 2 }, 0).play, true);
  const voiceB = voiceA.resolve({
    objectIdA: 'bedside-clock', materialA: 'plastic', materialB: 'wood',
    normalSpeed: 1, massA: .35
  }, .01);
  assert.equal(voiceB.play, false);
  assert.equal(voiceB.reason, 'voice-limit');
});

test('resolver only breaks breakable objects but always honours an explicit break', () => {
  const resolver = createImpactResolver({ now: 0, rng: () => .5 });
  const chair = resolver.resolve({
    objectIdA: 'desk-chair', materialA: 'wood', materialB: 'tile',
    normalSpeed: 9, massA: 8
  }, 0);
  assert.equal(chair.break, false, 'non-breakable furniture must not shatter');

  const monitor = createImpactResolver({ now: 0, rng: () => .5 }).resolve({
    objectIdA: 'desk-monitor', materialA: 'metal', materialB: 'tile',
    normalSpeed: 5, massA: 4.2
  }, 0);
  assert.equal(monitor.break, true);
  assert.equal(monitor.cuePath, 'materials.glass.break');

  const explicit = createImpactResolver({ now: 0, rng: () => .5 }).resolveBreak({
    objectIdA: 'wine-glass', materialA: 'glass', materialB: 'wood',
    normalSpeed: 1, massA: .2
  }, 0);
  assert.equal(explicit.play, true);
  assert.equal(explicit.break, true);
  assert.equal(explicit.cuePath, 'materials.glass.break');
});

test('resolved requests carry material, layers, filter, gain, detune and contents', () => {
  const resolver = createImpactResolver({ now: 0, rng: () => .25 });
  const resolved = resolver.resolve({
    objectIdA: 'laundry-basket', materialA: 'wood', materialB: 'carpet',
    normalSpeed: 3, massA: 1.4, point: [1, 2, 3]
  }, 0);
  assert.equal(resolved.play, true);
  assert.equal(resolved.material, 'wood');
  assert.equal(resolved.surface, 'cloth');
  assert.ok(resolved.layers.soft >= 0 && resolved.layers.hard >= 0);
  assert.ok(resolved.gain > 0 && resolved.gain <= 1);
  assert.ok(Math.abs(resolved.detune) <= resolver.limits.detuneCents);
  assert.ok(resolved.filter.frequency >= 420 && resolved.filter.frequency <= 17000);
  assert.equal(resolved.contents.kind, 'cloth');
  assert.ok(resolved.contents.gain > 0);
  assert.equal(resolved.cuePath, 'objects.laundry-basket.hit');
});

test('scatterer never repeats within its window', () => {
  const scatterer = createScatterer({ rng: () => .999, window: 2 });
  const picks = [];
  for (let index = 0; index < 40; index++) picks.push(scatterer.pick([0, 1, 2, 3]));
  for (let index = 2; index < picks.length; index++) {
    assert.ok(!(picks[index] === picks[index - 1] && picks[index] === picks[index - 2]),
      `triple repeat at ${index}: ${picks.slice(index - 2, index + 1)}`);
  }
  assert.ok(new Set(picks).size > 1);
  scatterer.reset();
  assert.equal(scatterer.pick([]), null);
  assert.equal(scatterer.pick(['only']), 'only');
});
