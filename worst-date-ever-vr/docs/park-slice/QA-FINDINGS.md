# Park picnic slice — QA findings (run 2)

Branch `t3/fix-ragdoll-knockdown`, based on `feat/opening-cinematic` @ `a51c927`.
Written as the review goes, so a crash does not lose the analysis.

Severity: **S1** a player sees it every session / breaks a promised behaviour ·
**S2** visible in a common path · **S3** polish / evidence quality.

## Summary (end of run)

Suite: **1094 tests, 1093 pass, 0 fail, 1 skip** (`dist/` not built, pre-existing).
Was 1086 at the start of this run; +8 tests, one per fix plus the knockdown chain.

| # | Sev | Defect | Status |
|---|---|---|---|
| D1 | S1 | Knockdown never stays down, never gets up, date left 12–14 cm low | **fixed** `71ec73d`, live evidence `a6fd5bb` |
| D2 | S2 | Full-strength head redness paints the face like a mask | **fixed** `67df13c`, re-captured `72f2bab` |
| D3 | S2 | Roxo's pain face barely reads at 1.38 m; disgust ≈ neutral | **fixed (improved)** `8a9de26` |
| D4 | S2 | Every torso hit sample stops dead ~20 dB under its peak (click) | **fixed** `2574c0f` |
| D5 | S2 | After a woozy get-up the floor-seated date is forced into `Stand_Dizzy` | **fixed** `34fb47b` |
| D6 | S2 | `Seated_CrossArms` never crosses the arms (forearms buried in the torso) | fixed `2e05ff3` |
| D7 | S2 | `Seated_Wave` reads as a reach/point, not a wave | fixed `f6a3715` |
| D8 | S2 | A 160 g papaya tossed at 5.6 m/s into the neck is a full 7 s knockout | open — design call |
| D9 | S3 | One throw that rolls on the body fires up to 7 ImpactEvents (7 flesh hits + redness) | open — headset listen |
| D10 | S3 | `GetUp_From_Back` rises as a rigid plank pivoting on the feet | fixed `37b8104` |
| D11 | S3 | T5 `reactions/` evidence is invalid (stubbed harness, legless frames) | superseded by `knockdown-live/` |
| D12 | S3 | T3 `ragdoll/downed/blend-*` are the same frame: the blend-out is never shown | open — evidence |
| D13 | S3 | Dev trap: a stale :8787 server or a missing `DATE_ALLOWED_ORIGINS` makes the park date fail with a console-only error | note |

## Runtime defects run (2026-12-11, branch t3/fix-park-runtime-defects)

Evidence: `docs/evidence/park-slice/runtime-defects/`. Live drives use
`tools/hit-qa/server.mjs` (stub providers) behind Vite on :5199 and one headless
Chromium (swiftshader) at 960×540, driven with `tools/hit-qa/qa-eval.mjs`.

### R-A. Park ambience was the old café bed, with no emitters — fixed

Root cause: `main.js` started the venue ambience with the raw session venue id.
Since the park entry (T10/T11) the park session is `venueId: 'cafe'`,
`sceneVariant: 'picnic'`, but T7a authored the park bed (0.82, 120 Hz high-pass)
and all seven positional emitters (birds ×3, visitors, traffic, joggers ×2) under
`ambience.picnic`. The runtime therefore played `ambience.cafe`: a 0.28 copy of the
bed plus wind, and every café emitter is `todo`. The AudioContext and the OGG
decodes were fine (no decode errors, context `running` after the first click);
music and the horror room already mapped `cafe → picnic` (`VENUE_ROOM`), which is
why bistro/bar sounded right and the park did not.

Fix: `VENUE_AUDIO_ROOM` / `venueAudioRoom()` in `audio-design.mjs` (one mapping);
`main.js` keys `beginVenueAmbience` with it and the horror room reuses it.

Live, AnalyserNode on the ambience bus (`A-ambience-levels.json`): before 2 cues,
0 emitters, −52.0 dBFS RMS (peak 0.011); after 9 cues, 7 emitters at their anchors,
−43.1 dBFS RMS (peak 0.052); emitters alone −42.3, beds alone −49.2. The visual
atmosphere was not missing: `A-park-scene-before/after.png` show sky, trees,
grass, the dog walker and NPCs in both. Tests: `tests/park-runtime-defects.test.mjs`
(A: mapping, 9 cues started through `startAmbience`, main.js keying).
Needs a headset: the mix of bed vs emitters vs the date's voice, HRTF placement.

