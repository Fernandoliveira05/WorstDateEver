# Always-on date voice — 2026-12-02

Scope: the conversation microphone in the date venues. The player no longer
presses "Falar livremente" to open and close a recording. One microphone
stream stays open for the date, a voice-activity detector opens and closes
turns, and mute is a hand/controller/key action with an in-world level meter.

## Behaviour

- **One capture graph per date.** `src/date/voice.js` opens one
  `MediaStream` + `AudioContext` + `date-pcm` AudioWorklet when the venue
  starts (`voice.tick()` from `src/date/venue.js`). The stream is reused by
  every turn and by menu ordering. Tracks are stopped by `voice.release()`
  when the date completes, when it is restarted, and when VR exits
  (`src/main.js` exit-vr handler, `src/date/coordinator.js`). No stream is
  opened outside an active date.
- **Automatic turns.** The RMS of every 20 ms PCM frame goes to
  `createVoiceActivity` in `src/date/voice-activity.mjs`. A turn opens after
  160 ms above the adaptive threshold and closes after 800 ms below it. The
  last 320 ms before the attack are prepended, so the first syllable is kept.
  A hard 10 s cap matches the old recording limit. Server packets are
  unchanged: `date.context`, `audio.start`, PCM frames, `audio.end`.
- **Half-duplex.** Turns never open while the character's audio is playing
  (`speech.playing()`), while a reply/turn is pending (`busy`), while muted,
  during QTE/animate/choice-window beats, or during a physical minigame.
  The venue passes this blocked state to `voice.tick(blocked)` every frame.
  While blocked or muted the VAD drops its pre-roll so the headset speakers
  are never sent to transcription.
- **Manual order flow.** Holding the menu still routes the next detected
  speech turn to ordering (`turn.menu = true`), using the same stream and VAD.
  Releasing the menu while the turn is still being spoken sends what was
  captured, exactly as the old held-menu microphone did.

## Mute controls

Starts unmuted.

| Input | Action |
| --- | --- |
| Bare hand: index fingertip at the lips ("shh") | Toggle mute. Fingertip within 5.5 cm of the mouth point for 250 ms, 1 s cooldown, re-arms only after the hand leaves. Haptic pulse. |
| Left controller X (`buttons[4]`) | Toggle mute. Haptic pulse. |
| Right controller A (`buttons[4]`) | Toggle mute (the previous voice button), kept for discoverability. |
| Desktop `M` or `V` | Toggle mute. |
| In-world menu | "Silenciar microfone" / "Ativar microfone". |

The mouth point is the same one used for eating: eye position plus
`(0, -0.094, -0.083)` in head space (`mouthPoint` in
`src/food-eating.js`). The gesture detector lives in
`src/date/mute-gesture.mjs` and is pure/testable.

Muted means no turn is opened and the meter reads "Mudo"; the capture stream
may stay open. Muting during a turn cancels that turn (`audio.cancel`), so
nothing is sent.

## Meter

`src/date/venue.js` adds `mic-meter`, a small canvas-texture plane next to the
speaker tab on the caption HUD. It redraws at most 15 Hz (and only when the
state or an 8-step level bucket changes). It is attached to the camera, so it
is visible in VR and on desktop.

States: **Ouvindo**, **Você está falando**, **Aguardando resposta** (busy or
half-duplex blocked), **Mudo**, **Microfone indisponível**.

## Thresholds

| Constant | Value | Why |
| --- | --- | --- |
| `attackMs` | 160 ms | Rejects clicks/chairs, keeps normal speech onsets. |
| `hangoverMs` | 800 ms | Keeps short pauses inside one sentence. |
| `preRollMs` | 320 ms | Covers the first syllable before the attack is confirmed. |
| `maxTurnMs` | 10000 ms | Preserves the previous 10 s turn cap. |
| `minThreshold` | 0.008 RMS | Quiet-room speech is well above this. |
| `floorRatio` / `floorMargin` | 2.2 / 0.0015 | Threshold stays above the measured room. |
| `floorFallTau` / `floorRiseTau` | 0.35 s / 1.8 s | Floor drops quickly when the room quiets, rises slowly so noise does not become speech. |
| Shh reach / dwell / cooldown | 5.5 cm / 250 ms / 1 s | Deliberate gesture, no flutter from resting a hand near the face. |

The meter level uses `clamp((log10(rms + 1e-5) + 3.2) / 2.2, 0, 1)` smoothed
with a 220 ms decay, so quiet rooms show a low bar and speech fills it.

## Tests

`tests/voice-always-on.test.mjs` covers the VAD (attack, steady noise,
hangover, pre-roll, 10 s cap, muted/blocked) and the shh gesture (dwell,
re-arm, cooldown, distance, invalid input).

- `npm test`: 309 pass, 0 fail (301 existing + 8 new).
- `npm run build`: succeeds (Vite 7, 113 modules).

## Not changed

- The server protocol in `server/src/first-date.mjs` is unchanged.
- The 2D microphone permission flow (`src/mic-permission.js`) is unchanged;
  the always-on capture relies on that grant.
- Browsers without `AudioWorklet` (or without the secure-context microphone)
  show "Microfone indisponível". The old `SpeechRecognition` path remains in
  `voice.begin()` as an internal fallback but has no in-world button while
  always-on is unavailable.
