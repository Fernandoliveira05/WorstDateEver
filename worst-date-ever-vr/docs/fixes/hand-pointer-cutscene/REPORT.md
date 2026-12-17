# Hand tracking: free pointer hand + no cutscene skip

Probe: `node tools/game-qa/fixes/hand-pointer-cutscene.mjs --shots docs/fixes/hand-pointer-cutscene --label after`
(IWER Quest 3, `?xremu=1&xrinput=hand`). The `before-*` captures come from a build of `1213f3a`
(`--dist <old dist> --only opening --label before`).

## 2. Hands skipped the opening (reproduced, fixed)
Root cause: `openingXrInput` (src/main.js) treated *any tracked hand holding a pinch*
(`webHand.active && select`) as the hold-to-skip input during the pre-menu film, exactly like
B/Y on a controller; the gate prompt even advertised it. A resting or accidental pinch held for
1.5 s jumped the film to the phone menu (`SKIP`). A hand that appeared already pinched also
counted as a fresh press.

Fix: `src/cinematic/opening-hand-input.mjs`. Only a controller's B/Y counts toward the skip;
hands never skip. A hand needs an observed open→pinched change to press the gate/menu
(appearing pinched or regaining tracking mid-pinch is not a press). The palm-up menu/objectives
gesture is ignored for the whole opening (`palmGestureAllowed`, also guarded inside
`triggerPalmMenuGesture`). The gate prompt no longer offers a pinch skip.

Before (1213f3a): history `INITIALIZING → CITY_ESTABLISHING → MAIN_MENU_IDLE`, `skipped: true`
after the pinches. After: film keeps playing (`… → BIRD_FOLLOW → BIRD_POV_TRANSITION`,
`skipped: false`, no menu).

## 1. Pointing hand
Could not reproduce a frozen hand in the emulator on 1213f3a (bedroom, pause menu, venue, opening
menu all followed the tracked hand), so the fix hardens every hand-pointer path instead of
patching one observed symptom:

- `src/hand-pointer.mjs`: the pointer is always built from the live hand sample (index
  fingertip origin; native target ray, or a shoulder-through-palm estimate when the runtime gives
  none). It is now used by the pause menu, the seated date and the opening phone menu, so a
  missing native ray no longer drops the beam.
- Pause menu: a tracked hand source always wins over a same-handed controller source listed
  first (previously `sources.find(...)` could pin the pointer and drawn hand to a resting
  controller pose).
- The drawn-hand grace timer uses real time: `elapsed` stands still while the pause menu is
  open, which kept a lost hand's last pose on screen for as long as the menu stayed up.

Probe (all pass): fingertip→ray origin 0.014 m at both hand positions, hand moved 0.43 m and the
ray with it, ray hits buttons 3 and 1 from the two positions, pinch clicks "Continuar" and closes
the menu, the hand still follows afterwards. Existing `hand-tracking.mjs` (palm-up gesture,
objectives) and `hand-hold-lag.mjs` (hand 2.3 ms vs controller 1.8 ms mean tick) still pass.

Note: IWER's emulated pinch moves the fingertip a few cm at the click instant, so the probe
calibrates the aim with the pinch held; real Quest pinch rays are stable.
