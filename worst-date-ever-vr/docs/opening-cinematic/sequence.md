# Opening sequence — state machine, controller, phone menu, wake-up

The opening runs from a black screen to first-person gameplay. It is the
city-and-bird approach, then the window entry, the bed, the real iClona on the
bedside table, the first ring, the main menu on the phone screen, COMEÇAR, the
second ring and the eyelid wake-up. The phone keeps ringing in gameplay until
the player picks it up.

| Module | Role |
| --- | --- |
| `src/cinematic/opening-states.mjs` | Pure state machine and `?opening=` parsing |
| `src/cinematic/opening-timeline.mjs` | Durations and cues (narration slots, phone, sound, camera) |
| `src/cinematic/opening-sequence-controller.js` | Clock, camera ownership, shots, cue dispatch |
| `src/cinematic/cinematic-camera-rail.js` | Catmull-Rom rails with easing, pose blending and applying poses |
| `src/cinematic/scene-anchor.js` | Anchor registry and the `scene-anchor` A-Frame component |
| `src/cinematic/bedroom-anchors.mjs` | Bedroom anchors computed from live transforms |
| `src/cinematic/phone-vibration.js` | Bounded vibration of the real phone body (`soft` and `strong`) |
| `src/cinematic/opening-audio.js` | Positional ring, buzz and tap on the interaction bus |
| `src/cinematic/phone-screen-menu.js` | Screens drawn on the phone canvas: activation, menu, settings, pressed, incoming |
| `src/cinematic/wake-up-transition.js` | Eyelid shader quad and wake keys |
| `src/cinematic/sleeping-bed-relief.js` | Anonymous sleeper under the duvet, with breathing |
| `src/cinematic/curtain-reactive.js` | Airflow on the curtains as the camera passes through |
| `src/cinematic/opening-ui.js` | Begin gate (ENTRAR EM VR / ASSISTIR NO NAVEGADOR), skip button, letterbox, fade and HTML hint |
| `src/cinematic/xr-cinematic-rig.js` | Immersive film: yaw-only rig driven by the shot (head stays free), fade sphere, dips, skip ring, in-headset prompts |
| `src/xr-emulation.js` | `?xremu`: installs the IWER Quest 3 runtime for headless or desktop XR QA |

## State machine

`OPENING_STATES` lists the states in order:

```
INITIALIZING → CITY_ESTABLISHING → BIRD_FOLLOW → BIRD_POV_TRANSITION → CITY_DESCENT
→ HOUSE_APPROACH → BRAKING → WINDOW_LANDING → LOOKING_INSIDE → WINDOW_ENTRY
→ BED_REVEAL → PHONE_FOCUS → FIRST_PHONE_RING → MAIN_MENU_IDLE → START_PRESSED
→ SECOND_PHONE_RING → WAKE_UP → FIRST_PERSON_GAMEPLAY
```

The pure transition is `openingTransition(snapshot, event)`, which returns `{ snapshot, changed }`.

| Event | Allowed from | Effect |
| --- | --- | --- |
| `BEGIN` | `INITIALIZING` | Goes to the first city state. Fired by the first user gesture, which also unlocks audio. |
| `ADVANCE` | timed states only | Goes to the next state. The controller fires it when the state's duration elapses. |
| `SKIP` | any pre-menu state | Goes to `MAIN_MENU_IDLE`, with the phone quiet. |
| `START_PRESSED` | `MAIN_MENU_IDLE` | Goes to `START_PRESSED`. |
| `RING_HELD` / `SESSION_RESOLVED` | `START_PRESSED` / `SECOND_PHONE_RING` | `SECOND_PHONE_RING` goes to `WAKE_UP` only once **both** have happened. `SESSION_RESOLVED` is remembered if it arrives early. |

`MAIN_MENU_IDLE` and `SECOND_PHONE_RING` never time out. The menu waits until the player acts, and the second ring waits for the VR session decision.

## Timeline config

`OPENING_TIMELINE` in `opening-timeline.mjs` is plain data. Override it with `resolveTimeline({ durations, cues })`, which validates its input: it throws on unknown or untimed states and on negative durations.

```js
durations: { CITY_ESTABLISHING: 2, BIRD_FOLLOW: 4, …, FIRST_PHONE_RING: 5.2, START_PRESSED: .55, WAKE_UP: 5.5 }
secondRingHold: 2.6          // minimum second-ring time before WAKE_UP
cues: [
  { state, at, kind: 'narration', id: 'n01', scene: 1, text: 'Mais um dia ensolarado na cidade.' },
  { state: 'FIRST_PHONE_RING', at: .55, kind: 'phone', action: 'ring:first' },
  { state, at, kind: 'sound',  action: 'city-bed-in' },
  { state, at, kind: 'camera', action: 'cross-window' },
]
```

