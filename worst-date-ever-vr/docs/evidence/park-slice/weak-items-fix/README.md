# Park slice weak items (VISUAL-QA §4/5/7/10) — measured before/after

Camera / seat used for all projected sizes: player eye `[0, 0.96, 0.72]`,
seated `Head` bone `[-0.0028, 0.7226, -0.6530]` (live park date, Roxo),
camera FOV **80°** (`scene.camera.fov = 80`), 1280×720, aspect 16:9,
focal length **429.03 px**, forward `[0, -0.2055, -0.9787]`.

## 1. Dizzy spirals (`src/date/hit-vfx.js`)

Sprite material colour / opacity and nominal world size (before pulse ±8 %):

| | before | after | ratio |
|---|---|---|---|
| spiral sprite world size, severity .55 | 0.1480 m | **0.3349 m** | **2.26×** |
| spiral sprite world size, severity 1.0 | 0.1579 m | **0.3574 m** | **2.26×** |
| opacity, severity .55 | 0.7275 | **0.9010** | 1.24× |
| opacity, severity 1.0 | 0.9300 | **1.0000** | 1.08× |
| colour | `#ffd25a` (255, 210, 90) | **`#ff8c1c` (255, 140, 28)** | more saturated |
| projected pixels per sprite, severity .55 | 42.43–55.08 px (avg 48.62) | **94.96–128.23 px (avg 111.29)** | 2.29× |
| projected pixels per sprite, severity 1.0 | 43.47–56.32 px (avg 51.96) | **96.32–130.44 px (avg 119.03)** | 2.29× |

Spiral texture stroke widened (`0.050 + 0.030·phase` → `0.075 + 0.035·phase`),
core alpha `.65` → `.85`; ring radius raised from `.24` max to `.307` + `.035·level`,
sprite height offset above the hair raised so the larger icons clear it.
Measured live with the real seated Roxo rig and the real `scene.camera`.

## 2. Head redness / cheek blush (`src/date/hit-vfx.js`)

Measured peak over a 2 s `update(0.005)` loop at strength 1 on the real rig:

| | before | after |
|---|---|---|
| peak material opacity | **0.6000** | **0.8800** |
| peak colour | `#ff2f22` (255, 47, 34) | `#ff2f22` (unchanged) |
| quad scale (localized patch) | 0.22 m (same max) | 0.22 m |

Only `HEAD_BLUSH.opacityScale` changed (`.60 → .88`). Face rig expressions,
hit detection and the reaction state machine were not touched. At a .9-strength
hit the sampled capture frame rose from ~0.406 to ~0.595 opacity.

## 3. Joggers in the seated view (`src/date/npc-traffic.mjs`, `src/date/venue.js`, `content/shared/park-layout.json`)

The second jogger (Tiago, existing adult model) now runs the authored foreground
lawn circuit `parkJoggerCircuit`; the first jogger (Topete) stays on the track
lane. Player seat XZ `[0, 0.72]`, forward `-Z`, date XZ `[0, -0.66]`.

Route points (`[x, y, z]`, closed):

```json
[[6.5,0,-7.7],[6.005,0,-6.896],[4.596,0,-6.215],[2.487,0,-5.76],[0,0,-5.6],
 [-2.487,0,-5.76],[-4.596,0,-6.215],[-6.005,0,-6.896],[-6.5,0,-7.7],
 [-6.005,0,-8.504],[-4.596,0,-9.185],[-2.487,0,-9.64],[0,0,-9.8],
 [2.487,0,-9.64],[4.596,0,-9.185],[6.005,0,-8.504],[6.5,0,-7.7]]
```

Computed from the player seat (sample step 0.05 m, closed loop):

- closest in-view point: **`[0, 0, -5.6]`**, **angle 0.0°**, **distance 6.32 m**
- whole loop: angle **−38.25° … +38.25°**, distance **6.32 … 11.01 m**
- closest approach to the date: **4.94 m**; to the player seat: **6.32 m**
- blanket clearance: **4.60 m**; nearest static collider clearance: **1.08 m**
- lap length **28.635 m** at 3 m/s → **9.545 s** per lap (well inside 40 s);
  every 1/30 s sample of the loop is inside ±40° and 6–25 m
- live render-diff pixels from the seat camera (960×540, joggers hidden vs shown,
  9 samples over 40 s): before 0 px at 3/9 samples, max 407 px; after >0 px at
  all 9 samples, 35–1827 px.

No child models or child anchors were added; the existing “no children” park
ambience test remains green.

## 4. Crate resting height (`src/date/scene-profile-runtime.js`)

The crate's authored collider was a 5 mm base slab
`[0.27038, 0.005, 0.2727]` at local `y = -0.0525`. The container pass reused
that slab's dimensions for `hollowBoxShapes` with wall thickness `.006`, making
wall height `.005 − .006 = −0.001 m` and centering a 5 mm shell at the slab.
Fixed: hollow containers whose authored shape is a base proxy now use the full
prop `size` `[0.28165, 0.11, 0.28406]` (thickness `.00825`, floor + 4 walls
spanning local `y = ±0.055`) centered on the body origin; full-box authored
colliders (including the existing bucket test) keep their previous bounds.

Cannon-es drop onto the real `[60, .1, 60] @ [0, -.05, -2]` grass lawn, upside
down (the failing pose), 1/72 s steps:

| | before | after |
|---|---|---|
| body origin y at rest | **−0.04903 m** | **+0.05499 m** |
| visual box bottom y | **−0.10404 m** | **−0.00001 m** |
| error vs grass top y = 0 | −104.04 mm | **−0.01 mm** |

All orientations tested in `tests/park-crate-rest.test.mjs` (upright,
upside-down, on side, tilted, thrown) rest with visual bottom error
**≤ 0.01 mm** (inside the required ±5 mm).

## Tests

New: `tests/park-joggers-view.test.mjs` (3 tests), `tests/park-crate-rest.test.mjs`
(3 tests), plus 2 hit-VFX assertions in `tests/hit-vfx.test.mjs` (updated the
QA-run-2 blush cap to the new .88 peak).
`node --test tests/*.test.mjs` from `worst-date-ever-vr/`:
**1160 pass, 0 fail, 1 skip** (branch baseline before these edits: 1152 pass,
0 fail, 1 skip; +8 tests).
