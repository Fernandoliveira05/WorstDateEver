# Bedroom locomotion after a date + date speech queue

## Root causes

### Bug 1 — bedroom locomotion dead after leaving the date

`src/main.js`'s `io.reset(newGame)` reset the phone story **unconditionally**, even when the date
coordinator called it with `newGame` false on a normal return from a date:

```js
reset(newGame) {
  if (newGame) leavePhone();
  phone.reset();              // dispatched RESET -> phase INTRO
  if (!newGame) return;
  ...
}
```

`phone.reset()` dispatches `RESET`, the phone state goes back to `PHASES.INTRO`, and `updateStory`
sets main's `phase` to `intro`. `choosingMatch()` treats `INTRO` (without a phone overlay) as a
browsing phase, so:

- `moveXR()` skips all left-thumbstick translation (`if (!choosingMatch() && stick.lengthSq() > .045)`);
- `reachableFloor()` returns `null` for hand teleport (`if (choosingMatch()) return null`).

The player was left in the bedroom with the phone story reset to intro, disabling movement and
teleport. The fix keeps the hub phase (`exit`/`prep`/`wait`) on a normal date return and only does
the phone/story/prop/position reset for `newGame` ("Reiniciar jogo"). Extracted the decision into
`src/bedroom-return.mjs` and added a node test for both transitions.

### Bug 2 — previous date line replayed when an event happened

1. `venue.js` `speechKey(view)` included `view.speechRef`. Event openings call
   `director.openBeat()`, which sets `speechRef = null` while leaving `caption` unchanged. That
   changed the view key from `caption|/v1/...` to `caption|undefined`, so venue re-called
   `speech.say(view)` for the **same previous caption** and replayed its audio.
2. `npc-speech.js`'s dedupe compared only `source === url/key`, and `stop()` cleared `source`, so
   any stop/pause/resume or repeated view update replayed the same line (pause also set
   `lastSpoken = null`, replaying on resume).
3. There was no queue: a new `say()` called `stop()` and immediately replaced the playing line,
   so phrases could interrupt/drop each other; and other speakers had no ordering with event lines.

Fixes:

- `venue.js` `speechKey` is `[caption, successStep, session.turnSequence]` — `speechRef` is no
  longer part of line identity; a new turn still counts as a new request.
- `createNpcSpeech` records requested keys (ignoring `speechRef`, including turn sequence) and
  ignores duplicate requests unless `say(view, true)` is passed for a deliberate replay.
- Pause no longer clears `lastSpoken`; stopping keeps the "already heard" history, so resuming does
  not replay the line.
- New scene-wide FIFO scheduler `src/date/speech-queue.js` shared by all speech players in a venue.

### Speech queue rules (documented behaviour)

- **FIFO / no overlap:** one clip plays at a time; pending lines start in request order only after
  the active clip ends; game ticks/events/animations never wait on audio.
- **No replay:** a request already requested/played with the same key is ignored; `repeat=true`
  is the only way to ask again. The key is `role|speaker|caption|successStep|turnSequence`, so
  clearing/changing `speechRef` does not look like a new line, while a new conversation turn does.
- **Event priority:** a `date` line with kind `event` (world-event beat/reaction sequence) locks
  the scene to the date until all queued/active date event lines finish. Other speakers
  (waiter/waitress, other NPCs, ambient chatter) remain queued and start only after the event
  date lines. An in-flight non-date line is cancelled when a date event arrives.
- **Stale idle chatter:** date lines tagged `idle`/`ambient` are dropped while an event is active
  (and pending idle lines are dropped / an active idle line is preempted when a date event
  arrives) instead of playing outdated chatter after the event. Normal conversation lines are
  never dropped; they queue FIFO.
- **Stop/clear:** `stop()` cancels the active clip, aborts its fetch/media, detaches old audio
  callbacks, clears pending lines for the player, and keeps the replay history.
- **Subtitles:** `speech.subtitle()` returns the line actually playing/being started; `venue.js`
  draws that on the caption instead of `view.caption` when a line is active, so a newly queued
  line's subtitle does not appear over the previous clip's audio.
- API remains `say, canSay, prepare, stop, dispose, playing, current, level, setDistortion`
  (plus `subtitle` and `queue`; `createNpcSpeech` takes optional `queue`/`scene`/`role`/`speaker`).

## Files changed

- `src/main.js` — use `resetBedroomOnReturn`; normal date return no longer resets phone story.
- `src/bedroom-return.mjs` — new pure reset policy for returning from a date / new game.
- `src/date/speech-queue.js` — new scene-wide FIFO/event/idle speech scheduler.
- `src/date/npc-speech.js` — queue-backed player, request-key dedupe, no-replay across stop,
  playback completion/fallback handling, `subtitle()`, queue options.
- `src/date/venue.js` — `speechKey` ignores `speechRef`; shares a venue speech queue; passes event
  metadata; subtitle follows active speech line; pause keeps `lastSpoken`.
- `tests/bedroom-return.test.mjs` — new state-transition test for date return vs new game.
- `tests/speech-queue.test.mjs` — new queue unit tests (FIFO/no-repeat/no-overlap, event priority +
  other speakers waiting, stale idle drop/preempt, stop/clear, deliberate repeat).
- `tests/authored-speech.test.mjs` — updated to drain lines through the FIFO queue (explicit
  `onended`/`stop`) and use `repeat=true` for the deliberate duplicate opening-line assertion.
- `tools/game-qa/fixes/bedroom-after-date.mjs` — controller + tracked-hand bedroom locomotion probe.
- `tools/game-qa/fixes/speech-fifo.mjs` — two-event bar probe instrumenting media playback.

## Verification

`npm test` — **1410 pass, 0 fail** (full log tail in `npm-test-tail.log`).

`npm run build` — **pass** (Vite production build completed).

`node tools/game-qa/fixes/bedroom-after-date.mjs --out ...` — **both modes PASS**:
- controller: phone flow prep -> date -> `date.restart()` -> exit; returning keeps `exit`; left
  thumbstick moved rig **0.833 m**; right thumbstick turned yaw **0.524 rad**.
- hand: same flow; right-hand ray found target; pinch teleport moved rig **0.579 m**, 0.014 m from
  target. (Tracked-hand mode in WebXR/IWER has no controller thumbstick — pinch teleport is its
  locomotion path; controller mode exercises thumbstick move and turn.)
- Full log/output: `bedroom-after-date.log`, `bedroom-after-date.json`.

`node tools/game-qa/fixes/speech-fifo.mjs` — **PASS**:
- events `loud_guest` and `water_spill` triggered back-to-back while the first line was playing;
- played clips `6f1a8b74ee6b844bc7e34c48.mp3` then `6dff9bb0db116b7df29ea35d.mp3` in request order;
- no clip repeated, no extra clip played, zero overlaps (first ended at 27704.4 ms, second started
  at 27704.8 ms).
- Full log: `speech-fifo.log`.

### Caveat / not verified in emulator
- Hand-tracking mode has no physical thumbstick, so the hand probe tests pinch teleport rather
  than thumbstick move/turn; controller mode covers both thumbstick axes.
- Actual Quest audio hardware/voice synthesis service was not used; speech probe uses packaged
  MP3 speech clips and IWER emulation; unit tests use mocked Audio elements and browser
  `speechSynthesis` fallback remains untested in a real Quest browser.
- Desktop PWA input (WASD) was not part of the reported VR bug; only the shared state policy is
  covered by the node test and VR probe.
