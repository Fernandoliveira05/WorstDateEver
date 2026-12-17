# Animation audit — defects

Captured with `tools/game-qa/fixes/animation-audit.mjs` (emulated Quest 3 / IWER,
deterministic posing and ticking). Evidence lives under
`docs/fixes/animation-audit/frames/`; each clip folder has the dense eye + close
frames and a `before-sheet.jpg` / `after-sheet.jpg`. Times are clip-local seconds
for GLB clips and scenario-local seconds for runtime scenarios.

## Fixed defects

### 1. Opening VR fade renders as a black polygonal cap outdoors

| Field | Detail |
|---|---|
| Thing | Opening cinematic XR comfort fade sphere (`Abertura · XR fade`) |
| Frame | Scenario `opening` t=33.2 s (BRAKING state, after the cut from CITY_DESCENT) and any outdoor cut/dip blink once the near plane exceeds ~0.21 m |
| Before | `frames/scenarios/opening/before-14-eye.png`, `frames/scenarios/opening/before-sheet.jpg` — a solid black 16-sided octagon covers the centre of the window view instead of a full-screen fade/black frame |
| After | `frames/scenarios/opening/after-sheet.jpg`; t=33.2 s is now a clean window view (`frames/scenarios/opening/after-16-eye.png`), and the two configured XR dips read as full-screen black (`frames/scenarios/opening/after-07-eye.png` at t=16.90 s, `frames/scenarios/opening/after-15-eye.png` at t=31.47 s) instead of clipped polygon caps |
| What was wrong | `src/cinematic/xr-cinematic-rig.js` builds the black fade as a `BackSide` sphere of radius 0.30 m centred on the view camera. Outdoors, `opening-shots.js` raises the camera near plane to `clamp(birdDistance * .3, .025, .6)`. When the near plane is between ~0.21 and 0.30 m (e.g. around the house/window), the near plane clips the peripheral surface of the fade sphere, leaving only its central low-poly cap visible — the black octagon. When the near plane is above 0.30 m the fade disappears entirely. This breaks the VR blink/dip transitions (BIRD_POV_TRANSITION @4.9 s, HOUSE_APPROACH @1.2 s, state cuts). |
| Suspected cause / fix | Fade sphere radius was smaller than `OPENING_SHOTS.outdoorNearMax` (0.6 m). Raised the sphere radius to **1.2 m** with a denser 24×16 mesh (`src/cinematic/xr-cinematic-rig.js`), so all view rays hit the inner sphere beyond the largest possible near plane and the fade always covers the full field of view. |

### 2. Picnic event causes: foot bump has no foot animation

| Field | Detail |
|---|---|
| Thing | Picnic waiter/visitor event-cause actors (Yuki / ParkCap / Kenji) on footed stages: `water_spill` (cup), `dropped_menu` (sandwich), `bathroom_mishap` (park crate) |
| Character / clip | Event scenario `event-picnic-water_spill`, frames t=2.5–4.5 s (before-05..09-eye.png) |
| Before | `frames/scenarios/event-picnic-water_spill/before-sheet.jpg` (`frames/scenarios/event-picnic-water_spill/before-07-eye.png` at contact; cropped comparison `frames/scenarios/event-picnic-water_spill/kick-before-after.jpg`) |
| After | `frames/scenarios/event-picnic-water_spill/after-sheet.jpg`, `frames/scenarios/event-picnic-water_spill/after-07-eye.png` (t=3.5 s), focused crop comparison `frames/scenarios/event-picnic-water_spill/kick-before-after.jpg` — the nearer boot lifts/steps toward the cup while the torso leans; the same `kick` path is used by `dropped_menu` and `bathroom_mishap` on picnic |
| What was wrong | `EVENT_CAUSE_STAGES.picnic` marks these reaches `foot: true`, but `updateEventCauses` only called `actor.animation.lean(...)` for footed stages and skipped the arm reach; no leg/foot bone was ever moved. The actor stood with planted feet beside the prop while the cup/sandwich/crate jumped by itself, contradicting the "visible physical cause" rule. The contact test only measured the static foot-to-prop gap. |
| Suspected cause / fix | Missing leg animation path in `npc-animation.js` (`poseArm` only). Added `poseLeg` / `kick(side, point, blend)`: two-bone leg IK with a forward knee bend and a world-space foot orientation hold so the sole reaches the prop without pointing the toe into it. `venue.js` now picks the nearer foot (`FootL`/`FootR`) and kicks it toward the prop (`handTarget.y + .06`, clamped .04–.13 m) in the same `blend` window as the torso lean. The contact check still reads the live `FootL`/`FootR` bones, now actually lifted toward the prop. |

