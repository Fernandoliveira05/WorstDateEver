# Park picnic slice — QA handoff

Written 2026-12-11 ~00:45 (America/Sao_Paulo) for the QA pass that starts after the
Claude quota resets. Everything here is on `feat/opening-cinematic`.

## What this slice is

One park date, playable end to end, with the player free to touch, throw, hit and
knock down the date: phone menu → park entry → voice conversation → objectives →
physical reactions → audio/VFX → ambient park.

Decisions already fixed by the user:
1. Objectives are judged by a **separate server-owned judge** (option B).
2. Animations are **hand-authored in Blender**, not procedural or retargeted.
3. The date stays **1.38 m** from the player.
4. Only the park date (Caio/"Jons", model Roxo) is selectable in this slice.

## Where the truth lives

- `docs/park-slice/AUDIT.md` — architecture map, root causes, task table, execution
  waves, decisions, the shared clip contract, the evidence gate, and a progress log
  with every merge commit.
- This file — what to QA, where the evidence is, what is knowingly unfinished.

## State at handoff

Run `node --test tests/*.test.mjs` in `worst-date-ever-vr/`; the suite is green
(1055 at the time of writing, + whatever the last wave added). Anything red is a
regression and must be fixed before the slice is called done.

Merged and reviewed: T1 grass, T2 stacked pickup, T3+T4 ragdoll + ImpactEvent,
T7a and T7b audio, T8 action catalog + controller, T9 conversation machine,
T10+T11 park entry + date-scoped memory, T12 server-owned objective judge,
T13 ambient NPCs, T6a hit VFX, T15 + T15b clips (art pass).

In flight when this was written (check the progress log / branches for the final
state): T5 reaction state machine + get-up, T6b pain/disgust faces. T14 (dog-poop
event) starts once T5 lands.

Important limitation of the workers that produced this state: the DeepSeek models
cannot ingest image pixels. Their "I looked at the frame" claims were therefore
geometric or numeric. The sheets exist and pass the gate, and the reviewer has
opened several, but the visual judgement the user asked for is exactly what this
QA pass must supply.

## Evidence index — look at these, do not trust the reports

Screenshots are only evidence if someone opened them. Open these:

| Path | What it should show |
|---|---|
| `docs/evidence/park-slice/vfx/` | dizzy spirals, X eyes (including a turned head), redness on head/torso/arm, landing puff, all-on. Captured from the real venue at eye height. |
| `docs/evidence/park-slice/ragdoll/` | fall front/side/back at 0/0.2/0.5/0.9/1.5 s, light-prop contact, downed + blend out |
| `docs/evidence/park-slice/reactions/` (T5) | head hit low/high, torso flinch, downed + re-hit + get-up |
| `docs/evidence/park-slice/faces/` (T6b) | neutral, blink, mouth, pain, disgust |
| `docs/evidence/park-slice/audio/` (T7b) | spectrograms + ffprobe table for the hit banks |
| `docs/evidence/roxo-actions/` (T15/T15b) | one contact sheet per clip, 6 side + 3 three-quarter frames, plus `REFERENCES.md` |

`node tools/verify-evidence.mjs <dir> [--frames N] [--expect a,b,c]` fails on a
missing sheet, a blank panel, an image under 256 px, and on adjacent panels being
the same frame. It cannot tell you a pose looks wrong — that is the QA job.

Known evidence trap from this project: an effect can be present in the scene graph,
visible, opaque and still never be drawn (the first T6a redness did exactly that,
and its screenshots were empty scene frames). If a report claims an effect is
visible, find it in a frame.

## Things that still need a human or a headset

- ragdoll falls at 72/90 Hz (twitch, limb limits, ground clipping)
- stacked pickup with real hand tracking vs controller, and the feel of a fast flick
- head-hit thresholds (does a light strawberry really not ragdoll him?)
- VFX legibility at 1.38 m and in the dark-ish evening light
- positional audio, the park bed level, and hit sounds by body part
- mic/turn-taking feel: VAD cancelling a spontaneous line inside one frame
- NPC density and draw calls on Quest (`npm run perf -- --venue caio`)
- dog-event pacing

## Known gaps / risks to check, not necessarily to fix

- Redness strength is deliberately strong after the invisible-effect bug; T5 may
  need to scale it down per severity.
- T15 clips were authored from anatomical IK targets; T15b is comparing them to
  live references. Any clip T15b did not touch is still unreferenced.
- The cyclist was skipped: only `bike-rack.glb` exists, no licence-safe bicycle.
- `venue.js` is the merge hotspot; every task keeps its edits small, so check that
  no integration seam was lost (grab/carry, ActionController, conversation, ragdoll,
  audio and NPCs all meet there).
- The objective judge costs a second LLM call per evaluated turn (cooldown-bounded);
  verify the no-key path still behaves exactly like the old client-side scoring.

## How to run the visual harnesses

- VFX: `npx vite --host 127.0.0.1 --port 5199` in `worst-date-ever-vr/`, then
  `node tools/vfx-qa/capture.mjs --url http://127.0.0.1:5199 --cdp http://127.0.0.1:9222 --out <dir>`
  with a headless Chromium on `--remote-debugging-port=9222 --use-angle=swiftshader
  --enable-unsafe-swiftshader`.
- Faces: `tools/face-qa/capture.mjs`. Hand grips: `tools/hand-qa/venue-grips-render.mjs`.
- Ragdoll/impacts: `tools/npc-qa/` and `?debug=ragdoll` in the URL.
- Evidence gate: `node tools/verify-evidence.mjs docs/evidence/park-slice/vfx`.

## The QA ask

Act as the reviewer for this slice, not as its author: run the suite, read the
merged code where behaviour is claimed, open the evidence images, drive the real
park date in the browser where a claim needs runtime proof, and produce a list of
defects ordered by what a player would notice. Fix the ones that are clearly wrong
in scope (keep `venue.js` edits small, keep the clip contract, keep the tests
green, add a test for every fix). Report what you could not verify without a
headset, and do not paper over a broken frame with a note.
