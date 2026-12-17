# Opening title camera fix

## Images (player's eye; before / after / VR)

- `docs/fixes/opening-title/before-sheet.png` — whole opening cutscene before the fix, every 0.25 s with timestamps.
- `docs/fixes/opening-title/after-sheet.png` — whole opening cutscene after the fix, every 0.25 s with timestamps.
- `docs/fixes/opening-title/after-vr-sequence.png` — emulated Quest 3 VR sequence (stereo) with timestamps; title held centred straight ahead, then dollied past.
- `docs/fixes/opening-title/before-title-far.png` — before, t=1.0 s: title only ~23% wide and still fading in at the black fade.
- `docs/fixes/opening-title/after-title-far.png` — after, t=1.0 s: title held centred at ~28% of the frame width (fading in from black).
- `docs/fixes/opening-title/before-title-pass.png` — before, t=2.25 s: chase camera too close, logo overflows the frame (>118% wide).
- `docs/fixes/opening-title/after-title-pass.png` — after, t=2.25 s: title still fully framed, centred, ~28% wide.
- `docs/fixes/opening-title/before-title-lost.png` — before, t=3.0 s: title already faded/passed; the player never got a 3 s readable hold.
- `docs/fixes/opening-title/after-title-lost.png` — after, t=3.0 s: title still fully readable and centred in the hold.
- `docs/fixes/opening-title/before-dolly.png` — before, t=6.5 s: bird POV transition already running, no title hold/dolly.
- `docs/fixes/opening-title/after-dolly.png` — after, t=6.5 s: smooth dolly-in has begun, title centred ahead and growing.
- `docs/fixes/opening-title/before-dolly-end.png` — before, t=9.0 s: bird chase after the title was lost.
- `docs/fixes/opening-title/after-dolly-end.png` — after, t=9.0 s: title has dissolved cleanly and the camera is following the bird again.
- `docs/fixes/opening-title/after-vr-hold.png` — after, emulated VR t=3.0 s (stereo eyes): title straight ahead and centred during the hold, head pose untouched.
- `docs/fixes/opening-title/after-vr-dolly.png` — after, emulated VR t=6.5 s (stereo eyes): dolly toward the centred title.

## Cause

The "Worst Date Ever" title is a 5 m world-space plane on the bird flight path at
10% of the route (`src/cinematic/opening-shots.config.mjs` `credits.title`,
placed by `opening-credits-plan.mjs`). Both early states, `CITY_ESTABLISHING`
(2 s) and `BIRD_FOLLOW` (4 s), used the same `followPose` chase camera right
behind the bird (~6.2 m/s). The bird crossed the title plane at bird time
~2.46 s, only 0.46 s after `BIRD_FOLLOW` began, so the camera:

- saw the title small (~14% wide at t=0) while it was still at 43% opacity;
- reached only ~45% width at t=1.75 s (after the 1.8 s black fade-in) and
  immediately accelerated through the title;
- overflowed the frame at t=2.25 s (width 118%, height 143%) and passed it by
  t=2.5 s; the title was invisible (opacity 0) by t=3.0 s.

Before-fix probe result: only **0.25 s** pre-dolly (the old 2 s
`CITY_ESTABLISHING`) met the framed/centred ≥25% width criterion, versus the
required ≥3 s.

## Fix — new trajectory and timings

`OPENING_SHOTS.titleIntro` in `src/cinematic/opening-shots.config.mjs`:

| Beat | Opening clock | Bird-route clock | Camera / title |
| --- | --- | --- | --- |
| Title hold (`CITY_ESTABLISHING`) | 0.0 – 5.4 s | bird waits at route start | fixed pose 8.0 m from the title along its plane normal, at the title centre height; target = title centre; FOV 58°; title ~28% of frame width, `cx=cy=0`; 1.8 s black fade then 3.6 s fully readable hold |
| Title dolly (`BIRD_FOLLOW` first 3.54 s) | 5.4 – 8.94 s | starts at 6.0 s (0.6 s `birdDelay` into the dolly) | cubic Hermite dolly from the hold pose to the follow-camera pose at route time 2.94 s with **zero start velocity and matching follow-camera end velocity**; target stays on the title centre while readable, then eases to the route target over the last 0.8 s |
| Follow hand-off tail (`BIRD_FOLLOW` remaining 3.06 s) | 8.94 – 12.0 s | 2.94 – 6.0 s | normal `followPose`, so `BIRD_POV_TRANSITION` starts at opening 12.0 s = bird route time 6.0 s exactly as before |

