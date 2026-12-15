# Audit — Opening cinematic, bird landing, music and sync

Audit of the A-Frame WebXR opening in `worst-date-ever-vr` (branch
`feat/opening-cinematic`). No source file was modified.

All absolute times below are **seconds from the start of
`CITY_ESTABLISHING`** (the moment after the begin gate is dismissed by
`BEGIN`). The `INITIALIZING` gate is untimed and sits before time 0. Numbers
marked “computed” come from running the pure planner
`planOpeningFlight()` (`src/cinematic/opening-shots-plan.mjs:50-124`) against
the current `public/assets/city/city-anchors.json`,
`public/assets/city/bedroom-window.json` and
`public/assets/bird/bird.clips.json`. They match the durations recorded in
`docs/opening-cinematic/evidence/full/report.json`.

---

## 1. Full opening sequence timeline

### 1.1 State machine and clock

- Ordered states: `INITIALIZING → CITY_ESTABLISHING → BIRD_FOLLOW →
  BIRD_POV_TRANSITION → CITY_DESCENT → HOUSE_APPROACH → BRAKING →
  WINDOW_LANDING → LOOKING_INSIDE → WINDOW_ENTRY → BED_REVEAL → PHONE_FOCUS →
  FIRST_PHONE_RING → MAIN_MENU_IDLE → START_PRESSED → SECOND_PHONE_RING →
  WAKE_UP → FIRST_PERSON_GAMEPLAY`
  (`src/cinematic/opening-states.mjs:16-35`).
- `TIMED_STATES` are all states from `CITY_ESTABLISHING` through `PHONE_FOCUS`,
  plus `START_PRESSED` and `WAKE_UP` (`opening-states.mjs:40-41`).
  `FIRST_PHONE_RING` is also timed via the base slice (everything before
  `MAIN_MENU_IDLE`, `opening-states.mjs:40`).
- `INITIALIZING` leaves only on `BEGIN` (first gesture / gate click)
  (`opening-states.mjs:76-77`); `MAIN_MENU_IDLE` leaves only on
  `START_PRESSED` (COMEÇAR) (`opening-states.mjs:84-85`);
  `SECOND_PHONE_RING` leaves only when both `RING_HELD` (held ≥
  `secondRingHold = 2.6 s`, `opening-timeline.mjs:33-34`,
  `opening-sequence-controller.js:591`) and `SESSION_RESOLVED` (VR entered,
  refused or unavailable) have occurred (`opening-states.mjs:86-98`).
  `SKIP` (Esc / “Pular abertura” / XR hold) jumps any pre-menu state straight
  to `MAIN_MENU_IDLE` and never past it (`opening-states.mjs:81-83`).
- The controller resets `clock = 0` on every state entry
  (`opening-sequence-controller.js:369-411`) and advances it by the per-frame
  `delta` in `tick()` (`opening-sequence-controller.js:577-612`), firing cues
  whose local `at` falls in `(clock_before, clock_after]`
  (`opening-sequence-controller.js:358-365`,
  `opening-timeline.mjs:117-120`). Timed states advance when
  `clock >= durationOf(timeline, state)` at the end of the tick
  (`opening-sequence-controller.js:610-611`).
- `delta` originates in A-Frame's `tick(_, milliseconds)` and is
  `Math.min(milliseconds / 1000, .05)` passed to `bedroom.tick`
  (`src/main.js:217-220`), which calls `opening.tick(delta)` and
  `openingShots.tick(delta)` (`src/main.js:2280-2298`). **The sequence clock is
  a wall-clock/frame-delta accumulator, not an audio clock** (see §3).

### 1.2 Effective durations

The default durations in `opening-timeline.mjs:17-32` are overridden at
runtime for the flight states by `plan.durations` computed from the real bird
route and anchors (`src/main.js:3073-3087`,
`opening-shots-plan.mjs:95-116`). The effective values (also recorded in
`docs/opening-cinematic/evidence/full/report.json`) are:

| State | Effective duration (s) | Source |
| --- | ---: | --- |
| `CITY_ESTABLISHING` | 2.000 | fixed `OPENING_SHOTS.fixed.CITY_ESTABLISHING` (`opening-shots.config.mjs:60`) |
| `BIRD_FOLLOW` | 4.000 | fixed `OPENING_SHOTS.fixed.BIRD_FOLLOW` (`opening-shots.config.mjs:60`) |
| `BIRD_POV_TRANSITION` | 7.112 | derived: `max(min 6 s, time to avenue-descent)` (`opening-shots-plan.mjs:92-99`, `opening-shots.config.mjs:62`) |
| `CITY_DESCENT` | 11.151 | derived: `max(min 5 s, time to house-approach)` (`opening-shots-plan.mjs:92-99`, `opening-shots.config.mjs:62`) |
| `HOUSE_APPROACH` | 2.200 | minimum, route time shorter (`opening-shots-plan.mjs:100`, `opening-shots.config.mjs:62`) |
| `BRAKING` | 0.836 | derived: `min(routeEnd - min .8, max(... , brakeStart))` (`opening-shots-plan.mjs:100`) |
| `WINDOW_LANDING` | 3.767 | derived: `routeEnd - braking start = Landing clip start to `settle` after clip end` (`opening-shots-plan.mjs:101-102`) |
| `LOOKING_INSIDE` | 5.400 | `OPENING_SHOTS.perch.lookingInside` (`opening-shots.config.mjs:51`) |
| `WINDOW_ENTRY` | 7.000 | `OPENING_SHOTS.perch.windowEntry` (`opening-shots.config.mjs:54`) |
| `BED_REVEAL` | 8.000 | default `OPENING_TIMELINE.durations.BED_REVEAL` (`opening-timeline.mjs:27`) |
| `PHONE_FOCUS` | 13.000 | default `OPENING_TIMELINE.durations.PHONE_FOCUS` (`opening-timeline.mjs:28`) |
| `FIRST_PHONE_RING` | 5.200 | default `OPENING_TIMELINE.durations.FIRST_PHONE_RING` (`opening-timeline.mjs:29`) |
| `START_PRESSED` | 0.550 | default `OPENING_TIMELINE.durations.START_PRESSED` (`opening-timeline.mjs:30`) |
| `SECOND_PHONE_RING` | untimed (≥ 2.600 hold) | `opening-timeline.mjs:33-34` |
| `WAKE_UP` | 5.500 | default `OPENING_TIMELINE.durations.WAKE_UP` (`opening-timeline.mjs:31`) |

### 1.3 Master schedule (computed)

Times are seconds from `BEGIN` (`CITY_ESTABLISHING` start).

| State | Start | End | End trigger |
| --- | ---: | ---: | --- |
| `INITIALIZING` | gate | gate | `BEGIN` from gate / controller.begin (`opening-states.mjs:76-77`, `opening-sequence-controller.js:478-482`) |
| `CITY_ESTABLISHING` | 0.000 | 2.000 | duration |
| `BIRD_FOLLOW` | 2.000 | 6.000 | duration |
| `BIRD_POV_TRANSITION` | 6.000 | 13.112 | duration |
| `CITY_DESCENT` | 13.112 | 24.263 | duration |
| `HOUSE_APPROACH` | 24.263 | 26.463 | duration |
| `BRAKING` | 26.463 | 27.299 | duration |
| `WINDOW_LANDING` | 27.299 | 31.066 | duration (= `routeEnd` to `marks.landed + settle` = 29.466 + 1.6) |
| `LOOKING_INSIDE` | 31.066 | 36.466 | duration |
| `WINDOW_ENTRY` | 36.466 | 43.466 | duration |
| `BED_REVEAL` | 43.466 | 51.466 | duration |
| `PHONE_FOCUS` | 51.466 | 64.466 | duration |
| `FIRST_PHONE_RING` | 64.466 | 69.666 | duration; phone screen reaches menu at 69.022, state ends at 69.666 |
| `MAIN_MENU_IDLE` | 69.666 | player action | waits forever until COMEÇAR (`opening-states.mjs:8`, `opening-sequence-controller.js:505-520`) |
| `START_PRESSED` | 69.666 | 70.216 | duration 0.55 |
| `SECOND_PHONE_RING` | 70.216 | gated | starts immediately on entry; `RING_HELD` at ≥ 2.6 s (72.816), also needs `SESSION_RESOLVED` |
| `WAKE_UP` | when both conditions met | +5.500 | duration |
| `FIRST_PERSON_GAMEPLAY` | wake-up end | — | gameplay; opening stays `active` until phone is picked up (`opening-sequence-controller.js:567-576`) |

### 1.4 Every timed event / cue in order

Narration entries are slots only — the controller emits them as `narration`
events but does not play voice audio or subtitles
(`opening-timeline.mjs:5-6,36-68`, `opening-sequence-controller.js:358-364`;
documented in `docs/opening-cinematic/sequence.md` “Narration is not voiced
yet”). Phone cues run through `phoneAction()`
(`opening-sequence-controller.js:345-356`). Sound cues fire listeners in
`opening-shots.js:439-443`. Camera cue `cross-window` triggers a curtain gust
(`opening-sequence-controller.js:363`).

