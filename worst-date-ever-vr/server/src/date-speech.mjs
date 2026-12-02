import { randomUUID } from 'node:crypto';

const PERSONAS = ['caio', 'rafa', 'bia', 'luiza'];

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
  return { key, voices, model: env.ELEVENLABS_MODEL?.trim() || 'eleven_flash_v2_5' };
}

/** One synthesizer call: returns { audio: Buffer, type }. */
function synthesizer({ base, elevenLabs, fetchImpl = fetch }) {
  if (elevenLabs) {
    return async ({ persona, text }) => {
      const voice = elevenLabs.voices[persona] ?? Object.values(elevenLabs.voices)[0];
      const response = await fetchImpl('https://api.elevenlabs.io/v1/text-to-speech/' +
        encodeURIComponent(voice) + '?output_format=mp3_44100_64', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg', 'xi-api-key': elevenLabs.key },
        body: JSON.stringify({ text, model_id: elevenLabs.model, language_code: 'pt' }),
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Voice unavailable (' + response.status + ')');
      return { audio: Buffer.from(await response.arrayBuffer()), type: 'audio/mpeg' };
    };
  }
  if (base) {
    return async ({ persona, text }) => {
      const response = await fetchImpl(new URL('/synthesize', base), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ persona, text }), signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error('Voice unavailable');
      return { audio: Buffer.from(await response.arrayBuffer()), type: 'audio/wav' };
    };
  }
  return null;
}

export function createDateSpeech({ base, elevenLabs = elevenLabsFromEnv(), personas, dialogue, reactions,
  fetchImpl = fetch, lineLimit = 40 } = {}) {
  const render = synthesizer({ base, elevenLabs, fetchImpl });
  if (!render) return null;
  const shared = [...dialogue.beats.map(beat => beat.cue), ...dialogue.outcomes.map(item => item.line),
    ...reactions.map(item => item.line), 'Chega. Eu vou embora.'];
  const authored = new Map(personas.map(person => {
    const conversation = dialogue.conversations.find(item => item.id === person.id);
    const replies = conversation?.turns.flatMap(turn => turn.options.map(option => option.reply)) ?? [];
    return [person.id, new Set([person.openingLine, ...replies, ...shared])];
  }));
  const replies = new Map();
  const cache = new Map();
  const budget = new Map();

  function register(persona, text) {
    const now = Date.now();
    for (const [id, value] of replies) if (value.expires < now) replies.delete(id);
    if (replies.size >= 64) replies.delete(replies.keys().next().value);
    const id = randomUUID();
    replies.set(id, { persona, text, expires: now + 90000 });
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

  async function send(res, key, line, shareable) {
    try {
      const { audio, type } = await cached(key, line);
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': audio.length,
        'Cache-Control': shareable ? 'public, max-age=3600' : 'private, max-age=30' });
      res.end(audio);
    } catch (error) {
      console.warn('Speech synthesis failed:', error.message);
      if (!res.headersSent) res.writeHead(502).end();
    }
  }

  async function serve(req, res, url) {
    const id = /^\/v1\/date\/speech\/clip\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
    const persona = /^\/v1\/date\/speech\/(caio|rafa|bia|luiza)$/.exec(url.pathname)?.[1];
    const text = url.searchParams.get('line');
    const line = id ? replies.get(id) : authored.get(persona)?.has(text) ? { persona, text } : null;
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
    let persona, text;
    try { ({ persona, text } = JSON.parse(body)); } catch { res.writeHead(400).end(); return; }
    text = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    if (!PERSONAS.includes(persona) || !text || text.length > 400) { res.writeHead(400).end(); return; }
    const key = persona + ':' + text;
    if (!cache.has(key)) {
      const now = Date.now();
      const entry = budget.get(client);
      const window = entry && now - entry.start < 60000 ? entry : { start: now, count: 0 };
      if (window.count >= lineLimit) { res.writeHead(429).end(); return; }
      window.count++;
      budget.set(client, window);
    }
    await send(res, key, { persona, text }, false);
  }

  return { register, serve, say, provider: elevenLabs ? 'elevenlabs' : 'local' };
}
