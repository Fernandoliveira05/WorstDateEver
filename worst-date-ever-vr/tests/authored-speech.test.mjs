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
      ...events.events.flatMap(e => e.choices.map(c => eventFeedback(e.id, c.id, person.id).line)),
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
    for (const caption of [person.openingLine, eventFeedback('water_spill', 'help', person.id).line]) {
      speech.say({ caption, gesture: 'nod' });
      assert.equal(played.at(-1), base + 'assets/date/speech/' + clips[person.id][caption]);
      assert.ok(speech.playing(), 'the microphone waits for playback to start');
      audio.onplaying();
      assert.equal(requests.length, 0, 'packaged audio needs no remote alignment');
    }
    audio.onerror();
    assert.equal(new URL(requests[0].url).pathname, '/game/v1/date/speech/say');
    assert.equal(JSON.parse(requests[0].body).persona, person.id);
    speech.say({ caption: 'Uma resposta nova', speechRef: '/v1/date/speech/clip/123' });
    assert.equal(played.at(-1), 'https://example.test/v1/date/speech/clip/123');
    speech.dispose();
  }
});