### 3. `check_phone` action has no phone in hand

| Field | Detail |
|---|---|
| Thing | Caio (Roxo) seated catalog action `check_phone` (`Seated_CheckPhone`, upper-body mask over Idle + floor-seat IK) |
| Character / clip | `roxo` / `check_phone` runtime; masked clip sheet `frames/roxo/runtime-phone/` (16 frames, t=0–2.96 s) and runtime scenario `frames/scenarios/phone-action/` |
| Before | `frames/roxo/runtime-phone/before-sheet.jpg` and `frames/roxo/runtime-phone/before-05-close.png` (t≈1.18 s) — both hands rest in his lap around nothing; the runtime clip has no phone geometry and the venue only drew a cup for `sip`. |
| After | `frames/scenarios/phone-action/after-sheet.jpg`, `frames/scenarios/phone-action/after-04-close.png`, `frames/scenarios/phone-action/after-04-eye.png` (t≈0.8 s) — a dark phone slab with a lit cyan screen sits in his right hand between the palm/knuckles, facing his eyes while the action plays. |
| What was wrong | `venue.js` special-cased `sip` with `dateDrink` but had no visual prop for `check_phone`; the authored upper-body clip lowers both hands together into his lap and bobs his head down/up, reading as fidgeting with empty hands because no phone geometry exists. |
| Suspected cause / fix | Added a small procedural `Date phone` group (dark 0.068 × 0.132 × 0.010 m slab + lit 0.058 × 0.108 m screen, non-physical like `dateDrink`) in `venue.js`. Each tick while `dateAction.id === 'check_phone'` and `age ∈ (0.3, 2.6) s` it is placed between `WristR` and `Middle2R`/`Index2R`, nudged 14% toward the Head, aimed at the head and tilted back slightly so the screen faces the date's eyes. |

## Observed but not player-visible / not changed

### A. Legacy `Sit` GLB clips lift the legs while the hips stay standing

- **Characters / clips**: all 12 human GLBs (`cowgirl/Sit`, `topete/Sit`, `bia/Sit`, `roxo/Sit`, and the 8 venue NPCs, e.g. `frames/cowgirl/Sit/before-sheet.jpg`, `topete/Sit/before-sheet.jpg`, `bia/Sit/before-sheet.jpg`).
- **Frame evidence**: all sampled frames t=0–2.0 s; e.g. `frames/cowgirl/Sit/before-04-eye.png` / `before-04-close.png`. Offline measurement (Node `AnimationMixer` on the GLBs): hips stay at standing height (0.65–0.70 m) while the lowest foot rises to 0.19–0.38 m and moves forward (knees/shins lift into an invisible chair).
- **Cause**: legacy `Sit` clip was authored as a legs-only sit gesture without lowering the root; `venue.js` does not play `clips.sit` anywhere — seated characters use `Idle`/`Talk` plus `seat-ik.js` leg IK (the live seated sheets `*/seated-idle/` show correct chair/floor seating).
- **Disposition**: not changed. Fixing the clip requires re-exporting/patching all 12 human GLB assets, has zero runtime callers, and would touch the lossless-asset manifest for no visual gain. Documented here so it is not mistaken for a live seating regression.
- **Note**: `frames/*/seated-idle/` is present only for roles that actually sit (dates and bar guests); staged mid-walk/hidden roles were removed from the audit set.