- `at` is measured in seconds from the start of its state. Cues fire once, using a half-open window (`cuesBetween`).
- The menu appears at about 73 s.
- Use `scheduleOf(timeline)` to get absolute start times and `narrationSlots(timeline)` to get the ordered script lines.

**Narration is not voiced yet.** Every script line (n01–n13) is a `narration` cue. The controller emits it as `opening.on('narration', cue => …)` at the scripted moment. To voice it, attach audio or subtitles to that event and route the audio through `volumeBus(ctx, 'narration', 'nondiegetic')`.

## Controller API (for city and bird shots)

```js
const opening = window.__wde.opening;            // created in main.js setupOpening()

// 1. Shots — one handler per state; a registered handler replaces the default.
const off = opening.registerShot('BIRD_FOLLOW', {
  enter(ctx) { ctx.store.rail = ctx.rail([
    { position: 'city.bird_start', target: 'city.bird_start#target', fov: 62 },
    { position: [10, 20, 5], target: { anchor: 'opening.window_exterior', offset: [0, 1, 0] } },
    { position: 'opening.window_exterior', target: 'opening.window_exterior#target' }
  ], { ease: 'inOutCubic' }); },
  update(ctx) {                       // per frame
    const pose = ctx.store.rail.sample(ctx.progress);
    return ctx.clock < 1 ? ctx.blend(ctx.entryPose, pose, ctx.clock) : pose;   // { position, target, fov, roll? }
  },
  exit(ctx) {}
});
off();   // unregister
```

- **ctx fields:** `THREE`, `state`, `clock` (seconds in the state), `delta`, `duration`, `progress` (0..1), `anchors`, `entryPose` (the camera pose when the state started, so the shot can blend from it with no cut), `timeline`, `immersive`, `rail(keyframes, opts)`, `blend(a, b, t)` and `store` (scratch space for each state).
- **Return value:** `update()` returns `{ position, target, fov }` (Vector3 or arrays), or `null` to leave the camera alone. Returning `null` lets a bird controller pose the camera itself.
- **Exterior shots:** the default exterior shots are `exteriorApproach` (all city states through `BRAKING`, ending at `opening.window_exterior`) and `windowHold` (`WINDOW_LANDING` and `LOOKING_INSIDE`). Registering a shot for those states replaces them.
- **Hand-off:** the bedroom shots start from `opening.window_exterior` and blend in from `entryPose`. A bird shot only needs to end near that anchor.

### Events, control and QA

- **Events:** `opening.on('state' | 'cue' | 'narration' | 'done', fn)` returns an unsubscribe function. `state` passes `{ state, previous, snapshot }`.
- **Control:** `begin()`, `skip()`, `start()` (COMEÇAR), `key(code)`, `pointer(kind, at)`, `setImmersive(bool)`, `notifyPhoneHeld()` and `tick(dt)`. main.js calls `tick` every frame.
- **Getters:** `state`, `snapshot`, `active`, `ownsCamera`, `capturesInput`, `forcesDay`, `vrSupported`, `screen`, `anchors`, `clock`, `pose` and `timeline`.
- **QA:**
  - `jump(state, at)` jumps straight to a state, optionally at a time offset.
  - `seek(t)` moves the clock to time `t`.
  - `send(event)` sends a raw event.

### Host hooks

main.js passes these hooks when it creates the controller:

| Hook | When |
| --- | --- |
| `unlockAudio()` | On the first gesture and on COMEÇAR |
| `onState(info)` | On every state change. main.js uses it to fade in the room bed at `WINDOW_ENTRY`. |
| `onPerspectiveSwitch()` | When the eyes are fully closed during the wake-up. main.js reapplies the time of day here. |
| `placePlayer(spawn, { immersive })` | XR only, when the eyes are closed. The rig is turned and moved around the head so the player stands at `gameplay.wake_spawn`. |
| `releaseCamera(desktopPose \| null, spawn)` | On `FIRST_PERSON_GAMEPLAY`. Restores look-controls, WASD and the avatar. |
| `onGameplay()` | When gameplay starts. Shows "O celular está tocando…". |
| `phoneHeld() → bool` | Polled each frame. Pickup stops the ring and finishes the opening. |
| `onFinished()` | After pickup. |

## Camera rail API

`createCameraRail(THREE, keyframes, { anchors, ease })` builds a centripetal Catmull-Rom rail, sampled by arc length.

**Keyframe values.** Each keyframe has `position`, `target` and an optional `fov`. A value can be any of these:
- an anchor name; `'name#target'` uses that anchor's target
- `[x, y, z]`
- a `Vector3`
- `{ anchor, offset }`

**Sampling.**
- `rail.sample(u, out?)` returns a pose. It reuses a shared object, so clone the result if you need to keep it.
- The easings are `linear`, `inOutSine`, `inOutCubic`, `outCubic`, `inCubic`, `inOutQuint` and `dolly`.