| Absolute t (s) | State + local at | Kind / event | Trigger / code |
| ---: | --- | --- | --- |
| 0.00 | `CITY_ESTABLISHING` +0 | `BEGIN` → state entry; gate audio unlock; music starts | `opening-sequence-controller.js:478-481`; `opening-states.mjs:76-77`; `src/main.js:3142-3145` |
| 0.00 | `CITY_ESTABLISHING` +0 | sound `city-bed-in` (street + wind bed); `openingShots` starts city audio on state entry too | cue `opening-timeline.mjs:71`; `opening-shots.js:435`; `opening-city-audio.js:122-126` |
| 0.00–1.80 | `CITY_ESTABLISHING` | black overlay fades from 1 to 0 | `opening-sequence-controller.js:91-95`; `opening-ui.js:65-66` |
| 1.00 | +1.0 | narration `n01` (scene 1): “Mais um dia ensolarado na cidade.” | cue `opening-timeline.mjs:37` |
| 2.000 | `BIRD_FOLLOW` entry | state → `BIRD_FOLLOW`; follow camera | `opening-states.mjs:78-80`; `opening-shots.js:231-232`; config `opening-shots.config.mjs:66` |
| 6.000 | `BIRD_POV_TRANSITION` entry | state; camera blends follow→POV over local 0.5–6.2 s | `opening-shots.js:233-244`; config `:68` |
| 6.400 | +0.4 | narration `n02a` (scene 2) | cue `opening-timeline.mjs:38` |
| 11.000 | +5.0 | narration `n02b` (scene 2) | cue `opening-timeline.mjs:39` |
| 13.112 | `CITY_DESCENT` entry | state; POV low flight | `opening-shots.js:245`; config `:68` |
| 13.412 | +0.3 | narration `n03a` (scene 3) | cue `opening-timeline.mjs:40` |
| 16.712 | +3.6 | narration `n03b` (scene 3) | cue `opening-timeline.mjs:41` |
| 19.112 | +6.0 | narration `n03c` (scene 3) | cue `opening-timeline.mjs:42` |
| 24.263 | `HOUSE_APPROACH` entry | state; camera swings POV→pull back→three-quarter track/yard | `opening-shots.js:246-260`; config `:70-81` |
| 24.463 | +0.2 | narration `n04a` (scene 4) | cue `opening-timeline.mjs:43` |
| 26.263 | +2.0 | XR dip to black at `HOUSE_APPROACH` local 1.2 s (0.45 s long) | `xr-cinematic-rig.js:40-43,103-112`; `opening-sequence-controller.js:91-95` |
| 26.463 | `BRAKING` entry | state; camera yard→close blend; bird plays `Brake_Flare` | `opening-shots.js:261-269`; `bird-sequence.mjs:149-184`; config `:23` |
| — | `HOUSE_APPROACH` +2.8 | narration `n04b` (scene 4) **never fires**: cue `at` 2.8 exceeds effective `HOUSE_APPROACH` duration 2.2 (`opening-timeline.mjs:44`; `opening-shots-plan.mjs:100`; `opening-shots.config.mjs:62`) | verified against resolved timeline |
| 26.663 | +0.2 | narration `n04c` (scene 4) | cue `opening-timeline.mjs:45` |
| 27.299 | `WINDOW_LANDING` entry | **routeEnd**: `Landing` clip starts; bird object at contact point; state duration begins | `opening-shots-plan.mjs:101`; `bird-sequence.mjs:205-213`; computed marks |
| 27.299–28.332 / 28.532 | `WINDOW_LANDING` | Land camera tracks feet; blend completes at `contactLocal + .2` = 1.033 s, target settles at `contactLocal + .4` = 1.233 s (`contactLocal = marks.contact - state start = .833`) | `opening-shots.js:270-281` |
| 27.799 | +0.5 | narration `n05a` (scene 5) | cue `opening-timeline.mjs:46` |
| **28.132** | `WINDOW_LANDING` +0.833 | **Feet contact (Landing `contact_seconds` 0.8333)**; `foot-tap` bird one-shot | `bird.clips.json:51-63`; `bird-sequence.mjs:124,205-212`; event `opening-shots.js:327` |
| 28.766 | `WINDOW_LANDING` | bird `feather-rustle` at `landed - 0.7` | `opening-shots.js:327` |
| 29.466 | `WINDOW_LANDING` | `Landing` clip ends (`landed`); bird switches to perched `Perch_Idle` with 0.3 s settle crossfade | `bird-sequence.mjs:205-218`; computed marks |
| — | `WINDOW_LANDING` +4.0 | narration `n05b` (scene 5) **never fires**: cue `at` 4.0 exceeds effective `WINDOW_LANDING` duration 3.767 (`opening-timeline.mjs:47`; `opening-shots-plan.mjs:101-102`) | verified against resolved timeline |
| 31.066 | `WINDOW_LANDING` end / `LOOKING_INSIDE` entry | state switch at `landed + settle(1.6)`; looking camera | `opening-shots-plan.mjs:102`; `opening-shots.config.mjs:48`; `opening-shots.js:283-288` |
| 31.316 | `LOOKING_INSIDE` +0.25 | bird `Head_Turn` starts (5.0 s clip, ends 36.316) | `opening-shots-plan.mjs:114-116`; config `:50`; `bird.clips.json:69-73` |
| 31.366 | +0.3 | narration `n06a` (scene 6) | cue `opening-timeline.mjs:48` |
| 32.966 | `LOOKING_INSIDE` +1.9 | narration `n06b` | cue `opening-timeline.mjs:49` |
| 34.266 | +3.2 | narration `n06c` | cue `opening-timeline.mjs:50` |
| 34.716 | `headTurnAt + 3.4` | bird `chirp-b` | `opening-shots.js:329` |
| 36.466 | `WINDOW_ENTRY` entry | state; curtain airflow enabled; camera entry rail built/seen; bird `Hop_In` scheduled at +0.35 | `opening-sequence-controller.js:384`; `opening-shots.js:290-317`; `opening-shots-plan.mjs:115,121,340`; config `:53-54` |
| 36.766 | +0.3 | narration `n07a` | cue `opening-timeline.mjs:51` |
| 37.066 | `WINDOW_ENTRY` +0.6 | bird `Hop_In` liftoff (hop at 36.816 + 0.25) | `bird.clips.json:85-93`; `bird-sequence.mjs:231-246`; computed |
| 37.866 | +1.4 | camera cue `cross-window` → curtain gust | cue `opening-timeline.mjs:88`; `opening-sequence-controller.js:363` |
| 38.232 | +1.766 | bird `Hop_In` touchdown on live inner perch; `foot-tap` one-shot; +0.35 rustle | `bird.clips.json:92`; `opening-shots.js:330-335`; computed |
| 38.466 | +2.0 | sound `room-bed-in` → `cityMuffled()` (street drops to 35% traffic / 25% wind) | cue `opening-timeline.mjs:72`; `opening-shots.js:441`; `opening-city-audio.js:133-137` |
| 38.899 | | `Hop_In` clip ends (2.083 s) | `bird.clips.json:87`; computed |
| 39.066 | +2.6 | narration `n07b` | cue `opening-timeline.mjs:52` |
| 39.466 | +3.0 | `onState` hook sets `openingRoomLevel = 1` (room tone fades in) | `src/main.js:3091-3092`; `:2414` |
| 39.966 | +3.5 | sound `city-bed-out` → `cityOut()` default 2.2 s fade | cue `opening-timeline.mjs:73`; `opening-shots.js:442`; config `:91` |
| 40.866 | +4.4 | narration `n07c` | cue `opening-timeline.mjs:53` |
| 43.466 | `BED_REVEAL` entry | state; default `bedReveal` rail from `opening.window_interior` toward `opening.bed_focus`; sleeper relief already visible since city start (`relief.show()` for all states before `WAKE_UP`) | `opening-sequence-controller.js:215-232,379-383`; `opening-shots.js` not registered for this state |
| 44.066 | +0.6 | narration `n08a` | cue `opening-timeline.mjs:54` |
| 46.466 | +3.0 | narration `n08b` | cue `opening-timeline.mjs:55` |
| 48.666 | +5.2 | narration `n08c` | cue `opening-timeline.mjs:56` |
| 51.466 | `PHONE_FOCUS` entry | state; default `phoneFocus` rail bed→drift→phone close-up; **music schedules its 6 s fade-out for the last 6 s of this state** | `opening-sequence-controller.js:234-255`; `opening-music.js:60-65` |
| 51.766 | +0.3 | narration `n09a` | cue `opening-timeline.mjs:57` |
| 54.666 | +3.2 | narration `n09b` | cue `opening-timeline.mjs:58` |
| 57.066 | +5.6 | narration `n09c` | cue `opening-timeline.mjs:59` |
| 58.466 | +7.0 | music fade-out ramp begins (linear 6 s to 0) | `opening-music.js:32-39,60-65` |
| 58.866 | +7.4 | narration `n09d` | cue `opening-timeline.mjs:60` |
| 60.466 | +9.0 | narration `n09e` | cue `opening-timeline.mjs:61` |
| 62.866 | +11.4 | narration `n09f` | cue `opening-timeline.mjs:62` |
| 64.466 | `FIRST_PHONE_RING` entry | state; music `stop()` safety ramp + pause; camera `phoneHold(1)` push | `opening-music.js:41-53`; `opening-sequence-controller.js:337` |
| 64.466 | +0 | narration `n10` | cue `opening-timeline.mjs:63` |
| 65.016 | +0.55 | phone `screen:activation` + `ring:first` (ring audio + soft vibration start) | cues `opening-timeline.mjs:77-78`; `opening-sequence-controller.js:345-356` |
| 67.816 | +3.35 | phone `ring:stop` (audio + vibration stop) | cue `opening-timeline.mjs:79`; `opening-sequence-controller.js:354` |
| 68.366 | +3.9 | phone `screen:dark` | cue `opening-timeline.mjs:80` |
| 69.016 | +4.55 | phone `screen:menu` → menu appears on phone | cue `opening-timeline.mjs:81`; `opening-sequence-controller.js:349` |
| 69.666 | `MAIN_MENU_IDLE` entry | state; wait for COMEÇAR; hint text “Toque em COMEÇAR na tela do celular.” | `opening-states.mjs:84-85`; `opening-sequence-controller.js:386-391`; `opening-ui.js:56-59` |
| 70.866 | `MAIN_MENU_IDLE` +1.2 | narration `n11a` | cue `opening-timeline.mjs:64` |
| 73.066 | +3.4 | narration `n11b` | cue `opening-timeline.mjs:65` |
| +10 s idle | `MAIN_MENU_IDLE` | small DOM hint shown after 10 s idle; XR menu prompt re-shown after 10 s | `opening-ui.js:67-68`; `opening-sequence-controller.js:607` |
| menu click | — | `START_PRESSED` entry: `audio.tap()`, `screen:pressed`; VR request (if supported) issued inside gesture | `opening-sequence-controller.js:505-520`; cue `opening-timeline.mjs:83` |
| `START_PRESSED` start | +0 | phone `screen:pressed`; after 0.55 s → `SECOND_PHONE_RING` | cue `opening-timeline.mjs:83,30` |
| `SECOND_PHONE_RING` start | +0 | phone `screen:incoming` + `ring:second` (looping ring + strong vibration) | cues `opening-timeline.mjs:84-85`; `opening-sequence-controller.js:350-353` |
| +0.5 | +0.5 | narration `n12a` | cue `opening-timeline.mjs:66` |
| +2.4 | +2.4 | narration `n12b` | cue `opening-timeline.mjs:67` |
| +2.6 | +2.6 | controller sends `RING_HELD`; waits for `SESSION_RESOLVED` before `WAKE_UP` | `opening-sequence-controller.js:591`; `opening-states.mjs:94-95` |
| wake-up start | `WAKE_UP` +0 | camera `eyes-close` beat; eyelids close/black; at local 1.1 s perspective switch + player placement (desktop `wake_spawn.low` rise; XR `placePlayer`); at local 5.5 s → gameplay | `opening-timeline.mjs:89`; `wake-up-transition.js:63-70`; `opening-sequence-controller.js:278-331,611` |
| gameplay start | `FIRST_PERSON_GAMEPLAY` +0 | `finishToGameplay()`: release Camera / restore look-controls + WASD + avatar; `onGameplay` shows “O celular está tocando…” hint; opening still active, second ring still playing | `opening-sequence-controller.js:401,420-434`; `src/main.js:3119-3134` |
| gameplay +0.6 | +0.6 | narration `n13` slot | cue `opening-timeline.mjs:68` |
| phone pickup | — | `notifyPhoneHeld()` stops ring (.08 s), resets vibration, releases screen, `finished = true`, emits `done` | `opening-sequence-controller.js:567-576` |

