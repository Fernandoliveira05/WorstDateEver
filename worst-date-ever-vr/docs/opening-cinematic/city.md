# Opening cinematic: the city (workstream A)

The bedroom now sits inside a neighbourhood called Rua das Acácias. It is a
small stylized Brazilian district with five streets, four junctions and
sixteen blocks. The far skyline is built from low-detail towers. The same city
serves three uses:

- the view through the bedroom window;
- the opening flight;
- any later exterior scene (exploration, picnic).

The city origin is the bedroom origin, in game metres: x points east, y up, and
z toward the street in front of the window. The player's house is built around
the exported room, and its street window is open.

## Files

| Path | What |
|---|---|
| `public/assets/city/city.glb` | Static city (dense density pass). 23 meshes (48 m chunks with buildings, walls, paving, sheds and rooftop clutter, plus streets and ground), 228 k triangles, 3.05 MB (meshopt). |
| `public/assets/city/city-instances.glb` + `city-instances.json` | 10 instanced prototypes (trees, utility/lamp posts, bins, water tanks, AC units, antennas, parked car; 2.8 k prototype triangles) and their `[x,y,z,yaw,scale,r,g,b]` transforms (545 instances). 0.09 MB + 27 KB. |
| `public/assets/city/city-vehicles.glb` | 9 vehicle models plus one unit wheel. Front is +z; `extras` hold length, width, wheel radius and wheel positions. |
| `public/assets/city/city-roads.json` | Street graph: nodes, streets, width, speed, lane offset, routing `weight`, levels and the player's lot. |
| `public/assets/city/city-bounds.json` | Footprint of every placed element (1,223), used for clearance checks and boundary collision checks. |
| `public/assets/city/city-anchors.json` | Opening anchors, flight route and sidewalk walks (generated). |
| `public/assets/city/bedroom-window.json` | Window opening and exterior sill, derived from the room colliders (generated). |
| `public/assets/city/ATTRIBUTION.md` | Sources and licences. |
| `src/city/city.js` | `loadCity()` / `fetchCityAssets()`: the modular loader. |
| `src/city/city-roads.mjs` | Lane graph: right-hand lanes, junction connectors, conflicts, spawns and sinks. |
| `src/city/city-traffic-core.mjs` | Pure, deterministic traffic simulation (IDM following, junction reservations). |
| `src/city/city-traffic.js` | Instanced rendering of the simulation: bodies, wheels and blob shadows. |
| `src/city/city-materials.js` | One shared, analytically lit city material with presets for times 0, 1 and 2. |
| `src/city/city-lod.js` | `window` / `full` detail. `window` prunes small far static pieces and instanced dressing (size + bedroom-view cone) for the bedroom view. |
| `src/city/city-instances.mjs` / `.js` | Pure transform/tint/reorder helpers and the `THREE.InstancedMesh` builder for the instanced city assets. |
| `src/city/city-impostors.mjs` / `.js` | Pure distant-neighbourhood impostor ring generator and its one-draw-call mesh (shares the city material/haze). |
| `src/city/city-route.mjs` | Catmull-Rom route sampling and box clearance. |
| `src/city/bedroom-window.mjs` | Finds the street window in `scene.json` colliders and computes the exterior sill. |
| `src/bedroom-street.js` | Bedroom integration: hides the old street and attaches the city. |
| `city-preview.html`, `src/city/city-preview.js` | Standalone preview with traffic, route and anchors. |
| `tools/city/*` | Build, optimize, anchors, window extraction, screenshot and `unpack-glb.mjs` (meshopt source -> plain GLB for Blender) scripts. |
| `tests/city-traffic.test.mjs` | Lane graph, traffic safety, anchors, window extractor and LOD tests. |
| `tests/city-density.test.mjs` | Instancing helpers, window instance pruning, impostor ring coverage/route clearance, built density data and footprint non-overlap audit. |

## Pipeline

```sh
node tools/city/window-anchors.mjs     # bedroom colliders -> bedroom-window.json
blender --factory-startup -b assets/source/scenarios/bar-de-rua.blend --python tools/city/build-city.py
node tools/city/optimize-city.mjs      # city.glb + vehicles + instances (weld, quantize city, meshopt, webp 512)
node tools/city/anchors.mjs            # city-anchors.json + validation (--check: validate only)
npm run assets:ensure -- public/assets/city/city.glb public/assets/city/city-vehicles.glb public/assets/city/city-instances.glb  # lossless manifest
npx vite --port 5181                   # then http://localhost:5181/city-preview.html
node tools/city/shoot.mjs <dir> name=query ...     # preview screenshots
node tools/city/game-window.mjs <dir>              # real game, looking out of the window
```

