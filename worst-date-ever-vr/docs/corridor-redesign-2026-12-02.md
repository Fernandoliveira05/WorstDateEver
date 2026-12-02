# Corridor redesign — 2026-12-02

Reference used: `/tmp/claude-1000/-home-archvarius/02c88773-635b-489b-b977-cd901ee2a013/scratchpad/corridor-reference.png`
(a long, narrow, nearly black basement/prison corridor: red-brown grimy brick,
damp concrete floor, low concrete ceiling, sparse caged lamps, heavy doors and a
far end that disappears into darkness).

The corridor monster and the date/candy effects were being changed by another
agent in parallel. This work does not touch `src/corridor-creature-model.js`,
`src/corridor-creature.mjs`, the creature block in `src/bedroom-upgrade.js`,
`src/date/candy-effects.mjs` or `src/candies.mjs`.

## Files

| File | Change |
| --- | --- |
| `src/corridor-layout.js` | New pure layout data + collision/overlap predicates (`corridorContains`, `atCandyMachine`, door frames, leaves, knobs, lamps, pipes, signs, decals, puddles, debris, shop). |
| `src/corridor-shell.js` | New corridor shell builder: merged brick/concrete geometry, fake-light shader, caged lamps, flicker, pipes/conduit, heavy doors and rattle animation. |
| `src/bedroom-upgrade.js` | Replaced the old corridor geometry block with `buildCorridorShell`; wired shell tick/reduced effects, layout predicates and the new candy shop. The creature block is untouched. |
| `src/corridor-candy-shop.js` | Rebuilt the vending machine as a dark, grimy cabinet with a dim backlit display, coin mech, keypad and tray. All candy ids/behaviour/colliders preserved. |
| `src/main.js` | Added `sound.lockedRattle(offset)` (spatialised metallic clunk + rattle), a faint corridor lamp buzz, knob rattle wiring, side-aware haptics and fingertip side propagation. |
| `public/assets/bedroom/corridor/` | 12 CC0 WebP texture maps + `ATTRIBUTION.md`. |
| `tests/corridor-layout.test.mjs` | New headless layout/alignment/interaction tests. |
| `docs/corridor-redesign-2026-12-02.md` | This document. |

## Geometry and layout

The corridor keeps the existing walkable coordinates:

- vestibule: `x = -2.29 … -0.805`, `z = 3.34 … 5.705`
- long hall: `x = -11.68 … -2.29`, `z = 4.375 … 5.705`
- floor `y = 0.002`, ceiling `y = 2.47`
- candy machine against the far wall at `x ≈ -11.42`

`corridorContains` and `atCandyMachine` moved into `src/corridor-layout.js` with
the same bounds as before, so locomotion, night-time corridor activation and
the shop proximity check behave exactly as before.

The shell is built from merged boxes:

- brick side/end/vestibule walls (one draw call)
- wet concrete floor (one) and low concrete ceiling (one)
- baseboards split around every door frame (one merged mesh)
- ceiling pipes + hangers, wall conduit + junction boxes, iron (merged)
- caged lamp metal (one merged mesh) and three individual bulbs
- door frames merged per finish; each leaf/animated handle is separate
- signs, grime decals, puddles, drain and rubble

Measured at a mid-corridor viewpoint: 177 total scene draw calls, corridor
subtree ≈ 24.6k triangles, 3 corridor point lights, 89 scene textures.

## Visual treatment

`src/corridor-shell.js` uses a small custom `ShaderMaterial` for every static
corridor surface (walls, floor, ceiling, trim, doors, frames, knobs, machine
body). It projects the albedo/normal/roughness maps in world space (so merged
boxes do not stretch or seam), perturbs the normal with the mortar normal map,
and evaluates three analytic lamp pools. A camera-distance exponential fade
multiplies the result, so the far end really fades to black instead of showing a
lit wall. The shell ignores bedroom lights, which keeps the corridor darker
than the old fake-shader version while retaining brick/floor detail near lamps.

- Albedo/normal/roughness: 768 px albedo, 512 px detail maps, WebP.
- Wet floor: low roughness scale plus specular term, two additive puddle decals.
- Grime: four merged wall stains + procedural canvas grime.
- Signs: two rusted enamel signs (`SUBSOLO 2 / SEM SAÍDA`, `CUIDADO / PISO MOLHADO`).
- Ceiling dressing: two pipe runs, hangers, conduit and junction boxes.
- Doors: one barred cell door, three green peeling metal doors, two rusted
  metal leaves in green frames (six working knobs).
- Floor dressing: drain grate, brick rubble, puddles.

## Darkness, lamps and flicker

There are three caged ceiling lamps (x ≈ -3.25, -7.05, -10.35):

- two real `PointLight`s (near and middle), no shadows;
- one far lamp is emissive/fake-lit only (the machine has its own lamp);
- all three also feed the analytic shell pools.

Each lamp has an irregular flicker state machine. At random intervals a lamp
drops out for 0.10–0.60 s (with a fast stutter inside the cut), otherwise it
wanders within a few percent. Reduced-effects mode cuts the burst probability
and never lets a lamp fall below 62 % brightness.