### 1.5 Camera / player placement by state

Desktop: the opening hides the avatar, disables `look-controls`, pauses WASD
(`src/main.js:3171-3174`), and the controller owns the camera
(`opening-sequence-controller.js:445`, `:594-597`). Shots are registered by
`installOpeningShots` for `CITY_ESTABLISHING` through `WINDOW_ENTRY`
(`opening-shots.js:230-319`); later states use the controller's default shot
handlers (`opening-sequence-controller.js:333-340`).

| State(s) | Camera / placement | Code |
| --- | --- | --- |
| City / bird flight (`CITY_ESTABLISHING`, `BIRD_FOLLOW`) | On-rail chase behind/above bird, offset `[right .06, up .15, back .55]`, look-ahead 4 m, fov 58 | `opening-shots.js:140-149`, config `opening-shots.config.mjs:66` |
| `BIRD_POV_TRANSITION` | Blends chase→bird-head POV with ease-in-out cubic over local 0.5–6.2 s plus arc .16 m; fov 64 | `opening-shots.js:151-169,233-244`; `bird-controller.js:92-106`; config `:68` |
| `CITY_DESCENT` | Bird head POV (ahead .06, above .03), gaze low-passed (0.12 s) and blended 55% with route 6 m ahead | `opening-shots.js:154-169,245`; config `:68` |
| `HOUSE_APPROACH` | POV→pull-back over tail (`[.25,.4,1.1]`) over local 0–1.0 s, then swings to three-quarter track (`[1.0,.4,1.1]`, fov 52) / yard (`[.95,.42,.95]`, fov 50) by local 1.9 s; XR dip at 1.2 s | `opening-shots.js:188-211,246-260`; config `:70-81`; `xr-cinematic-rig.js:40-43` |
| `BRAKING` | Yard→landing close-up blend 55%, fov 38 | `opening-shots.js:261-269`; config `:83` |
| `WINDOW_LANDING` | Yard→close-up (`offset [.48,.16,.5]`, look `[0,.07,0]`, fov 38, push .12); target follows body bone until contact then settles on the sill | `opening-shots.js:212-218,270-281`; config `:83` |
| `LOOKING_INSIDE` | Behind/above bird head (`offset [.36,.25,.42]`), looking 2.6 m toward sleeper, fov 54, 1.4 s entry blend | `opening-shots.js:219-225,283-288`; config `:85` |
| `WINDOW_ENTRY` | 4-point rail from looking pose through clear pane (`passHeight .46`, outside `.55`) into `opening.window_interior`, fov 54→56→58; XR comfort blend; curtain airflow follows camera | `opening-shots.js:290-317`; config `:87`; `opening-sequence-controller.js:590` |
| `BED_REVEAL` | Default rail `opening.window_interior → midpoint → opening.bed_focus` targeting sleeper, fov 58→54→50 | `opening-sequence-controller.js:215-232`; anchors `bedroom-anchors.mjs:58-68,97` |
| `PHONE_FOCUS` | Default rail bed_focus → drift → phone_focus → 45% toward phone_closeup, fov 50→48→44→42 | `opening-sequence-controller.js:234-255`; anchors `bedroom-anchors.mjs:70-74,98-99` |
| `FIRST_PHONE_RING` | `phoneHold(push=1)`: slow push toward close-up, micro-drift driven by `performance.now()`, fov 42 | `opening-sequence-controller.js:257-276,337` |
| `MAIN_MENU_IDLE`, `START_PRESSED` | `phoneHold(0)` at close-up; micro-drift | `opening-sequence-controller.js:338` |
| `SECOND_PHONE_RING` | `phoneHold(0, shake .0009)` | `opening-sequence-controller.js:338` |
| `WAKE_UP` | Eyelid shader (`wakeSample`), at local 1.1 s (`WAKE_SWITCH_AT`) hide relief, switch room to story time, XR release/stand at `gameplay.wake_spawn`; desktop camera rises from `wake_spawn.low` to `wake_spawn.position` looking at phone then room, fov 80→68; local 5.5 s releases camera to player at `wake_spawn` facing phone | `wake-up-transition.js:36-85`; `opening-sequence-controller.js:278-331,420-434`; `src/main.js:3094-3129`; anchors `bedroom-anchors.mjs:76-80,100` |
| `FIRST_PERSON_GAMEPLAY` | `hooks.releaseCamera` sets desktop `locateDesktop` on wake spawn, re-enables look-controls/WASD, shows avatar; restores fov; hides bird; gameplay active | `opening-sequence-controller.js:420-434`; `src/main.js:3119-3129`; `opening-shots.js:437` |

VR (`immersive`): the film can run in the headset; `xr-cinematic-rig.js`
applies the same shot poses to the player **rig** while leaving the head free
(`xr-cinematic-rig.js:1-25,305-376`). XR comfort constants: max yaw rate .5
rad/s, yaw smoothing .55 s, head-turn hold .35 rad/s, position smoothing .12 s,
cut distance 1.2 m, engage dip .45 s, cut dip .32 s, phone viewpoint out .42 /
up .38, skip hold 1.5 s (`xr-cinematic-rig.js:27-51`). Two perspective dips at
`BIRD_POV_TRANSITION` local 4.9 s and `HOUSE_APPROACH` local 1.2 s
(`xr-cinematic-rig.js:39-43`). XR phone states substitute `xrPhonePose()`
viewpoint around the phone (`opening-sequence-controller.js:102-129`).

### 1.6 Character / environmental animation

- **Bird**: deterministic clip mixing driven by `sequence.evaluate(t)` ->
  `animator.setPose()` with manual clip times and weights (mixer `timeScale=0`);
  `bird.seek(birdTime)` is called every frame from the opening clock
  (`bird-controller.js:57-85`; `bird-animation-controller.js:70-89`;
  `opening-shots.js:105-123`). Clip timeline in §2.
