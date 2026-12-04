import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { interactableProfile } from '../src/interaction/profiles.mjs';
import { objectAcoustics } from '../src/interaction/physics-audio.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const sushi = JSON.parse(readFileSync(root + 'content/shared/sushi-layout.json', 'utf8'));
const audio = JSON.parse(readFileSync(root + 'content/shared/audio-design.json', 'utf8'));

const prop = (id) => sushi.props.find(item => item.id === id);
const profile = (id) => interactableProfile(id).modules;

test('sushi tea cups are ceramic, not glass', () => {
  for (const [id, profileId] of [['cup', 'sushi-tea-cup'], ['sake-cup', 'sushi-tea-cup']]) {
    const layout = prop(id);
    assert.equal(layout.material, 'ceramic', `${id} layout material`);
    assert.equal(layout.profileId, profileId, `${id} profile`);
    const modules = profile(profileId);
    assert.equal(modules.PhysicsBody.material, 'ceramic', `${id} physics material`);
    assert.equal(modules.MaterialProfile.material, 'ceramic', `${id} material profile`);
    assert.equal(modules.DamageProfile.enabled, true, `${id} breaks on a hard drop`);
    assert.ok(modules.DamageProfile.breakSpeed >= 2.5,
      `${id} only breaks on a hard impact, got ${modules.DamageProfile.breakSpeed}`);
    assert.equal(modules.DamageProfile.soundBank, 'materials.ceramic.break', `${id} break cue`);
    assert.equal(modules.DamageProfile.impactSoundBank, 'materials.ceramic.hit', `${id} hit cue`);
  }
});

test('sushi teapot is iron/metal and does not break', () => {
  const layout = prop('sake-flask');
  assert.equal(layout.material, 'metal', 'layout material');
  assert.equal(layout.profileId, 'sushi-teapot', 'profile');
  const modules = profile('sushi-teapot');
  assert.equal(modules.PhysicsBody.material, 'metal', 'physics material');
  assert.equal(modules.MaterialProfile.material, 'metal', 'material profile');
  assert.equal(modules.DamageProfile, null, 'an iron teapot must not fracture');
  assert.equal(audio.objects['sake-flask'].material, 'metal', 'audio metadata must be metal');
});

test('catalog acoustics follow the ceramic cups and metal teapot', () => {
  for (const id of ['cup', 'sake-cup']) {
    const acoustics = objectAcoustics(id);
    assert.equal(acoustics.material, 'ceramic', `${id} acoustics`);
    assert.equal(acoustics.breakable, true, `${id} can break`);
  }
  const teapot = objectAcoustics('sake-flask');
  assert.equal(teapot.material, 'metal', 'teapot acoustics');
  assert.equal(teapot.breakable, false, 'teapot never breaks');
});
