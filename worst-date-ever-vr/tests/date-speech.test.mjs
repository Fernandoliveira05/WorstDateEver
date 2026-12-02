import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createDateSpeech, elevenLabsFromEnv } from '../server/src/date-speech.mjs';

const content = { personas: [{ id: 'bia', openingLine: 'Oi!' }],
  dialogue: { beats: [], outcomes: [], conversations: [] }, reactions: [] };

function response() {
  const res = { status: 0, headers: {}, body: null, headersSent: false,
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; this.headersSent = true; return this; },
    end(body) { this.body = body; return this; } };
  return res;
}
const request = body => Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {});

test('ElevenLabs is configured from the environment per persona', () => {
  assert.equal(elevenLabsFromEnv({}), null);
  assert.equal(elevenLabsFromEnv({ ELEVENLABS_API_KEY: 'k' }), null, 'needs at least one voice');
  const config = elevenLabsFromEnv({ ELEVENLABS_API_KEY: 'k', ELEVENLABS_VOICE_ID_BIA: 'v-bia' });
  assert.deepEqual(config.voices, { bia: 'v-bia' });
  assert.equal(createDateSpeech({ ...content, elevenLabs: null }), null, 'no voice configured');
});

test('any caption is synthesized with the persona voice, cached and rate limited', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(Buffer.from('mp3'), { status: 200 });
  };
  const speech = createDateSpeech({ ...content, fetchImpl, lineLimit: 2,
    elevenLabs: { key: 'secret', voices: { bia: 'v-bia' }, model: 'eleven_flash_v2_5' } });
  assert.equal(speech.provider, 'elevenlabs');

  const first = response();
  await speech.say(request({ persona: 'bia', text: 'Que lugar  bonito!' }), first, 'a');
  assert.equal(first.status, 200);
  assert.equal(first.headers['Content-Type'], 'audio/mpeg');
  assert.ok(calls[0].url.includes('/text-to-speech/v-bia'));
  assert.equal(calls[0].options.headers['xi-api-key'], 'secret');
  assert.equal(JSON.parse(calls[0].options.body).text, 'Que lugar bonito!', 'whitespace normalized');

  await speech.say(request({ persona: 'bia', text: 'Que lugar bonito!' }), response(), 'a');
  assert.equal(calls.length, 1, 'repeated line comes from the cache');

  await speech.say(request({ persona: 'bia', text: 'Segunda.' }), response(), 'a');
  const limited = response();
  await speech.say(request({ persona: 'bia', text: 'Terceira.' }), limited, 'a');
  assert.equal(limited.status, 429, 'per-client budget');

  const bad = response();
  await speech.say(request({ persona: 'nobody', text: 'x' }), bad, 'b');
  assert.equal(bad.status, 400);
});

test('a failed synthesis answers 502 and is retried next time', async () => {
  let ok = false;
  const speech = createDateSpeech({ ...content, fetchImpl: async () => new Response('', { status: ok ? 200 : 500 }),
    elevenLabs: { key: 'k', voices: { bia: 'v' }, model: 'm' } });
  const failed = response();
  const warn = console.warn; console.warn = () => {};
  await speech.say(request({ persona: 'bia', text: 'Oi' }), failed, 'c');
  console.warn = warn;
  assert.equal(failed.status, 502);
  ok = true;
  const retried = response();
  await speech.say(request({ persona: 'bia', text: 'Oi' }), retried, 'c');
  assert.equal(retried.status, 200);
});