- **Sleeper relief**: procedural duvet relief mesh with breathing at ~14
  breaths/min (4.3 s cycle), vertex reshape at 30 Hz; `show()` hides loose
  mattress props (`sleeping-bed-relief.js:1-131`; shown from
  `CITY_ESTABLISHING` through before `WAKE_UP` in
  `opening-sequence-controller.js:379-383`, hidden at wake switch
  `opening-sequence-controller.js:290`).
- **Curtains**: `createCurtainAirflow`: enabled on `WINDOW_ENTRY`, ambient
  puffs every 0.45–1.35 s, `follow()` pushes curtains when camera passes near
  (<1.1 m), gusts on `cross-window` cue and on bird hop liftoff
  (`curtain-reactive.js:12-49`; `opening-sequence-controller.js:384,590,363`;
  `opening-shots.js:333,340`).
- **Phone**: screen canvas modes `off → activation → dark → menu ⇄ settings →
  pressed → incoming` (`phone-screen-menu.js:1-10`); physics-body bounded
  vibration `soft`/`strong`, exact rest restore (`phone-vibration.js:9-138`).
- **Eyelids**: head-locked shader quad, keys close 0→.75 s, black at 1.25 s,
  blinks open through 5.5 s (`wake-up-transition.js:36-85`).
- **Ambient birds**: hidden during outdoor shots and restored indoors via
  `hooks.ambientBirds` (`opening-shots.js:379-389`; `src/main.js:3155,3161`).

### 1.7 Credits / title

World-space planes placed on the real bird path, no DOM overlay; built from
brand art + DM Sans (`opening-credits.js:1-16,51-60,246-248`). Placement is
by arc fraction or pass time with city collision nudges
(`opening-credits-plan.mjs:1-18,154-195`).

- **Title** “Worst Date Ever”: at arc fraction **0.10** of the bird path
  (≈ arc 15.23 m, **t ≈ 2.46 s** computed), width 5.0 m, centred vertically
  (`lift 0`), fade `inNear 9 / inFar 22 / outNear .06 / outFar 1.1 /
  behindNear .2 / behindFar -1.5` (`opening-shots.config.mjs:109-124`;
  `opening-credits.js:191-195`; `opening-credits-plan.mjs:203-211`).
- **Creator names** “Pietra Batista”, “Leonardo Ogata”, “Ian Simão”, “Fernando
  Oliveira”, sides right→left→right→left, arc fractions **.25 / .37 / .49 /
  .61** (≈ times **6.19 / 9.19 / 12.22 / 15.15 s** computed), lateral 2.5 m,
  lift .15, height 1.05 m, max width 3.8 m, fade `inNear 10 / inFar 32 /
  outNear .7 / outFar 1.6 / behindNear .5 / behindFar -3.2`; “Um jogo de”
  subtitle above the first name (`opening-shots.config.mjs:131-146`;
  `opening-credits.js:197-214`).
- Credits tick every frame with the bird frame/camera and hide when bird is
  hidden (`opening-shots.js:454-462`; `opening-credits.js:250-287`).

### 1.8 Transitions to gameplay

- `WAKE_UP` enters with eyelids `set(immersive && !xrFilm ? 1 : 0, ...)`;
  before local 1.1 s desktop camera stays on `phoneHold(0, .0006)`
  (`opening-sequence-controller.js:278-331,392`).
- At local **1.1 s** (`WAKE_SWITCH_AT`, `wake-up-transition.js:70`) the
  controller hides relief, calls `hooks.onPerspectiveSwitch()` (re-applies
  room time of day, `src/main.js:3094-3097`), and in XR releases rig + places
  player at `gameplay.wake_spawn` + computes rise (`opening-sequence-controller.js:288-309`).
- Eyelid keys reach fully open at **5.5 s**
  (`wake-up-transition.js:63-69`), matching `WAKE_UP` duration
  (`opening-timeline.mjs:31`).
- On `FIRST_PERSON_GAMEPLAY` entry `finishToGameplay()` releases rig/camera,
  restores fov and player controls/avatar, hides relief/curtain airflow,
  resets eyelids, calls `releaseCamera` and `onGameplay`
  (`opening-sequence-controller.js:401,420-434`). Audio ring 2 continues until
  pickup; pickup ends the opening (`opening-sequence-controller.js:567-593`).

---

## 2. The bird

### 2.1 Model and animation data

- Model: `public/assets/bird/bird.glb` (435,460 bytes, 1,424 tris, 53 joints,
  12 clips, Meshopt) and metadata `public/assets/bird/bird.clips.json`; URLs
  declared in `src/cinematic/bird-controller.js:17-18` and loaded together by
  `loadBird()` (`bird-controller.js:114-124`), kicked off while the bedroom
  loads (`src/main.js:144-147`), awaited in `setupOpening()` (`src/main.js:3073`).
- Axes: +Y up, +Z forward, +X bird's left wing; origin between the feet on the
  contact plane; 1 unit = 1 m; real sabiá scale (`bird.clips.json:4-10`;
  `bird-controller.js:10-12`; `docs/opening-cinematic/bird.md` “Axes and scale”).
- Clips (`bird.clips.json:12-93`, mirrored in
  `bird-animation-controller.js:14-20`):

| Clip | Seconds | Loop | Notes / metadata |
| --- | ---: | --- | --- |
| `Idle` | 5.000 | yes | `bird.clips.json:13-16` |
| `Fly_Flap` | 0.6667 | yes | one wing beat = 0.6667 s (`:17-21`) |
| `Fly_Glide` | 2.000 | yes | `:22-26` |
| `Bank_Left` / `Bank_Right` | 2.000 | yes | baked `left_wing_down_deg` ±18 (`:27-38`) |
| `Descend` | 2.000 | yes | `nose_up_deg` -12 (`:39-44`) |
| `Brake_Flare` | 0.6667 | yes | `nose_up_deg` 32 (`:45-50`) |
| `Landing` | 2.1667 | no | root motion, `contact_frame:20`, `contact_seconds:0.8333`, `root_start_offset_gltf:[0,.34,-.9]`, `entry_speed_mps:2.309` (`:51-63`) |
| `Perch_Idle` | 5.000 | yes | `:64-67` |
| `Head_Turn` | 5.000 | no | quick left/right snaps + curious look inside (`:69-73`) |
| `Takeoff` | 1.9167 | no | liftoff frame 10, `root_end_offset_gltf:[0,.45,1.3]` (`:74-84`) |
| `Hop_In` | 2.0833 | no | `liftoff_seconds:0.25`, `touchdown_seconds:1.4167` (`:85-93`) |

### 2.2 Flight path (waypoints and curve)

- Commercial route anchor `opening.flight_route` comes from
  `public/assets/city/city-anchors.json:35-724` (generated by
  `tools/city/anchors.mjs:39-144`). Its 16 control points (`city-anchors.json:38-55`):

```
[66,27,118] → [59,24,99] → [52,21,80] → [45,17.5,62] → [40.6,11.5,44] →
[40,7,28] → [39.6,5.2,17] → [34,4.6,10.65] → [24,4.4,10.25] →
[14,4.3,10.25] → [7.842,3.9,9.85] → [3.842,3.35,7.1] → [1.892,3.05,6.5] →
[1.642,2.1,4.69] → [1.642,1.252,4.06] → [1.642,1.032,3.74]
```

- Named stretches in JSON: `rooftops` 0–79.99 m, `avenue-descent`
  79.99–107.99, `turn` 107.99–116.49, `street-low` 116.49–142.99,
  `house-approach` 142.99–151.99, `landing` 151.99–153.49
  (`city-anchors.json:57-85`).
- `planOpeningFlight()` drops route points within `trimNearLanding = 3.6` m of
  the contact point (`opening-shots.config.mjs:20-22`;
  `opening-shots-plan.mjs:53-55`), leaving 12 control points ending at
  `[3.842,3.35,7.1]`. `birdSequence.landAt()` then appends a straight final
  approach along the Landing clip's entry direction
  `direction = [0, -0.3985, -0.9172]` (`bird-flight-path.mjs:159-171`;
  `bird-sequence.mjs:36-49`): `before = [1.642, 2.0095, 6.1075]` (1.6 m
  `approachLead`, `opening-shots.config.mjs:35`) and `entry =
  [1.642, 1.372, 4.640]` (`plan.landing.entry`, computed).
- Curve: centripetal Catmull-Rom (alpha .5, 48 samples/segment) re-parameterised
  by arc length (`bird-flight-path.mjs:34-99`; `bird-sequence.mjs:49,75`).
  Effective path length **152.282 m**, route duration **27.2989 s**
  (computed; matches `plan.marks().routeEnd`).
- Speed profile: cruise keys from config
  (`opening-shots.config.mjs:24-32`): start 6.2 m/s; rooftops end 6.0;
  avenue-descent mid 6.8; turn mid 6.0; street-low mid 5.2; house-approach
  start 3.8; end 2.6, plus final Landing entry speed 2.309 m/s and braking
  distance 3.4 m capped at 40% path
  (`opening-shots-plan.mjs:57-79`; `bird-sequence.mjs:50-55`;
  `bird-flight-path.mjs:105-135`). Computed speed-key fractions:
  `[0,6.2],[.541,6],[.636,6.8],[.761,6],[.879,5.2],[.971,3.8],[1,2.6]`.
