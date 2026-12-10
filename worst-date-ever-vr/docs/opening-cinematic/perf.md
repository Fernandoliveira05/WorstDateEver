# Opening performance (per shot)

Measured with `tools/opening-qa/capture-full.mjs` on 2026-12-10. The run used headless Chromium at 1280×720 on the desktop GPU (`GPU=gl`), dev build. Draw calls and triangles come from `renderer.info` for each frame. They are per view, so a headset renders each eye. Frame times are for the headless desktop and show only the relative cost of each shot, not Quest frame rates.

| State | Draw calls (max / median) | Triangles max | Frame ms median |
| --- | --- | --- | --- |
| CITY_ESTABLISHING | 161 | 571k | 53.5 (first frames, shader warm-up) |
| BIRD_FOLLOW | 159 | 571k | 31.2 |
| BIRD_POV_TRANSITION | 159 | 571k | 29.1 |
| CITY_DESCENT | 154 | 493k | 26.9 |
| HOUSE_APPROACH | 255 | 604k | 28.0 |
| BRAKING | 257 | 620k | 33.4 |
| WINDOW_LANDING | 257 | 620k | 29.3 |
| LOOKING_INSIDE | 230 | 545k | 29.8 |
| WINDOW_ENTRY | 225 | 545k | 29.8 |
| BED_REVEAL | 178 | 446k | 33.0 |
| PHONE_FOCUS | 87 | 270k | 30.9 |
| FIRST_PHONE_RING … SECOND_PHONE_RING | 71–72 | 206k | 31–33 |
| WAKE_UP | 87 | 272k | 34.1 |
| FIRST_PERSON_GAMEPLAY | 86 | 272k | 28.0 |

## Horizon skirt (2026-12-10)

Fog, hills and the outer ground, measured with `tools/opening-qa/horizon-shots.mjs`
(headless Chromium, 1280×720, one view, probe camera at fixed poses along
`opening.flight_route`, 7 look directions per point).

| View (flight, full detail) | Before | After |
|---|---|---|
| High start, forward | 159 calls / 569.5 k tri | 160 / 570.2 k |
| High start, back (toward the old void) | 19 / 49.4 k | 20 / 50.1 k |
| Rooftops, up | 41 / 313.2 k | 42 / 313.9 k |
| Mid-descent, left | 156 / 531.6 k | 157 / 532.3 k |

The delta is exactly **+1 draw call and +736 triangles** in every one of the 28
views measured both ways. Other costs:

- no new shadow casters, lights or transparent surfaces, and no per-frame
  allocations (one uniform write and one matrix write in `onBeforeRender`);
- one extra shader program (`wde-city-0h`);
- the sky box keeps its 12 triangles, but it now covers the whole view
  outdoors. It was already a full-screen pass from inside the room.

Fog is a few ALU ops in the existing city fragment hook.

## What keeps these numbers down

- **City batching.** The city is merged into 48 m chunks with its own materials. It opts out of the bedroom prop batcher and palette merge (`userData.noBatch`). Before that, batched copies of whole chunks were frustum-culled mid-flight and their source meshes were moved to a hidden layer, so blocks vanished. That was the city dropout seen while approaching the house.
- **Interior cull.** `src/cinematic/opening-interior-cull.js` hides only meshes that lie entirely inside the bedroom volume, and only while the camera is outdoors with the window out of view. It replaces the old ancestor-sibling hiding, which also hid the sky, the city and the traffic. That was the plum/black frame at about 14 s.
- **City detail.** The city switches to `full` detail only during the flight states. It switches back to `window` (far props trimmed) at `BED_REVEAL`. The far plane is 420 m outdoors and goes back to 170 m inside.
- **Bird.** The bird is one 1.4k-triangle skinned mesh with one material and a 256² texture.

## Quest 3 status

The heaviest stretch is HOUSE_APPROACH → WINDOW_LANDING, at about 257 draw calls and 620k triangles per eye-view. That's where the full city and the furnished bedroom behind the open window are both in view. It is within what Quest 3 handles at 72 Hz with `framebufferScale .8` and foveation 2, but it is the shot to watch on hardware. If it drops frames, these options cut the most:

- Use `window` detail for the far chunks during BRAKING/WINDOW_LANDING. Only the street around the house is seen.
- Cull bedroom props that aren't visible through the window opening, with a portal-frustum test instead of the whole-window box.

**Not yet measured on a real Quest 3.** Validation on hardware is pending.