The bird route is shifted by `birdStart = hold + birdDelay = 6.0 s`; all later
states keep their original bird-route durations (and their opening times shift
by 6 s). The title fade was retuned to dissolve between 5.2 m and 3.4 m during
the dolly (at 3.4 m it is still ~66% wide / ~80% tall, inside the frame), so the
logo never clips out while readable and is hidden behind the camera when the
camera passes through its plane.

**Music sync:** `main.js` now passes `plan.openingMarks()` (absolute opening
clock) to `createOpeningMusic`. Feet contact is still bird route time 28.1515 s,
now opening time 34.1515 s. `computeMusicSchedule` therefore waits 3.1515 s
from the start of `CITY_ESTABLISHING` and starts the file at time 0, and its
31.0 s drop still lands exactly on the contact frame (`aligned: true`,
`dropAtSequenceTime = 34.1515`).

**VR:** the hold camera is placed on the title plane normal at the title's
centre height, and the shot target is the title centre. `xr-cinematic-rig.js`
derives the rig yaw from that shot heading, so the title sits straight ahead of
the rig's forward direction with a level horizon and the same vertical centre,
while the tracked head pose is never overridden. The gentle look-at bias keeps
the target on the title until it has faded. The emulated VR probe confirms
`maxHoldYawErrorRad = 0`, `maxHoldCentreError = 0`, `rigPitch/Roll = 0`, and
`minHoldWidthFrac = 0.2775`.

## Probe

`tools/game-qa/fixes/opening-title.mjs` renders the whole timed cutscene in
headless Chromium at fixed 0.25 s steps (paused clock, every frame measured for
the title plane's projected bounding box, width fraction, centre offset,
opacity, black fade, camera position and speed). It writes the contact sheets,
key stills and per-frame JSON reports, and asserts the ≥3 s before-dolly hold at
≥25% width fully in frame, the centred/framed dolly, and smoothness. `--phase
before` records the pre-fix problem; `--vr` runs the IWER Quest 3 emulated
stereo sequence into `after-vr-sequence.png` and validates the VR hold/dolly.

After-fix desktop probe checks:

```json
{
  "holdDurationTarget": 3,
  "firstVisibleFrame": 1.75,
  "firstQualifiedHoldFrame": 1.75,
  "preDollyQualifiedDuration": 3.65,
  "preDollyAllFramesQualified": true,
  "preDollyHoldWidthFrac": 0.2788,
  "preDollyMaxCentreError": 0,
  "dollyStart": 5.4,
  "dollyDuration": 3.54,
  "dollyEnd": 8.94,
  "dollyVisibleFrames": 9,
  "dollyCentred": true,
  "dollyBacktracks": 0,
  "dollyWidthRange": [0.279, 0.495],
  "maxIntroSpeed": 6.15,
  "maxIntroStepMetres": 1.538,
  "preDollyPass": true,
  "dollyPass": true,
  "smoothPass": true
}
```

Emulated VR probe checks (`after-vr-report.json`):

```json
{
  "holdStart": 5.4,
  "dollyDuration": 3.54,
  "holdFrames": 7,
  "holdReadable": true,
  "dollyVisibleFrames": 5,
  "dollyReadable": true,
  "rigLevel": true,
  "minHoldWidthFrac": 0.2775,
  "maxHoldYawErrorRad": 0,
  "maxHoldCentreError": 0
}
```

## Tests and build

- `npm test`: **1334 pass, 0 fail** (all tests).
- `npm run build`: passes.
- Updated opening test: `tests/opening-music-sync.test.mjs` — its "current
  contact" assertion now uses the new absolute contact mark 34.1515 s
  (6 s title pre-roll + 28.1515 s bird route), asserting the 3.1515 s start
  delay, file offset 0 and exact drop alignment (the old 28.1515 s / 2.8485 s
  file-offset assertion was the old pre-roll-free path). No other test changed.

## Commit

Branch `t3/fix-opening-title-camera`; single commit, not pushed. See
`git log -1 --format=%H` in the worktree.