- Flap bursts (route/bird-clock seconds): `.35` ×2 beats, `9.4` ×2, `15.2` ×3,
  `20.6` ×2 (`opening-shots.config.mjs:36-42`; applied in
  `bird-sequence.mjs:155-163`; audio one-shots generated at each beat in
  `opening-shots.js:322-324`). Brake_Flare also ramps in over the last
  `brakeDistance` (starts at **25.912 s**, computed `marks.brakeStart` from
  `bird-sequence.mjs:119-126,153`).
- Flight clips get weighted by descent/bank/flap (`bird-sequence.mjs:149-184`):
  `Fly_Glide`, `Descend`, `Bank_Left/Right`, `Fly_Flap`, `Brake_Flare`.
- Other bird sound events on the bird clock: `city audio` chirps at
  **1.1, 12.6, 26.0 s** (`opening-shots.config.mjs:93`;
  `opening-shots.js:328`), plus chirp `b` at `headTurnAt + 3.4 = 34.716 s`
  (`opening-shots.js:329`), flaps at the flap beats above and three brake
  flaps (~25.945, 26.612, 27.279 s), landing flaps at `routeEnd + .12` and
  `routeEnd + .45` (27.419, 27.749), tap at contact (`marks.contact`), rustle
  at `marks.landed - .7` (28.766), hop gust/flaps/tap/rustle around
  `hopLift 37.066` / `hopTouch 38.232` (`opening-shots.js:322-340`).

### 2.3 Timeline of bird sequence and exact landing

Computed marks from `planOpeningShots` / `bird-sequence.mjs:119-137`
(absolute opening time, 0 = `CITY_ESTABLISHING` start; the bird clock is
explicitly equal to the opening clock, `opening-shots.js:105-123`):

| Event | Absolute time (s) | Detail |
| --- | ---: | --- |
| Bird starts route | 0.000 | at `[66,27,118]` |
| `brakeStart` / `Brake_Flare` weight begins | 25.912 | arc = path length - 3.4 m (`bird-sequence.mjs:123,153`) |
| `routeEnd` / `WINDOW_LANDING` starts / `Landing` clip starts | **27.299** | bird object snaps to contact point; mesh remains at `entry` via clip root motion (`bird-sequence.mjs:205-212`; `bird-flight-path.mjs:159-171`) |
| **Feet contact (`contact_seconds = 0.8333`)** | **28.132** | bird object/mesh at contact `[1.642,1.032,3.74]`; phase switches landing→settling (`bird-sequence.mjs:124,205-212`) |
| `Landing` clip ends (`landed`) | 29.466 | phase → perched, `Perch_Idle`, 0.3 s Landing settle crossfade (`bird-sequence.mjs:205-218`) |
| `WINDOW_LANDING` ends / `LOOKING_INSIDE` starts | **31.066** | `landed + settle(1.6)` (`opening-shots-plan.mjs:102`; `opening-shots.config.mjs:47-48`) |
| `Head_Turn` starts / ends | 31.316 / 36.316 | `headTurnAt = LOOKING_INSIDE start + 0.25` (`opening-shots-plan.mjs:114-116`; config `:50`) |
| `Hop_In` starts / liftoff / touchdown / ends | 36.816 / 37.066 / 38.232 / 38.899 | `hopAt = WINDOW_ENTRY start + 0.35`, height .1 m (`opening-shots-plan.mjs:115,121`; `opening-shots.js:340`; config `:53`; clip metadata `:85-93`) |
| Bird hidden | at `WAKE_UP` entry | `opening-shots.js:437,454-455` |

**Landing world position** (exact `plan.landing.contact`, same as anchor
`opening.window_landing.position`): **`[1.642, 1.032, 3.74]`** (x east, y up,
z toward street). Yaw is `-π` (faces `-Z`, into the room); forward is
`[0,0,-1]`; outward normal `[0,0,1]`; entry point of the clip is
`[1.642, 1.372, 4.640]` (computed from `landingEntry()`,
`bird-flight-path.mjs:159-171`; anchor values `city-anchors.json:741-764`;
note `bedroom-anchors.mjs:86` uses edgeInset .07, while generated JSON uses
.035).

**What it lands on:** the top of the **exterior bedroom window sill** under
the room's street window (east pane, `pane: "east"`): sill bounds
`min [0.32, 0.977, 3.4]`, `max [2.15, 1.032, 3.775]`, top y = 1.032,
front outer edge z = 3.775, width 1.83 m, depth 0.375 m, landing inset
0.035 m from outer edge (`city-anchors.json:741-764`;
`public/assets/city/bedroom-window.json` generated by
`tools/city/window-anchors.mjs:1-22` from `public/assets/bedroom/scene.json`
colliders). It is not furniture inside the room. After landing the bird hops
to a live-measured **inner sill perch**: `findInnerPerch()` scans the bedroom
for obstacle clearance at sill height, at 55% depth between `faceIn`/`faceOut`,
searching x ±0.38 m around the landing x with a .05×.1 m footprint
(`opening-shots.js:25-60`; called `src/main.js:3151-3153`).

### 2.4 Bedroom-coordinate coupling that will break when the room changes

1. **Generated exterior anchors are static JSON**: `city-anchors.json` stores
   flight route control points, `opening.window_exterior`, and
   `opening.window_landing`, all derived from `public/assets/bedroom/scene.json`
   by `tools/city/window-anchors.mjs` + `tools/city/anchors.mjs`. The city
   generator builds the house shell/street/sill around that window
   (`tools/city/anchors.mjs:22-88,123-144`;
   `docs/opening-cinematic/city.md` “After moving or resizing the bedroom
   window”). Changing the bedroom without rerunning the pipeline leaves the
   bird landing on the old sill position. `main.js` only logs a warning if
   city landing and bedroom pane disagree by > .12 m in x
   (`src/main.js:3031-3035`).
2. **Route control points are hard-coded in `tools/city/anchors.mjs`** relative
   to road graph nodes (`ax`, `sz`, `landing`, `lowHeight`), then baked into
   `city-anchors.json`; the final 3 points are computed from `landing`
   (`tools/city/anchors.mjs:44-70`). Changing the bedroom window x/y/z shifts
   the last segment/landing flare and may invalidate section/segment lengths,
   route clearance (`city-bounds.json`) and camera clearance.
3. **`bedroom-anchors.mjs` assumes the far pane is the bird window**
   (`pane = 'far'`, `bedroom-anchors.mjs:23-27`; reason: desk monitor blocks
   near pane per comment `:23-24`). If the new room's blocked/clear pane
   differs, the bird enters the wrong pane.
4. **Runtime measurement heuristics in `main.js:2947-2991`**:
   - sill found by traversing meshes matching height/thickness/width filters
     and proximity to union of `data.curtains` bounds
     (`src/main.js:2952-2969`), with a fallback box if none matches;
   - bed found by exact object names `'Costuras e madeira da cama'` or
     fallback `'Clothing and bedding'`, cover material by mesh name
     `'Colcha acolchoada'` and meshes `/Colcha|Manta/`
     (`src/main.js:2970-2976,3041-3045`);
   - room “inward” direction is inferred from `roomPoint = data.start`
     relative to sill center (`bedroom-anchors.mjs:30-43`); the anchor layout
     assumes sill long axis = wall tangent, bed long axis logic, phone screen
     normal/up (`bedroom-anchors.mjs:49-99`).
   - `measureBedroomAnchors` passes `data.start` as room point
     (`src/main.js:2989`) and `data.curtains`/`data.phone` ids from
     `scene.json`.
5. **`findInnerPerch()`** depends on live sill/pane fields (`sillY`,
   `faceIn/faceOut`, `opening.inward`), actual room props and curtains excluded
   from collision, and searches x only ±.38 m around landing x at fixed 55%
   depth (`opening-shots.js:30-60`). A different sill depth/width or props on
   the sill changes the hop target/clearance.
6. **Shots/credits use anchors, so they follow re-exported anchors
   automatically**, except for:
   - falls back to bedroom-estimated `opening.window_exterior` and ignores the
     city anchor for that one id (`src/main.js:3027-3030`), while landing
     comes from city anchors (`:3032`);
   - exterior camera `far = 420` while outdoors
     (`opening-shots.config.mjs:16-17`; `opening-shots.js:379-389`);
   - window opening box for interior culling uses `opening.window_opening`
     halfWidth/position (`opening-shots.js:397-402`), and room volume comes
     from `city.window.room` (`opening-shots.js:408-411`) — must match the new
     room's bounds.
   - city audio/car pass assumes street-level y = city roads road level
     (`opening-shots.js:359-376`), which is set by the city generation.
7. **Bedroom tests embed old measured numbers** from the prior room in
   `tests/opening-anchors.test.mjs:10-16` and
   `tests/opening-controller.test.mjs:8-15`; they assert geometry
   (`windowSill min/max`, bed, phone) and will need updating for the new
   bedroom after re-measuring.

---

## 3. Current music

### 3.1 File and loading