## Thrown-prop hit reliability run (2026-12-11, branch t3/6fb32f4a)

User report: "the collision of objects when throwing is happening only sometimes".
Written as the work goes.

### Reproduction (Node, deterministic)

`tools/hit-qa/throw-sim.mjs` + `throw-matrix.mjs`: the real `createPhysicsWorld()`
(release sweep, 1/72 s step, 3 substeps), the real `createNpcPhysicalSystem`
(sensor → ragdoll rig → ImpactEvent), a venue-named skeleton in the park
floor-sit (legs out, forearms over the lap) and park props built like
`venue.js` builds them (boxes from `park-layout.json`, damping .35). A throw is
released the way `venue.js release()` does it (owner cleared, `releasedAt`,
`npcImpactUntil = t + 2`, `releaseProp(..., { throwIt })`), aimed with a damped
ballistic solve at each ragdoll body centre (or 0.7 of its diameter to the side,
a glancing hit). Frame order as the venue: restore pose → `prepare` → `world.step`
→ `commit`.

Ground truth is an **oracle** run of the same throw against the same rig created
up front and stepped at 1/1440 s (no sensor gate, no tunnelling). An *attempt*
is a throw the oracle says touches the date; a *hit* is exactly one ImpactEvent.

Matrix: 6 props (strawberry 8 g, orange, banana, napkins, poems book, cup) ×
10 targets (head, chest, pelvis, both upper arms, forearm, hand, thigh, shin,
foot) × 3 distances (.6/1.2/2 m) × 2 speeds (3, 6 m/s; the release clamp is 6) ×
2 aim offsets = 720 throws, 581 attempts.

**Before** (`docs/evidence/park-slice/throws/node-matrix-before.json`):

| outcome | throws | share |
|---|---|---|
| exactly one ImpactEvent | 115 | 20 % |
| several ImpactEvents (mean 3.4, max 10) | 319 | 55 % |
| none — no rig was ever created (sensor gap) | 117 | 20 % |
| none — rig created, prop passed through a limb between substeps | 5 | 1 % |
| none — real contact, dropped by the hit gate | 25 | 4 % |

Feet: 7/55 one-hit. Shins: 14/60. Hands: 0/60 one-hit (48 several).

### Failure modes (confirmed / ruled out)

1. **Sensor gap — confirmed (117/581).** The wake-up sensors are spheres at the
   joint *origins* (`SENSOR_PARTS`); limb mid-segments are outside them (shin
   mid is .19 m from the knee sphere of .095 m) and the feet have none. With no
   rig there are no NPC bodies at all, so the prop flies through the legs.
2. **Contact normal sign — confirmed (12 of the 25 dropped).** For box-vs-
   cylinder limb pairs cannon's `getImpactVelocityAlongNormal()` comes back
   *negative* for an approaching prop (e.g. strawberry into the upper arm:
   −2.93 m/s). `handleCollision` compared the signed value with the .5 floor and
   silently dropped a 3 m/s hit. The same sign feeds the hit `direction`.
3. **Grazes — confirmed (13 of the 25 dropped).** A banana or napkin edge
   brushing the head/arm at 5–6 m/s has a closing speed of .006–.4 m/s: below
   the .5 floor and the .004 N·s impulse floor, so a visible touch is no hit.
4. **Substep tunnelling past limbs — confirmed (5/581).** The release sweep
   only stops at non-dynamic obstacles; ragdoll bodies are dynamic, so a prop
   moving 8 cm per substep clips past the side of a thigh/shin.
5. **Several events per throw — confirmed (319/581, D9).** Dedup key is
   (body part, prop, 180 ms bucket): head→neck→chest or chest→lap are new parts,
   bounces land in new buckets.
6. Ruled out: `npcImpactUntil` window (every first contact was inside it; the
   longest flight is < 1 s of the 2 s window), owner flag (cleared before the
   release in every `venue.js` path that throws), prop material /
   `collisionResponse` (default contact, response on), the .9 m/s sensor speed
   gate (no oracle hit came in under it).

## Defect list (ordered by what a player notices)

### D1 · S1 · A knockdown never stays down, never gets up, and leaves the date sitting low

