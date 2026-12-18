import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDateDirector } from '../src/date/director.mjs';
import { eligibleEvents, evaluateEventOpportunity } from '../src/date/event-core.mjs';
import { buildImpactEvent } from '../src/date/impact-event.mjs';
import { buildParkPoop } from '../src/date/park-scene.js';
import { sceneProfile } from '../src/interaction/scene-coverage.mjs';
import { createDogState } from '../src/date/dog-state.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const { personas } = content('personas');
const { events: catalog } = content('events');
const dialogue = content('dialogue');
const reactions = content('date-reactions');
const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId: 'caio', substance: 'none', profileIndex: 0 };
const fastEvents = { firstEventMinSeconds: 0, firstEventMaxSeconds: 0, checkMinSeconds: 1,
  checkMaxSeconds: 1, opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 6 };
const dogPoopEvent = () => catalog.find(event => event.id === 'dog_poop');
const caio = () => personas.find(person => person.id === 'caio');

test('the dog-poop event is park-only (caio at cafe), turn-gated and once per date', () => {
  const event = dogPoopEvent();
  assert.ok(event, 'dog_poop is in the catalog');
  assert.deepEqual(event.venueIds, ['cafe']);
  assert.deepEqual(event.personaIds, ['caio']);
  // Reachable for caio at the park once the conversation is underway.
  assert.ok(eligibleEvents({ catalog, venueId: 'cafe', personaId: 'caio', time: 200,
    talkTurns: 4, relationship: {} }).some(e => e.id === 'dog_poop'));
  // Never in other venues or for other personas.
  for (const [venueId, personaId] of [['sushi', 'rafa'], ['bistro', 'bia'], ['bar', 'luiza'], ['cafe', 'rafa']]) {
    assert.ok(!eligibleEvents({ catalog, venueId, personaId, time: 200,
      talkTurns: 4, relationship: {} }).some(e => e.id === 'dog_poop'),
      `${venueId}/${personaId} must not see dog_poop`);
  }
  // The opening conversation is not interrupted: four turns are required.
  assert.ok(!eligibleEvents({ catalog, venueId: 'cafe', personaId: 'caio', time: 200,
    talkTurns: 3, relationship: {} }).some(e => e.id === 'dog_poop'));
  // Completed means completed: it never re-fires.
  assert.ok(!eligibleEvents({ catalog, venueId: 'cafe', personaId: 'caio', time: 200,
    talkTurns: 4, relationship: {}, completed: ['dog_poop'] }).some(e => e.id === 'dog_poop'));
});

test('the dog-poop event respects the opportunity chance and the gap cooldown', () => {
  const only = catalog.filter(event => event.id === 'dog_poop');
  const base = { catalog: only, venueId: 'cafe', personaId: 'caio', time: 200,
    talkTurns: 4, relationship: {}, lastEventAt: 40, config: fastEvents };
  assert.equal(evaluateEventOpportunity({ ...base, rand: () => 0 }).id, 'dog_poop');
  // The dog raises the odds while it is eligible: a roll the default 34%
  // would reject still fires, and only a roll above its 85% is rejected.
  assert.equal(dogPoopEvent().opportunityChance, .85);
  assert.equal(evaluateEventOpportunity({ ...base, rand: () => .8,
    config: { ...fastEvents, opportunityChance: .34 } }).id, 'dog_poop');
  assert.equal(evaluateEventOpportunity({ ...base, rand: () => .9,
    config: { ...fastEvents, opportunityChance: .34 } }), null);
  // Too soon after the previous event is rejected.
  assert.equal(evaluateEventOpportunity({ ...base, time: 130, lastEventAt: 100, rand: () => 0,
    config: { ...fastEvents, minimumGapSeconds: 90 } }), null);
});

test('the poop prop resolves a grab-and-throw profile with a light soft body', () => {
  const profile = sceneProfile('poop');
  assert.ok(profile, 'poop has an interaction profile');
  assert.equal(profile.modules.PhysicsBody.mass, .05);
  assert.equal(profile.modules.PhysicsBody.material, 'cloth');
  assert.ok(profile.modules.GrabProfile, 'poop is grabbable');
  assert.equal(profile.modules.GrabProfile.gripType, 'pinch');
  assert.equal(profile.modules.DamageProfile, null, 'poop never breaks');
  const built = buildParkPoop(THREE);
  assert.ok(built.mesh instanceof THREE.Group);
  assert.equal(built.mesh.children.length, 3, 'a small soft pile, not a single sphere');
  assert.ok(built.size.every(value => value > 0));
  assert.equal(built.mass, .05);
});

test('the dog can squat on demand and resume following the walker', () => {
  const dog = createDogState({ x: 0, z: 0 });
  dog.attachOwner({ x: 0, z: 0, yaw: 0 });
  dog.goTo([1, 0, 1]);
  for (let frame = 0; frame < 600 && dog.mode !== 'idle'; frame++) dog.update(1 / 60, { x: 0, z: 0, yaw: 0 });
  dog.play('Sit');
  assert.equal(dog.clip, 'Sit');
  dog.update(1 / 60);
  assert.equal(dog.clip, 'Sit', 'the squat holds across updates');
  dog.resume();
  assert.equal(dog.mode, 'walkWithOwner');
});

