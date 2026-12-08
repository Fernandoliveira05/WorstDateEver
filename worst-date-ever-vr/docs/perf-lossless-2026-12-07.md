# Lossless WebXR performance pass (2026-12-07)

Goal: make the game cheaper to render on Meta Quest **without making it look
simpler**. This replaces the earlier approach (Blender decimation, runtime
street simplifier, texture downscaling), which visibly degraded the scenes.

References: <https://gltf-transform.dev/> and
<https://developers.meta.com/vr/documentation/web/webxr-perf-bp/>.

## 1. Asset policy: lossless only

`scripts/optimize-assets.mjs` (`npm run assets:optimize`, `assets:optimize:venues`,
`assets:audit`) is the single asset pipeline. Every shipped GLB must render
identically to its source:

| Step | glTF Transform | Lossless because |
|---|---|---|
| dedup | `dedup()` | identical accessors/materials/textures merged by content |
| prune | `prune({keepLeaves, keepAttributes, keepSolidTextures})` | removes only unreferenced resources |
| weld | `weld()` | merges bit-identical vertices only |
| reorder | `reorder({encoder: meshoptimizer})` | vertex/index order for GPU cache; same triangles |
| compress | `EXT_meshopt_compression`, filter NONE, **no `quantize()`** | byte-exact codec; positions stay float32 |
| PNG | re-deflate | kept only when the decoded RGBA is pixel-identical |

Not allowed and removed from every build script (`tools/build-*.py`):
decimation, polygon reduction, `quantize`/`--quantize-position`, texture
downscaling, lossy image export. `src/bedroom-street-lod.mjs` (runtime street
simplifier) and `tools/optimize-cantina.mjs` were deleted; the venue warm-up's
runtime texture cap is off (`maxTextureSize = 0`).

`dedup({ keepUniqueNames: true })`: the runtime keys behaviour on material
and mesh names (bedroom `Mirror`, `ShopGlass`, `StreetLampHalo`, the
`Horizon-*` haze tints parsed from the name, the back-face manifest). A plain
`dedup()` merged 29 identically-parameterised bedroom materials and dropped
15 of those names; this was caught in review and the affected files were
regenerated.

Guards: the optimizer aborts a file if drawn triangles, named nodes,
animations, animation channels, morph targets or skinned nodes drop, if any
meshed node loses triangles (checked per node, so tessellation's added
triangles cannot mask a lost mesh), or if any material/mesh name disappears.
16-bit PNGs are never re-encoded. `assets:audit` lists upstream-lossy files
(publisher-quantized props, JPEG-authored textures); `--strict` makes it fail.

Known limits (latent, no shipped asset hits them): tessellation skips
non-indexed, skinned and morphing primitives (a static neighbour sharing an
edge with one would get a T-junction), re-encodes normalized-integer
attributes through float (the -32768 → -32767 clamp), and copies TANGENT.w
from one endpoint. Only float-attribute rooms are tessellated today. It is idempotent (safe to re-run in place).
Files whose sha256 is recorded in `content/shared/sourced-assets.json` (CC0
provenance) are never rewritten.

**Every new or changed model goes through the pipeline automatically.**
`content/shared/lossless-assets.json` records the sha256 of every shipped GLB
as the optimizer wrote it (`scripts/lossless-manifest.mjs`, no dependencies).

- Pre-commit hook (`.githooks/pre-commit`, enabled by `npm install` through
  the `prepare` script): staged `public/assets/**/*.glb(.gz)` files that are
  new or changed are optimized in place, recorded and re-staged. If a guard
  fails, the commit is refused.
- `npm run assets:ensure`: the same step by hand, for every stale GLB.
- `npm run assets:check`, `tests/lossless-assets.test.mjs` (part of
  `npm test`) and `.github/workflows/lossless-assets.yml` fail on any GLB that
  is not in the manifest (for example a commit made with `--no-verify`).
- The build scripts (`tools/build-*.py`) call the optimizer, so they update the
  manifest themselves; the park and cantina builds fail if it fails.

Two shape-preserving geometry steps run before compression:

- **Light tessellation** (`scripts/light-tessellation.mjs`): splits long edges
  near the lamps that are now lit per vertex (see §2), at their midpoints, with
  every attribute interpolated. Silhouette, UVs and normals are unchanged; it
  only adds vertices so the lamp pools stay round.
- **Spatial chunks** (`scripts/spatial-chunks.mjs`): splits each big
  room primitive (sushi, boteco, cantina room, park static scenery) into
  ~12k-triangle spatial clusters with the same material, so frustum culling can
  skip what is behind the player. No triangle is added or removed.

Restored to full source quality (examples): bedroom street (no runtime LOD),
Paty date (no 0.5 decimate), park dog (no 0.24 decimate), cantina/park/sushi/
boteco rooms (no decimate, full-resolution textures).

## 2. Lighting: one real-time light

`src/light-budget.mjs` + `src/vertex-lights.mjs`.

- First, the original budget picks which lights are lit (same caps as before,
  so nothing that was dark becomes lit and vice versa).
- Of those, **at most one** stays a real-time per-fragment light: the
  shadow-flagged key light (spot/directional). `MAX_REALTIME_LIGHTS = 1`.
- Every other lit point/spot light is evaluated **per vertex** (up to 8 slots)
  by a ShaderChunk patch on Standard/Physical/Lambert/Phong/Toon materials:
  same distance/decay attenuation and spot cone as three.js, diffuse term.
  The slots are one shared `Float32Array` uniform, so changing lights never
  recompiles shaders (no hitches when the budget re-plans).
- Real-time shadow maps stay disabled (`renderer.shadowMap.enabled = false`);
  the visual darkening is already baked into the textures/lightmaps.

- Standard/Physical materials use three's metalness-weighted
  `diffuseContribution`, so metals get no Lambert term from demoted lights
  (same as per fragment). Geometry without normals skips the vertex term.
- The real-time slot holds a different light **kind** by day (directional
  sun) and by night (moon spot). three keys programs by kind, so the bedroom
  warm-up (`main.js` `precompile`) links every variant up front
  (`lightBudget.realtimeVariants` + `around(..., kind)`). Without it the night
  switch relinked 42 programs in one frame (820 ms hitch).

Trade-offs: demoted lights contribute diffuse only (no specular highlight
from the small fill lamps) and use the interpolated vertex normal (normal
maps do not perturb them). The key light keeps full PBR.

## 3. Rendering

- **Back-face culling**: `tools/perf/backface-audit.mjs` renders every scene from
  a grid of player-reachable eye positions with an ID + `gl_FrontFacing`
  shader; only double-sided opaque materials whose back faces were never
  visible switch to `FrontSide`. Results in
  `content/shared/backface-culling.json` (applied by `src/backface-culling.mjs`).
  Skinned and unnamed materials are never candidates; a material seen from
  behind in any audit run stays double-sided (`_keep`). Grabbable props (the
  picnic books) are kept double-sided by hand: the audit only sees them at
  rest, and a player can turn them over.
- **Front-to-back opaque sorting**: A-Frame's `sortFrontToBack` (already on).
  Transparent objects keep back-to-front order.
- **Frustum culling for both eyes**: three.js tests each object against the
  union frustum of the XR camera pair; the spatial chunks above give it
  something to cull inside the venues.
- **Instancing/batching**: existing bedroom `BatchedMesh` per material and
  venue `batchStaticMeshes` merge the chunks back into multi-draws with
  per-instance culling.
- Cache-busters bumped (`ASSET_VERSION = 5`, `?v=5` sourced/picnic, `?v=2` on
  venue GLBs) so the headset does not mix old and new files.

## 4. Validation

Tools: `npm run perf:visual` (`tools/perf/visual-ab.mjs`: fixed cameras, scene
paused, actors/cars hidden, pixel diff + heatmaps) and `tools/perf/run.mjs`
(CPU frame time, GPU time via `EXT_disjoint_timer_query_webgl2`, FPS, draw
calls, triangles, lights, JS heap / geometry / texture memory, load times).

RESULTS_PLACEHOLDER
