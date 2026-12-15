import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDateDirector } from '../src/date/director.mjs';
import { buildImpactEvent } from '../src/date/impact-event.mjs';
import { sceneProfile } from '../src/interaction/scene-coverage.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const { personas } = content('personas');
const { events: catalog } = content('events');
const dialogue = content('dialogue');
const reactions = content('date-reactions');
const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId: 'caio', substance: 'none', profileIndex: 0 };
const fastEvents = { firstEventMinSeconds: 0, firstEventMaxSeconds: 0, checkMinSeconds: 1,
  checkMaxSeconds: 1, opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 6 };
const caio = () => personas.find(person => person.id === 'caio');

test('Caio can keep talking and ask for the bill without the retired park event', () => {
  assert.ok(!catalog.some(event => event.id === 'dog_poop'));
  assert.equal(sceneProfile('poop'), null);
  const director = createDateDirector(entry, { sessionId: 'park', seed: 5, catalog,
    persona: caio(), dialogue, reactions, eventConfig: fastEvents });
  director.tick(7.5);
  for (let turn = 0; turn < 4; turn++) {
    assert.ok(director.choose('honest'));
    director.tick(5.6);
  }
  director.tick(100);
  assert.equal(director.view().beat, undefined);
  assert.deepEqual(director.view().session.completedEventIds, []);
  assert.ok(director.choose('finish'));
});

test('a checkpoint from the retired park event resumes without its beat or choices', () => {
  const options = { sessionId: 'park', seed: 5, catalog, persona: caio(), dialogue, reactions };
  const initial = createDateDirector(entry, options);
  initial.tick(80);
  const saved = initial.snapshot();
  saved.beatId = saved.session.activeEventId = 'dog_poop';
  saved.beatPhase = 'choice_window';
  saved.session.completedEventIds.push('dog_poop');
  saved.actions.push({ eventId: 'dog_poop', choiceId: 'ignore' });
  const resumed = createDateDirector(entry, { ...options, checkpoint: saved });
  assert.equal(resumed.view().session.phase, 'dialogue');
  assert.equal(resumed.view().session.activeEventId, null);
  assert.deepEqual(resumed.view().session.completedEventIds, []);
  assert.deepEqual(resumed.view().actions, []);
  assert.equal(resumed.view().beat, undefined);
  assert.ok(resumed.choose('finish'));
});

test('ordinary park impacts still trigger the light impact reaction', () => {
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
  assert.equal(director.view().reaction.id, 'impact_light');
  assert.notEqual(director.view().session.phase, 'ending');
});