After moving or resizing the bedroom window, run the steps in this order:

1. `window-anchors.mjs`
2. `build-city.py`, so the house shell and sill follow the window
3. `optimize-city.mjs`
4. `anchors.mjs`

## Loader API

```js
import { loadCity } from './city/city.js';
const city = await loadCity(THREE, { loader });   // or { assets: await fetchCityAssets(loader) }
scene.add(city.group);
city.tick(dt);                 // traffic (allocation-free)
city.setTime(0 | 1 | 2);       // golden afternoon / day / night (lit windows and headlights glow at night)
await city.setDetail('full');  // 'window' in the bedroom; 'full' for the flight
city.anchors['opening.window_landing'];   // anchors indexed by id
city.traffic.sim.poses;        // Float32Array [x, z, yaw, wheel] per vehicle
city.walks;                    // sidewalk lines for ambient walkers
```

In the bedroom, `dressBedroomStreet` does the wiring:

- it detaches the old `street_*` meshes, cars, signals, house panes, shop
  glass, lamp halos, mountains and lamp fixtures;
- it adds `city.group` under `Exterior effects`, so the city follows the
  window-visibility culling and stays out of static batching and street LOD;
- it sets `window` detail.

`?legacyStreet` keeps the old street for A/B comparisons.

The scenery reads `root.userData.city`. When the city is present:

- it skips the old mountains and cars;
- it keeps the city out of the mirror pass;
- it ticks traffic only while the exterior is visible;
- it routes the two walkers along the city sidewalks;
- it lifts the clouds above the rooftops.

The cinematic should call `city.setDetail('full')` before the flight and
`'window'` after the wake-up. Its camera `far` needs about 200 m, because the
bedroom camera uses 170.

## Anchors (`city-anchors.json`)

| id | Value |
|---|---|
| `opening.city_start` | Camera at (66, 31, 86) looking at (9.2, 2, 10), fov 55. |
| `opening.bird_follow_start` | Chase camera at (54.5, 24.4, 86.4) looking at the route start (52, 21, 80). |
| `opening.bird_pov_start` | (40.2, 10.1, 39.6), facing down Avenida Brasil, route s = 43.3. |
| `opening.flight_route` | 113 m, 228 samples every ~0.5 m, with tangents and 14 control points. |
| `opening.house_approach` | (6.85, 3.84, 9.60), route s = 102.6. |
| `opening.window_exterior` | Camera at (1.39, 1.71, 5.22) looking in at the sill. |
| `opening.window_landing` | Sill top (1.235, 1.032, 3.687). Normal [0,0,1], up [0,1,0], facing [0,0,-1]. Width 1.83, depth 0.375. Opening x 0.42–2.05, y 1.02–2.19. |
| `city.walk.acacias_north` / `_south` | Pedestrian lines on both sidewalks. |

The flight route has six named segments:

| Segment | Arc length (m) | What happens |
|---|---|---|
| `rooftops` | 0–39.3 | Starts at 21 m, north-east of the avenue. |
| `avenue-descent` | 39.3–67.2 | Descends to about 5 m over Avenida Brasil. |
| `turn` | 67.2–75.7 | The one left turn at the C4 junction. |
| `street-low` | 75.7–102.6 | About 4.4 m over the westbound lane of Rua das Acácias. |
| `house-approach` | 102.6–111.5 | Over the sidewalk and the front wall. |
| `landing` | 111.5–113 | Straight in, within the window span. |

`anchors.mjs` validates the route against `city-bounds.json`:

- Clearance is at least 1.12 m (closest: the front wall).
- The landing flare keeps 1.40 m from anything except the house.
- The route stays at least 2.5 m above the ground.

It also runs the traffic with the `loadCity` defaults (22 cars, seed 7, 25 s
warm-up). A car is under the low pass 58 % of a 90 s window, and no roof comes
within 1 m of the bird. The test suite re-runs this validation with `--check`.

## Traffic

The lane graph is built from `city-roads.json` and drives on the right:

- Lanes stop short of each junction.
- Quadratic connectors give straight, left and right movements (no U-turns).
- Two connectors conflict when their curves pass within 2.4 m of each other.
- City-edge nodes are spawns and sinks.

The simulation works as follows:

- Cars follow each other with the Intelligent Driver Model.
- They slow down for turns, using a braking-distance limit.
- A car enters a junction only when no conflicting connector is reserved and
  the exit lane has room. The reservation is held until the tail clears.
- Leaving cars respawn at a free spawn.
- Routing is weighted by street `weight`: the player's street ×3 and the avenue ×2.
- Poses come from axle positions, so buses cut corners realistically.

`tests/city-traffic.test.mjs` checks:

- there are no footprint overlaps (oriented rectangles) over 10 simulated minutes;
- every movement type is used and cars respawn;
- there is no gridlock and no speeding;
- results are deterministic for a given seed.

The traffic was also stress-tested with 26–28 cars on several seeds.

Rendering uses one `InstancedMesh` per model plus one for wheels and one for
blob shadows. Matrices are written from preallocated scratch objects.

## Density pass (blocks, instancing, impostor ring, boundaries)

The original grid left empty green block cores and a sparse skyline. The city
is now a continuous neighbourhood from street level, the bedroom window and the
opening flight:

- **Blocks.** Corners are flush with both street lines; frontage fill leaves
  4 cm seams (no coplanar faces) and closes leftovers with narrow procedural
  houses/garages and frontage walls. Every block core is filled with back lots
  around a paved central alley: two rows of small sobrados/casas (hip, gable and
  flat laje roofs) on full blocks, one row on shallow outer blocks. Interior
  lots mix houses, walled courtyards with gates/hedges/trees/ground tanks and
  driveways with parked cars. Alleys connect to the street through a 3 m gap on
  an x-side frontage, with paving slabs. Backyard pockets get trees, sheds,
  quintal walls, paving patches and occasional parked cars. Outer (city-boundary)
  sides are a continuous inward-facing row mixing low-detail towers, team
  sobrados, small houses, Kenney apartments and a few skyscrapers.
- **Corners/roofs.** Flat roofs carry instanced blue caixas d'água (106), AC
  units (112) and antennas (20) at computed roof heights; small houses add
  laje parapets, lit windows and shutters. Counts in `city-bounds.json`:
  352 buildings + 97 skyline structures (was 170 + 28), 186 walls, 37 parked
  cars, 29 bins, 177 trees.
- **GPU instancing.** Trees (177: 105 oak, 46 ipê, 26 palm), utility poles (35),
  lamps (29), bins (29), water tanks, AC units, antennas and parked cars are
  exported as 10 prototypes in `city-instances.glb` with transforms in
  `city-instances.json` (`[x,y,z,yaw,scale,r,g,b]`). `city-instances.js` builds
  one `THREE.InstancedMesh` per prototype (instanced colours for cars/tree
  variation), 545 instances / 137,993 triangles total. Tree canopies are centred
  on their trunk pivots so rotation/bounds match the visible geometry.
- **LOD/HLOD.** The 48 m chunk merge remains the static spatial HLOD; the
  existing per-piece `minimumPieceSize` pruning was extended to instanced assets
  plus a generous bedroom-window view cone (`WINDOW_INSTANCE_VIEW`). In `window`
  detail 92 of 545 instances (28.7 k of 138 k instance triangles) survive, and a
  window-view city frame is 156 k triangles vs 297 k at full detail. Full-flight
  frames remain full detail (~382 k triangles city-only including horizon).
- **Impostor ring.** `city-impostors.mjs` generates a deterministic ~418-building
  low-poly background neighbourhood in the 60 m ground margin beyond the
  playable blocks: 12,374 triangles in one draw call, vertex-coloured facades
  with window strips (some glow at night through vertex alpha), varied flat / hip
  / gable roofs and roof tanks, blocks separated by streets that continue the
  existing street grid, and ground slabs covering the 16 m clearance margin.
  It shares the city material/shader with distance haze, sits outside the
  playable bounds + 16 m ring, and the northern strip under the opening route is
  height-capped (< 15.5 m, > 8 m route clearance). One impostor draw call + 10
  instanced draws replace any per-chunk far LOD geometry.
- **Bounds / no clipping.** Every instanced prototype stores its exact local
  geometry footprint (`fb`); placement checks reject overlapping footprints and
  route clearance. Trees are placed only if their full rotated canopy footprint
  (with margin) is clear of buildings, walls, sheds, cars, poles, lamps, street
  furniture, roof bounds and other trees; the same applies to courtyard trees,
  driveway cars, ground tanks, benches, kiosks and frontage walls. The
  round-up also fixed pre-existing overlaps (bench/kiosk/lamp/facade, shed roof
  overhang, yard walls vs edge skyline). `tests/city-density.test.mjs` audits
  `city-bounds.json` and fails on any tree/car/wall/building/prop footprint
  overlap.