- **File:** `public/assets/audio/opening/entrance-jazz.mp3` (2,415,788 bytes;
  `ffprobe` duration **150.936 s**, 128 kbps MP3). Path is hard-coded in
  `src/main.js:3141-3144` via
  `src: \`${import.meta.env.BASE_URL}assets/audio/opening/entrance-jazz.mp3\``.
  It is not listed in `public/assets/audio/ATTRIBUTION.md` (that file lists
  other music/ambience; no attribution entry found for `entrance-jazz.mp3`).
- **Engine:** `createOpeningMusic()` in `src/cinematic/opening-music.js:14-69`.
  It uses an **HTMLAudioElement** (`new Audio(src)`), `crossOrigin =
  'anonymous'`, `loop = true`, `preload = 'auto'`
  (`opening-music.js:17-24`), connected through
  `ctx.createMediaElementSource(element)` to a GainNode (initial gain 0) and
  then to `volumeBus(ctx, 'music', 'nondiegetic') ?? ctx.destination`
  (`opening-music.js:25-28`). Not a decoded WebAudio buffer; it is media
  element + MediaElementAudioSourceNode.
- **Bus / volume:** defaults `volume = .5`, `fadeIn = 4` s, `fadeOut = 6` s
  (`opening-music.js:14`). `volumeBus(ctx, 'music', 'nondiegetic')` applies the
  player-facing `music` category volume stored in
  `localStorage['wde.audio.categories.v1']` and routes to mix bus `music`
  (`src/audio-design.mjs:1775-1812,1793`). Master volume is therefore
  category gain × .5 gain node (× mix gain).

### 3.2 Start / stop / offset

- **Creation and hookup:** created in `setupOpening()` with
  `getContext: () => sound.context ?? null`,
  `durations: OPENING_TIMELINE.durations` (base defaults, not the resolved
  plan timeline) (`src/main.js:3141-3144`), subscribed to controller state
  events: `controller.on('state', detail => music.onState(detail))`
  (`src/main.js:3145`).
- **Start trigger:** `onState({ state })` (`opening-music.js:49-66`):
  - If state index ≥ `FIRST_PHONE_RING` (`RING_INDEX`,
    `opening-music.js:8,52-53`), calls `stop()` and never starts (skip/jump
    past the ring).
  - Ignores `INITIALIZING` (`:54`), otherwise `ensure()` lazily creates the
    `<audio>` + MediaElementSource on the **first non-initial state**, i.e.
    when the controller transitions to `CITY_ESTABLISHING` on `BEGIN`.
  - If element paused: `gain.context.resume?.()`, `element.play().catch()`
    and `ramp(volume=.5, fadeIn=4)` (`opening-music.js:55-59`). There is **no
    `currentTime` seek / offset** and no delay scheduling: playback starts from
    0 at the state transition, and gain ramp is scheduled against
    `gain.context.currentTime` (`opening-music.js:32-39`). Thus effectively
    **audio file time ≈ sequence time (0)** for the first 58 s or so, subject
    to independent clock drift (§3.4).
  - `element.loop = true` (`opening-music.js:23`) though it is faded/stopped
    by the first ring; the 150.9 s file is longer than the opening segment.
- **Fade-in:** `ramp(.5, 4)` linear ramp on GainNode from current value (0) to
  .5 over 4 s, scheduled at `ctx.currentTime` (`opening-music.js:32-39,
  55-59`).
- **Fade-out:** when `PHONE_FOCUS` state is entered, computes
  `hold = durations[S.PHONE_FOCUS] ?? fadeOut` = 13 s (from passed base
  `OPENING_TIMELINE.durations`), `out = min(fadeOut=6, hold=13) = 6`, then
  `ramp(0, 6, hold - out = 7)` — a linear ramp from the gain value at
  `now+7s` to 0 at `now+13s` (`opening-music.js:60-65`). With effective
  `PHONE_FOCUS` entry at 51.466 s this runs **58.466 → 64.466 s**, silent
  exactly when `FIRST_PHONE_RING` begins.
- **Stop:** `stop(seconds = .8)` (`opening-music.js:41-47`) cancels scheduled
  gain values, linear-ramps to 0 over .8 s and pauses the element via
  `setTimeout((seconds + .2)*1000)`. Called on entering any state at or after
  `FIRST_PHONE_RING` (`opening-music.js:52-53`), on skip to `MAIN_MENU_IDLE`,
  or if `onState` sees a later state. `ended` makes stop idempotent and the
  module never restarts after stop (`opening-music.js:15,42`).
- **What stops it:** first ring / state index ≥ ring, or skip; not directly
  tied to `opening.tick` or a timeline clock.
- **User-gesture unlock:** gate button calls `onBegin` →
  `warmMicrophonePermission(); controller.begin()` or `onBeginVr` →
  `controller.beginVr()` (`src/main.js:3167-3168`; `opening-ui.js:22-34`).
  `controller.begin()` / `beginVr()` call `hooks.unlockAudio?.()` and
  `audio?.load()` before `send('BEGIN')`
  (`opening-sequence-controller.js:478-499`). Hook is
  `unlockAudio() { sound.unlock(); }` (`src/main.js:3090`); `sound.unlock()`
  creates the shared `AudioContext` via `outputContext()`, starts bedroom
  room sound, and resumes if suspended (`src/main.js:3411-3421`;
  `src/game-audio.js:6-11`). `START_PRESSED` (COMEÇAR) also calls
  `hooks.unlockAudio()` and `audio.tap()` (`opening-sequence-controller.js:
  506-510`), and pointerdown paths call `sound.unlock()` (`src/main.js:1037`
  and others). The music element itself is created/played on the
  `CITY_ESTABLISHING` state event right after this unlock.
- **Volume / bus:** as above; music uses category `'music'` on
  layer `'nondiegetic'`; category volume slider on the phone settings uses
  same `setCategoryVolume('music', …)` (`phone-screen-menu.js:19,1775-1824`
  audio-design).

### 3.3 Sequence clock vs audio clock

- **Sequence clock:** `let clock = 0` in the controller
  (`opening-sequence-controller.js:48`); reset on state entry (`:375`);
  incremented in `tick(delta)` by `clock += delta` (`:577-585`), advanced by
  timing transitions at `clock >= duration` (`:610-611`). `delta` comes from
  A-Frame `tick(_, milliseconds)` → `Math.min(milliseconds / 1000, .05)`
  (`src/main.js:217-220`) → `bedroom.tick(delta)` (`:2280-2298`) →
  `opening.tick(delta)` (`:2296`). This is a **wall-clock/frame-delta**
  accumulator, capped at 50 ms per frame.
- **Bird clock:** derived purely from the opening state/clock and
  `scheduleOf(opening.timeline)` plus a `perchClock` accumulator for untimed
  menu/ring states (`opening-shots.js:105-123`); `bird.seek(birdTime)` pushes
  deterministic positions/clip times (`:116-123`). Animation mixer is in
  manual `setPose()` mode with clip timeScale 0, so no independent mixer
  drift (`bird-animation-controller.js:70-89`).
- **Audio timelines:**
  - Opening music gain ramps use `gain.context.currentTime` (AudioContext
    clock) only for gain automation (`opening-music.js:32-39`), while the
    HTML `<audio>` element's playback head is independent and never read
    (`opening-music.js` has no `.currentTime` read, no `.currentTime =`
    seek, no `ended`/`timeupdate` coupling). `element.loop=true` means it
    would loop if not stopped.
  - Opening city audio one-shots are triggered by bird-clock event windows in
    `openingShots.tick` (`opening-shots.js:342-353,459-462`); city bed gain
    ramps use `ctx.currentTime` (`opening-city-audio.js:104-112`).
  - Phone opening audio uses decoded WebAudio buffers and
    `source.start(ctx.currentTime + when)` (`opening-audio.js:54-68`).
  - `performance.now()` appears only for camera micro-drift in `phoneHold`
    (`opening-sequence-controller.js:270-272`), not for the timeline.
- **Conclusion:** the opening timeline is **wall-clock / frame-delta driven**
  (plus deterministic per-state cue local time), **not audio-clock-driven**.
  Music has no offset, no drop synchronization, no drift correction against
  the bird/opening clock.

---

## 4. Existing sync / config constants

There is **no** existing `dropTime`, `bpm`, `musicStartOffset`, `landingTime`
or audio-sync constant anywhere in `src/cinematic/`, `src/main.js` or tests
(searched for `drop|bpm|beat|landingTime|audioOffset`; only hit is flap `beats`
in `bird-sequence.mjs:65,156-157`, `opening-shots.config.mjs:36-42` and
`opening-shots.js:322-324`). Existing timing constants:

