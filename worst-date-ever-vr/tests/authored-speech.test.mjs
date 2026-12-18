import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import clips from '../content/shared/speech-clips.json' with { type: 'json' };
import personas from '../content/shared/personas.json' with { type: 'json' };
import dialogue from '../content/shared/dialogue.json' with { type: 'json' };
import reactions from '../content/shared/date-reactions.json' with { type: 'json' };
import { authoredSpeech } from '../src/date/authored-speech.mjs';
import events from '../content/shared/events.json' with { type: 'json' };
import physical from '../content/shared/physical-lines.json' with { type: 'json' };
import { createNpcSpeech } from '../src/date/npc-speech.js';
import { eventFeedback } from '../src/date/event-feedback.mjs';

test('saved clips match authored text and the scene plays greetings, event and physical reactions locally', t => {
  const played = [];
  const base = 'https://example.test/game/';
  class Audio {
    play() { played.push(this.src); return Promise.resolve(); }
    pause() {}
    load() {}
    removeAttribute() {}
  }
  for (const [name, value] of Object.entries({ Audio, document: { baseURI: base }, location: { href: base } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  for (const person of personas.personas) {
    const authored = authoredSpeech(person, dialogue, reactions);
    for (const [text, file] of Object.entries(clips[person.id])) {
      assert.ok(authored.has(text));
      assert.ok(file.startsWith(person.id + '/'));
      assert.ok(statSync(new URL('../public/assets/date/speech/' + file, import.meta.url)).size > 0);
    }
    const expected = [
      person.openingLine,
      ...events.events.filter(e => !e.personaIds?.length || e.personaIds.includes(person.id))
        .flatMap(e => e.choices.map(c => eventFeedback(e.id, c.id, person.id).line)),
      ...reactions.map(r => r.line),
      ...Object.entries(physical).filter(([key]) => key !== 'personaExtras').flatMap(([, group]) => Object.values(group).flat()),
      ...Object.values(physical.personaExtras[person.id]).flatMap(group => Object.values(group).flat()),
      ...dialogue.conversations.find(c => c.id === person.id).turns.flatMap(turn => turn.options.map(o => o.reply))
    ];
    for (const text of expected) assert.ok(clips[person.id][text], person.id + ' missing: ' + text);
    const audio = new Audio();
    const requests = [];
    const speech = createNpcSpeech(person, { audio, fetchImpl: async (url, init) => {
      requests.push({ url: String(url), body: init?.body });
      return new Response(null, { status: 503 });
    } });
    for (const caption of [person.openingLine, eventFeedback('loud_guest', 'joke', person.id).line]) {
      speech.say({ caption, gesture: 'nod' });
      assert.equal(played.at(-1), base + 'assets/date/speech/' + clips[person.id][caption]);
      assert.ok(speech.playing(), 'the microphone waits for playback to start');
      audio.onplaying();
      assert.equal(requests.length, 0, 'packaged audio needs no remote alignment');
      // The speech queue starts the next requested line after this one ends.
      audio.onended();
    }
    // Replay the last clip to exercise the error -> synthesized fallback path.
    speech.say({ caption: eventFeedback('loud_guest', 'joke', person.id).line, gesture: 'nod' }, true);
    audio.onerror();
    assert.equal(new URL(requests[0].url).pathname, '/game/v1/date/speech/say');
    assert.equal(JSON.parse(requests[0].body).persona, person.id);
    speech.stop();
    speech.say({ caption: 'Uma resposta nova', speechRef: '/v1/date/speech/clip/123' });
    assert.equal(played.at(-1), 'https://example.test/v1/date/speech/clip/123');
    audio.onended();
    speech.say({ caption: person.openingLine, gesture: 'none', speechRef: '/v1/date/speech/clip/456' }, true);
    assert.equal(played.at(-1), 'https://example.test/v1/date/speech/clip/456');
    audio.onerror();
    assert.equal(played.at(-1), base + 'assets/date/speech/' + clips[person.id][person.openingLine]);
    speech.dispose();
  }
});

test('canSay reports whether a view has a line to replay', t => {
  const base = 'https://example.test/game/';
  class Audio {
    play() { return Promise.resolve(); }
    pause() {}
    load() {}
    removeAttribute() {}
  }
  for (const [name, value] of Object.entries({ Audio, document: { baseURI: base }, location: { href: base } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const speech = createNpcSpeech('bia', { audio: new Audio(), fetchImpl: async () => new Response(null, { status: 503 }) });
  t.after(() => speech.dispose());
  assert.equal(speech.canSay({ caption: 'Oi!' }), true);
  assert.equal(speech.canSay({ caption: '' }), false);
  assert.equal(speech.canSay({ caption: '   ' }), false);
  assert.equal(speech.canSay({ caption: 42 }), false);
  assert.equal(speech.canSay({}), false);
  assert.equal(speech.canSay(null), false);
  assert.equal(speech.canSay(undefined), false);
});

test('preparing the farewell synthesizes once and waits for the cue to play it', async t => {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://example.test/' } });
  t.after(() => previousLocation ? Object.defineProperty(globalThis, 'location', previousLocation) : delete globalThis.location);
  const caption = 'Ai, amei você! Já quero nosso próximo encontro.';
  let requests = 0;
  let finishRequest;
  const pending = new Promise(resolve => { finishRequest = resolve; });
  const audio = {
    paused: true,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    removeAttribute() {}, load() {}
  };
  const speech = createNpcSpeech('bia', { audio, fetchImpl: async () => { requests++; return pending; } });
  t.after(() => speech.dispose());
  speech.prepare(caption, 'warm');
  speech.prepare(caption, 'warm');
  assert.equal(requests, 1);
  finishRequest(Response.json({ audio: 'AAAA', type: 'audio/mpeg' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(speech.playing(), false);
  speech.say({ caption, emotion: 'warm', gesture: 'nod' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(speech.playing(), true);
  assert.equal(speech.current().text, caption);
  assert.equal(requests, 1);
});
