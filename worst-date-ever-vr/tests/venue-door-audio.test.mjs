import test from 'node:test';
import assert from 'node:assert/strict';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { createVenueDoorAudioGate } from '../src/date/venue-door-audio.mjs';
import audioCatalog from '../content/shared/audio-design.json' with { type: 'json' };

function setup() {
  const events = createInteractionEvents();
  const heard = [];
  events.on('joint', detail => heard.push(detail));
  let time = 0;
  const gate = createVenueDoorAudioGate(events, { now: () => time });
  return { gate, heard, at: t => { time = t; } };
}

const swing = (objectId, extra = {}) => ({ objectId, kind: 'hinge', value: -.4, velocity: -1.2, latched: false, ...extra });

test('scripted venue door swings are silent', () => {
  const { gate, heard } = setup();
  for (let i = 0; i < 50; i++) gate.events.emit('joint', swing('venue-door-entrance', { moment: i % 2 ? 'latch' : 'unlatch' }));
  gate.events.emit('joint', { objectId: 'venue-door-restroom', kind: 'knob', value: -.4, velocity: 2, latched: false, moment: 'unlatch' });
  assert.equal(heard.length, 0);
  assert.equal(gate.stats.muted, 51);
});

test('a door the player touched keeps its sounds, then fades when it goes back to script', () => {
  const { gate, heard, at } = setup();
  at(10); gate.touch('venue-door-restroom');
  gate.events.emit('joint', swing('venue-door-restroom'));
  at(12); gate.events.emit('joint', swing('venue-door-restroom', { moment: 'latch' }));
  assert.equal(heard.length, 2);
  at(20); gate.events.emit('joint', swing('venue-door-restroom'));
  assert.equal(heard.length, 3, 'one still event to fade the creak loop');
  assert.equal(heard[2].velocity, 0);
  assert.equal(heard[2].moment, null);
  gate.events.emit('joint', swing('venue-door-restroom'));
  assert.equal(heard.length, 3);
});

test('non-door joints and other event types pass untouched', () => {
  const { gate, heard } = setup();
  gate.events.emit('joint', swing('menu-book'));
  assert.equal(heard.length, 1);
  const impacts = [];
  const events = createInteractionEvents();
  events.on('impact', detail => impacts.push(detail));
  createVenueDoorAudioGate(events).events.emit('impact', { objectId: 'venue-door-entrance' });
  assert.equal(impacts.length, 1);
});

test('the bistro has no looping kitchen-door emitter', () => {
  const sources = Object.values(audioCatalog.ambience).flat().map(cue => cue?.source ?? '');
  assert.equal(sources.some(source => source.includes('bistro-kitchen-door')), false);
});
