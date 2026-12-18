import test from 'node:test';
import assert from 'node:assert/strict';
import { createNpcSpeech } from '../src/date/npc-speech.js';
import { createSpeechQueue } from '../src/date/speech-queue.js';

const BASE = 'https://example.test/game/';
const CLIP = id => 'https://example.test/v1/date/speech/clip/' + id;

function mockEnv(t) {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: BASE } });
  t.after(() => previousLocation
    ? Object.defineProperty(globalThis, 'location', previousLocation)
    : delete globalThis.location);
}

function createTrack() {
  const plays = [];
  const overlaps = [];
  const active = new Set();
  function makeAudio(name) {
    const audio = {
      name, volume: 1, paused: true, ended: false, currentTime: 0, duration: 0, src: '',
      onplaying: null, onended: null, onpause: null, onerror: null,
      play() {
        if (this.src) {
          if ([...active].some(other => other !== this && !other.ended)) overlaps.push({ name, src: this.src });
          this.ended = false;
          this.paused = false;
          active.add(this);
          plays.push({ name, src: this.src });
        }
        return Promise.resolve();
      },
      pause() { this.paused = true; },
      load() {},
      removeAttribute(attr) { if (attr === 'src') this.src = ''; },
      // Test driver: finish naturally.
      finish() {
        if (this.ended) return;
        this.ended = true;
        this.paused = true;
        active.delete(this);
        const handler = this.onended;
        this.onended = null;
        handler?.();
      }
    };
    return audio;
  }
  return { plays, overlaps, active, makeAudio };
}

const clip = id => '/v1/date/speech/clip/' + id;
const line = (caption, id, extra = {}) => ({ caption, speechRef: clip(id), ...extra });

test('lines play FIFO, one at a time, without replaying a duplicate request', t => {
  mockEnv(t);
  const track = createTrack();
  const audio = track.makeAudio('date');
  const speech = createNpcSpeech('luiza', { audio, fetchImpl: null });
  t.after(() => speech.dispose());

  speech.say(line('Primeira.', 'a1'));
  assert.deepEqual(track.plays.map(p => p.src), [CLIP('a1')]);
  assert.equal(speech.playing(), true);
  assert.equal(speech.current().text, 'Primeira.');

  // The same request twice (including a refreshed/cleared speechRef) is not
  // a new line: no replay, no duplicate in the queue.
  speech.say(line('Primeira.', 'a1'));
  speech.say({ caption: 'Primeira.' });
  speech.say(line('Primeira.', 'z9'));
  assert.equal(track.plays.length, 1);

  // Two more lines while the first is still sounding wait in order.
  speech.say(line('Segunda.', 'b1'));
  speech.say(line('Terceira.', 'c1'));
  assert.equal(track.plays.length, 1, 'nothing overlaps the active clip');

  audio.finish();
  assert.equal(speech.current()?.text, 'Segunda.');
  assert.equal(track.plays.length, 2);
  audio.finish();
  assert.equal(speech.current()?.text, 'Terceira.');
  assert.equal(track.plays.length, 3);
  audio.finish();
  assert.equal(speech.playing(), false);
  assert.equal(speech.current(), null);
  assert.deepEqual(track.plays.map(p => p.src), [
    CLIP('a1'),
    CLIP('b1'),
    CLIP('c1')
  ]);
  assert.deepEqual(track.overlaps, []);

  // The caption was already played this turn; a stale view update does not
  // play it again. A deliberate repeat (repeat=true) does.
  speech.say({ caption: 'Terceira.' });
  assert.equal(track.plays.length, 3);
  speech.say(line('Terceira.', 'c1'), true);
  assert.equal(track.plays.length, 4);
  assert.equal(track.plays.at(-1).src, CLIP('c1'));
});

test('an event locks the scene to the date and drops stale idle chatter', t => {
  mockEnv(t);
  const queue = createSpeechQueue();
  const track = createTrack();
  const dateAudio = track.makeAudio('date');
  const waiterAudio = track.makeAudio('waiter');
  const date = createNpcSpeech('luiza', { audio: dateAudio, fetchImpl: null, queue, role: 'date' });
  const waiter = createNpcSpeech('garcom', { audio: waiterAudio, fetchImpl: null, queue, role: 'other' });
  t.after(() => { date.dispose(); waiter.dispose(); });

  const eventView = (caption, id) => ({
    ...line(caption, id), beat: { definition: { id: 'water_spill' }, phase: 'resolve' }
  });

  date.say(eventView('Reação um.', 'e1'));
  assert.equal(track.plays.length, 1);
  waiter.say(line('Pedido do garçom.', 'w1'));
  date.say(eventView('Reação dois.', 'e2'));
  // Idle chatter requested during the event must not queue behind it.
  date.say({ ...line('Comentário bobo.', 'i1'), kind: 'idle' });

  assert.equal(track.plays.length, 1, 'the waiter waits while the date event plays');
  dateAudio.finish();
  assert.equal(track.plays.at(-1).name, 'date');
  assert.equal(track.plays.at(-1).src, CLIP('e2'));
  assert.equal(track.plays.length, 2);
  dateAudio.finish();
  // Event lines are done: only now does the waiter's line play.
  assert.equal(track.plays.at(-1).name, 'waiter');
  assert.equal(track.plays.at(-1).src, CLIP('w1'));
  assert.equal(track.plays.length, 3);
  waiterAudio.finish();
  assert.equal(track.plays.length, 3, 'stale idle chatter was dropped, not queued');

  // A date event also preempts its own in-flight idle chatter.
  date.say({ ...line('Piada ambiente.', 'i2'), kind: 'idle' });
  assert.equal(track.plays.at(-1).src, CLIP('i2'));
  date.say(eventView('Reação três.', 'e3'));
  assert.equal(track.plays.at(-1).src, CLIP('e3'));
  assert.equal(queue.snapshot().active.caption, 'Reação três.');
  assert.deepEqual(track.plays.map(p => p.src), [
    CLIP('e1'),
    CLIP('e2'),
    CLIP('w1'),
    CLIP('i2'),
    CLIP('e3')
  ]);
  assert.deepEqual(track.overlaps, []);
});

test('stop clears queued lines and cancels the active clip without replaying it', t => {
  mockEnv(t);
  const queue = createSpeechQueue();
  const track = createTrack();
  const audio = track.makeAudio('date');
  const speech = createNpcSpeech('bia', { audio, fetchImpl: null, queue, role: 'date' });
  t.after(() => speech.dispose());

  speech.say(line('Ativa.', 'a1'));
  speech.say(line('Pendente.', 'b1'));
  assert.equal(track.plays.length, 1);
  speech.stop();
  assert.equal(speech.playing(), false);
  assert.equal(audio.paused, true);
  assert.equal(audio.onended, null, 'old audio callbacks are detached');
  assert.equal(queue.snapshot().pending.length, 0, 'the queue was cleared');

  // A new line starts cleanly, and the stopped line is not replayed by a
  // stale caption update; the cleared pending line never starts.
  speech.say({ caption: 'Ativa.' });
  speech.say(line('Nova.', 'c1'));
  assert.deepEqual(track.plays.map(p => p.src), [
    CLIP('a1'),
    CLIP('c1')
  ]);
  assert.deepEqual(track.overlaps, []);
  audio.finish();
  assert.equal(speech.playing(), false);
});
