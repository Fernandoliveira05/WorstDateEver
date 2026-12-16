import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createDateSpeech, elevenLabsFromEnv } from '../server/src/date-speech.mjs';

const content = { personas: [{ id: 'bia', openingLine: 'Oi!' }],
  dialogue: { beats: [], outcomes: [], conversations: [] }, reactions: [] };

const timing = { characters: ['O', 'i', '!'],
  character_start_times_seconds: [0, .12, .3],
  character_end_times_seconds: [.12, .3, .42] };
const compact = { characters: ['O', 'i', '!'], starts: [0, .12, .3], ends: [.12, .3, .42] };

function response() {
  const res = { status: 0, headers: {}, body: null, headersSent: false,
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; this.headersSent = true; return this; },
    end(body) { this.body = body; return this; } };
  return res;
}
const request = (body, path = '/v1/date/speech/say') =>
  Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { url: path });
const elevenLabs = { key: 'secret', voices: { bia: 'v-bia' }, model: 'eleven_flash_v2_5' };
const synthesis = (audio = 'mp3', alignment = timing) =>
  JSON.stringify({ audio_base64: Buffer.from(audio).toString('base64'), alignment });

test('ElevenLabs is configured from the environment per persona', () => {
  assert.equal(elevenLabsFromEnv({}), null);
  assert.equal(elevenLabsFromEnv({ ELEVENLABS_API_KEY: 'k' }), null, 'needs at least one voice');
  const config = elevenLabsFromEnv({ ELEVENLABS_API_KEY: 'k', ELEVENLABS_VOICE_ID_BIA: 'v-bia' });
  assert.deepEqual(config.voices, { bia: 'v-bia' });
  assert.equal(config.model, 'eleven_v4_turbo');
  assert.equal(createDateSpeech({ ...content, elevenLabs: null }), null, 'no voice configured');
});

test('any caption is synthesized with timestamps, cached and rate limited', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(synthesis(), { status: 200 });
  };
  const speech = createDateSpeech({ ...content, fetchImpl, lineLimit: 2, elevenLabs });
  assert.equal(speech.provider, 'elevenlabs');

  const first = response();
  await speech.say(request({ persona: 'bia', text: 'Que lugar  bonito!' }), first, 'a');
  assert.equal(first.status, 200);
  assert.equal(first.headers['Content-Type'], 'audio/mpeg');
  assert.deepEqual(first.body, Buffer.from('mp3'), 'audio stays binary by default');
  assert.ok(calls[0].url.includes('/text-to-speech/v-bia/with-timestamps'), 'timing endpoint');
  assert.ok(calls[0].url.includes('output_format=mp3_44100_64'));
  assert.equal(calls[0].options.headers['xi-api-key'], 'secret');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(JSON.parse(calls[0].options.body).text, 'Que lugar bonito!', 'whitespace normalized');
  assert.equal(JSON.parse(calls[0].options.body).language_code, 'pt');
  assert.equal(JSON.parse(calls[0].options.body).model_id, 'eleven_flash_v2_5');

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

test('?format=json returns audio, type and normalized alignment', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(synthesis(), { status: 200 });
  };
  const speech = createDateSpeech({ ...content, fetchImpl, elevenLabs });
  const res = response();
  await speech.say(request({ persona: 'bia', text: 'Oi!' }, '/v1/date/speech/say?format=json'), res, 'j');
  assert.equal(res.status, 200);
  assert.equal(res.headers['Content-Type'], 'application/json');
  const payload = JSON.parse(res.body);
  assert.equal(payload.type, 'audio/mpeg');
  assert.equal(Buffer.from(payload.audio, 'base64').toString(), 'mp3');
  assert.deepEqual(payload.alignment, compact);
  assert.equal(calls.length, 1);

  // A repeat in json format reuses the same cached synthesis.
  const again = response();
  await speech.say(request({ persona: 'bia', text: 'Oi!' }, '/v1/date/speech/say?format=json'), again, 'j');
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(again.body).alignment, compact);
});

test('alignment is cached with the audio and served from GET /clip/:id/alignment', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(synthesis(), { status: 200 });
  };
  const speech = createDateSpeech({ ...content, fetchImpl, elevenLabs });
  const ref = speech.register('bia', 'Oi!');
  const id = ref.split('/').pop();

  const audioRes = response();
  await speech.serve({}, audioRes, new URL(ref, 'http://localhost'));
  assert.equal(audioRes.status, 200);
  assert.equal(audioRes.headers['Content-Type'], 'audio/mpeg');
  assert.deepEqual(audioRes.body, Buffer.from('mp3'));

  const alignRes = response();
  await speech.serve({}, alignRes, new URL(ref + '/alignment', 'http://localhost'));
  assert.equal(alignRes.status, 200);
  assert.equal(alignRes.headers['Content-Type'], 'application/json');
  const payload = JSON.parse(alignRes.body);
  assert.equal(payload.text, 'Oi!');
  assert.equal(payload.persona, 'bia');
  assert.equal(payload.provider, 'elevenlabs');
  assert.deepEqual(payload.alignment, compact);
  assert.equal(calls, 1, 'alignment reuses the cached synthesis');
  assert.equal(id.length > 0, true);

  const missing = response();
  await speech.serve({}, missing, new URL('/v1/date/speech/clip/nao-existe/alignment', 'http://localhost'));
  assert.equal(missing.status, 404);
});

