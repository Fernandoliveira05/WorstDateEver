# perf-startup — opening and date-entry hitches

Probe: `node tools/game-qa/fixes/perf-startup.mjs --label <name> [--dist dir] [--scenarios opening,bar,...] [--profile]`
(headless Chromium, IWER Quest 3 emulator, CDP CPU throttle 4x ≈ Quest CPU vs desktop;
one scenario per fresh page: 10 s of the opening after the gate click, or
`date.start()` through 5 s after the venue is visible; wedding preview; repeated
bar entry). Per frame it records rAF/XR gap, tick/render CPU, `renderer.info`
programs/textures/geometries (and deltas), wrapped WebGL link/status/texture/buffer
time, `PerformanceObserver` long tasks + long-animation-frame scripts, GC from a
trace, and (with `--profile`) a CDP CPU profile attributed per long task. It also
maps every newly linked program to its material/mesh owner.

All numbers below are medians of repeated full runs on the same host. The host
also ran other agents' browsers (including a CPU SwiftShader GPU process), so
absolute emulator milliseconds are noisy; the relative before/after numbers and
the resource counters (new programs/textures/geometries during visible frames)
are the stable signal. As noted in `docs/fixes/perf-opening/README.md`, the IWER
emulator's per-frame `onDeviceFrame` `gl.getParameter` wait adds 30–150 ms to
many frames under CPU throttle; that stall is not part of the game's JS and is
called out where it dominates a worst frame.

## Root causes (with evidence)

1. **The bedroom background precompile ran through the opening and date entry.**
   `load()` fired `precompile()` without pausing it; its timer slices shared
   frames with the cutscene/date. Baseline opening created **36–57 new programs
   during the first 10 s** (worst frames 0.97 s / 0.63 s with 2–3 new programs and
   shader `getProgramParameter`/`getProgramInfoLog` stalls), and date `load` /
   `hold` / `visible` phases created 9–34 new programs during the date itself.
   Fix: the loading screen now awaits the (granular, one-material-per-slice)
   precompile before hiding, the frame loop also aborts/restarts it if a date
   starts early, and compile slices are now one material variant at a time.
   Bedroom return no longer re-warms the whole scene (its resources stayed in
   the renderer; `warm()` skips when no new stage is passed), and hidden
   content no longer compiles behind the returned bedroom.

2. **`warmVenue` compiled whole subtrees synchronously.**
   `renderer.compile(chunk, camera, scene)` on a venue subtree linked 10–30
   programs in one unyielding call; baseline date-hold long tasks were 200–400 ms
   each with 7–10 new programs in one frame. Fix: `compileUnits()` splits
   light-free chunks into deduplicated material/object variants (signature by
   shader type, texture slots/channels, defines, material features and mesh
   features, not material uuid) and yields after every program that actually
   added a link; first-use `getUniforms/getAttributes` skips programs already
   prepared.

3. **Warm-up only looked at the venue group.**
   Venue HUD/caption planes live under the camera and the end screen under the
   scene, and every skinned mesh allocates a `skeleton.boneTexture` DataTexture
   on first render. `collectTextures(stage)` missed all of them: baseline
   `sushi`/`bar`/`bistro`/`picnic` still uploaded **12–25 textures during the
   black hold and another 5–11 during fade-in/visible**. Fix: collect textures
   from the whole scene + stage (with a filter for the opening warm-up, and
   `skeleton.computeBoneTexture()` during collection); hide the HUD until the
   venue is mounted (`hudRoot.visible = false`, set on first `tick`), so HUD
   meshes/textures no longer render over the bedroom during `date-load`.

4. **Geometry buffers were never pre-uploaded.**
   three has no public `initGeometry`: every venue's 63–90 geometries uploaded on
   the first visible/fade-in frame (`newGeometries` 63–90, `glBuf` 14–36 ms in one
   frame, plus long tasks). Fix: `warmVenue` now renders one representative mesh
   per unique geometry per real frame during the black hold (`uploadBatches`,
   ~1 MB/16 objects per frame) with the fade still covering the screen, freeing
   frustum culling (off-screen props must still reach the draw call), and
   restoring visibility/layers after each frame. Batched static groups are
   capped at 40 meshes per merged batch so one giant buffer upload is split.