`main.js` adds a very quiet 120 Hz filtered-saw buzz routed through the corridor
ambience bus, with its gain following the average lamp level, and exposes
`sound.buzz(level)`.

## Door knobs

Every corridor door has a brass knob plate + handle merged into one grabbable
mesh. It uses the same grip/touch plumbing as the bedroom door handle:

- controller ray: `userData.lockedDoorSide` makes the knob a pick target;
  `main.js` calls `tryCorridorLatch(handle, side)`.
- bare hand: `upgrade.touchLockedDoor` uses `crossesButtonFace` on the knob; the
  fingertip side is now passed through `contactBedroom`. Closing the hand within
  11.5 cm of a knob also triggers it through `upgrade.nearestLockedKnob`, so a
  palm grip works like the bedroom handle even though the knob is part of the
  animated door rather than a loose physics prop.
- On trigger the knob/handle rotates ≈ 19°, the door leaf nudges ≈ 1.2 cm and
  ≈ 1.1° around its hinge, then both spring back over ~0.6 s.
- `sound.lockedRattle(offset)` plays a low metallic clunk plus four filtered
  noise rattles and a short ringing tail, panned/spatialised like the bedroom
  latch. A 0.16 haptic pulse fires on the touching controller.
- The door never opens and the 0.5 s cooldown prevents audio stacking.

## Candy machine

The rebuilt machine keeps all ids and behaviour:

- `Doces da madrugada` group, candy buttons with `userData.shopAction`,
  `candy-<id>` props in `data.props`, tray colliders, `shop.touch` selection and
  `setReduced`.
- New cabinet: dark green enamelled steel, rust bands, coin plate/slot, keypad,
  lower tray with lip and “RETIRE O DOCE” label, top enamel sign.
- Display: one menu atlas split across four candy rows, a dim warm backlight
  that flickers slowly, a translucent glass pane and one soft amber point light.
  Reduced effects lowers the light and stops the deep flicker dips.
- The body sits 6 mm off the end wall and its feet touch the floor (`y = floorY`).
- Candy props now rest on the tray shelf at local `y = 0.626`.

## Alignment / z-fighting

- Structural boxes stop at exact inner faces; floor/ceiling meet walls
  edge-to-edge, never sharing a visible plane.
- Door frames sit 4 mm proud of the brick. Leaves sit 6 mm off the wall and
  recessed inside the frame; knob plates sit 1 mm off the leaf.
- Signs sit 4 mm off the wall; grime decals 6 mm; baseboards 1.5 mm; conduit 1 mm.
- Baseboards are generated as segments around door frames, so they never enter a
  frame. Junction boxes were lifted above the conduit; debris was moved clear of
  the door frames; decals were lifted above the baseboard height.
- `tests/corridor-layout.test.mjs` builds the same descriptors and asserts:
  no wall-mounted decor intersects a frame, no two decor boxes overlap, all
  frames/leaves/knobs sit proud of the wall, knobs do not poke through frames,
  pipes/lamps stay in the envelope, and the shop back is 6 mm off the end wall.
- The shell is also assembled headlessly to check that untouched doors animate
  to finite positions (a `sin(Infinity)` bug was caught this way), that every
  knob is detected by `crossesButtonFace`, and that the shell stays under 80
  meshes.

## Textures and licences

All from ambientCG, CC0 1.0, resized/downconverted to WebP (≈ 484 KB total).
Details are in `public/assets/bedroom/corridor/ATTRIBUTION.md`:

- Bricks 097 — brick albedo/normal/roughness
- Concrete 035 — floor/ceiling/trim albedo/normal/roughness
- Painted Metal 006 — green peeling doors/frames
- Metal 021 — rusted doors, bars, pipes, conduit

## Verification

- `npm test`: 328 tests, 328 pass, 0 fail (includes 8 new corridor tests).
- `npm run build`: success (Vite 7.3.8; only the pre-existing chunk-size warning).
- Headless Chromium + SwiftShader screenshots (1600×900):
  - `corridor-after-entrance.png`
  - `corridor-after-hall.png`
  - `corridor-after-door.png`
  - `corridor-after-cell.png`
  - `corridor-after-machine.png`
  - `corridor-after-from-bedroom.png` (camera behind the closed bedroom door;
    useful as a door/QA reference, not a corridor view)
  - `corridor-after-tray.png` (dispensed Paçoca resting on the tray)
  - `corridor-after-knob.png` (brass knob close-up)

All screenshots are in
`/tmp/claude-1000/-home-archvarius/02c88773-635b-489b-b977-cd901ee2a013/scratchpad/`.

## Notes / left undone

- The corridor light fade is camera-distance based, so the vending machine is a
  dim beacon from the entrance and resolves as you approach; this is intentional.
- No shadows are cast by corridor lamps.
- The creature and candy-effect changes from the parallel agent are deliberately
  untouched; the corridor shell includes the hidden creature group only through
  the existing `corridor.add(creature)` flow.
