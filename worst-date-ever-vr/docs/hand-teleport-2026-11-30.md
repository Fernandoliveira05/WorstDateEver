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

## Finger mapping and hand actions

- The first-person hand mesh uses the WebXR joint chain for every finger:
  metacarpal, proximal, intermediate and distal/tip for index through pinky,
  and the three thumb bones plus tip. Each avatar finger bone is aligned to its
  matching joint segment, so curl and spread come from the real hand.
- Finger tracking is no longer disabled while a prop is held. The native joint
  pose drives the fingers, then the existing surface-conform pass seats the
  fingertips on the prop.
- [`src/hand-actions.mjs`](../src/hand-actions.mjs) centralizes the thresholds.
  Curl is normalized from the actual joint bend (0 straight, 1 fully curled).
  Pinch uses fingertip radii. Point, open palm, fist and grab each have their own
  enter/exit thresholds and hysteresis.
- A point or pinch is required for the floor teleport ring; a grab pose (three
  or more curled fingers plus the thumb) is an alternate grab path. The live action state is available in development at
  `window.__wde.handPose.getHand('right').actions`.

## Implementation

- [`src/bedroom-teleport.js`](../src/bedroom-teleport.js) builds the world-space
  arc, double target ring and floor glow.
- [`src/main.js`](../src/main.js) keeps the landing updated while the hand is
  pinched and commits it only on pinch release.
- `stepToFloor()` reuses the same collision sweep as stick locomotion and desktop
  WASD, so the preview cannot move the player through walls or furniture.

## Verification

- `node --test tests/teleport-preview.test.mjs` — 2/2 passing.
- `npm test` — 159/159 passing, including per-finger bone mapping and action
  threshold tests.
- `npm run build` — production build succeeds.
- Headless Chromium rendered the preview without console errors and loaded the
  same module inside the bedroom scene.

![Preview](evidence/hand-teleport/preview.png)

Quest hardware validation is still required for pinch thresholds, stereo comfort
and hand-tracking loss during a teleport.