test('alignment answers 404 for a registered clip that was never synthesized', async () => {
  let calls = 0;
  const speech = createDateSpeech({ ...content, elevenLabs,
    fetchImpl: async () => { calls++; return new Response(synthesis(), { status: 200 }); } });
  const ref = speech.register('bia', 'Ainda não falada.');
  const res = response();
  await speech.serve({}, res, new URL(ref + '/alignment', 'http://localhost'));
  assert.equal(res.status, 404);
  assert.equal(calls, 0, 'no paid synthesis is started by the alignment lookup');
});

test('the local synthesizer returns a null alignment', async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    return new Response(Buffer.from('wav'), { status: 200 });
  };
  const speech = createDateSpeech({ ...content, base: 'http://tts.local', fetchImpl, elevenLabs: null });
  assert.equal(speech.provider, 'local');

  const jsonRes = response();
  await speech.say(request({ persona: 'bia', text: 'Oi!' }, '/v1/date/speech/say?format=json'), jsonRes, 'l');
  assert.equal(jsonRes.status, 200);
  const payload = JSON.parse(jsonRes.body);
  assert.equal(payload.type, 'audio/wav');
  assert.equal(payload.alignment, null);
  assert.equal(Buffer.from(payload.audio, 'base64').toString(), 'wav');
  assert.ok(calls[0].endsWith('/synthesize'));

  const binary = response();
  await speech.say(request({ persona: 'bia', text: 'Outra.' }), binary, 'l');
  assert.equal(binary.headers['Content-Type'], 'audio/wav');
  assert.deepEqual(binary.body, Buffer.from('wav'));
});

test('a failed synthesis answers 502 and is retried next time', async () => {
  let ok = false;
  const speech = createDateSpeech({ ...content, elevenLabs,
    fetchImpl: async () => new Response(ok ? synthesis() : '', { status: ok ? 200 : 500 }) });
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

test('missing persona voices use their own local voice and cached delivery respects emotion', async () => {
  const calls = [];
  const speech = createDateSpeech({ ...content, base: 'http://tts.local', elevenLabs,
    fetchImpl: async (url, options) => {
      calls.push({ host: new URL(url).hostname, body: JSON.parse(options.body) });
      return new Response(synthesis());
    } });
  for (const emotion of ['warm', 'annoyed', 'warm'])
    await speech.say(request({ persona: 'bia', text: 'Tudo bem.', emotion }), response());
  assert.equal(calls.length, 2);
  assert.notDeepEqual(calls[0].body.voice_settings, calls[1].body.voice_settings);
  await speech.say(request({ persona: 'rafa', text: 'Tudo bem.' }), response());
  assert.deepEqual(calls[2], { host: 'tts.local', body: { persona: 'rafa', text: 'Tudo bem.' } });
});

test('the configured local synthesizer serves a clip when the primary voice is unavailable', async () => {
  const requests = [];
  const fetchImpl = async url => {
    requests.push(new URL(url).hostname);
    if (requests.length === 1) return new Response(null, { status: 503 });
    return new Response(new Uint8Array([82, 73, 70, 70]));
  };
  const speech = createDateSpeech({ ...content, elevenLabs, fetchImpl, base: 'http://tts.local' });
  const ref = speech.register('bia', 'Oi, vamos pedir?');
  const res = response();
  await speech.serve({}, res, new URL(ref, 'http://localhost'));
  assert.equal(res.headers['Content-Type'], 'audio/wav');
  const alignment = response();
  await speech.serve({}, alignment, new URL(ref + '/alignment', 'http://localhost'));
  assert.equal(JSON.parse(alignment.body).provider, 'local');
  assert.deepEqual(requests, ['api.elevenlabs.io', 'tts.local']);
});

test('expressive clips use approved audio tags and keep alignment on the spoken text', async () => {
  const text = 'Olha só. Eu tinha percebido.';
  const tagged = '[mischievously] Olha só. [softly] Eu tinha percebido.';
  const characters = [...tagged];
  const starts = characters.map((_, index) => index / 10);
  const ends = characters.map((_, index) => (index + 1) / 10);
  const speech = createDateSpeech({ ...content, elevenLabs: { ...elevenLabs, model: 'eleven_v4_turbo' },
    fetchImpl: async (url, options) => {
      assert.equal(JSON.parse(options.body).text, tagged);
      return new Response(synthesis('mp3', {
        characters, character_start_times_seconds: starts, character_end_times_seconds: ends
      }));
    }
  });
  const ref = speech.register('bia', text, 'warm', { audioTags: ['unknown', 'mischievously', 'softly', 'sighs'] });
  const clip = response();
  await speech.serve({}, clip, new URL(ref, 'http://localhost'));
  assert.equal(clip.status, 200);
  const alignment = response();
  await speech.serve({}, alignment, new URL(ref + '/alignment', 'http://localhost'));
  const payload = JSON.parse(alignment.body);
  assert.equal(payload.text, text);
  assert.equal(payload.alignment.characters.join('').trim().replace(/ +/g, ' '), text);
  assert.equal(payload.alignment.starts[payload.alignment.characters.indexOf('E')], starts[tagged.indexOf('E')]);
});

test('a legacy model and the local synthesizer receive plain speech', async () => {
  const calls = [];
  const speech = createDateSpeech({ ...content, elevenLabs, base: 'http://tts.local',
    fetchImpl: async (url, options) => {
      calls.push(JSON.parse(options.body).text);
      return calls.length === 1 ? new Response(null, { status: 503 }) : new Response(Buffer.from('wav'));
    }
  });
  const ref = speech.register('bia', '[sighs] Olha só.', 'warm', { audioTags: ['whispers'] });
  const clip = response();
  await speech.serve({}, clip, new URL(ref, 'http://localhost'));
  assert.equal(clip.status, 200);
  assert.deepEqual(calls, ['Olha só.', 'Olha só.']);
});