Reported by QA run 1 (killed by OOM right after finding it). Confirmed by reading
the code and reproducing it in Node with the real `npc-physical` + `npc-ragdoll` +
`hit-reactions`, wired exactly as `venue.js` wires them (floor-seated skeleton,
seat IK every frame, head hit at severity .8):

```
0.52 machine ragdoll | rig ragdoll  (diagnostic)   hipsY .153
8.52 machine ragdoll | rig recovery (diagnostic)   hipsY .096
10.93 machine animated | rig seated (diagnostic)   hipsY .136   ← never released
```

Root causes (three, not one):

1. **The body never reports `downed`.** `npc-ragdoll.mjs` only sets `downed` in
   `settleDowned()`, reached when the pelvis is ≥ .55 m from its target or the
   recovery times out. A date hit while sitting on the floor keeps the pelvis near
   the seat, so at the deadline the rig runs its own `recovery → seated` instead.
   `hit-reactions.update()` therefore never enters `downed`, `getUpAt` is never set
   and no `GetUp_From_Back/Front` clip ever plays (the brief's reading is right).
2. **The rig is never handed back to animation.** `venue.js` wires
   `onRagdoll → npcPhysics.setState(date, 'ragdoll')`, and `setState()` goes through
   `diagnosticRig()`, which sets `rig.diagnostic = true`. `commit()` skips the
   hand-back for diagnostic rigs, so after the self-recovery the rig stays alive in
   `seated` forever: the pose is the muscle-tracked physics pose, and the seat
   anchor is re-attached "where the body actually recovered", i.e. where the pelvis
   sagged. That is the 12–14 cm drop QA run 1 measured (1.9 cm on the synthetic
   skeleton). The ActionController does not yield to `seated`, so clips are
   requested but `syncSkeleton()` overwrites them after the mixer every frame.
3. **Nobody owns the deadline.** The rig had its own 3 s knockdown deadline plus a
   4 s `downedUntil` self-release; the machine had its own 4 s `getUpAt`. Two clocks,
   and a re-hit while down (`applyPhysicalImpact` clears `downed`) could make the
   rig self-recover under a machine that still thinks the date is down.

**Status: fixed in `71ec73d`, verified live** — see F1 under "Fixes".

### D2 · S2 · Head redness is a mask — fixed `67df13c`

`reactions/head-high.png` and `vfx/redness-head-full.png`: the head flush was a
26–40 cm quad (eye width × 4.6) at opacity 1 with `depthTest: false`, over a face
~29 cm wide, so most of the face turned red. Now `headBlushPatch()`: ~3.6 eye
half-spans across (≤ 22 cm), centred under the eye line, opacity capped at 60 %;
strength still scales it. Test: `hit-vfx.test.mjs` (size vs face, under the eyes,
opacity cap). Re-captured from the venue at eye height (`vfx/`, 15 images pass the
gate): a cheek/nose flush, eyes and X eyes stay readable.

### D3 · S2 · Pain/disgust do not read on Roxo — fixed (improved) `8a9de26`

`faces/at-138m/face-roxo-{pain,disgust}.png`: pain showed only the blink and jaw
(brows squashed flat onto the eyes), disgust was indistinguishable from neutral.
Root cause: the modelled rig's brow/mouth offsets are absolute (9 mm furrow, 6 mm
pinch, 10 mm sneer) and were tuned on a human-scale face, while Roxo's outer brow
tip is 14.3 cm from the centre line (measured in the face-debug page; mesh in
metres). Blink and jaw are relative scalings, which is why only they showed.
Offsets now scale with the measured brow span (`modelledFaceScale`, ×2.04 on Roxo,
never < 1, neutral untouched); pain squeezes at .45 (was .65) and pulls the
corners down; disgust adds a one-sided squint. Tests: the clamp test now bounds by
the reported scale; a new test asserts Roxo pain/disgust move brows and lip
> 15 mm. Re-captured `at-138m/face-roxo-{neutral,pain,disgust}.png`: pain reads as
a wince, disgust as a sneer with a squint. Still a headset judgement: the moustache
hides the mouth corners, so `frown` adds little on Roxo. Topete and Cowgirl were
re-captured too and are unbroken (Topete's brows are separate meshes the rig does
not drive; out of this slice).

### D4 · S2 · Torso hit samples click — fixed `2574c0f`

