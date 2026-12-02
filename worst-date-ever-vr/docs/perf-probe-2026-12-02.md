# Performance pass verification probe — 2026-12-02

Independent review of `docs/perf-assets-2026-12-02.md` and
`docs/perf-runtime-2026-12-02.md` against HEAD `e6cfa7f` plus the working tree.
The concurrent voice/food-eating work (voice.js, speech, height check,
mute gesture) was ignored. No source, asset or config file was modified during
this probe; this file and `/tmp` scratch scripts are the only outputs.

Environment: Node v20.20.2, npm 12.2.2 (not the supported version, warning
only), three/super-three 0.184.0, A-Frame 1.8.0.

## Result summary

| # | Check | Result |
|---|---|---|
| 1 | `npm test`, `npm run build` | **PASS** — 309/309 tests, build succeeds |
| 2 | Interactive node names still resolve | **PASS** — all 729 named nodes and all `scene.json` ids survive |
| 3 | Geometry/material/skin counts, character + picnic integrity | **PASS with one regression** — picnic basket lost its 3 normal maps |
| 4 | Freeze safety | **FAIL** — two venue effect meshes are frozen but animated |
| 5 | Shadow throttle | **PASS** — 8 Hz (VR) / 20 Hz (desktop), restored on `exit-vr`; 120 ms lag is real |
| 6 | Physics 1/90 → 1/72 | **PASS with caveats** — tests still simulate 1/90, tunnelling margin shrinks |
| 7 | Duplicate picnic assets / dist size | **PASS** — each picnic GLB once, dist 29,726,777 B |
| 8 | Foveation, compat, cache-buster | **PASS with caveats** — only the scene is versioned |

## 1. Tests and build

Final run (the concurrent voice agent had settled at this point):

```
npm test
# tests 309
# pass 309
# fail 0
# duration_ms 2878

npm run build
✓ 113 modules transformed.
dist/assets/index-DmoH5CKZ.js  2,046.86 kB │ gzip: 613.83 kB
✓ built in 3.82s
```

Three consecutive full `npm test` runs were 309/309. An earlier probe run
(while the concurrent agent was still editing `server/src/date-speech.mjs`)
produced 5 failures, all in the untracked `tests/voice-always-on.test.mjs`;
that file is not part of the performance pass and the failures disappeared
without changes to perf code. The reports' 297/297 and 298/298 counts are
stale only because the concurrent agent added tests.

`tests/static-matrices.test.mjs`, `tests/render-budget.test.mjs`,
`tests/assets.test.mjs`, `tests/sourced-art.test.mjs`, `tests/grip-pose.test.mjs`
and the physics/venue suites all pass.

## 2. Interactive node names

Parsed both GLB files (gunzip + glTF JSON chunk) and compared the **name
multiset**, not just the set:

* before: 729 nodes, 729 named, 501 unique names;
* after: 736 nodes, 729 named (7 new unnamed mesh-carrier nodes), 501 unique
  names;
* per-name count differences: **0**;
* all 250 `wde_*` ids referenced from `public/assets/bedroom/scene.json` resolve;
* 73 skinned nodes still have all their joints in the graph, and every skin
  joint is one of the ids kept dynamic by `main.js` (0 frozen joints).

The 11 literal `getObjectByName(...)` names in `src/` do **not** all exist as
node names, but none of them existed in the pristine scene either, so this is
pre-existing, not caused by the pass:

```
Neighborhood meshes, Exterior effects, Head, Chest,
room_Surface-Walnut-FADEBA-10-13-062-024-Projected,
room_Surface-Weave-95ADC5-60-60-039-012-Projected,
room_Surface-Powdercoat-A3969E-14-14-025-010-Projected,
desk-chair, Portas do armário, Venue characters, Menu 3D
```