test('throwing the poop at the date is a disgust reaction that ends the date', () => {
  const director = createDateDirector(entry, { sessionId: 'poop', seed: 1, catalog,
    persona: caio(), dialogue, reactions });
  director.tick(8); // seated, in dialogue
  const impact = buildImpactEvent({
    t: 9, prop: { id: 'poop', kind: 'poop', material: 'cloth', body: { mass: .05 } },
    speed: 3, impulse: .15, worldDir: [0, 0, -1],
    actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
    part: 'head', source: 'thrown', actorState: 'partial'
  });
  assert.equal(impact.objectKind, 'poop');
  assert.equal(director.react('impact_light', 3, impact.localDir, impact), true);
  const view = director.view();
  assert.equal(view.reaction.id, 'impact_poop');
  assert.equal(view.reaction.object, 'poop');
  // Caio plays the authored sequence: the immediate reaction is a startle,
  // the disgust hold follows (tests/park-disgust-sequence.test.mjs).
  assert.equal(view.gesture, 'startle');
  assert.equal(view.reactionSequence.id, 'impact_poop');
  assert.equal(view.session.phase, 'ending');
  assert.equal(view.result, 'disaster');
  assert.ok(view.departureAt > view.time, 'the date leaves');
  assert.match(view.finalFeedback, /cocô/i, 'the disgust line names the poop');
  assert.match(view.summary, /poop/i, 'the impact summary names the poop object');
});

test('a carried (held) poop counts too, not only a throw', () => {
  const director = createDateDirector(entry, { sessionId: 'poop-held', seed: 2, catalog,
    persona: caio(), dialogue, reactions });
  director.tick(8);
  const impact = buildImpactEvent({
    t: 9, objectKind: 'poop', material: 'cloth', mass: .05,
    speed: 1.2, impulse: .06, worldDir: [0, 0, -1],
    actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
    part: 'torso', source: 'held', actorState: 'active'
  });
  assert.equal(impact.objectKind, 'poop');
  assert.equal(impact.source, 'held');
  assert.equal(director.react('impact_light', 1.2, impact.localDir, impact), true);
  assert.equal(director.view().reaction.id, 'impact_poop');
  assert.equal(director.view().session.phase, 'ending');
});

test('the dog poop offers no choices: the date reacts with disgust on their own', () => {
  const only = catalog.filter(event => event.id === 'dog_poop');
  const director = createDateDirector(entry, { sessionId: 'passive-poop', seed: 5, catalog: only,
    persona: caio(), dialogue, reactions, eventConfig: fastEvents });
  director.tick(7.5);
  for (let i = 0; i < 4; i++) { assert.ok(director.choose('honest')); director.tick(5.6); }
  director.tick(60); // past minElapsedSeconds with 4 turns on the clock
  assert.equal(director.view().beat.definition.id, 'dog_poop');
  assert.equal(dogPoopEvent().passive, true);
  // Nothing to say about it while it plays, and the player cannot resolve it.
  assert.deepEqual(director.view().choices, []);
  assert.equal(director.choose('react'), false);
  const before = { ...director.view().session.relationship };
  director.tick(3.3);
  // It never opens a choice window: the date reacts and it resolves.
  assert.equal(director.view().beat.phase, 'resolve');
  assert.equal(director.view().beat.choiceId, 'react');
  assert.match(director.view().caption, /eca/i);
  assert.equal(director.view().gesture, 'disgust');
  assert.ok(director.view().session.completedEventIds.includes('dog_poop'));
  assert.equal(director.view().session.phase, 'dialogue');
  assert.equal(director.view().result, undefined, 'the reaction never ends the date');
  assert.equal(director.view().session.relationship.awkwardness, before.awkwardness + 2);
});

test('the poop impact leaves the other impact reactions unchanged', () => {
  const director = createDateDirector(entry, { sessionId: 'normal-hit', seed: 3, catalog,
    persona: caio(), dialogue, reactions });
  director.tick(8);
  const strawberry = buildImpactEvent({
    t: 9, prop: { id: 'strawberry-1', kind: 'strawberry', material: 'cloth', body: { mass: .008 } },
    speed: 3, impulse: .024, worldDir: [0, 0, -1],
    actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
    part: 'head', source: 'thrown', actorState: 'partial'
  });
  assert.equal(director.react('impact_light', 3, strawberry.localDir, strawberry), true);
  assert.equal(director.view().reaction.id, 'impact_light', 'a non-poop impact stays a light impact');
  assert.notEqual(director.view().session.phase, 'ending');
});

test('background events leave the current conversation and controls available', () => {
  const options = { sessionId: 'ambient', seed: 5, catalog, persona: caio(),
    dialogue, reactions, eventConfig: fastEvents, ambientOnly: true };
  const director = createDateDirector(entry, options);
  director.tick(7.5);
  for (const event of catalog.filter(event => event.id !== 'dog_poop'))
    assert.equal(director.openBeat(event.id), false);
  const before = director.view();
  assert.ok(director.openBeat('dog_poop'));
  const during = director.view();
  assert.equal(during.ambientEvent.id, 'dog_poop');
  assert.equal(during.beat, undefined);
  assert.equal(during.caption, before.caption);
  assert.deepEqual(during.session.relationship, before.session.relationship);
  assert.deepEqual(during.choices, before.choices);
  assert.ok(during.canSpeak && director.choose('honest'));
  director.tick(9);
  assert.equal(director.view().ambientEvent, null);

  const checkpoint = director.snapshot();
  checkpoint.beatId = checkpoint.session.activeEventId = 'awkward_friend';
  checkpoint.beatPhase = 'choice_window';
  const resumed = createDateDirector(entry, { ...options, checkpoint }).view();
  assert.equal(resumed.time, checkpoint.time);
  assert.equal(resumed.session.activeEventId, null);
  assert.equal(resumed.beat, undefined);
});
