import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDateDirector } from '../src/date/director.mjs';
import { eventFeedback } from '../src/date/event-feedback.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const { personas } = content('personas');
const { events: catalog } = content('events');
const dialogue = content('dialogue');
const reactions = content('date-reactions');
const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId: 'luiza', substance: 'none', profileIndex: 0 };
const fastEvents = { firstEventMinSeconds: 999, firstEventMaxSeconds: 999, checkMinSeconds: 999,
  checkMaxSeconds: 999, opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 6 };

const makeDirector = (matchId = 'luiza', ambientOnly = false) => {
  const director = createDateDirector({ ...entry, matchId }, {
    sessionId: 'bird-heist-test', seed: 7, catalog, ambientOnly,
    persona: personas.find(person => person.id === matchId),
    dialogue, reactions, eventConfig: fastEvents
  });
  director.tick(8);
  return director;
};

test('bird_heist is a bar-only Luiza event with recover/punish/escaped choices', () => {
  const event = catalog.find(item => item.id === 'bird_heist');
  assert.ok(event);
  assert.equal(event.physicalOnly, true);
  assert.equal(event.scripted, true, 'opened by the venue at a fixed time, not rolled by the scheduler');
  assert.notEqual(event.passive, true);
  assert.deepEqual(event.venueIds, ['bar']);
  assert.deepEqual(event.personaIds, ['luiza']);
  assert.deepEqual(event.choices.map(choice => choice.id), ['recover', 'punish', 'escaped']);
  for (const choice of event.choices) {
    const feedback = eventFeedback('bird_heist', choice.id, 'luiza');
    assert.ok(feedback?.line && feedback.gesture);
    assert.equal(eventFeedback('bird_heist', choice.id, 'caio'), null);
  }
});

test('the director opens bird_heist on demand and applies each outcome delta', () => {
  const deltas = {
    recover: { interest: 2, awkwardness: 0 },
    punish: { interest: -4, awkwardness: 5 },
    escaped: { interest: 0, awkwardness: 4 }
  };
  for (const [choice, delta] of Object.entries(deltas)) {
    const director = makeDirector();
    const before = { ...director.view().session.relationship };
    assert.equal(director.openBeat('bird_heist'), true);
    assert.equal(director.openBeat('bird_heist'), false, 'cannot reopen while active');
    assert.equal(director.view().beat.definition.id, 'bird_heist');
    director.tick(1.3);
    assert.deepEqual(director.view().choices, [], 'physical-only event has no menu choices');
    assert.equal(director.choose(choice), true);
    const after = director.view();
    assert.equal(after.beat.choiceId, choice);
    assert.ok(after.session.completedEventIds.includes('bird_heist'));
    assert.deepEqual(after.actions.at(-1), { eventId: 'bird_heist', choiceId: choice });
    assert.equal(after.session.relationship.interest - before.interest, delta.interest);
    assert.equal(after.session.relationship.awkwardness - before.awkwardness, delta.awkwardness);
  }
});

test('the physical-only choice window timeout resolves to escaped', () => {
  const director = makeDirector();
  assert.equal(director.openBeat('bird_heist'), true);
  director.tick(1.3);
  director.tick(3.3);
  assert.equal(director.view().beat.phase, 'choice_window');
  assert.deepEqual(director.view().choices, []);
  // The slow heist needs room: the beat stays open for its own 30 s window.
  const event = catalog.find(item => item.id === 'bird_heist');
  assert.equal(event.choiceWindowSeconds, 30);
  director.tick(20);
  assert.equal(director.view().beat.choiceId, undefined, 'still waiting 25 s in');
  director.tick(15);
  assert.equal(director.view().beat.choiceId, 'escaped');
  assert.ok(director.view().session.completedEventIds.includes('bird_heist'));
});

test('openBeat refuses another persona and does not disturb scheduled beats', () => {
  assert.equal(makeDirector('rafa').openBeat('bird_heist'), false);
  assert.equal(makeDirector('caio').openBeat('bird_heist'), false);
  const director = makeDirector();
  assert.equal(director.openBeat('missing_event'), false);
  assert.equal(director.view().beat, undefined);
});

test('the boteco bird can steal once while the conversation continues', () => {
  const director = makeDirector('luiza', true);
  const before = director.view();
  assert.ok(director.openBeat('bird_heist'));
  const during = director.view();
  assert.equal(during.ambientEvent.id, 'bird_heist');
  assert.equal(during.beat, undefined);
  assert.equal(during.canSpeak, true);
  assert.deepEqual(during.choices, before.choices);
  assert.ok(director.choose('honest'));
  assert.equal(director.openBeat('bird_heist'), false);
});
