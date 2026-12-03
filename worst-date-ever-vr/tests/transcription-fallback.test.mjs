import test from 'node:test';
import assert from 'node:assert/strict';
import { elevenLabsTranscriber, withTranscriptionFallback } from '../server/src/providers.mjs';

test('transcription falls back when the primary provider is rate limited', async () => {
  const transcribe = withTranscriptionFallback(async () => {
    throw Object.assign(new Error('Gemini request failed with HTTP 429'), { status: 429 });
  }, async () => 'oi tudo bem', () => {});
  assert.equal(await transcribe({ pcm: Buffer.alloc(4), sampleRate: 16000 }), 'oi tudo bem');
});

test('an empty transcript is returned without calling the fallback', async () => {
  let called = false;
  const transcribe = withTranscriptionFallback(async () => '', async () => { called = true; return 'x'; });
  assert.equal(await transcribe({ pcm: Buffer.alloc(4), sampleRate: 16000 }), '');
  assert.equal(called, false);
});

test('aborted turns do not fall back', async () => {
  const controller = new AbortController();
  controller.abort();
  const transcribe = withTranscriptionFallback(async () => { throw new Error('aborted'); }, async () => 'x');
  await assert.rejects(transcribe({ pcm: Buffer.alloc(4), sampleRate: 16000, signal: controller.signal }));
});

test('ElevenLabs Scribe posts a WAV and returns its text', async () => {
  let request;
  const transcribe = elevenLabsTranscriber({ ELEVENLABS_API_KEY: 'k' }, async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ text: 'que lugar bonito' }), { status: 200 });
  });
  assert.equal(await transcribe({ pcm: Buffer.alloc(3200), sampleRate: 16000 }), 'que lugar bonito');
  assert.match(request.url, /speech-to-text$/);
  assert.equal(request.init.body.get('model_id'), 'scribe_v2');
  assert.equal(elevenLabsTranscriber({}), null);
});