**Helpers.**
- `blendPoses(THREE, a, b, t)` mixes two poses.
- `applyCameraPose(THREE, object, pose, camera, roll)` sets the pose with `Matrix4.lookAt`, which uses the camera convention.
- `readCameraPose(...)` reads a pose back from a camera.

## Anchor registry API

`createAnchorRegistry(THREE)` has three layers, and the highest one wins:

1. **Static** values: `set(name, { position, target, ...extra })` or `setAll(map)`.
2. **Tracked** objects: `track(name, object3D, { offset, target: { local } })` follows a live object.
3. **Overrides:** `override(name, value | null)` is for QA and hand tuning.

**Reading.** `get(name)` returns `{ position, target, … }`. `vector(name, 'position' | 'target')`, `has`, `names` and `missing(list)` cover the other lookups.

**Lifecycle.** `onChange(fn)`, `snapshot()` and `dispose()`.

**In markup.** `<a-entity scene-anchor="name: city.bird_start; target: 0 0 -5">` publishes the entity's world pose, including to registries created later. The opening's registry is `opening.anchors`.

`OPENING_ANCHOR_NAMES` lists the names the shots read.

**Bedroom anchors.** main.js `measureBedroomAnchors()` measures the sill, curtains, bed cover and phone screen from the loaded bedroom, and `computeBedroomAnchors()` turns those measurements into the anchors:
- `opening.window_exterior`, `opening.window_landing`, `opening.window_opening`
- `opening.window_interior`, `opening.bed_focus`, `opening.phone_focus`, `opening.phone_closeup`
- `gameplay.wake_spawn`

The shots use the **far pane** of the window, because the desk monitor blocks the near one. If the bedroom changes, these anchors update on their own. If the city moves the house or window, override `opening.window_exterior` or `opening.window_landing`, or track them.

## `?opening=` parameters

| Value | Starts at |
| --- | --- |
| *(absent)* | `INITIALIZING`: the begin gate, then the full opening |
| `off`, `0`, `false`, `no`, `skip` | Opening disabled. The old intro runs. |
| `phone`, `bed` | `BED_REVEAL` |
| `window` | `LOOKING_INSIDE` |
| `menu` | `MAIN_MENU_IDLE`, with the phone already showing the menu |
| any state name, for example `?opening=WAKE_UP` | That state |

`perf`, `benchmark`, `assetQA`, `venue`, `simple` and `qa` turn the opening **off** unless `opening=` is also given. This keeps the performance and QA tools unchanged.

**Input.**
- Enter or Space starts the opening at the gate.
- **Esc** or the "Pular abertura ›" button skips it. The pause menu ignores Esc while the opening has input.
- Enter presses COMEÇAR.
- The mouse hit-tests the real phone screen by raycasting it.

## Phone, vibration and VR entry

- **The phone.** It is the same `wde_51` prop used in gameplay. The menu draws through the overlay hook in `bedroom-phone.js`, so there is no second phone model.
- **Vibration.** It moves the physics body by a bounded offset, measured in mm, around the phone's settled pose. Slide stays under 6 mm and yaw under 0.08 rad. When the ring stops, the body returns exactly to rest and goes back to sleep (QA measured 0 mm of drift). Pickup stops it.
- **VR entry.** The gate's ENTRAR EM VR, the scene's VR button at any point, and COMEÇAR all call `vr.request()` (from `vr-entry.js`) synchronously inside the click gesture. Entering at the gate or mid-film plays the rest of the film in the headset (see *VR mode*). Entering through COMEÇAR (browser film) keeps the eyes shut until the wake-up; the wake-up waits for the session to resolve, and the second ring keeps going in the meantime.

## VR mode (immersive film)

The whole opening plays inside the immersive session: city, bird, window, bedroom, bed, phone focus, first ring, menu, second ring, wake-up, gameplay.

**Free head, moving rig.** The headset pose is never overridden or compensated: the user can look around freely the whole time. `xr-cinematic-rig.js` takes each shot pose (the same shot functions as on desktop) and moves only the player rig (the parent of the tracked camera):

```
rig yaw      = heading(shot target − shot position) − head yaw (captured)
rig position = shot position − R_y(rig yaw) · head offset (captured)
```

The head yaw and offset are captured when the rig engages and at every shot (state) entry, so each shot's look direction opens in front of where the user is facing and the head lands on the shot position. Under black (gate, dips, blinks) the capture applies at once; while visible, the new yaw and offset blend in slowly.