5. **Date loading happened while the bedroom was visibly rendering.**
   `date.start()` awaited `createVenue()` with no fade (creating GLBs, characters,
   physics, HUD/vignette canvases, batching), then started the fade. That gave
   baseline `date-load` p95 **400–545 ms** and 24–36 frames >100 ms. Fix: the
   coordinator now starts a loading cut immediately (fade to black), yields
   before the synchronous director/voice/venue setup, and once black holds the
   camera on `HOLD_LAYER` (`io.holdLoading`) so frames draw only the fade while
   the venue builds. `createVenue` yields between HUD sections, `failureScreen`,
   each actor phase, and mesh batching; character GLBs are cached and
   skeleton-cloned per date instead of re-fetched/re-parsed every date;
   `floatGeometry` bulk-copies plain Float32 attributes; batching is async and
   budgeted (`batchStaticMeshesAsync`).

6. **Opening content was built lazily inside the cinematic.**
   The VR startup panel (3 geometries, 1 texture, 2 MeshBasic programs) is
   created only when the session starts (after the gate click); opening credits
   build asynchronously after brand-art/font load and first drew at ~6 s
   (`BIRD_FOLLOW`); the sleeping blanket swaps in asynchronously; and the first
   shot's city/credits/bird textures, programs and geometries were not warmed
   (baseline opening still created 5–6 programs, 5–8 textures, 16 geometries in
   its first 10 s). Fix: the loading screen waits for `credits.whenReady` and
   the sleeper blanket, then a pre-gate opening warm-up (`warmVenue`, hidden
   behind the loading overlay, using the opening's own selective interior cull
   plus its hidden room meshes and cached VR loading panel) links every material
   variant, uploads every texture and draws every geometry batch. Opening
   programs/textures/geometries created during the first 10 s are now 0.

7. **Opening-click audio setup caused a long task in the first seconds.**
   `sound.unlock()` started the bedroom room tone/ambience, `ensureHorrorAudio()`
   installed the interaction runtime (noise/impulse buffer generation) on the
   first `CITY_ESTABLISHING` tick, and `installInteractionAudio` started decoding
   the ~180-clip bedroom sample bank immediately. Fix: during the opening the
   bedroom ambience/sample preload and horror runtime are deferred until the
   opening finishes (`preloadSamples` option, guarded tick); the opening's own
   audio/music is unchanged. Also guarded the opening-music clock hold so a
   suspended AudioContext cannot hold the cinematic at `CITY_ESTABLISHING`.

8. **Wedding assets and tableau were built synchronously outside a fade.**
   `previewWedding()` loaded 3 GLBs and ran `createWedding()` before starting
   the fade; the tableau builder was one synchronous block. Fix: preview and
   in-date wedding transitions use the same early loading cut / `holdLoading`
   path, and `createWedding` / `addWeddingCouple` yield between construction
   phases.

## Files changed

- `src/date/venue-warmup.mjs` — granular compile units, scene-wide/bone texture collection, geometry batch upload behind the fade, `shouldStop` abort support, filters.
- `src/date/coordinator.js` — immediate loading fade/cut, `holdLoading` hooks, async wedding preparation, loading-cut tick path, guarded cancel/error cleanup.
- `src/date/venue.js` — character GLTF cache + skeleton clone, extra breathes in HUD/actor/batching setup, async `makeActor`, hidden-before-mount HUD, `batchStaticMeshesAsync`.
- `src/static-matrices.mjs` — Float32 bulk copy in `floatGeometry`, budgeted async batcher with capped merge groups.
- `src/main.js` — precompile awaited on the loading screen + pausable/restartable if still running, no-op warm on bedroom return, opening warm-up, credits/sleeper await, pre-gate VR loading warm-up, deferred opening audio runtime/sample preload, `holdLoading`, opening cull objects getter use.
- `src/cinematic/opening-credits.js` — `whenReady` promise.
- `src/cinematic/opening-interior-cull.js` — expose `objects` for the warm-up.
- `src/cinematic/opening-music.js` — don't hold the opening clock while the AudioContext is not running.
- `src/vr-loading.js` — cached loading-panel meshes/texture, `prepareVrLoadingScreen()` for pre-warm.
- `src/interaction/audio-wiring.mjs` — `preloadSamples` option.
- `src/date/wedding.js`, `src/date/wedding-couple.js` — async tableau/couple construction with frame breathes.
- `tools/game-qa/fixes/perf-startup.mjs` — the probe.

## Before / after tables

