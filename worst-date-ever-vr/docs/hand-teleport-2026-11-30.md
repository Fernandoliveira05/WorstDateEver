# Bare-hand pinch teleport — 2026-11-30

## Behavior

- Works when the Quest session has no controllers and exposes WebXR hand input.
- Point the index finger down at an open floor spot. The small landing ring appears
  as soon as the ray is valid.
- Pinch thumb to index finger. A blue arc is drawn from the pinch to the landing
  spot, which is marked by a bright floor ring and soft glow.
- Keep pinching and move the hand to move the landing spot. Release the pinch to
  step there.
- Releasing over an invalid spot cancels the step. Invalid means outside the
  bedroom or corridor, more than 2.8 m from the head, or blocked by furniture
  according to `walkBedroom`.
- Pinching the phone, menu, props or fitted furniture still performs that
  interaction instead of starting a teleport.

## Implementation

- [`src/bedroom-teleport.js`](../src/bedroom-teleport.js) builds the world-space
  arc, double target ring and floor glow.
- [`src/main.js`](../src/main.js) keeps the landing updated while the hand is
  pinched and commits it only on pinch release.
- `stepToFloor()` reuses the same collision sweep as stick locomotion and desktop
  WASD, so the preview cannot move the player through walls or furniture.

## Verification

- `node --test tests/teleport-preview.test.mjs` — 2/2 passing.
- `npm test` — 154/154 passing.
- `npm run build` — production build succeeds.
- Headless Chromium rendered the preview without console errors and loaded the
  same module inside the bedroom scene.

![Preview](evidence/hand-teleport/preview.png)

Quest hardware validation is still required for pinch thresholds, stereo comfort
and hand-tracking loss during a teleport.
