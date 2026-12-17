import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDateDirector } from '../src/date/director.mjs';
import {
  EVENT_CAUSE_STAGES, EVENT_QTE_LEAD_IN, EVENT_VIEW_CONE_DEG, SEAT_HEAD,
  eventStage, friendArrivalSeconds, inViewCone, routeLengths, stageTimeline
} from '../src/date/event-causes.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const WORLD_EVENTS = ['water_spill', 'wrong_order', 'loud_guest', 'bathroom_mishap', 'dropped_menu', 'awkward_friend'];
// Venue key -> persona (cafe=picnic/caio, sushi/rafa, bistro/bia, bar/luiza).
const PERSONA = { picnic: 'caio', sushi: 'rafa', bistro: 'bia', bar: 'luiza' };
const events = content('events').events;
const VENUE_ID = { picnic: 'cafe', sushi: 'sushi', bistro: 'bistro', bar: 'bar' };
const applicable = (venue, event) => event.venueIds.includes(VENUE_ID[venue]) &&
  (!event.personaIds?.length || event.personaIds.includes(PERSONA[venue]));

test('every world event has a cause stage in each venue that can fire it, and only there', () => {
  for (const venue of Object.keys(PERSONA)) {
    const wanted = events.filter(event => WORLD_EVENTS.includes(event.id) && applicable(venue, event)).map(event => event.id);
    assert.ok(wanted.length >= 4, venue + ' fires at least four world events');
    assert.deepEqual(Object.keys(EVENT_CAUSE_STAGES[venue]).sort(), wanted.sort(), venue + ' stages match events.json');
  }
  // dog_poop and bird_heist keep their own existing choreography.
  for (const venue of Object.values(EVENT_CAUSE_STAGES)) {
    assert.equal(venue.dog_poop, undefined);
    assert.equal(venue.bird_heist, undefined);
  }
});

test('walking causes start outside the forward cone and end inside it', () => {
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    for (const [id, stage] of Object.entries(stages)) {
      if (!stage.route) continue;
      const first = stage.route[0], stand = stage.route[stage.contactIndex];
      assert.equal(inViewCone(venue, first), false, `${venue}/${id} must enter from outside the ${EVENT_VIEW_CONE_DEG} deg cone`);
      assert.equal(inViewCone(venue, stand), true, `${venue}/${id} must make contact inside the cone`);
    }
  }
});

test('stage timelines are monotonic and make contact exactly at contactTime', () => {
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    for (const [id, stage] of Object.entries(stages)) {
      if (id === 'awkward_friend') continue; // paced by friendArrivalSeconds instead
      let last = -1;
      for (let clock = 0; clock < 40; clock += .05) {
        const { amount } = stageTimeline(stage, clock);
        assert.ok(amount >= last - 1e-9, `${venue}/${id} moved backwards at ${clock}`);
        last = amount;
      }
      if (!stage.route) continue;
      const lengths = routeLengths(stage.route);
      const atContact = stageTimeline(stage, stage.contactTime);
      assert.ok(Math.abs(atContact.amount - lengths[stage.contactIndex] / lengths.at(-1)) < 1e-9,
        `${venue}/${id} stands at the contact point at contactTime`);
      assert.equal(stageTimeline(stage, stage.contactTime - .2).walking, true);
      assert.equal(stageTimeline(stage, 200).done, true);
    }
  }
});

test('walkers keep a human pace', () => {
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    for (const [id, stage] of Object.entries(stages)) {
      if (!stage.route || id === 'awkward_friend') continue;
      const approach = routeLengths(stage.route)[stage.contactIndex];
      assert.ok(approach / stage.contactTime <= 2, `${venue}/${id} sprints at ${(approach / stage.contactTime).toFixed(2)} m/s`);
    }
  }
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    const friend = stages.awkward_friend;
    assert.ok(friendArrivalSeconds(friend) >= 2.4, venue);
  }
});

test('knock impulses name a physical prop and a direction, never a teleport', () => {
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    for (const [id, stage] of Object.entries(stages)) {
      for (const hit of stage.impulses ?? []) {
        assert.equal(typeof hit.prop, 'string', `${venue}/${id}`);
        assert.equal(hit.dir.length, 2);
        assert.ok(hit.speed > 0 && hit.speed <= 3, `${venue}/${id} impulse speed`);
        assert.ok((hit.lift ?? 0) <= 2, `${venue}/${id} lift`);
      }
    }
  }
});

test('the seated head is looking along -z at each venue seat', () => {
  assert.deepEqual(Object.keys(SEAT_HEAD).sort(), Object.keys(PERSONA).sort());
  for (const venue of Object.keys(SEAT_HEAD)) assert.equal(inViewCone(venue, [SEAT_HEAD[venue][0], 0, SEAT_HEAD[venue][1] - 1]), true);
});

test('quick-time events open their slow-motion window when the cause makes contact', () => {
  for (const [venue, stages] of Object.entries(EVENT_CAUSE_STAGES)) {
    for (const id of Object.keys(EVENT_QTE_LEAD_IN)) {
      if (stages[id]) assert.equal(stages[id].contactTime, EVENT_QTE_LEAD_IN[id], `${venue}/${id}`);
    }
  }
  const catalog = events.filter(event => event.id === 'water_spill');
  const handoff = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all', matchId: 'rafa', substance: 'none' };
  const make = qteLeadIn => createDateDirector(handoff, {
    sessionId: 'lead', seed: 1, catalog, persona: content('personas').personas.find(person => person.id === 'rafa'),
    dialogue: content('dialogue'), reactions: content('date-reactions'),
    eventConfig: { firstEventMinSeconds: 0, firstEventMaxSeconds: 0, checkMinSeconds: 1, checkMaxSeconds: 1,
      opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 1 },
    qteLeadIn
  });
  const advance = director => {
    director.tick(7.5);
    for (let turn = 0; turn < 2; turn++) { director.remote(turn, { text: 'Oi, tudo bem?', gesture: 'nod' }); director.tick(5.6); }
    let guard = 0;
    while (!director.view().beat && guard++ < 400) director.tick(.5);
    return director;
  };
  const direct = advance(make({}));
  assert.equal(direct.view().beat.phase, 'qte', 'without a lead-in the beat opens straight into slow motion');
  const led = advance(make({ water_spill: 3 }));
  assert.equal(led.view().beat.phase, 'announce', 'the visible cause plays at normal speed first');
  assert.equal(led.view().qte, null);
  led.tick(2.7);
  assert.equal(led.view().beat.phase, 'announce');
  led.tick(.4);
  assert.equal(led.view().beat.phase, 'qte', 'slow motion starts at contact');
  assert.ok(led.view().qte.remaining > 0);
});
