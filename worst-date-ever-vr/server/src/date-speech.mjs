import { randomUUID } from 'node:crypto';
import { elevenLabsRequest, EXPRESSIVE_SPEECH_MODEL, spokenText } from './elevenlabs.mjs';

const PERSONAS = ['caio', 'rafa', 'bia', 'luiza'];

// Keep the voice recognizably the same person while allowing the conversational
// delivery to breathe. Higher stability made every reply sound flat; pushing
// style too far made short PT-BR lines sound acted, so the range is deliberately
// restrained.
const emotionVoiceSettings = {
  neutral:     { stability: 0.46, style: 0.16 },
  curious:     { stability: 0.40, style: 0.24 },
  warm:        { stability: 0.38, style: 0.28 },
  awkward:     { stability: 0.54, style: 0.14 },
  embarrassed: { stability: 0.50, style: 0.18 },
  annoyed:     { stability: 0.44, style: 0.23 },
  surprised:   { stability: 0.33, style: 0.34 }
};

/**
 * ElevenLabs voices from the environment: ELEVENLABS_API_KEY plus one
 * ELEVENLABS_VOICE_ID_<PERSONA> per character. Returns null when unset.
 */
export function elevenLabsFromEnv(env = process.env) {
  const key = env.ELEVENLABS_API_KEY?.trim();
  if (!key) return null;
  const voices = Object.fromEntries(PERSONAS
    .map(id => [id, env['ELEVENLABS_VOICE_ID_' + id.toUpperCase()]?.trim()])
    .filter(([, voice]) => voice));
  if (!Object.keys(voices).length) return null;
  return { key, voices, model: env.ELEVENLABS_MODEL?.trim() || EXPRESSIVE_SPEECH_MODEL };
}

/**
 * Normalizes ElevenLabs' alignment payload into the compact shape the client
 * uses: { characters, starts, ends }. Returns null when the arrays are
 * missing or not parallel.
 */
function alignmentFrom(value) {
  const characters = value?.characters;
  const starts = value?.character_start_times_seconds;
  const ends = value?.character_end_times_seconds;
  if (!Array.isArray(characters) || !characters.length ||
    !Array.isArray(starts) || !Array.isArray(ends) ||
    starts.length !== characters.length || ends.length !== characters.length) return null;
  // Some models include the audio directions in the returned character list.
  // Keep the original times for spoken characters so pauses still line up.
  const alignment = { characters: [], starts: [], ends: [] };
  let insideTag = false;
  characters.forEach((char, index) => {
    if (char === '[') insideTag = true;
    if (!insideTag) {
      alignment.characters.push(String(char));
      alignment.starts.push(Number(starts[index]));
      alignment.ends.push(Number(ends[index]));
    }
    if (char === ']') insideTag = false;
  });
  return alignment.characters.length ? alignment : null;
}

/**
 * One synthesizer call: returns { audio: Buffer, type, alignment }.
 * `alignment` is null for the local synthesizer, which has no timing data.
 */
function synthesizer({ base, elevenLabs, fetchImpl = fetch }) {
  if (elevenLabs) {
    return async ({ persona, text, emotion, gesture, audioTags }) => {
      const voice = elevenLabs.voices[persona];
      if (!voice) throw new Error('Voice not configured for ' + persona);
      const response = await fetchImpl('https://api.elevenlabs.io/v1/text-to-speech/' +
        encodeURIComponent(voice) + '/with-timestamps?output_format=mp3_44100_64', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'xi-api-key': elevenLabs.key },
        body: JSON.stringify(elevenLabsRequest(text, emotion, {
          model: elevenLabs.model, persona, gesture, audioTags,
          voiceSettings: {
            ...(emotionVoiceSettings[emotion] ?? emotionVoiceSettings.neutral),
            similarity_boost: 0.78,
            use_speaker_boost: true
          }
        })),
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Voice unavailable (' + response.status + ')');
      const payload = await response.json();
      if (!payload?.audio_base64) throw new Error('Voice response missing audio');
      return { audio: Buffer.from(payload.audio_base64, 'base64'), type: 'audio/mpeg',
        alignment: alignmentFrom(payload.alignment) };
    };
  }
  if (base) {
    return async ({ persona, text }) => {
      const response = await fetchImpl(new URL('/synthesize', base), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ persona, text }), signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error('Voice unavailable');
      return { audio: Buffer.from(await response.arrayBuffer()), type: 'audio/wav', alignment: null };
    };
  }
  return null;
}