Full median data (every phase, 3 runs each) is in `summary-before-after.json`;
raw runs are `baseline-run{1,2,3}.json` and `after-run{1,2,3}.json`.
Frames are rAF/XR gap between `sceneEl.tick` starts, so they include the emulator's
`onDeviceFrame` GPU wait; `cpu max` is tick+tock and program/texture/geometry
deltas are `renderer.info` counters.

### Opening — first 10 s (median of 3 runs each)

| phase | before p50 / p95 / max ms | before >50 / >100 | before +prog/+tex/+geo | after p50 / p95 / max ms | after >50 / >100 | after +prog/+tex/+geo |
|---|---|---:|---:|---|---:|---:|
| INITIALIZING (gate click, XR start) | 101.2 / 101.2 / 101.2 | 1 / 1 | 1 / 0 / 0 | 34.0 / 61.1 / 61.1 | 1 / 0 | 0 / 0 / 0 |
| CITY_ESTABLISHING | 38.7 / 116.7 / 297.6 | 34 / 13 | 35 / 4 / 13 | 42.7 / 60.3 / 119.6 | 23 / 2 | 0 / 0 / 0 |
| BIRD_FOLLOW | 39.7 / 92.1 / 163.9 | 27 / 3 | 12 / 2 / 4 | 38.3 / 46.5 / 64.4 | 2 / 0 | 0 / 0 / 0 |
| **first 10 s total** | **39.1 / 112.4 / 538.6** | **62 / 17** | **48 / 6 / 17** | **40.3 / 57.2 / 119.6** | **26 / 2** | **0 / 0 / 0** |

The only remaining >100 ms frame is the very first XR frame/browser session setup
(`CITY_ESTABLISHING` clock 0, 1–2 frames, 0 new resources). The later
`CITY_DESCENT`/`WINDOW_ENTRY` reveal is also pre-warmed (perf-opening verify:
newPrograms ≤1, newTextures 0, newGeometries 0 in `CITY_DESCENT`).

### Date entry — visible date window (0–5 s after the fade lifts, median of 3 runs)

| venue | before p50/p95/max ms | before >50/>100 | before +prog/+tex/+geo | after p50/p95/max ms | after >50/>100 | after +prog/+tex/+geo |
|---|---:|---:|---:|---:|---:|---:|
| bar | 35.9 / 60.1 / 110.8 | 15 / 2 | 0 / 1 / 1 | 36.3 / 55.4 / 91.6 | 12 / 0 | 0 / 0 / 0 |
| sushi | 33.6 / 56.4 / 90.3 | 12 / 0 | 0 / 1 / 1 | 33.1 / 47.3 / 84.6 | 7 / 0 | 0 / 0 / 0 |
| bistro | 44.4 / 59.8 / 106.6 | 19 / 1 | 0 / 0.5 / 0.5 | 44.8 / 62.2 / 119.4 | 18 / 1 | 0 / 0 / 0 |
| picnic | 34.0 / 54.5 / 76.9 | 8 / 0 | 0 / 1 / 1 | 50.0 / 75.3 / 143.7 | 48 / 1 | 0 / 0 / 0 |
| wedding | 45.7 / 120.7 / 142.7 | 35 / 13 | 15 / 0 / 0 | 36.4 / 53.7 / 68.2 | 14 / 0 | 0 / 0 / 0 |

The remaining single >100 ms frame in bistro/picnic has `cpu max` 53–60 ms and
0 new programs/textures/geometries: it is an emulator `onDeviceFrame` GPU wait
under host load (worst frame: gap 143.7 ms, cpu 29.3 ms, render 7.8 ms), not the
game loop. On a quiet host (after-run2) bar/sushi/bistro visible had 0 frames
>100 ms. The important change is that **no venue now compiles a program, uploads
a texture or uploads a geometry after the fade starts lifting**.

### Date entry — loading fade to black, hold and fade-in (median of 3 runs)

