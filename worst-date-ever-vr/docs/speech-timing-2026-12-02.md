# Speech timing for lip sync — 2026-12-02

Scope: the date voice service (`server/src/date-speech.mjs`), its HTTP routes
in `server/src/first-date.mjs`, and the browser player
(`src/date/npc-speech.js`). Every spoken line can now expose its text,
character-level timestamps, the exact audio clock and a live loudness level,
without a second synthesis request.

## ElevenLabs request

ElevenLabs is called through the timing endpoint instead of the plain audio
one:

```
POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_64
Content-Type: application/json
Accept: application/json
xi-api-key: <ELEVENLABS_API_KEY>

{ "text": "...", "model_id": "eleven_flash_v2_5", "language_code": "pt" }
```

Verified response shape (2026-12-02, real call, `Oi, tudo bem?`):

```json
{
  "audio_base64": "...",
  "alignment": {
    "characters": ["O", "i", ",", " ", "t", "..."],
    "character_start_times_seconds": [0, 0.139, 0.209, 0.232, 0.255],
    "character_end_times_seconds": [0.139, 0.209, 0.232, 0.255, 0.302]
  },
  "normalized_alignment": { "...": "same shape, normalized text" },
  "quality_check": { "...": "..." }
}
```

The service decodes `audio_base64` into the same mp3 bytes as before and
normalizes `alignment` into packet-friendly names:

```json
{ "characters": ["O", "i"], "starts": [0, 0.139], "ends": [0.139, 0.209] }
```

`normalized_alignment` is **not** used for lip sync: its characters may differ
from the caption shown on screen. If the API omits a usable `alignment`, the
synthesized line keeps `alignment: null` instead of guessing.

The local fallback (`DATE_TTS_URL` `/synthesize`, wav) has no timing endpoint
and always returns `alignment: null`.

## Caching

The cache stores one in-flight promise per line key and resolves to
`{ audio, type, alignment }`. Audio and timing are therefore always produced
together by a single paid call and share the same lifetime. Keys are the
persona + normalized text for `say`, and the clip UUID for live replies.
A failed synthesis evicts its key so the next request retries.

## Routes

All routes keep the existing origin check, body cap (2048 bytes), text cap
(400 characters) and per-client rate limit (40 new lines/minute by default;
cache hits are free). The alignment lookup never starts a synthesis.

### `POST /v1/date/speech/say` (unchanged default)

Binary audio (`audio/mpeg` or `audio/wav`) with `Content-Type` and
`Content-Length`, exactly as before. Older clients keep working.

### `POST /v1/date/speech/say?format=json`

```json
{
  "audio": "<base64>",
  "type": "audio/mpeg",
  "alignment": { "characters": ["O"], "starts": [0], "ends": [0.139] }
}
```

`alignment` is `null` for the local synthesizer (and whenever the provider
returned no usable timing). Status 200, `Content-Type: application/json`.
Errors are unchanged: 400 invalid persona/text, 413 oversized body,
429 rate limit, 502 synthesis failure.

### `GET /v1/date/speech/clip/:id` (unchanged)

Binary audio for a reply registered by the voice WebSocket (`ttsRef`).

### `GET /v1/date/speech/clip/:id/alignment`

```json
{
  "text": "linha falada",
  "persona": "bia",
  "provider": "elevenlabs",
  "alignment": { "characters": ["..."], "starts": [0], "ends": [0.139] }
}
```

Only reads the cache: if the clip audio was not synthesized yet (or the clip
expired / id is unknown) it answers **404** and does not call the provider.
Because the audio request populates the cache first, the browser asks for
timing when the clip starts playing.

## Client contract — `src/date/npc-speech.js`

`createNpcSpeech(persona)` returns the previous `say`, `stop`, `playing`
plus:

```js
speech.current()
// null while silent, otherwise:
// {
//   text: 'Que lugar bonito!',
//   persona: 'bia',
//   alignment: { characters: ['Q','u','e', ...], starts: [ ... ], ends: [ ... ] } | null,
//   duration: 1.115,      // seconds, audio.duration, alignment end, or estimated
//   time: 0.42,           // seconds since this line started
//   source: 'elevenlabs' | 'local' | 'browser'
// }

speech.level()
// smoothed 0..1 loudness, 0 while silent
```

- **One request per line.** `say` posts to
  `/v1/date/speech/say?format=json`, decodes `audio` to a `Blob` and uses the
  payload's `alignment`. If the server answers with a binary body (old
  deployment), the player still plays it and exposes `alignment: null`.
- **Clip refs.** `ttsRef` URLs still play directly. On the `playing` event the
  player fetches `/alignment` once and attaches it to the current line. A 404
  or network failure is ignored; audio is never blocked.
- **Time.** Audio lines use `audio.currentTime`; the browser fallback uses
  `performance.now()` from `speak()` (and records `charIndex`/time from
  `onboundary` when the browser fires it). `duration` comes from
  `audio.duration`, else the alignment end, else a word-count estimate
  (`estimateSpeechDuration`).
- **Loudness.** The first usable line builds one
  `MediaElementAudioSourceNode -> AnalyserNode -> destination` graph per
  audio element, sharing a single `AudioContext` between players. RMS is
  scaled and smoothed asymmetrically (fast attack, slow release) by
  `smoothLevel`. The graph is only built when the context is already
  `running`, and `resume()` is never awaited, so a suspended context cannot
  mute the line. Any WebAudio failure falls back to `envelopeLevel`, a
  deterministic syllable/phrase envelope over the same timeline; browser
  speech always uses that envelope.
- **Fallbacks unchanged.** Server 404 disables server voice for that date and
  uses `speechSynthesis`; any other failure also falls back to
  `speechSynthesis`; a failed alignment fetch only removes timing.

## Pure helpers — `src/date/speech-timeline.js`

`decodeBase64`, `normalizeAlignment`, `alignmentDuration`, `characterAt`,
`smoothLevel`, `envelopeLevel`, `estimateSpeechDuration`. No DOM access, so
`node --test` covers them and the lip-sync engine can reuse them.

## Verification

- Real ElevenLabs call (one synthesis): HTTP 200; top-level keys
  `audio_base64, alignment, normalized_alignment, quality_check`; alignment
  keys `characters, character_start_times_seconds,
  character_end_times_seconds`; 13 parallel entries; first five
  `"O"@0-0.139 "i"@0.139-0.209 ","@0.209-0.232 " "@0.232-0.255
  "t"@0.255-0.302`; last end 1.115 s. No key or audio was logged.
- `npm test`: 343 passing, 0 failing.
- `npm run build`: succeeds (pre-existing chunk-size and GLTFLoader warnings
  only).