| Constant | Value / where |
| --- | --- |
| Fixed flight states | `CITY_ESTABLISHING: 2.0`, `BIRD_FOLLOW: 4.0` (`opening-shots.config.mjs:60`) |
| Minimum derived flight states | `BIRD_POV_TRANSITION: 6`, `CITY_DESCENT: 5`, `HOUSE_APPROACH: 2.2`, `BRAKING: .8` (`opening-shots.config.mjs:62`) |
| Perch / post-landing timings | `settle: 1.6`, `headTurnDelay: .25`, `lookingInside: 5.4`, `hopDelay: .35`, `windowEntry: 7.0`, `innerPerch.clearance: .04` (`opening-shots.config.mjs:46-57`) |
| Route config | `trimNearLanding: 3.6`, speed keys 6.2/6.0/6.8/6.0/5.2/3.8/2.6, `maxBank: 34`, `brakeDistance: 3.4`, `approachLead: 1.6`, flap bursts `.35×2, 9.4×2, 15.2×3, 20.6×2` (`opening-shots.config.mjs:19-43`) |
| Camera config | follow/pov/approach/landing/looking/entry offsets, FOVs, blends (`opening-shots.config.mjs:64-88`) |
| Opening city audio config | `cityBed {traffic .42, wind .3, fadeIn 2.0, fadeOut 2.2}`, `flap .55`, `tap .6`, `rustle .45`, `chirp .5`, `chirps [1.1,12.6,26.0]`, `carPass {radius 9, gain .8, cooldown 2.5}` (`opening-shots.config.mjs:90-95`) |
| Credits config | title fraction `.10`, fade ramps; names fractions `.25,.37,.49,.61`, lateral 2.5, fade ramps (`opening-shots.config.mjs:104-148`) |
| Timeline defaults | all state durations, `secondRingHold: 2.6`, cue tables (`opening-timeline.mjs:17-90`) |
| Bird clip timing | `Landing.contact_seconds .8333`, `seconds 2.1667`, entry offset/speed; `Hop_In.liftoff .25`, `touchdown 1.4167`, `seconds 2.0833` (`public/assets/bird/bird.clips.json:51-93`) |
| Music defaults | `volume = .5`, `fadeIn = 4`, `fadeOut = 6`; stop ramp `.8`; pause `(seconds+.2)*1000` (`opening-music.js:14,41-46`) |
| Wake / eyelids | `WAKE_KEYS` 0→5.5 s, `WAKE_SWITCH_AT = 1.1` (`wake-up-transition.js:63-70`) |
| XR comfort | yaw .5, smoothing .55, head hold .35, position .12, offset blend .6, cut 1.2, dips at BIRD_POV_TRANSITION 4.9 and HOUSE_APPROACH 1.2, skip hold 1.5 (`xr-cinematic-rig.js:27-51`) |
| Runtime landing times (computed, not configured) | `routeEnd 27.299`, `contact 28.132`, `landed 29.466`, `headTurnStart 31.316`, `hop 36.816` (`opening-shots-plan.mjs:118-122`; `bird-sequence.mjs:119-137`; computed) |

---

## 5. Tests and QA tools covering the opening

### 5.1 Node tests (`npm test` = `node --test tests/*.test.mjs`)

| Test file | Coverage |
| --- | --- |
| `tests/opening-states.test.mjs` | state order, BEGIN gate, timed advancement to menu, menu waits, second ring gating, skip, `?opening=` modes (`:7-99` roughly) |
| `tests/opening-timeline.test.mjs` | every timed state duration, menu near 1:13 for base timeline (assert 70–76), validation, ring cue ordering, narration slots order/no audio, cue half-open semantics, vibration bounds (`:7-67`) |
| `tests/opening-controller.test.mjs` | full opening to menu waits; desktop COMEÇAR→second ring→wake→gameplay→pickup ends; VR request inside gesture + session wait; skip quiet (`:46-118`) |
| `tests/opening-anchors.test.mjs` | bedroom anchor derivation from fixture, registry static/live/override, camera rail sampling/continuity (`:17-72`) |
| `tests/opening-credits.test.mjs` | arc/time helpers, title/path placement and side alternation, building-collision nudge, blocked warning, opacity fade, bounds/frame math (`:41-121`) |
| `tests/opening-interior-cull.test.mjs` | selective interior cull/restore, noBatch exclusion, outdoor eye gate (`:16-70`) |
| `tests/opening-xr-rig.test.mjs` | heading/head yaw/rig placement, yaw smoothing/rate/hold, level rig/free head, cuts/dips, full FOV, phone viewpoint (`:14-135`) |
| `tests/bird-flight.test.mjs` | path math, curve through points, speed profile, orientation, `landingEntry` contact/inset, `hopArc`, clip metadata set, no-teleport route→landing→perch and flare alignment, deterministic seek, braking slowdown, hop airborne window (`:14-140`) |
| `tests/city-traffic.test.mjs` | (city suite; includes anchors/window extractor per `docs/opening-cinematic/city.md`) |

**No test covers `opening-music.js`** (no `opening-music`/`createOpeningMusic`
reference in `tests/`; grep found none), no test asserts audio/video sync, drop
time, or audio-clock vs wall-clock offset, and `opening-controller.test.mjs`
doesn't include the music module. Existing tests use baked old-bedroom fixture
numbers (`opening-anchors.test.mjs:10-16`, `opening-controller.test.mjs:8-15`).
Also, no test asserts that every cue's `at` is reachable within its state's
effective duration — the two unreachable cues `n04b` and `n05b` noted in §1.4
pass `narrationSlots()` because that helper only lists cue definitions
(`opening-timeline.mjs:136-142`).

### 5.2 QA tools and evidence

- **`tools/opening-qa/capture-full.mjs`** — real-time headless Chromium full
  opening (`?openingQA`), screenshots 21 checkpoints, continuous MP4, per-state
  stats, camera clearance; waits on `opening.state`/`clock` and captures
  contact local from `plan.marks()` (`capture-full.mjs:1-180`). Writes
  `docs/opening-cinematic/evidence/full/` (`report.json`,
  `opening-full.mp4`, `camera-path.json`, ~21 PNGs); current report checks
  `carUnderLowPass`, `reliefVisible`, `firstRingDisplacementMm: 0.77`,
  `menuWaits`, `hoverId`, `stillRinging`, `birdHidden`, `farRestored:170`,
  `cityDetail:window`, `openingFinished`, `storyPhase:intro`, no errors.
- **`tools/opening-qa/capture-phone.mjs`** — bedroom/phone half from
  `?opening=window`: window entry, bed relief, phone focus, real pointer menu,
  settings round-trip, COMEÇAR, wake, pickup; writes
  `docs/opening-cinematic/evidence/phone/` (`report.json`, stills, MP4s)
  (`capture-phone.mjs:1-160`).
- **`tools/opening-qa/capture-vr.mjs`** — IWER Quest 3 emulation VR run
  (`?openingQA&xremu=1`), runs A (controllers full film + free-head checks),
  B (hands/finger poke), C (skip); checks stage level, yaw rate, free head,
  phone prompt; writes `docs/opening-cinematic/evidence/vr/`
  (`capture-vr.mjs:1-80,200-360`).
- **`tools/opening-qa/capture-credits.mjs`** — plays flight and captures every
  ~0.4 s through 17.2 s, records placements/visibility; writes
  `docs/opening-cinematic/evidence/credits/` (`capture-credits.mjs:1-100`).
- **`tools/opening-qa/jump-shots.mjs`** — jump to states/time and screenshot
  with camera/bird coordinates (`jump-shots.mjs:1-36`).
- **`tools/opening-qa/eval.mjs`** — open headless page, evaluate JS, optional
  screenshot (`eval.mjs:1-25`).
- **`tools/opening-qa/horizon-shots.mjs`** — horizon/fog QA around
  `opening.flight_route` (see `docs/opening-cinematic/perf.md:24-26`).
- **`tools/city/anchors.mjs`** (and `--check`) validates route clearance,
  flare clearance inside opening, traffic under low pass, sidewalk walks,
  writes `city-anchors.json`; **`tools/city/window-anchors.mjs`** writes
  `bedroom-window.json` from bedroom colliders (`tools/city/anchors.mjs:1-20`,
  `window-anchors.mjs:1-22`).
- **`tools/audio/synthesize-opening-phone.mjs`** and
  **`synthesize-opening-city.mjs`** generate the phone and city/bird one-shot
  audio (`tools/audio/*.mjs:1-25`), but there is no generator/attribution for
  `entrance-jazz.mp3`.
- **Previews:** `bird-preview.html` (`?clip=`, `?seq=1&t=&cam=`; per
  `docs/opening-cinematic/bird.md`) and `city-preview.html`
  (`src/city/city-preview.js` renders route/anchors; per
  `docs/opening-cinematic/city.md`).
- **Docs/evidence:** `docs/opening-cinematic/README.md`, `sequence.md`,
  `bird.md`, `city.md`, `perf.md`; evidence dirs
  `docs/opening-cinematic/evidence/{bird,city,credits,full,horizon,phone,vr}`.
  Note `docs/opening-cinematic/city.md` anchor table is stale relative to the
  current `city-anchors.json` (it lists 113 m/14 points/landing x 1.235;
  actual JSON is 153.49 m/16 points/landing `[1.642,1.032,3.74]`).

---

## 6. Concrete recommendation

### 6.1 Minimal config-driven music swap

Add one config object, e.g. `OPENING_MUSIC` in a new pure module
`src/cinematic/opening-music.config.mjs` (or alongside `OPENING_SHOTS` in
`opening-shots.config.mjs`) with exactly:

```js
export const OPENING_MUSIC = Object.freeze({
  src: 'assets/audio/opening/entrance-jazz.mp3', // or new song path under public/
  dropTime: 31.0,        // seconds in the audio file where the drop hits
  volume: 0.5,
  fadeIn: 4.0,           // or desired intro fade
  fadeOut: 6.0,
  // optional: stopAtState = 'FIRST_PHONE_RING'
});
```