### B. Authored `Seated_*` one-shots end away from the neutral pose (rely on the 0.25 s blend)

- **Character / clips**: Roxo `Seated_Shrug`, `Seated_Pain_Head`, `Seated_Disgust` (raw and runtime-masked sheets `frames/roxo/Seated_*`, `frames/roxo/runtime-shrug|pain|disgust/`).
- **Times**: last sampled frame t=1.46 s (`Shrug`, `Pain_Head`) / 1.96 s (`Disgust`); measured seam angles 1.09 / 2.61 / 2.82 rad and wrist displacement 0.07 / 0.69 / 0.73 m relative to frame 0.
- **Cause**: the authored clips hold their end pose (e.g. hands at temples / covering face) instead of returning to the lap. Runtime `ActionController` plays until clip duration, then fades the layer weight to zero over `FADE_SECONDS = .25 s`, so gameplay does not snap; the dog-poop dislike hold intentionally keeps the peak. No code change made; the raw sheets show why the controller fade is required.

### C. `Stand_Disgust_Leave` / `GetUp_*` raw clips are transition clips with non-zero start→end seams

- Raw `GetUp_From_Back/Front` and `Stand_Up_From_Floor` / `Stand_Disgust_Leave` sheets show large first/last differences (root motion / turn) by design; during runtime floor-seated get-ups `hit-reactions.mjs` routes through `seated-recovery.mjs` with the authored clip weight at 0, so the standing asset clips never play under the seated date. No change.

## Reviewed clean (no defect found)

- Date GLB clips `Idle`, `Idle_Neutral`, `Walk`, `Talk`, `Wave`, `Eat`, `Drink`, `React` on Cowgirl/Topete/Bia (and the 8 venue characters): per-frame foot bone ground contact and contacts to the chair / cushion looked correct; Walk seam ≈ 0.03 rad.
- Roxo raw `Idle`, `Idle_Neutral`, `Walk`, `Talk`, `Wave`, `Eat`, `Drink`, `React`, `Seated_*`, `Stand_Dizzy`, `Stand_StepBack`, `GetUp_*`, `Sit_Down_To_Floor`, `Stand_Up_From_Floor`, `Stand_Disgust_Leave` and all 12 masked runtime seated actions: 2 angles × 10–26 frames each.
- Seat IK / venue seating (`seated-idle`): Cowgirl/bar, Topete/sushi, Bia/bistro, Roxo/picnic floor cushion, BarGuest/BarBlond chat pair, bar restroom seat; actors rest on the cushion (`seatTop + .075` hip target) with feet on the floor and no table intersection visible.
- Arrival/seating timeline (`arrival-bar`, `arrival-picnic`): walk into place, seat glide and cushion settle read continuously.
- Waiters / visitors / diners: event scenarios `event-bar-water_spill`, `event-bar-loud_guest`, `event-bar-awkward_friend`, `event-sushi-wrong_order`, `event-sushi-water_spill`, `event-bistro-wrong_order`, `event-bistro-bathroom_mishap`, `event-picnic-awkward_friend`; procedural gesture sheets (nod, laugh, startle, look_away, wave, sip, eat, shrug, reach, clap, impact, dance).
- Dalmatian clips `Idle`, `Sit`, `Wag`, `Walk`, `Squat` and the forced `dog-poop` travel/turn/squat/drop sequence.
- Bird clips `Idle`, `Fly_Flap`, `Fly_Glide`, `Bank_Left/Right`, `Descend`, `Brake_Flare`, `Landing`, `Perch_Idle`, `Head_Turn`, `Takeoff`, `Hop_In`; ambient flock and the `bird-heist` steal/flee sequence.
- Wedding: Luiza mounted on Jorge (approach, rear, leg lift, saluting rider) for all 15 frames; Bia/Rafa/Caio altar couple, photographer foreground, confetti (no clipping or T-pose; couple faces the player).
- Player hand poses open/fist/point/pinch (`frames/scenarios/hands/`) and all 11 procedural gesture overlays on Cowgirl.
