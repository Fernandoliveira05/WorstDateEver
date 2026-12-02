# Asset & build optimisation — 2026-12-02

Quest-targeted pass over the WebXR build: download size, parse time, triangle
count and duplicate asset emission. All changes are reproducible from pristine
sources with one script.

Scope of this change set: `assets/`, `public/`, `scripts/optimize-assets.mjs`,
`package.json` (scripts + devDependencies only), `src/main.js` (GLTF loader
setup only), `src/asset-registry.mjs` (four `modelUrl` lines only).
`src/vr-entry.js`, `index.html`, `src/date/venue.js`, `src/physics-world.mjs`
and the lighting code were not touched.

## TL;DR

| Metric | Before | After | Δ |
| --- | ---: | ---: | ---: |
| Scene GLB (raw) | 44,345,432 B (42.3 MiB) | 5,805,836 B (5.5 MiB) | **−86.9 %** |
| Scene GLB (gzip, shipped) | 13,847,184 B (13.2 MiB) | 4,237,792 B (4.0 MiB) | **−69.4 %** |
| Scene triangles (total) | 1,044,746 | 387,970 | **−62.9 %** |
| Scene triangles (drawn) | 1,200,700 | 455,903 | **−62.0 %** |
| Scene primitives | 484 | 451 | −6.8 % |
| Scene materials | 213 | 184 | −13.6 % |
| Scene meshes | 411 | 387 | −5.8 % |
| Scene textures | 8 | 8 | 0 |
| 11 character GLBs | 14,711,256 B | 9,490,736 B | **−35.5 %** |
| 4 picnic GLBs | 8,106,044 B | 1,550,600 B | **−80.9 %** |
| `dist/` total | 59,177,099 B (56.4 MiB) | 29,719,973 B (28.3 MiB) | **−49.8 %** |

Scene node count went 729 → 736 (+7 unnamed nodes introduced by the transform);
every named node is preserved, which is required because the game resolves
objects with `getObjectByName()`.

## What changed

### 1. Duplicate picnic GLBs removed from the bundle

`src/asset-registry.mjs` pointed four picnic props at
`new URL('../../assets/hand-qa/candidates/*.glb', import.meta.url)`. Vite treats
those as JS assets, so every picnic GLB was emitted **twice**: once as
`dist/assets/<name>-<hash>.glb` and once as a copied `public/assets/sourced/*.glb`.
The four `modelUrl` lines now use the same public path convention as the rest of
the registry:

```js
modelUrl: `${import.meta.env?.BASE_URL ?? './'}assets/sourced/picnic_basket.glb`,
```

Result: `dist/assets/sourced/` is the only copy. No hashed picnic GLBs remain in
`dist/`, and the built JS references `./assets/sourced/picnic_basket.glb`.

### 2. Picnic props re-exported at 512 px textures

`picnic_basket` (3.1 MB) and `picnic_blanket` (4.2 MB) were dominated by 2K
textures on props that occupy a small part of the view. Dedup → prune → weld →
WebP 512 px @ q80, no meshopt (keeps the loader path for these props free of a
decoder).

| Asset | Before | After |
| --- | ---: | ---: |
| `picnic_basket.glb` | 3,147,756 B | 705,204 B |
| `picnic_blanket.glb` | 4,187,236 B | 561,356 B |
| `picnic_sandwich.glb` | 674,056 B | 214,444 B |
| `picnic_kombucha.glb` | 96,996 B | 69,596 B |

### 3. Bedroom scene simplified, quantised, meshopt-compressed

Pipeline: dedup → prune → weld → selective `simplifyPrimitive` → WebP 1024 px
q80 → meshopt medium → gzip level 9.

Simplification is deliberately selective:

* skips primitives with `JOINTS_0` (skinned meshes would deform badly),
* skips primitives with morph targets,
* skips primitives that are not indexed,
* `minTriangles: 600` so small props are never reduced to mush,
* ratio `0.27` / error `0.002` for ordinary static meshes,
* ratio `0.20` / error `0.012` for instanced meshes (they are drawn many times,
  so triangle cost per instance matters more than silhouette fidelity).

The shipped file requires `EXT_meshopt_compression`, `EXT_texture_webp`,
`KHR_materials_unlit`, `KHR_mesh_quantization` and `KHR_texture_transform`.
three.js 0.184 (bundled with A-Frame 1.8) supports all of them.

`src/main.js` now registers the decoder on the main loader and bumps the fetch
cache-buster:

```js
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// ...
loader.setMeshoptDecoder(MeshoptDecoder);
// ...
const response = await fetch(assets('scene.glb.gz') + '?v=3', { signal });
```

The `?v=3` bump is required: the old `?v=2` URL may be cached on headsets that
already played the previous build.

### 4. Characters quantised

Pipeline: dedup → `prune({ keepLeaves: true })` → weld → `quantize({ cleanup: false })`
→ `prune({ keepLeaves: true })`.

The two `keepLeaves` prunes and `cleanup: false` are load-bearing: grip poses
address leaf nodes such as `Middle4.*.children[0]`, and a default prune deletes
them. `tests/grip-pose.test.mjs` catches this (it did, and the pipeline was
fixed rather than the test).

