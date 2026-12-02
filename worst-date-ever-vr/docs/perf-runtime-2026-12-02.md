# Runtime per-frame cost pass — 2026-12-02

Scope: GPU fill, draw calls, dynamic lights, shadows, physics and per-frame JS
in the bedroom and the date venues. Asset geometry, loaders and sourced models
were left to the asset pass that ran in parallel.

## What changed

### Lights

- **Venue:** only the three PointLights closest to the player's table remain
  enabled (`src/render-budget.mjs#selectNearestLights`, applied in
  `src/date/venue.js`). The authored fixtures stay in the scene as unlit bulb
  meshes, so the room still reads as lit by the same lamps; the neon/shelf/
  sconce/window accents that used to multiply every lit fragment are off.
  The QTE accent light is now `visible = false` until a QTE actually starts
  (a zero-intensity light still occupies a light slot in three.js).
- **Bedroom:** the two shop-ceiling PointLights 14 m outside the window are
  disabled in `src/bedroom-scenery.js`. The shopfront shader and emissive
  windows carry the exterior look. The authored room points (cold fill,
  bedside/corridor area) remain.
- **Bedroom street lamps:** the two night street SpotLights no longer cast
  shadows. Their shadow maps fall on the road outside the window, so the cost
  was invisible from inside.

Result: the bedroom has 4 visible PointLights instead of 6, and each venue has
3 budgeted PointLights (+2 candy-effect lights when a candy is active).
Measured venue visible PointLights: 5, from 8–11 authored points plus effects.

### Shadows in dates

- One shadow-casting light only: the venue's DirectionalLight. The bar
  SpotLight no longer casts (it kept a second shadow map).
- Map reduced to 512×512 and the orthographic camera tightened from
  `-5.8..5.8 × -5..6, far 18` to `-3.2..3.2 × -2.6..3.4, far 14` around the
  table and seated characters.
- `castShadow` is now enabled only on characters and tableware. Architecture,
  walls, floors, chairs and counters only receive. The generic venue geometry
  helper no longer marks every standard mesh below 2 m as a caster.
- `renderer.shadowMap.autoUpdate = false` while a date is active
  (`src/main.js` tick). The map is refreshed by setting `needsUpdate` at
  ~8 Hz in immersive mode (~20 Hz on desktop) instead of on every frame. The
  bedroom restores `autoUpdate = true` when no date is active, and `exit-vr`
  restores it as before.

### Static scenery

- `src/static-matrices.mjs#freezeStaticTransforms` bakes the local matrix once
  and sets `matrixAutoUpdate = false` on nodes whose transform never changes.
  The bedroom root now has **649 frozen nodes out of 1,860** (previously all
  auto-updating). Animated ids are explicitly excluded: physics props,
  fracture pieces, drawers/pulls, soft-garment cores/ends/bones, phone, door,
  curtains, mirror, street cars/wheels, clouds and birds.
- `batchStaticMeshes` merges static venue architecture/furniture meshes that
  share a material into one draw call before freezing. Transparent, instanced,
  skinned and morphed meshes are skipped. The merged geometry is baked in the
  group's local space, and originals are removed.
- `?nobatch` keeps the unbatched venue path for A/B measurements.

### Physics

- Venue physics now steps at **1/72 s with max 3 substeps** (was 1/90 s with
  max 5), matching the Quest presentation rate.
- Venue tableware bodies opt into sleep (`allowSleep`, speed 0.15, time 0.55).
  Grabbing uses the existing kinematic path (which disables sleep and wakes the
  body) and `releaseDynamic` wakes it again on release.
- Bedroom physics keeps its 120 Hz fixed step because the soft-garment material
  tuning is calibrated there (changing it changes drape order and fails the
  existing material tests). It now caps its accumulator at 3 substeps and drops
  stale backlog instead of spiralling after a long frame.
- NPC ragdoll step budget is inherited from the venue world; no ragdoll tuning
  was changed.

### Renderer / VR entry

- `index.html`: `foveationLevel: 1` → `2`.
- `src/vr-entry.js`: clamps foveation to 0–3 and uses level **3** in
  `?vr=compat` (compat keeps its `.65` framebuffer scale and antialias off).
- `antialias: true` and framebuffer scale `.8` were kept: the measured cost
  reduction came from lights/shadows/draw calls, so there was no need to make
  the image softer in the default path.

## Measurements

Environment: headless Chromium + SwiftShader, 1280×720, Vite dev build, desktop
(non-XR) rendering. Absolute numbers are not Quest numbers; compare the
before/after columns collected from the same process.

### Draw calls (venue, `renderer.info.render.calls`)

| Venue | unbatched (`?nobatch`) | batched | delta |
|---|---:|---:|---:|
| bar | 311 | 193 | −118 (−38%) |
| sushi | 237 | 159 | −78 (−33%) |
| bistro | 276 | 174 | −102 (−37%) |
| picnic | 175 | 132 | −43 (−25%) |

Meshes in the bar venue: 542 → 383. Shadow casters in the bar: 240 → 133
batched; characters + tableware only. Other venues: sushi 191→132, bistro
182→126, picnic 228→142.

### Bedroom

| Metric | Before | After |
|---|---:|---:|
| frozen matrices (root) | 0 | 649 |
| visible lights | 11 | 9 |
| visible PointLights | 6 | 4 |
| draw calls (desktop preview) | 1032 | 1032 |
| triangles (desktop preview) | 377,738 | 377,738 |

Draw calls/triangles are unchanged in the bedroom because the asset pass owns
geometry reduction; the runtime win there is per-frame matrix work, two fewer
per-fragment point lights and no street-lamp shadow maps.

### Shadow map work

- 1 caster light instead of 2 in the bar.
- 512² instead of 1024² in venues; tight table frustum.
- In-session refresh ~8.3 Hz instead of 72 Hz (dates, immersive).

### Instrumentation

`?perf` logs `runtimeCounts(scene.object3D)` plus
`renderer.info.render.calls/triangles` and the shadow state to the console
immediately after load and every 5 s. `?nobatch` keeps venue meshes unbatched
for A/B profiling. The helpers are covered by
`tests/static-matrices.test.mjs` and `tests/render-budget.test.mjs`.

## Verification

- `npm test`: 298 passing, 0 failing.
- `npm run build`: success.
- Loaded bedroom and all four venues (bar, sushi, bistro, picnic) in headless
  Chromium with no console exceptions; screenshot review of the bedroom, bar,
  bistro and sushi showed the batched furniture/architecture intact.

## Visual trade-offs / skipped

- Venue accent lights are off; only the unlit bulb meshes and the three nearest
  points remain. The bar/sushi neon mood is flatter than before, especially on
  walls far from the table. This is the main deliberate visual trade.
- Exterior shop-ceiling lights are off; the shopfront shader still glows.
- Shadows are softer/lower-resolution and can lag ~120 ms behind a fast-moving
  character in a date.
- Bedroom framebuffer scale and antialias were not lowered; the fill-rate
  budget is handled by foveation and fewer lights.
- Bedroom physics keeps 120 Hz for soft-body material stability; only the
  substep cap changed there.
- Did not merge bedroom GLB meshes: the exporter already emits mostly one
  primitive per authored node, node ids are looked up by interaction code, and
  the parallel asset pass is changing that geometry.
- Did not touch quest NPC/ragdoll step constants beyond the shared world step,
  nor the solver iteration counts.
