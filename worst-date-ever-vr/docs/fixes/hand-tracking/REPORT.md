# Hand tracking fixes: virtual hands and palm-up pinch gesture

## Screenshots

- `worst-date-ever-vr/docs/fixes/hand-tracking/before-hands-missing.png` — Bedroom player's-eye stereo view with Quest hand tracking: hand interaction runs, but the virtual hand models are missing (before fix).
- `worst-date-ever-vr/docs/fixes/hand-tracking/after-hands-visible.png` — Same bedroom viewpoint after the fix: both violet first-person hand models are visible at start.
- `worst-date-ever-vr/docs/fixes/hand-tracking/before-objectives-closed.png` — Bar venue player's-eye view with the left palm facing the player and a pinch attempted: no objectives panel and no wrist affordance (before fix).
- `worst-date-ever-vr/docs/fixes/hand-tracking/after-objectives-open.png` — Same bar venue viewpoint after the palm-up pinch: the objectives panel is open and the wrist affordance is visible.

## Root causes

### Bug A — tracked hands work, but the virtual hand models do not appear

1. **Temporal-dead-zone error in the tracked physical-hand path.**
   `worst-date-ever-vr/src/bedroom-physics.js:1019` (before fix) built
   `moved.trackingCorrection` with `{ position, rotation, clipProbes }`, but
   `rotation` was not in scope there: the nearest declaration was
   `const rotation = …` at line 1040, later in the same function. Accessing it
   from the `if (physical)` branch threw
   `ReferenceError: Cannot access 'rotation' before initialization` every frame
   for a tracked hand with a live physical proxy. The bedroom tick calls
   `handInteractions()` (line 2589) before `poseAvatar()` (line 2676), so
   grabbing/pointing still ran, but the exception aborted the tick before
   `avatar.tick()` (line 2746) updated the first-person hand meshes. That is why
   the hands "worked" while the visible models stayed hidden.
2. **First-person hands were gated on the mirror body asset.**
   `worst-date-ever-vr/src/bedroom-avatar.js:131` (before fix) returned early
   with `if (!current) return;` before the hand drawing loop (`lines 147-153`).
   The first-person hands load separately from `assets/hand/{left,right}.glb`,
   while `current` is the mirror body loaded from `Characters/<outfit>.glb`.
   Whenever the body had not finished loading (or was unavailable), tracked
   hands could not be drawn at all.
3. **Hands were skipped while the pause menu was visible.**
   `worst-date-ever-vr/src/main.js:2502-2505` (before fix) returned from the
   tick right after `updatePausedMenu()`, before `poseAvatar()` at line 2676.
   Entering VR with the pause menu open (the `?opening=off` start, or any later
   pause) therefore left the hand meshes unposed/hidden, and
   `updatePausedMenu()` never wrote `controls[side].avatarPose`.
   Switching input modes worked on the pose pipeline, but the same hidden
   pose/render gaps could make the hand disappear at session transitions.

### Bug B — no hand-tracking equivalent for controller menu/objectives buttons

- Controller menu button: `worst-date-ever-vr/src/main.js:2441-2444` (before
  fix) reads right `gamepad.buttons[5]` and calls `menu.toggle()`.
- Controller objectives button: `worst-date-ever-vr/src/main.js:1326-1330`
  (before fix) reads left `gamepad.buttons[5]` and calls
  `venue.setObjectivesHeld('controller', held)` while held.
- The only hand shortcut was the two-hand pinch held for 0.7 s
  (`src/main.js:2447-2457`, before fix), which only *opened* the pause menu
  (never closed it) and had no mapping for the objectives panel, no palm pose
  check, and no visual affordance on the wrist.

## Fixes

- **A1 — `src/bedroom-physics.js:1019`**: use the physical body quaternion
  (`rotation: orientation`) in the tracked-hand `trackingCorrection`. This
  removes the ReferenceError and restores the wrist frame correction for
  tracked avatar hands in the bedroom. Covered by the regression test in
  `tests/phone-tracked-grip.test.mjs`.
- **A2 — `src/bedroom-avatar.js:131-156`**: always update the avatar transform
  and first-person hand meshes in `tick()`; only the mirror-body mixer, skull
  and arm IK are guarded by `if (current)`. Hands now appear as soon as the
  hand assets and tracked joints are available, regardless of the mirror body.
- **A3 — `src/main.js:2509-2547` (avatar pose at 2528-2536, render call at 2546)**: `updatePausedMenu()` now sets
  `control.avatarPose` for tracked hands and controllers and calls
  `poseAvatar(delta)`, so hands are drawn while the pause menu is open.
  Enter/exit resets also clear the palm gesture state and hidden wrist badge.
- **B — palm-up pinch gesture and wrist affordance**:
  - `src/hand-menu-gesture.mjs`: computes the hand palm frame/normal from the
    tracked `worldMatrices`, tests whether the palm faces the viewer
    (`facing >= 0.55`), and accepts a left-hand `justPinched` edge only for an
    open hand (middle/ring/pinky curls below 0.45, not grabbing/fisting) while
    not holding a prop.
  - `src/main.js:2453-2498`: `updatePauseShortcut()` runs the gesture after
    `handPose.update()`. A valid pinch toggles the pause menu (or closes it if
    already open), and in a venue toggles the objectives panel via
    `setObjectivesHeld('hand', …)` with a sticky open/close state. Controller
    B / Y paths are unchanged. The gesture pinch is latched and suppressed in
    `updatePausedMenu`, `handInteractions` and `seatedInput` so it does not
    also click a menu, teleport, grab or press a prop.
  - `src/hand-menu-affordance.js` + `src/main.js:2470-2479,2556`: a small
    canvas sprite badge is attached to the left wrist (`wrist + palm normal *
    0.018 m`) and made visible **only** while the left palm faces the viewer
    (and the game is in a hand-tracking-eligible immersive state).
  - `src/date/venue.js:5008`: names the objectives HUD mesh so the probe can
    assert its visibility.
- **Probe / tests**:
  - `tools/game-qa/fixes/hand-tracking.mjs` drives IWER Quest 3 headless in
    hand mode and asserts: hand meshes visible immediately in VR with the pause
    menu open, visible at gameplay start, controller↔hand input switching,
    wrist affordance visibility, pause-menu open/close, and venue objectives
    open/close. `--shots docs/fixes/hand-tracking --label after` writes the
    two after PNGs.
  - `tests/hand-menu-gesture.test.mjs` covers palm frame/facing, left-hand
    requirement, open-palm pinch checks and rejection of flipped/closed/grabbing
    hands.
  - `tests/phone-tracked-grip.test.mjs` covers the tracked physical-hand
    `handOnObject` correction (TDZ regression).
  - `npm test` passes (1336 pass, 1 skipped due no `dist/` before build) and
    `npm run build` passes.
