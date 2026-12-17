import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_PRESENTATION, eventCueState, eventArcPlacement } from '../src/date/event-presentation.mjs';
import { readFileSync } from 'node:fs';

const events = JSON.parse(readFileSync(new URL('../content/shared/events.json', import.meta.url))).events;
const source = readFileSync(new URL('../src/date/event-presentation.mjs', import.meta.url), 'utf8');
const venueSource = readFileSync(new URL('../src/date/venue.js', import.meta.url), 'utf8');

test('no event has a title or on-screen cue metadata anymore', () => {
  for (const event of events) {
    const presentation = EVENT_PRESENTATION[event.visual];
    assert.ok(presentation, event.id);
    assert.equal('title' in presentation, false, event.id);
    assert.equal(presentation.anchor.length, 3);
    assert.ok(presentation.anchor.every(Number.isFinite));
  }
  assert.doesNotMatch(source, /title\s*:/);
  assert.doesNotMatch(venueSource, /Venue event marker|Venue event notice|Venue qte timer|Venue event flash/);
  assert.doesNotMatch(venueSource, /presentation\.title|eventState\.title/);
  assert.doesNotMatch(venueSource, /EVENTO\s*·|MOMENTO CRÍTICO|ALGO ACONTECEU|escolha uma reação/);
});

test('eventCueState is always null for every event and phase', () => {
  for (const event of events) {
    for (const phase of ['qte', 'announce', 'animate', 'choice_window', 'resolve', 'cooldown']) {
      const beat = { definition: event, phase, at: 20, closesAt: 32, resolvedAt: 30 };
      assert.equal(eventCueState(beat, 20), null, `${event.id}/${phase}`);
      assert.equal(eventCueState(beat, 20.4), null, `${event.id}/${phase}`);
    }
  }
  assert.equal(eventCueState(null, 31), null);
});

test('eventArcPlacement still keeps dropped_menu geometry for its world reaction', () => {
  const beat = { definition: events.find(event => event.id === 'dropped_menu'), phase: 'animate' };
  assert.deepEqual(eventArcPlacement(beat), { drop: .98, forward: .38 });
  assert.deepEqual(eventArcPlacement({ definition: events[0], phase: 'cooldown' }), { drop: 0, forward: 0 });
});