| Character | Before | After |
| --- | ---: | ---: |
| `Bia.glb` | 1,451,012 B | 948,228 B |
| `Caio.glb` | 1,413,460 B | 910,168 B |
| `CorridorCreature.glb` | 217,820 B | 127,544 B |
| `FormalMan.glb` | 1,485,864 B | 938,304 B |
| `FormalWoman.glb` | 1,496,952 B | 969,312 B |
| `JacketMan.glb` | 1,330,260 B | 872,648 B |
| `JacketWoman.glb` | 1,433,840 B | 940,888 B |
| `Luiza.glb` | 1,543,520 B | 992,224 B |
| `PlayerMan.glb` | 1,461,412 B | 932,224 B |
| `PlayerWoman.glb` | 1,489,900 B | 966,000 B |
| `Rafa.glb` | 1,387,216 B | 893,196 B |
| **Total** | **14,711,256 B** | **9,490,736 B** |

No meshopt on characters, so the existing character loaders keep working
unchanged and the decoder is only needed for the bedroom scene.

## Reproducing

Pristine inputs are kept outside `public/` so the pipeline is idempotent and can
be re-run at any time:

```
assets/source/bedroom/scene.glb.gz    # untouched Unity export
assets/source/characters/*.glb        # untouched character exports
assets/hand-qa/candidates/*.glb       # untouched picnic props
```

```bash
npm install

# everything
npm run assets:optimize

# individual stages
npm run assets:optimize:scene       # bedroom scene only
npm run assets:optimize:sourced     # picnic props only
npm run assets:optimize:characters  # 11 characters only

# keep the scene uncompressed (drops the MeshoptDecoder requirement)
node scripts/optimize-assets.mjs scene --no-meshopt
```

The script prints a before/after stats block (bytes, triangles, drawn triangles,
primitives, materials, meshes, nodes, textures) for each stage. Run
`npm test && npm run build` afterwards to confirm.

## Verification

* `npm test` — **297/297 pass, 0 failures**.
* `npm run build` — succeeds; `dist/` is 29,719,973 B. The app chunk is
  2,040.06 kB (611.08 kB gzip); it grew slightly over the pass because the
  concurrent rendering work added modules and because `MeshoptDecoder` is now
  bundled. That chunk is dominated by application code, not assets.
* `tests/assets.test.mjs` parses the shipped scene GLB directly and still finds
  every required node id, material name (`Blue`, `Windows`), image buffer view
  and the 3-joint pillow skins.
* Optimised scene was loaded headlessly with three.js `GLTFLoader` +
  `MeshoptDecoder`: 673 meshes, 73 skinned meshes, 455,903 triangles, bounds
  `[178, 105, 178]` — matches the pre-optimisation bounding box.
* Grip-pose test originally failed after quantisation (leaf nodes pruned); the
  character pipeline was changed to preserve leaves rather than relaxing the
  test.

**Not verified in a headset or in-app browser.** The desktop browser bridge was
not connected during this pass (`No desktop browser is connected to this
session`), so the visual check — textures, unlit materials, skinned deformation,
meshopt decode on device — is still outstanding. Numbers above are structural,
not visual.

## Known trade-offs

* `EXT_meshopt_compression` means the scene cannot be loaded by a loader
  without `MeshoptDecoder`. The main loader has it; any future secondary loader
  that touches `scene.glb.gz` must register it too.
* Quantisation adds 7 unnamed nodes to the scene graph. Name-based lookups are
  unaffected.
* Simplification is lossy. If a prop looks too faceted on device, raise
  `SIMPLIFY.ratio` in `scripts/optimize-assets.mjs` (e.g. `0.27 → 0.35`) and
  re-run `npm run assets:optimize:scene`; the pristine source is still there.

## Not done: code splitting of the date/venue bundle

The date/venue code is still in the initial chunk. `createDateCoordinator` is
imported statically and constructed synchronously inside `setup()`, then used by
event handlers registered during setup — so it cannot simply be moved behind a
dynamic `import()` without restructuring when handlers are bound.

Proposed change (deliberately left out of this pass because it touches
`src/main.js` logic beyond loader setup, and the concurrent rendering pass owns
that file):

1. Remove `import { createDateCoordinator } from './date/coordinator.js';`.
2. Make `setup()` async (it is already awaited by its caller).
3. Replace `const date = createDateCoordinator(...)` with a lazily resolved
   handle:

   ```js
   let date;
   const ensureDate = async () => {
     if (!date) {
       const { createDateCoordinator } = await import('./date/coordinator.js');
       date = createDateCoordinator(/* same args */);
     }
     return date;
   };
   ```

4. In each event handler that uses `date`, `await ensureDate()` first (or
   pre-warm it when the player approaches the date trigger).
5. Verify `dist/assets/index-*.js` splits and that the bedroom still boots
   without the date chunk.

Expected win is one chunk of the ~2.04 MB JS bundle (611 kB gzip) moved off the
critical path; it was not measured because it was not implemented.

## Reverted (2026-12-02)

The simplified/recompressed models looked visibly worse on the Quest, so the
scene, character and picnic GLBs were restored to their original files and
`assets/source/` was removed. Do not run `npm run assets:optimize` on the
shipped models. Kept: the de-duplicated picnic URLs (each file ships once) and
the MeshoptDecoder registration (harmless for non-meshopt files). Asset URLs
carry `?v=4` so headsets drop the cached optimized models.