- **No z-fighting.** Paving is 18 mm above the lot surface, impostor slabs are
  20/45 mm above the city ground, wall caps overlap volumes instead of stacking
  coplanar faces, building seams are 4 cm, and roof equipment sits on the
  computed roof slab height.

## Performance

Measured in headless Chromium with a 1280×720 view. A Quest renders two views;
no Quest headset was available for this pass. Budgets: city triangles ≤ 1.6×
baseline, draw calls ≤ ~+30 %.

### Before / after (city assets)

| Metric | Before | After | Ratio |
|---|---|---|---|
| `city.glb` size / meshes / triangles | 3.31 MB / 23 / 258,406 | 3.05 MB / 23 / 227,956 | 0.92× size, 0.88× tris |
| `city-instances.glb` + `.json` | — | 0.09 MB + 27 KB, 10 prototypes, 545 instances (137,993 tris) | — |
| `city-vehicles.glb` | 0.11 MB / 10 meshes / 3,960 tris | unchanged | — |
| Impostor ring | — | 12,374 tris, 1 mesh / 1 draw call | — |
| Horizon skirt | 3,241 tris | 3,241 tris | — |
| Total rendered city (full detail, statics + instances + impostor + horizon) | 261,647 tris | 381,564 tris | **1.46×** (budget 1.6×) |
| City-only draw calls (max) | 24 | 35 | +11 (10 instanced prototypes + 1 impostor) |
| `city-bounds.json` footprints | 418 | 1,223 | 2.93× |

Window detail (city-only, from the bedroom window viewpoint): **156,388
triangles / 28 draw calls** vs 297,014 / 28 at full detail; 92/545 instances
(28,722/137,993 tris). Full-detail city-only frames: aerial/start/high 381,564
tris / 35 calls, street 313,557 / 30, avenue 320,287 / 30.

Opening cinematic capture (`tools/opening-qa/capture-full.mjs`, full scene):
`CITY_ESTABLISHING` 203 draw calls / 633,270 tris vs 161 / 570,932 before
(**+26 % draw calls, +11 % triangles**); `BIRD_FOLLOW` 203 / 633,270 vs
159 / 570,932; `CITY_DESCENT` 198 / 581,419 vs 154 / 493,233. `capture-full.mjs`
reports 0 camera-clearance violations (3,750 samples), no camera jumps, no page
or console errors.

### Bedroom window (real game, headless 1280×720)

| View | Before calls / tri | After calls / tri |
|---|---|---|
| Looking out (day) | 112 / 302,344 | 123 / 310,979 (+9.8 % calls, +2.9 % tris) |
| Wide (room and window) | 135 / 360,480 | 145 / 354,867 (+7.4 % calls, −1.6 % tris) |
| Down to the street | 71 / 276,170 | 82 / 284,805 (+15.5 % calls, +3.1 % tris) |
| Night | 134 / 309,944 | 123 / 314,995 (−8.2 % calls, +1.6 % tris) |

- The city still costs no lights: everything is a shared `MeshBasicMaterial`
  with the analytical lighting/fog shader; impostors reuse the same program.
- Instanced prototypes are one draw call each and not frustum-culled per
  instance in `full` detail; `window` detail drops off-cone/far instances.
- The full-detail visible instance triangle load is 137,993 (mostly 177
  full-detail trees at 531–962 tris each, kept un-decimated so their sampled
  vertex colours stay clean/hue-correct).
- Bedroom view triangle counts stay within ~3 % of the old street baseline while
  the full-flight city is 1.46× (under the 1.6× budget) and overall draw calls
  stay within +30 %.

## Horizon (fog, hills, outer ground)

The map stops at the ±146 m ground square (blocks at ±95 m), but the flight
starts 136 m out and the player can look anywhere. Four cheap pieces hide the
edge, from the bedroom window as well as during the flight:

- **Sky follows the eye.** During the opening outdoor flight the city shows a
  park-style sky globe: the same shader as `src/date/park-sky.js` on a 16×8
  sphere (~224 triangles, one draw call, no textures), re-centred on the
  rendering camera and sized to its far plane in `onBeforeRender`
  (`src/sky-globe.js`, `src/city/city-sky.js`). The 12-triangle `GoldenSky` box
  remains for the bedroom's day/night cycle; the opening hides it and restores
  it when the flight ends. The opening fog/haze match the park sky's warm
  horizon.