Spectrograms looked flat, so I decoded all 42 samples and measured the envelope:
they decay, but all nine `torso-*` samples end ~20 dB under the peak with final
samples up to ±0.1 FS (the generator cuts them at ~2.4× the thump decay). Torso is
where most throws land. `render()` now applies a 25 ms raised-cosine release; all
42 regenerated from the same seeds (RMS within 0.03 dB, peaks identical). The
measurement table gains a `tail dB` column (now ≤ −35 dB) and a test holds it
≤ −30 dB.

### D5 · S2 · Standing dizzy clip on the seated date — fixed `34fb47b`

`venue.js` forced `clip: 'Stand_Dizzy'` after every woozy get-up; the catalog maps
seated dizziness to `Seated_Dizzy`. The machine now reads the same posture the
ActionController uses and hands `Seated_Dizzy`/`Stand_Dizzy` to `onStandDizzy`.
Test in `hit-reactions.test.mjs`.

### D6 · S2 · `Seated_CrossArms` does not cross the arms — fixed `2e05ff3`

`roxo-actions/Seated_CrossArms.png`, three-quarter row: at the hold the forearms
are inside the torso and only the hands peek out at belly height on either side of
the vest. `roxo_clips.py` puts both hand IK targets at y = −0.10 (inside the body)
— REFERENCES.md says "forearms cross in front of the chest". Needs the Blender
pass (targets in front of the chest, re-export through the lossless pipeline).

Fixed: forearms fold level in front of the vest, left hand on the right upper
arm above the elbow, right hand wrapped at the left elbow, elbows below the
shoulders. `verify_roxo_clips.py` now also tests hands/forearms against the vest
in the Torso bone frame (the old world box let x = ±0.16 through); it fails the
old clip on 16/25 samples.

### D7 · S2 · `Seated_Wave` reads as reaching — fixed `f6a3715`

`roxo-actions/Seated_Wave.png`: the arm is held straight forward at chest height
the whole clip; the ±10 cm wag is invisible. The IK target is 55 cm in front at
shoulder height; REFERENCES.md calls for a raised hand. Blender pass.

Fixed: hand beside the head out past the afro (x = −0.52) at about ear height,
elbow bent out and down, palm to the player, two forearm swings with a lagging
wrist; the sheet's side row is shot from the right so the arm is visible.

### D8 · S2 · Knockdown threshold vs a gentle fruit toss — design call

Live drive (`drive/run1-thresholds.json`): a 160 g papaya at 5.6 m/s into the neck
→ severity .48 → full ragdoll + ~7 s on the floor. Strawberry (8 g) at 6 m/s on
the head → .043 (pain only) and a re-throw → .003: the light-prop rule holds. Torso
throws up to severity .39 → `partial` only. Whether a soft fruit toss should
knock him out is a design/headset call; the table is `REACTION_THRESHOLDS`.

### D9 · S3 · Secondary bounces re-fire hits — open

`drive/run3-short-release.json`, papaya at 4 m/s: 7 ImpactEvents in 1.5 s as it
rolled over chest/neck (speeds .57–1.84 m/s). The rig gates thrown props at
0.5 m/s per (part, prop, 180 ms) and the flesh bank gain floor is .30, so each is
an audible hit plus redness/flinch. Listen in a headset before tuning.

### D10 · S3 · `GetUp_From_Back` is a plank — fixed `37b8104`

`roxo-actions/GetUp_From_Back.png`: the straight body rotates up about the feet,
no knee tuck or hand push (REFERENCES.md: roll, push, knee under).
`GetUp_From_Front` is similar. On the floor-seated park date the floor-sit IK pins
the hips, so it plays as "sit back up" and reads fine (`knockdown-live/getup-mid`);
any standing date would show the plank.

Fixed (both): key-pose authored. Back: curl → roll onto the right hip, propped
on the right hand → right knee under, half-kneel, hands on the front knee →
stand. Front: hands under the chest → all fours → toes tuck, hips rock back over
the feet → hands on the knees → stand. Root ends at the origin; no vertex more
than 2 cm under the floor in any frame.

### D11 · S3 · T5 reaction evidence is invalid — superseded

