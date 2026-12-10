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
| `public/assets/city/city.glb` | Static city. 23 meshes (one per 48 m chunk, plus streets and ground), 258 k triangles, 3.4 MB (meshopt). |
| `public/assets/city/city-vehicles.glb` | 9 vehicle models plus one unit wheel. Front is +z; `extras` hold length, width, wheel radius and wheel positions. |
| `public/assets/city/city-roads.json` | Street graph: nodes, streets, width, speed, lane offset, routing `weight`, levels and the player's lot. |
| `public/assets/city/city-bounds.json` | Footprint of every placed element (418), used for clearance checks. |
| `public/assets/city/city-anchors.json` | Opening anchors, flight route and sidewalk walks (generated). |
| `public/assets/city/bedroom-window.json` | Window opening and exterior sill, derived from the room colliders (generated). |
| `public/assets/city/ATTRIBUTION.md` | Sources and licences. |
| `src/city/city.js` | `loadCity()` / `fetchCityAssets()`: the modular loader. |
| `src/city/city-roads.mjs` | Lane graph: right-hand lanes, junction connectors, conflicts, spawns and sinks. |
| `src/city/city-traffic-core.mjs` | Pure, deterministic traffic simulation (IDM following, junction reservations). |
| `src/city/city-traffic.js` | Instanced rendering of the simulation: bodies, wheels and blob shadows. |
| `src/city/city-materials.js` | One shared, analytically lit city material with presets for times 0, 1 and 2. |
| `src/city/city-lod.js` | `window` / `full` detail. `window` prunes small far pieces for the bedroom view. |
| `src/city/city-route.mjs` | Catmull-Rom route sampling and box clearance. |
| `src/city/bedroom-window.mjs` | Finds the street window in `scene.json` colliders and computes the exterior sill. |
| `src/bedroom-street.js` | Bedroom integration: hides the old street and attaches the city. |
| `city-preview.html`, `src/city/city-preview.js` | Standalone preview with traffic, route and anchors. |
| `tools/city/*` | Build, optimize, anchors, window extraction and screenshot scripts. |
| `tests/city-traffic.test.mjs` | Lane graph, traffic safety, anchors, window extractor and LOD tests. |

## Pipeline

```sh
node tools/city/window-anchors.mjs     # bedroom colliders -> bedroom-window.json
blender --factory-startup -b assets/source/scenarios/bar-de-rua.blend --python tools/city/build-city.py
node tools/city/optimize-city.mjs      # 27 MB -> 3.4 MB (weld, quantize, meshopt, webp 512)
node tools/city/anchors.mjs            # city-anchors.json + validation (--check: validate only)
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

## Performance

Measured in headless Chromium with a 1280×720 view. A Quest renders two views.

| Bedroom view through the window | Old street (`?legacyStreet`) | City |
|---|---|---|
| Looking out (day) | 132 draw calls / 405.8 k tri | 99 / 411.9 k |
| Wide (room and window) | 151 / 448.7 k | 108 / 426.1 k |
| Down to the street | 71 / 303.9 k | 41 / 318.1 k |
| Night | 157 / 412.5 k | 123 / 415.5 k |

- The city costs at most 23 static draw calls plus 11 for traffic. Each chunk
  is frustum-culled.
- It adds no lights: everything is a `MeshBasicMaterial` with the shared
  lighting hook, which needs a handful of shader programs (textured or
  untextured, instanced or not).
- `window` detail prunes 257 k → 222 k triangles in about 0.25 s at load.
- Full-detail flight views draw about 160–260 k city triangles.

## Horizon (fog, hills, outer ground)

The map stops at the ±146 m ground square (blocks at ±95 m), but the flight
starts 136 m out and the player can look anywhere. Four cheap pieces hide the
edge, from the bedroom window as well as during the flight:

- **Sky follows the eye.** The 12-triangle sky box (`GoldenSky`, shaded by view
  direction only) is re-centred on the rendering camera and sized to its far
  plane in `onBeforeRender` (`src/bedroom-scenery.js`, only when the city is
  loaded). Before this, the flight started outside the ±89 m box and saw the
  black clear colour.
- **City fog** (`src/city/city-materials.js`). The city shader already had a
  soft haze. It now also fades to the sky's horizon colour for that time of day
  (`content/shared/sky.json` horizon: golden, day or night) between `fogNear` and
  `fogFar` (about 105–245 m). Both terms use the radial eye distance,
  interpolated from the view-space position, so nothing swims when the head
  turns. Only city materials are fogged; `scene.fog` stays off, so the bedroom
  and the phone are untouched. `setTime(0|1|2)` restyles it with the rest.
- **Horizon skirt** (`src/city/city-horizon.mjs` geometry,
  `city-horizon.js` mesh): about 740 flat-shaded, vertex-coloured triangles in
  **one opaque draw call**, with no shadows and no transparency:
  - an outer ground ring that starts exactly on the city ground's square
    edge (shared edge, no overlap) and runs to 460 m, in the city ground's
    colour;
  - green rolling hills (r ≈ 290 m) and slate ridges (r ≈ 370 m, 34–92 m high)
    around the route centre (20, 35).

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

`docs/opening-cinematic/evidence/city/` contains:

- **`01`–`08`:** the opening anchors and points along the route.
- **`09`:** a route overview.
- **`10`–`14`:** street level, the bus stop, night, and day.
- **`15`:** window detail in the preview.
- **`game-window-*`:** the real game looking out of the window, day and night.

## Known gaps

- **Draw calls:** The 16 merged chunks are not split by distance band, so a
  far chunk is all or nothing for draw calls (triangles are pruned).
- **Building interiors:** None of the buildings has an interior, and nothing
  stops the camera from entering them.
- **Traffic lights:** There is no traffic-light phase. Junctions work by
  reservation, and the semaphore props are decoration.
- **Pedestrians:** Only the two existing bedroom walkers are used. There is no
  crowd system.
- **Small birds:** The scenery's small window birds (`wde_231`…) still fly
  near the low pass. The cinematic may want to hide them.