Most of these are code-created objects (`Venue characters`, `Menu 3D`, the
wardrobe and chair groups). The three `room_Surface-*` strings are stale
names (the real nodes use decimal segments such as
`room_Surface-Walnut-FADEBA-1.0-1.3-0.62-0.24-Projected`), so those lookups
already fell back before this pass. The asset report's claim that
`getObjectByName()` requires every name to survive is correct, but the
specific literal names it protects are mostly dead lookups; the live path is
`node(scene.json id)`, which is intact.

## 3. Counts and GLB integrity

Scene (pristine `assets/source` vs shipped):

| Metric | Before | After |
|---|---:|---:|
| GLB bytes | 44,345,432 | 5,805,836 |
| gzip bytes | 13,847,184 | 4,237,792 |
| triangles | 1,044,746 | 387,970 |
| drawn triangles | 1,200,700 | 455,903 |
| primitives | 484 | 451 |
| meshes | 411 | 387 |
| materials | 213 | 184 |
| textures / images | 8 / 8 | 8 / 8 (WebP) |
| skins / skinned nodes | 73 / 73 | 73 / 73 |
| morph primitives | 0 | 0 |
| animations | 0 | 0 |

Textured primitives went 203 → 188, proportional to the primitive reduction;
no primitive switched from a material with a base-colour map to one without.
Sixteen material **names** disappeared because `dedup()` merged byte-identical
white PBR definitions (`Mirror`, `ShopGlass`, `WindowAir`, `StreetLampHalo`,
`Horizon-*`, three `Surface-Concrete-*` variants). Their replacement
`GoldenSky` / `Surface-Concrete-...-0.46` has identical factors, and the three
concrete variants still carry the same `baseColorTexture` (index 5), so no
texture was lost. No code reads those material names (`src/bedroom-street.js`
uses `_defaultMat`/`window`, `tests/assets.test.mjs` uses `Blue`/`Windows`,
both present).

Characters: all 11 GLBs keep their node-name multiset, 4 skins each with the
same joint signature, 24 animations each with identical names and channel
counts, and 0 morph primitives before/after. Total 14,711,256 → 9,490,736 B.

Picnic: all 4 GLBs keep their node names; `picnic_blanket` keeps its 2 morph
primitives; no skins or animations. **But `picnic_basket` lost all three
normal maps** — details in finding 2.

## 4. Freeze safety

Bedroom: `main.js:255-270` enumerates props, fracture pieces, door + handle,
drawers, pulls, soft cores/ends, garment cores/bones, curtains, mirror,
clouds, birds and car wheels as dynamic, then freezes the rest with
`skipSubtrees: false`. Objects created after the freeze (wardrobe, corridor,
fan, candy shop, hands/avatar, menu, crumbs, scenery walkers, sourced models)
are not frozen. `extractFurniture` reparents the frozen monitor into a new
moving group, but the monitor's cached local matrix is still correct relative
to its new parent, so it follows. No animated bedroom node was found in the
frozen set.

Venue: `freezeStaticTransforms(architecture)` and `(furnishings)` at
`src/date/venue.js:1204-1205` freeze everything under those two roots.
Characters (`people`), table props, interfaces, lights and room-door pivots
are outside those roots and remain live. Two animated meshes are **inside**
`architecture` and are therefore frozen — see finding 1.

## 5. Shadow throttle

`updateShadowBudget` (`src/main.js:1623-1641`) switches
`shadowMap.autoUpdate = false` while a date is active and sets
`needsUpdate` every 0.12 s in immersive mode (0.05 s on desktop), i.e. ~8.3 /
20 Hz. `enter-vr` sets the initial state (`main.js:1861-1862`) and
`exit-vr` restores `autoUpdate = true` (`main.js:1871`). Leaving a date also
restores automatic updates. There is no code path where a date starts and
`needsUpdate` is never requested.

Consequence: moving casters (characters, held tableware) show shadows up to
~120 ms stale. That is the documented trade-off and is visible on a fast
throw/hand movement, but it is not a correctness failure. Held props in a date
do cast (they are under `tableProps`), so their shadows lag too.