- **City fog** (`src/city/city-materials.js`). The city shader already had a
  soft haze. It now also fades to the sky's horizon colour for that time of day
  (`content/shared/sky.json` horizon: golden, day or night) between `fogNear` and
  `fogFar` (about 105–245 m). Both terms use the radial eye distance,
  interpolated from the view-space position, so nothing swims when the head
  turns. Only city materials are fogged; `scene.fog` stays off, so the bedroom
  and the phone are untouched. `setTime(0|1|2)` restyles it with the rest.
- **Impostor neighbourhood** (`src/city/city-impostors.mjs` / `.js`): one
  opaque vertex-coloured draw call (~12.4 k triangles) fills the 60 m ground
  margin around the playable blocks with ~418 low-poly background buildings
  (flat/hip/gable roofs, window strips, roof tanks) arranged along continued
  street corridors and height-capped under the opening route. It uses the shared
  city material (haze + night glow via vertex alpha).
- **Horizon skirt** (`src/city/city-horizon.mjs` geometry,
  `city-horizon.js` mesh): ~3.2k flat-shaded, vertex-coloured triangles in
  **one opaque draw call**, with no shadows and no transparency:
  - an outer ground ring that starts exactly on the city ground's square
    edge (shared edge, no overlap) and runs to 460 m, in the city ground's
    colour;
  - a low green foothill ring (r ≈ 300 m, segments 28);
  - clustered low-poly alpine mountains (r ≈ 366 m, 26–82 m high): 18 main
    peaks (12 sides, 5 tiers) with smaller companion peaks (9 sides, 4 tiers),
    each an irregular faceted cone with a leaning summit, spur/gully side
    jitter and per-face dark slate, rose, ochre or warm-white/lavender snow
    colours, around the route centre (20, 35). Height-based horizon fog
    dissolves the feet and foothills into the park sky's horizon colour while
    leaving the crests as soft silhouettes.

  The `CITY_HORIZON` shader path squeezes vertices that lie past 86 % of the
  camera's far plane back along their view ray. That keeps the same pixels, the
  same depth order and nothing clipped, at 170 m in the bedroom and 420 m in
  the flight. Ridge feet melt into the fog while the crests keep a hazy
  silhouette.
- No clouds were added; the existing window clouds still drift above the
  rooftops.

All of it is procedural, with no third-party asset. The QA script is
`tools/opening-qa/horizon-shots.mjs`; evidence is in
`docs/opening-cinematic/evidence/horizon/` and costs are in `perf.md`.

## Evidence

`docs/opening-cinematic/evidence/city-density/` contains the density pass
screenshots (`aerial-80m.png`, `opening-start.png`, `street-acacias.png`,
`street-ipe.png`, `street-jacaranda.png`, `street-avenue.png`, plus
`game-window-*.png` from the real game) and `capture-full-report.json`.

`docs/opening-cinematic/evidence/city/` contains:

- **`01`–`08`:** the opening anchors and points along the route.
- **`09`:** a route overview.
- **`10`–`14`:** street level, the bus stop, night, and day.
- **`15`:** window detail in the preview.
- **`game-window-*`:** the real game looking out of the window, day and night.

## Known gaps

- **Draw calls / LOD:** The 48 m merged chunks are not split by distance band
  (far chunks are all-or-nothing for draw calls; `window` prunes triangles).
  Instanced assets add 10 fixed draw calls and the impostor ring 1; `full`
  detail draws all 545 instances (no per-instance frustum culling), while
  `window` detail drops off-cone/far ones. A true per-block far-mesh HLOD was
  not added; the impostor ring closes the far skyline instead.
- **Quest device performance:** only headless Chromium was measured; stereo
  Quest frame rate/overdraw of the denser blocks and 177 full-detail instanced
  trees still needs a headset pass.
- **Building interiors:** None of the buildings has an interior, and nothing
  stops the camera from entering them.
- **Traffic lights:** There is no traffic-light phase. Junctions work by
  reservation, and the semaphore props are decoration.
- **Pedestrians:** Only the two existing bedroom walkers are used. There is no
  crowd system.
- **Small birds:** The scenery's small window birds (`wde_231`…) still fly
  near the low pass. The cinematic may want to hide them.
