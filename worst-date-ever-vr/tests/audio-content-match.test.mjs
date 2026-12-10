// Regression for the 2026-12 audio audit: a bulk "recorded sample wins" pass
// (05bc23a) gave several events a bank that does not match what happens on
// screen. The procedural sources these events name already do the right thing.
import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../content/shared/audio-design.json' with { type: 'json' };

const { events } = catalog;

test('eating plays chewing, not a drink sip', () => {
  for (const name of ['eat', 'interaction_bite']) {
    assert.equal(events[name].source, 'synth:eat', name);
    assert.ok(!String(events[name].sample ?? '').startsWith('liquid.'), `${name} must not use ${events[name].sample}`);
  }
});

test('romantic and locomotion cues are not horror stingers', () => {
  for (const name of ['match', 'teleport', 'entrance'])
    assert.ok(!/^horror\.|^ui\.click$/.test(events[name].sample ?? ''), `${name} uses ${events[name].sample}`);
});

test('events the game triggers are audible', () => {
  // venue.js triggers basket_open/basket_close when the picnic basket lid moves.
  for (const name of ['basket_open', 'basket_close']) assert.ok(events[name].volume > 0, name);
});

test('the bar music comes from an object that exists, not the empty street', () => {
  const bar = catalog.music.bar;
  assert.notEqual(bar.anchor, 'jukebox');
  assert.deepEqual(bar.position, [-3.4, 1.9, -7.3]);
});