Comfort rules:
- **Level horizon.** The rig turns only in yaw; there is no rig pitch or roll. Shot pitch is the user's to look at, and the shot FOV is ignored.
- **Slow yaw.** Rig yaw changes only through an eased blend (time constant 0.55 s), capped at 0.5 rad/s.
- **No turning against the user.** The rig yaw holds still whenever the head turns faster than 0.35 rad/s.
- **Gentle speed changes.** The rig position follows the shot through a light low-pass (0.12 s). Cuts and black frames snap.
- **Dips and blinks.** Short (0.45 s) dips to black at the two perspective changes: into the bird's eyes (`BIRD_POV_TRANSITION` at 4.9 s) and back out to the house (`HOUSE_APPROACH` at 1.2 s), set in `XR_COMFORT.dips`. There is also a blink when the rig engages mid-film, and a blink at any one-frame cut over 1.2 m.
- **Full field of view.** There is no vignette or tunnelling at any point, including the bird POV and the fast flight.
- **Phone states.** These use a calm viewpoint about 0.4 m out and above the real phone, within reach, instead of the desktop close-up.

The rig is released at the wake-up switch, behind closed eyelids. It returns to level at its original height, `placePlayer` stands the player at `gameplay.wake_spawn`, and the rig rises with the eyelids.

**Input.** The opening owns XR input until gameplay (`openingXrInput` in `main.js`): no locomotion and no grabs. Rays and joints are read through the rig like in gameplay.

| Step | Controllers | Hands |
| --- | --- | --- |
| Gate (in headset) | trigger | pinch |
| Phone menu | laser + trigger on the real phone screen; hover and press haptics | pinch-ray, or index-finger poke (press under 8 mm, release over 20 mm) |
| Skip (before the menu) | hold B or Y for 1.5 s (radial ring) | hold the pinch for 1.5 s |

**Overlays.** Black fades are a head-locked sphere around the eyes. The eyelid shader widens in XR so it covers the headset FOV. The gate prompt ("Aperte o gatilho para começar") lazily follows the gaze; "Toque em COMEÇAR" floats just behind the phone.

**Per-frame cost.** The rig and helpers reuse preallocated objects; nothing allocates per frame in the rig.

## VR QA (IWER)

`?xremu=1` installs the Meta Immersive Web Emulation Runtime (Quest 3 profile, stereo; `?xremu=mono` for one eye) over the browser's own `navigator.xr`. `&xrinput=hand` starts with tracked hands. `?openingQA` exposes `window.__wde` in a build. The VR startup watchdog is 240 s under `?xremu` (software rendering is slow).

```
npx vite build --mode development --outDir /tmp/dist-vrqa && npx vite preview --port 5196 --outDir /tmp/dist-vrqa
OPENING_QA_BASE=http://127.0.0.1:5196/ node tools/opening-qa/capture-vr.mjs   # → docs/opening-cinematic/evidence/vr/
```

- **Run A (controllers).** DOM gate → ENTRAR EM VR → the whole film → laser hover + trigger on COMEÇAR → second ring → eyelids → gameplay with the same phone ringing. Every rendered frame records the rig pitch and roll (must be 0), the rig yaw rate (per game second) while visible, and that the rendered head equals rig × tracked pose. Free-head checks (`40-*`, `41-*`): at a city-flight shot and in the menu, the film clock is frozen and the head is turned (0.6 rad yaw, −0.3 rad pitch, 15 cm). The rendered camera must turn by exactly the head's rotation, the rig must not move, and the frame must change well beyond the render-noise baseline.
- **Run B (hands).** VR entered at the gate → in-headset gate prompt → pinch begins → menu → index-finger hover and poke on COMEÇAR.
- **Run C (skip).** `?opening=BIRD_FOLLOW`, VR entered mid-film → hold B → radial ring → menu.

Poll the page slowly (≥ 200 ms): fast `Runtime.evaluate` polling starves the emulated XR frame loop.

## Audio buses

`audio-design.mjs` provides four category gains: `narration`, `environment`, `music` and `interaction`. Use `volumeBus(ctx, category, layer)` to get one; it feeds the matching mix bus (`categoryBus`: narration→dialogue, environment→ambience, music→music, interaction→sfx), so the mix levels and dialogue ducking still apply.

`setCategoryVolume` and `categoryVolume` set and read the volumes, which are saved in `localStorage['wde.audio.categories.v1']`. The phone's Ajustes screen changes the same four values.

The ring, buzz and tap sounds play positionally from the phone on the `interaction` bus. Their files are in `public/assets/audio/opening/`, and `tools/audio/synthesize-opening-phone.mjs` regenerates them (CC0, deterministic).

## QA

```
npx vite --port 5183
node tools/opening-qa/capture-phone.mjs   # → docs/opening-cinematic/evidence/phone/
```

The script drives the real app, including real mouse events on the phone screen and Q to pick the phone up. It saves stills and three mp4 files.

`report.json` records these checks:
- the relief is visible
- the vibration displacement and the error from rest
- the menu waits with no timeout
- the hover id
- the phone is still ringing in gameplay
- the menu is on the same phone object
- look-controls are restored
- pickup finishes the opening