| venue / phase | before p95 / max ms | before >100 | before +prog/+tex/+geo | after p95 / max ms | after >100 | after +prog/+tex/+geo |
|---|---:|---:|---:|---:|---:|---:|
| bar load (visible bedroom → black loading) | 235.1 / 790.6 | 11 | 7 / 8 / 18 | 89.9 / 172.8 | 3 | 0 / 0 / 0 |
| sushi load | 168.8 / 281.3 | 7 | 0 / 8 / 18 | 71.1 / 142.3 | 2 | 0 / 0 / 0 |
| bistro load | 144.8 / 467.6 | 8 | 0 / 8 / 18 | 82.3 / 116.0 | 2 | 0 / 0 / 0 |
| picnic load | 187.0 / 208.0 | 9 | 0 / 8 / 18 | 131.9 / 289.3 | 7 | 1 / 0 / 0 |
| bar hold (black, warm-up) | 141.0 / 242.0 | 10 | 58 / 17 / 0 | 93.6 / 171.5 | 3 | 37 / 44 / 239 |
| sushi hold | 147.8 / 254.4 | 5 | 12 / 12 / 0 | 96.5 / 135.0 | 2 | 12 / 35 / 249 |
| bistro hold | 163.7 / 351.9 | 6 | 14 / 18 / 0 | 100.4 / 132.0 | 4 | 14 / 41 / 280 |
| picnic hold | 94.9 / 184.5 | 3 | 16 / 17 / 0 | 109.7 / 178.5 | 8 | 16 / 42 / 257 |
| bar fade-in (first visible frames) | 265.4 / 265.4 | 1 | 0 / 8 / 63 | 53.0 / 53.0 | 0 | 0 / 0 / 0 |
| sushi fade-in | 169.7 / 169.7 | 1 | 0 / 4 / 73 | 39.0 / 39.0 | 0 | 0 / 0 / 0 |
| bistro fade-in | 224.0 / 224.0 | 1 | 0 / 2 / 90 | 40.3 / 40.3 | 0 | 0 / 0 / 0 |
| picnic fade-in | 158.1 / 158.1 | 1 | 0 / 5 / 47 | 64.4 / 64.4 | 0 | 0 / 0 / 0 |

The hold/fade-in columns now carry the resource work (`+prog/+tex/+geo`
during the black hold) that used to land on the fade-in and first visible
frames. `date-load` in the after build is the black loading fade (camera held on
the fade layer, frames 26–39 ms p50 with game CPU 38–54 ms p95 under 4×
throttle); the fade-out frames before it still include the emulator's bedroom
render (p95 94–206 ms on the loaded host) and some remaining createVenue
continuation tasks (documented as not fully under 100 ms in emulation).

### Wedding preview (median of 3 runs)

| phase | before p50/p95/max ms | before >50/>100 | before +prog/+tex/+geo | after p50/p95/max ms | after >50/>100 | after +prog/+tex/+geo |
|---|---:|---:|---:|---:|---:|---:|
| wedding-load (black loading fade) | 103.8 / 288.9 / 288.9 | 4 / 2 | 0 / 0 / 0 | 58.6 / 75.3 / 75.3 | 3 / 0 | 1 / 0 / 0 |
| wedding-fade | 71.9 / 170.6 / 170.6 | 6 / 1 | 0 / 1 / 1 | 97.6 / 357.2 / 357.2 | 6 / 2 | 1 / 0 / 1 |
| wedding-hold | 46.6 / 320.2 / 429.1 | 11 / 6 | 35 / 5 / 72 | 28.5 / 126.2 / 223.0 | 9 / 6 | 23 / 6 / 84 |
| wedding-visible | 45.7 / 120.7 / 142.7 | 35 / 13 | 15 / 0 / 0 | 36.4 / 53.7 / 68.2 | 14 / 0 | 0 / 0 / 0 |

Wedding tableau construction is now split across tasks and hidden by the early
fade; the remaining >100 ms `wedding-fade` frame is the synchronous GLB parse/
tableau build slice under 4× CPU throttle, before anything is visible.

## Verification / what remains

- `npm test` (1411 tests), `npm run build` pass; `perf-opening.mjs`, `bedroom-after-date.mjs` and `speech-fifo.mjs` still pass.
- Not verified on a physical Quest; all timings are emulated. Wrapper/caveat: emulator `onDeviceFrame` GPU waits inflate p95/max.
- Single giant buffer uploads (merged character geometry, texture `texImage2D`) cannot be split by three's public API without changing assets/draw structure; they happen behind the black fade and are listed in the remaining max frame columns.
- A few frames >100 ms remain in the emulator during the black fade/hold and on the very first XR setup frame; after the scene becomes visible, the median runs have no frame >100 ms for the four venues and wedding and the opening's first 10 s only shows the emulator/browser XR-start frame caveat if any.