Pass it in `src/main.js` instead of the hard-coded path/defaults:

```js
const music = createOpeningMusic({
  getContext: () => sound.context ?? null,
  ...OPENING_MUSIC,
  durations: controller.timeline.durations, // resolved timeline, not base default
});
```

Then `createOpeningMusic` needs no hard-coded file path; `volume`, `fadeIn`,
`fadeOut` come from config (`opening-music.js:14` currently hard-codes them).
Keep `src` prefixed with `import.meta.env.BASE_URL` when constructing the URL
(HTMLAudio) or fetch URL (AudioBuffer).

### 6.2 Align audio drop time 31.0 with bird landing

Use the real computed landing time, not a manual constant. Define which
“landing” moment is intended, because the current code has three distinct
marks (computed, §2.3):

- **Feet contact**: `plan.marks().contact` = **28.132 s** (the physical landing
  / `Landing.contact_seconds`; `bird-sequence.mjs:124`, `bird.clips.json:56`). This
  is the canonical `bird.landAt().contactTime` and matches “toes touch the
  sill”.
- **Landing clip end / perched**: `plan.marks().landed` = **29.466 s**
  (`bird-sequence.mjs:125`).
- **Settle/LOOKING_INSIDE boundary**: `plan.boundaries.LOOKING_INSIDE` =
  **31.066 s** (`opening-shots-plan.mjs:102`), which happens to sit 0.066 s
  after the 31.0 drop.

For the canonical feet-contact landing (`landingTime = plan.marks().contact =
28.132 s`) and `dropTime = 31.0 s`:

```
musicStartOffset = landingTime - dropTime = 28.132 - 31.0 = -2.868 s
```

Negative means the segment of the song that starts at the sequence start must
be **2.868 s into the audio file**: start the source with file offset
`-musicStartOffset = 2.868 s` at sequence time 0, with a fade-in (e.g. config
`fadeIn`, starting at gain 0 and ramping to `volume`). The drop at file time
31.0 then lands at sequence time `startOffset + (31.0 - fileOffset) = 0 + 28.132
= landingTime`. General rule:

```
const offset = landingTime - dropTime; // sequence time when music file time 0 would play
// if offset >= 0: play from file 0 at sequence time offset
// if offset < 0:  play from file (-offset) at sequence time 0
const delayBeforePlay = Math.max(0, offset);
const fileStart = Math.max(0, -offset);
const dropAtSequenceTime = delayBeforePlay + (dropTime - fileStart); // === landingTime
```

If instead the intended landing beat is the settled/perched boundary
`31.066 s`, `offset = +0.066 s`: play from file 0 after a 66 ms delay, no
mid-file start. Either way, **`dropTime` lives in config, `landingTime` is
computed from `plan.marks()`** so changing the bedroom/path automatically
re-aligns.

### 6.3 Schedule and clock design (avoid drift)

Current music is state-triggered, starts at 0 with no offset, and the timeline
uses frame-delta wall clock (`opening-music.js:49-66`,
`opening-sequence-controller.js:577-611`, `src/main.js:217-220,2281-2298`).
Recommended minimal replacement:

1. **Use sample-accurate WebAudio scheduling** for the music (preferred over
   HTMLAudio `element.currentTime` seeking):
   - On the `CITY_ESTABLISHING` state event (or first gesture `BEGIN`, after
     `sound.unlock()`), fetch/decode the file once (`ctx.decodeAudioData`,
     as `opening-audio.js:29-40` already does for phone sounds), or keep
     `MediaElementSource` if decode memory is unacceptable; then create
     `AudioBufferSourceNode` → gain → `volumeBus(ctx, 'music', 'nondiegetic')`.
   - `const ctx = getContext(); const now = ctx.currentTime;`
     `const when = now + Math.max(0, offset);`
     `const sourceOffset = Math.max(0, -offset);`
     `source.start(when, sourceOffset);`
   - Schedule gain with `gain.gain.setValueAtTime(0, when);`
     `gain.gain.linearRampToValueAtTime(volume, when + fadeIn);` — fade-in tied
     to `when`, not to `now` if there is a positive delay.
   - Schedule fade-out and stop against AudioContext time (e.g. state
     `PHONE_FOCUS` absolute start `scheduleOf(timeline).get('PHONE_FOCUS')`
     minus `fadeOut`, converted to ctx time using `sequenceStartCtxTime` and
     `offset`), or simpler: keep `stop()` as a scheduled ramp on ctx time
     relative to ring start; expose `audioPosition()` =
     `ctx.currentTime - sequenceStartCtxTime + (sourceOffset? offset)`.
   - Use `buffer`/`source` duration info and config `fadeIn`/`fadeOut`; if the
     song loops before the ring keep `source.loop = true` or handle `ended`
     with fallback.
2. **Drive the opening clock from the audio clock** so visual landing cannot
   drift from the audio drop:
   - Capture a master start on `BEGIN` / music start:
     `musicStartCtxTime = ctx.currentTime`, `sequenceStartCtxTime =
     ctx.currentTime - delayBeforePlay` (accounting for the mid-file offset:
     audio position at frame = `ctx.currentTime - when + fileStart`, and
     sequence time should equal audio position - offset).
   - In `main.js` `tick(delta)` / controller `tick`, derive the controller
     delta from the audio clock instead of the capped frame delta while the
     opening is active, e.g.
     `const master = ctx?.currentTime - sequenceStartCtxTime;`
     `const audioDelta = master - lastMaster;` and pass `audioDelta` to
     `opening.tick()` (clamp only for smoothing); or add
     `controller.setClock(audioClock)`/`seek` path so `opening.clock` advances
     by real elapsed audio time. Because the bird is already
     `bird.seek(schedule.get(state) + opening.clock)` (`opening-shots.js:105-123`),
     fixing the opening clock fixes the bird landing, camera shots, credits
     and audio cues simultaneously.
   - While music is stopped after the first ring (`FIRST_PHONE_RING`), either
     continue using `ctx.currentTime` (AudioContext keeps running) with the
     same `sequenceStartCtxTime`, or switch to a saved offset when the music
     stops; `ctx.currentTime` is monotonic and independent of frame rate/tab
     throttling, unlike `performance.now()` deltas. Keep a fallback to
     accumulated `delta` if no AudioContext.
   - Handle `skip()`, `jump()`, `seek()` by stopping/repositioning the music
     source and resetting `sequenceStartCtxTime`/`lastMaster` accordingly.
   - Keep the existing gain ramps on `ctx.currentTime`; replace
     `setTimeout(() => element.pause(), …)` with `source.stop(when)` for
     sample-accurate end.
3. **Test/QA additions** (minimal): a unit test of the offset math
   (`offset = landingTime - dropTime`, `when`, `sourceOffset`,
   `dropAtSequenceTime === landingTime`), a test that timeline schedule and
   `plan.marks().contact` feed the same value, and an extension to
   `tools/opening-qa/capture-full.mjs` recording
   `musicPositionAtLanding - dropTime` (or intercepting AudioContext
   start/offset) and asserting `|error|` below a few ms. If keeping HTMLAudio,
   at minimum `element.currentTime = Math.max(0, -offset)` before `play()`,
   schedule `play()` after `offset` if positive, and use
   `element.currentTime`/`ctx.currentTime` to advance the controller clock
   rather than the frame delta.

### 6.4 Timing of the current sequence if only the file is swapped

With the current unchanged timeline, the sequence event that coincides with
audio time 31.0 s (because music starts at sequence t=0 with no offset) is
**31.0 s into the sequence** — which in the current build is 0.066 s before
`LOOKING_INSIDE` (31.066 s) and 2.868 s **after** feet contact (28.132 s).
If no schedule changes are made, a 31.0 s drop would hit the `LOOKING_INSIDE`
transition, not feet contact. Use the offset formula above so the file position
at `plan.marks().contact` equals 31.0 s.

---

## Appendix — computed schedule quick reference

```
state                    start    end
INITIALIZING             gate     gate
CITY_ESTABLISHING        0.000    2.000
BIRD_FOLLOW              2.000    6.000
BIRD_POV_TRANSITION      6.000   13.112
CITY_DESCENT            13.112   24.263
HOUSE_APPROACH          24.263   26.463
BRAKING                 26.463   27.299
WINDOW_LANDING          27.299   31.066  (contact 28.132, landed 29.466)
LOOKING_INSIDE          31.066   36.466
WINDOW_ENTRY            36.466   43.466  (hop 36.816, liftoff 37.066, touch 38.232)
BED_REVEAL              43.466   51.466
PHONE_FOCUS             51.466   64.466  (music fade 58.466→64.466)
FIRST_PHONE_RING        64.466   69.666  (ring 65.016, stop 67.816, menu 69.016)
MAIN_MENU_IDLE          69.666   wait for COMEÇAR
START_PRESSED           69.666   70.216  (when COMEÇAR pressed)
SECOND_PHONE_RING       70.216   gated ≥ 2.6 s + session resolved
WAKE_UP                 gated    +5.5  (switch 1.1, eyelids open 5.5)
FIRST_PERSON_GAMEPLAY   wake end active until phone pickup
```