## 6. Physics step

`src/physics-world.mjs:6-7` now exports 1/72 / 3 substeps; `venue.js:1650`
steps the venue at `1/72, worldDt, 3`. Bedroom keeps 1/120 and caps its
accumulator at 3 steps (`src/bedroom-physics.js:1051-1058`).

Test/code assumptions left on the old step:

* `tests/venue-impacts.test.mjs:69-70` still calls `world.step(1 / 90)` and
  `impacts.update(1 / 90)`, so the impact/break thresholds are no longer
  tested at the shipped step.
* `tests/physics-world.test.mjs:23,37,51` pass `1/90` to `stepPhysics`, which
  now internally uses 1/72; the tests pass but cover less simulated time.
* `src/date/npc-ragdoll.mjs:167,287` comments still say 1/90, and
  `npc-ragdoll.mjs:480` falls back to 1/90. The PD gain guard uses
  `world.dt`, so it adapts to 1/72 and the ragdoll does not diverge.

Tunnelling: venue throws are clamped to about 7 m/s (`venue.js:2323-2346`),
so a prop moves ~9.7 cm per fixed step at 1/72 vs ~7.8 cm at 1/90. cannon-es
has no CCD and plates/cups are thin bodies; fast throws at a table edge have a
marginally larger chance of skipping a collider. Not observed in the automated
tests, but no test exercises 1/72 with a fast throw.

## 7. Duplicate assets and dist size

After a clean build:

```
dist/assets/sourced/picnic_basket.glb    705,204
dist/assets/sourced/picnic_blanket.glb   561,356
dist/assets/sourced/picnic_kombucha.glb   69,596
dist/assets/sourced/picnic_sandwich.glb  214,444
```

Exactly four picnic GLBs, all under `dist/assets/sourced/`; no hashed copy
under `dist/assets/*.glb`, no `hand-qa` path and no duplicate reference in the
bundle. `dist/` total **29,726,777 B** (28.35 MiB). The app chunk is
2,046.86 kB (613.83 kB gzip), including the voice agent's new modules and
`MeshoptDecoder`.

## 8. Other risks

* Foveation: `index.html:53` sets 2; `src/vr-entry.js:166-168` clamps
  `Number(...) || 0` to 0–3 and uses 3 for `?vr=compat`. No NaN/overflow path
  (NaN coerces to 0), and compat still applies `antialias: false` in
  `index.html:64-68`. PASS.
* Scene cache-buster: the built bundle contains
  `assets("scene.glb.gz") + "?v=3"`, so a headset holding the old 13.8 MB
  payload fetches the new one. PASS.
* Only the scene is versioned. Character, picnic and `scene.json` URLs are
  unchanged, so a warm Quest cache can keep the old (valid but larger) GLBs
  indefinitely. Not a correctness bug, but it delays the size win.
* `assets/source/` (13.8 MB scene + 14.7 MB characters) is untracked. If it
  is committed, the repository grows ~28 MB; if it is not, the
  `assets:optimize` pipeline is not reproducible from a clean clone.
* Freeze cost caveat: because the scene root still has `matrixAutoUpdate =
  true`, three calls `updateMatrix()` on it every frame, which sets
  `matrixWorldNeedsUpdate` and forces every descendant to run
  `matrixWorld.multiplyMatrices` even when frozen. A minimal probe measured
  0/3 `compose` calls but 3/3 world-matrix multiplies on a frozen node. The
  freeze removes composition work, not all per-frame matrix work; the "649
  frozen" figure should not be read as 649 eliminated matrix updates.

## Findings, ranked

### 1. [Medium] Venue effect meshes are frozen but animated

`src/date/venue.js:851-854` creates `dateDrink` and the seven `splash`
droplets with the default `architecture` parent (`cylinder`/`sphere` default
parent, lines 121-129). `src/date/venue.js:1204` then freezes `architecture`.
The tick animates them afterwards:

* `src/date/venue.js:1468` — `wrist.getWorldPosition(dateDrink.position)` for
  the “sip” gesture;
* `src/date/venue.js:1620` — `splash[i].position.set(...)` for the water-spill
  event.

`freezeStaticTransforms` sets `matrixAutoUpdate = false` and bakes the local
matrix; changing `position` afterwards no longer updates it. Verified with a
minimal three.js repro: a frozen child moved to x=5 still reports world x=0
while a dynamic sibling moved to x=3 reports 3.

Failure scenario: during `water_spill`, all seven droplets stay at their
initial `(0,0,0)` and render as a static clump at the venue origin instead of
flying to the table; during the NPC sip gesture the glass stays at
`y = -4` (invisible). `?nobatch` does not avoid it because the freeze still
runs.

### 2. [Low] Picnic basket loses all normal maps in the new pipeline

`scripts/optimize-assets.mjs:161-176` runs `dedup → prune → weld →
textureCompress → prune`. The final `prune()` removes the three normal
textures:

* pristine `picnic_basket.glb`: 3 materials, each with base, metallic-roughness
  and normal maps, 9 textures;
* shipped: same 3 materials with base + MR only, 6 textures, `normalTexture`
  null on all three.

Reproduced stage by stage in `/tmp`: normal is still present after
`textureCompress`, and the **second** `prune()` removes it. `picnic_blanket`
and `picnic_sandwich` keep their normal maps, so this is basket-specific.
The basket is a small prop, so this is a visual-detail regression, not a
functional break; it is also not mentioned in the asset report.

### 3. [Low] Physics tests and ragdoll comments still assume 1/90

`src/date/venue.js:1650` and `src/physics-world.mjs:6-7` ship 1/72, but
`tests/venue-impacts.test.mjs:69-70` and `tests/physics-world.test.mjs` still
step at 1/90; `src/date/npc-ragdoll.mjs:167,287` document 1/90. The ragdoll
gain guard is step-aware, so it is safe, but break/impact behaviour is no
longer tested at the shipped step. Combined with the 25% larger displacement
per step, fast throws have a slightly larger tunnelling margin against thin
tableware/table colliders. No runtime failure observed.

### 4. [Low] Cache-buster covers only the scene, not the changed GLBs

`src/main.js:60` bumps the scene URL to `?v=3`, but the 11 characters and 4
picnic GLBs changed bytes at unchanged URLs (`src/date/sourced.js:3`,
`src/asset-registry.mjs:26-66`). A Quest with a warm cache keeps the old
payloads, which are valid but defeat the size reduction; a future asset rerun
that keeps `?v=3` would also serve the stale scene. Content-hash the filenames
or version each changed asset path.

### 5. [Low] Pristine inputs are untracked and the freeze claim is overstated

`assets/source/` (28.5 MB) is untracked. That is a repository-size decision,
not a runtime bug, but the “reproducible from pristine sources” claim depends
on committing it (or a Git LFS equivalent). Separately, as noted in section 8,
`matrixAutoUpdate = false` only removes `compose()`; world-matrix multiplies
still run for frozen nodes every frame, so the runtime win is smaller than the
report's “frozen matrices” wording suggests.

## Evidence commands

```
node /tmp/probe-glb2.mjs      # scene counts, drawn triangles, material map diff
node /tmp/probe-refs.mjs      # node-name multiset + scene.json id diff
node /tmp/probe-chars.mjs     # 11 characters + 4 picnic GLB integrity
node /tmp/probe-maps.mjs      # per-primitive/per-material map presence
node /tmp/probe-skin.mjs      # every skin joint is in the dynamic set
node /tmp/probe-needles.mjs   # getObjectByName literals vs pristine/shipped nodes
```

Scratch scripts are under `/tmp` only; no repo files other than this report
were written.