export function createDateSpeech({ base, elevenLabs = elevenLabsFromEnv(), personas, dialogue, reactions,
  fetchImpl = fetch, lineLimit = 40 } = {}) {
  const primary = synthesizer({ base, elevenLabs, fetchImpl });
  if (!primary) return null;
  const fallback = base && elevenLabs ? synthesizer({ base, elevenLabs: null, fetchImpl }) : null;
  const render = fallback ? line => primary(line).catch(() => fallback(line)) : primary;
  const shared = [...dialogue.beats.map(beat => beat.cue), ...dialogue.outcomes.map(item => item.line),
    ...reactions.map(item => item.line), 'Chega. Eu vou embora.'];
  const authored = new Map(personas.map(person => {
    const conversation = dialogue.conversations.find(item => item.id === person.id);
    const replies = conversation?.turns.flatMap(turn => turn.options.map(option => option.reply)) ?? [];
    // Authored reaction sequences (the park dog event) are persona-specific.
    const sequenced = reactions.flatMap(item => item.sequences?.[person.id]?.steps.map(step => step.line) ?? []);
    return [person.id, new Set([person.openingLine, ...replies, ...shared, ...sequenced])];
  }));
  const replies = new Map();
  const cache = new Map();
  const budget = new Map();

  function register(persona, text, emotion, { gesture, audioTags } = {}) {
    if (!base && !elevenLabs?.voices?.[persona]) return undefined;
    const now = Date.now();
    for (const [id, value] of replies) if (value.expires < now) replies.delete(id);
    if (replies.size >= 64) replies.delete(replies.keys().next().value);
    const id = randomUUID();
    replies.set(id, { persona, text: spokenText(text), emotion, gesture, audioTags, expires: now + 90000 });
    return '/v1/date/speech/clip/' + id;
  }

  function cached(key, line) {
    if (!cache.has(key)) {
      if (cache.size >= 96) cache.delete(cache.keys().next().value);
      const pending = render(line);
      pending.catch(() => cache.delete(key));
      cache.set(key, pending);
    }
    return cache.get(key);
  }

  async function send(res, key, line, shareable, format = 'audio') {
    try {
      const { audio, type, alignment } = await cached(key, line);
      const cacheControl = shareable ? 'public, max-age=3600' : 'private, max-age=30';
      if (format === 'json') {
        const body = Buffer.from(JSON.stringify({ audio: audio.toString('base64'), type, alignment: alignment ?? null }));
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': body.length,
          'Cache-Control': cacheControl });
        res.end(body);
        return;
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': audio.length,
        'Cache-Control': cacheControl });
      res.end(audio);
    } catch (error) {
      console.warn('Speech synthesis failed:', error.message);
      if (!res.headersSent) res.writeHead(502).end();
    }
  }

  /**
   * GET /v1/date/speech/clip/:id/alignment: timing for a registered reply.
   * It never starts a new paid synthesis; the cache is populated by the audio
   * request, so a clip that was not synthesized yet answers 404.
   */
  async function serveAlignment(res, id) {
    const reply = replies.get(id);
    if (!reply || reply.expires < Date.now() || !cache.has(id)) { res.writeHead(404).end(); return; }
    try {
      const { alignment, type } = await cached(id, reply);
      const body = Buffer.from(JSON.stringify({ text: reply.text, persona: reply.persona,
        provider: type === 'audio/wav' ? 'local' : 'elevenlabs', alignment: alignment ?? null }));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': body.length,
        'Cache-Control': 'private, max-age=30' });
      res.end(body);
    } catch (error) {
      console.warn('Speech synthesis failed:', error.message);
      if (!res.headersSent) res.writeHead(502).end();
    }
  }

  async function serve(req, res, url) {
    const alignmentId = /^\/v1\/date\/speech\/clip\/([a-z0-9-]+)\/alignment$/.exec(url.pathname)?.[1];
    if (alignmentId) { await serveAlignment(res, alignmentId); return; }
    const id = /^\/v1\/date\/speech\/clip\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
    const persona = /^\/v1\/date\/speech\/(caio|rafa|bia|luiza)$/.exec(url.pathname)?.[1];
    const text = url.searchParams.get('line');
    const line = id ? replies.get(id) : authored.get(persona)?.has(text) ? { persona, text, emotion: 'neutral' } : null;
    if (!line || line.expires && line.expires < Date.now()) { res.writeHead(404).end(); return; }
    await send(res, id ?? persona + ':' + text, line, !id);
  }

  /**
   * POST /v1/date/speech/say {persona, text}: any caption the game shows
   * locally (beats, local replies, reactions). The route is origin-checked by
   * the server; this caps length and a per-client rate so the paid voice
   * cannot be drained.
   */
  async function say(req, res, client = 'anon') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2048) { res.writeHead(413).end(); return; }
    }
    let persona, text, emotion;
    try { ({ persona, text, emotion } = JSON.parse(body)); } catch { res.writeHead(400).end(); return; }
    text = typeof text === 'string' ? spokenText(text.replace(/\s+/g, ' ')) : '';
    if (!PERSONAS.includes(persona) || !text || text.length > 400) { res.writeHead(400).end(); return; }
    if (!base && !elevenLabs?.voices[persona]) { res.writeHead(404).end(); return; }
    if (!Object.hasOwn(emotionVoiceSettings, emotion)) emotion = 'neutral';
    // ?format=json returns { audio(base64), type, alignment }; the binary
    // response stays the default for older clients.
    const format = new URL(req.url, 'http://localhost').searchParams.get('format') === 'json' ? 'json' : 'audio';
    const key = emotion === 'neutral' ? persona + ':' + text : JSON.stringify([persona, text, emotion]);
    if (!cache.has(key)) {
      const now = Date.now();
      const entry = budget.get(client);
      const window = entry && now - entry.start < 60000 ? entry : { start: now, count: 0 };
      if (window.count >= lineLimit) { res.writeHead(429).end(); return; }
      window.count++;
      budget.set(client, window);
    }
    await send(res, key, { persona, text, emotion }, false, format);
  }

  return { register, serve, say, provider: elevenLabs ? 'elevenlabs' : 'local' };
}