`reactions/*.png`: every frame except `baseline` has no legs (the harness
re-sampled the mixer without the floor-sit IK, so the standing legs sink under the
blanket); `downed-rehit` and `getup-0..2` show the date upright; `torso-flinch`
carries stale head redness from the previous shot (its `reset()` never clears
redness) and no visible chest redness. The harness (`tools/hit-qa/capture.mjs`)
stubs `onRagdoll` and feeds a fake rig state, which is why D1 got through review.
Replaced as evidence by `knockdown-live/` (the real chain).

### D12 · S3 · Downed blend-out never shown

`ragdoll/downed/blend-000/003/006/012.png` are the same lying pose. The real
release + blend is now shown by `knockdown-live/getup-start` → `getup-end`.

### D13 · Note · Dev setup traps

An older date server on :8787 (no `/api/dates/park/start`) answers 404 through
the Vite proxy, and a server without `DATE_ALLOWED_ORIGINS` answers 403: both make
the park date fail with only `console.error("…falha ao preparar o salão…")` and
the menu stays up. By design (`parkTicketFailureIsFatal`), but worth an on-screen
message. I ran this branch's server key-less on :8797 with the Vite origin allowed.

## Live drives (no headset)

All through the real venue (`date.tick` per frame, venue grab/move/release, hand
proxies), headless Chromium + SwiftShader, 960×540, one browser at a time.

- **Knockdown, re-hit, get-up, seat**: D1 table above.
- **Stacked pickup** (`drive/run2-stacks-rim.json`): grabbing the lower body at
  its rim and lifting 25 cm over 1 s — cheese plate + bread: both up 24.6/24.2 cm,
  max drift 6 mm; board + sandwich: 24.5/23.6 cm, 2.1 cm; crate + strawberry:
  24.4/22.5 cm, 2.8 cm. Grabbing near the centre takes the rider (by design).
- **Throw**: every release above 0.8 m/s emitted the `throw` whoosh with its speed
  (release speed is clamped at 8 m/s); impacts carry `source: thrown`, mass, region.
- **Light prop**: strawberry 8 g → severity .043/.003, `flinch` + pain, never a
  ragdoll.
- **Head thresholds**: .043 → pain, .48 → ragdoll observed; the .18–.45 dizzy
  band was not hit live (throws kept landing on the chest because the grab offset
  moves the prop below the hand), so the band rests on the unit table.
- **Downed + re-hit**: deadline unchanged (26.92 before and after), body woken
  and re-settled.
- **Conversation states / objective judge**: not driven live. With no provider key
  the server answers `voice_disabled` and the judge is off (= the old client-side
  scoring, covered by the judge fixture tests in the suite). Driving them needs a
  mic and a provider key — see below.

## Fixes

### F1 (D1) — a ragdoll-class hit is a held knockdown the reaction machine owns — `71ec73d`

- `npc-ragdoll.mjs` `knockDown()`: enter `ragdoll` (deadline set once, on entering),
  then settle into `downed` wherever the body lies — at rest, or at the latest
  `knockdownSeconds` after the last thing that woke it, so a re-hit still moves the
  body before it settles. A held rig never self-recovers and ignores the
  `downedUntil` self-release; `releaseKnockdown()` ends it. Leaving `ragdoll` clears
  the hold.
- `npc-physical.mjs` `knockDown()/releaseKnockdown()`: a normal (non-diagnostic)
  rig, so the release goes through the usual 0.4 s pose blend back to animation.
- `hit-reactions.mjs`: a rig that falls on its own (a hard torso shove the table
  does not call a ragdoll) is adopted as a knockdown the same frame; `onRelease`
  is called exactly once, as the get-up starts and before `onGetUp`.
- `venue.js` (2 lines): `onRagdoll → npcPhysics.knockDown(date)`,
  `onRelease → npcPhysics.releaseKnockdown(date)`.

Why the seat comes back exactly: once released, the rig is disposed and the
venue's base layer rebuilds the pose from scratch every frame (root at floor
height, clip sample, floor-sit IK). Nothing physical survives the blend, so there
is no sag to carry over. During the get-up clip the floor-sit IK keeps the hips
on the seat, so `GetUp_From_Back` reads as "sit back up" for the seated date.

Tests: `tests/park-knockdown.test.mjs` (physics + machine wired as `venue.js`
wires them, floor-seated rig): the body is held `ragdoll+downed` for the whole
hold, never passes through `recovery`/`seated`, the release happens at the
get-up, the get-up starts exactly `getUpDelay` after `downed`, a re-hit moves the
body but not the deadline, and the hips end within 1 mm of the seat they started
from. Both tests fail on the old wiring (`setState`). Plus two machine tests
(release order; adoption of a self-fallen rig).

Live proof, the real chain in the real park (`tools/hit-qa/knockdown-live.mjs`,
evidence `docs/evidence/park-slice/knockdown-live/`, log `knockdown-live.json`).
A tracked-hand proxy is swept through the head; every frame is a real `date.tick`:

| t (s) | event | machine | rig | hips Y |
|---|---|---|---|---|
| 20.07 | hand slap lands | animated | active | .235 |
| 20.08 | ImpactEvent → ragdoll | ragdoll | ragdoll+held | .232 |
| 22.92 | body at rest | downed (getUpAt 26.92) | ragdoll+downed+held | .102 |
| 23.48 | re-hit on the chest | downed (getUpAt **26.92**) | ragdoll+held (woken) | .100 |
| 24.22 | settles again | downed | ragdoll+downed+held | .105 |
| 26.93 | deadline | getUp → release | — (blend) | .105 |
| 26.95–29.3 | `GetUp_From_Back` | getUp | — | → .235 |
| 29.33 | done | animated | — | **.235** (= pre-hit) |

Frames opened: `baseline` (seated), `downed` (lying back on the blanket, legs
still crossed up), `getup-start` (blend out of the lying pose), `getup-mid`
(upright, arms pushing), `getup-end` (same seat as baseline). They read correctly.
Remaining for a headset: the feel of the 0.4 s blend from the ragdoll pose and of
the ~6.8 s spent down (≈2.8 s settle + the 4 s fixed hold).

## Evidence reviewed

Opened (montaged per directory, suspicious frames at full size):

- `park-slice/knockdown-live/` (8, new): correct — see D1.
- `park-slice/reactions/` (8): invalid — D11; `head-high` shows the mask (D2).
- `park-slice/vfx/` (15, old and re-captured): spirals and X eyes read, X eyes
  follow a turned head, puff lands on the blanket, arm redness at the elbow;
  head redness was a mask (D2, fixed); torso redness reads as a vertical glow on
  the vest rather than a bruise (cosmetic).
- `park-slice/faces/` (15) and `faces/at-138m/` (5): D3. The at-138m set is a
  700 px head crop, not the player's view — in the venue at 960×540 the face is
  ~100 px wide, so legibility there is worse than the crops suggest. Cowgirl and
  Topete disgust ≈ neutral (not in this slice).
- `park-slice/ragdoll/` (fall-front/side/back × 5, light-prop × 5, downed × 8):
  falls land plausibly, no limb hyperextension or ground clipping visible; the
  long pink "arm" in `downed/*` is a foreshortened forearm, not a stretch; the
  light-prop contact barely moves him (correct); blend frames identical (D12).
- `park-slice/audio/` (8 spectrograms + table): spectrogram colour range hides the
  decay; decoded envelopes found D4. Design direction (head bright, torso low) holds.
- `roxo-actions/` (19 sheets) against `REFERENCES.md`: CheckPhone, Disgust (head
  recoil), Dizzy, Idle_Shift, Laugh, LeanBack, LookAway, Pain_Head (hands to the
  temples), Point, Shrug, Sit_Down_To_Floor, Stand_Up_From_Floor,
  Stand_Disgust_Leave, Stand_Dizzy, Stand_StepBack read correctly; CrossArms (D6),
  Wave (D7), GetUp_From_Back/Front (D10) do not.

## Needs a headset or a mic

- Feel of the knockdown: ~2.8 s settle + 4 s fixed hold on the floor, the 0.4 s
  blend from the ragdoll pose into the get-up, and the sit-up at 72/90 Hz.
- D8: whether a soft fruit toss to the head should knock him out.
- D9 and D4: the hit sounds by region, repeated bounce hits, positional audio.
- Legibility of the new blush and pain/disgust faces at 1.38 m in evening light.
- Stacked pickup with real hand tracking vs controller, and a fast flick.
- Conversation machine (VAD cancelling a spontaneous line, turn-taking) — mic.
- Objective judge with a real provider key (second LLM call per turn, cooldown).
- NPC density / draw calls on Quest (`npm run perf -- --venue caio`).
