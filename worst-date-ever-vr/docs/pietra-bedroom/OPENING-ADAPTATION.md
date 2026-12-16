# Opening adaptation — Pietra bedroom

Adaptation of the opening cinematic, city view and phone flow to the new
Pietra bedroom (4.5 × 5.0 m; north-wall window `Janela_*` / `Peitoril`, north
entrance `Porta`, desk under the window, bed/nightstand south-east, wardrobe
south-west, mirror east). Nothing was committed and the night corridor /
creature / candy-machine code was left untouched (it is being removed by the
team).

## What changed

### 1. Bird landing and window/city coordinate frame

The city (model, roads, `city-bounds.json`, `city-anchors.json` and
`bedroom-window.json`) is authored in the legacy street frame with the street
window on `+Z`; `dressBedroomStreet` rotates it 180° about Y and translates it
by `(0.235, -0.005, 0.925)`. After the new bedroom swap the generated anchors
were still in that legacy frame while the bedroom anchors were in the new room
frame, so the bird landed on the south-east wall instead of the window.

- `src/city/bedroom-window.mjs`
  - added `CITY_PLACEMENT` and pure transforms `cityPointToBedroom`,
    `cityDirToBedroom`, `cityBoxToBedroom`, `cityOpeningToBedroom`,
    `cityAnchorToBedroom`, `cityBoundsToBedroom`, `cityWindowToBedroom`,
    `cityWalkToBedroom`;
  - added `findBedroomWindow(scene)`, measuring the north window opening,
    wall faces and interior sill from the `scene.json` colliders (the static
    batcher merges `Peitoril` before the opening is measured).
- `src/bedroom-street.js`
  - uses `CITY_PLACEMENT` for the city group transform and converts the city
    anchors, walk lines and `city.window` into bedroom/world space at load;
  - fixed `clipCityInsideRoom` to skip raw shaders that do not use the
    standard three.js vertex/fragment chunks. The city sky globe's
    `ShaderMaterial` was being wrapped and failed to compile
    (`vWdeCityWorld` undeclared), leaving the opening sky transparent/void;
    the sky globe and horizon now render.
- Rebuilt the city from the current `bedroom-window.json` so the house shell,
  facade, exterior granite sill and bounds match the new north-wall window
  (`tools/city/build-city.py` output → `tools/city/optimize-city.mjs` →
  `tools/city/anchors.mjs` → `npm run assets:ensure`). In this environment
  Blender 5.3 lacked `libbf_intern_meshopt_bridge.so`; the build inputs under
  `public/assets/sourced/` were decompressed to a temporary directory for the
  Blender import step only. No source or bedroom assets were modified.
- `src/cinematic/bedroom-anchors.mjs`
  - `computeBedroomAnchors` now accepts the real `windowOpening` and `wall`
    faces (room frame) instead of inferring them from the sill board. The
    window sill `Peitoril` projects 25 cm into the room, which previously made
    `sillY` / pane x wrong. Opening width is now used for the centre mullion
    panes, so the far pane (`x = -1.349`) matches the city landing
    (`x = -1.351`);
  - phone close-up/focus shifted 10 cm along the screen's right edge and kept
    clear of the south wall and the bedside-lamp static collider;
  - anchor output includes the measured interior sill and opening boxes.
- `src/main.js`
  - `measureBedroomAnchors` measures the window from `scene.json` colliders
    via `findBedroomWindow` (legacy mesh scan retained as fallback);
  - the dev clearance guard receives city bounds transformed into world space
    and the already-transformed `city.window.opening`.
- `src/cinematic/opening-clearance.mjs`
  - `colliderBoxes` excludes transparent `room-glass` panes (the window the
    camera enters through, and the mirror glass on the east wall); solid wall
    pieces, frames and furniture remain checked.
- `src/cinematic/opening-shots.js` / `opening-shots.config.mjs`
  - `findInnerPerch` uses the live interior sill board (not wall faces) and
    perches on its outer half, clear of the desk monitor that overhangs the
    room-side sill edge; curtains are no longer excluded from the obstacle
    search, so the hop lands inside the visible opening strip;
  - `yardPose` braking camera raised (`.55` / birdUp `+.68`) so it clears the
    front garden wall (`player_muro`) with margin;
  - `LOOKING_INSIDE` camera offset now `[-.25, .72, 1.3]` (relative to contact,
    lookInto 3.2, fov 54): frames the new window/exterior sill and bird below
    while seeing into the new room over the desk monitor; camera stays clear
    of the facade, curtains and furniture.
  - Window-entry rail passes through the west pane (`contact.x = -1.351`),
    within the new window opening, not the wall/frame.

### 2. Music sync

`src/opening-music-config.js` is unchanged functionally (`dropTime: 31.0`,
`syncMark: 'contact'`, no pitch/playback-rate change); only the comment was
updated to the current computed contact mark (`plan.marks().contact =
28.15149150660986 s`, file offset `2.848508 s` instead of the old-room
`2.868 s`). Scheduling is still computed from `plan.marks().contact` in
`main.js` / `createOpeningMusic`.

Measured in a real headless Chromium run (`tools/opening-qa/capture-full.mjs`,
`window.__openingMusicDebug.measuredAtContact` in
`docs/pietra-bedroom/evidence/opening/report.json`):

```json
{
  "mark": "contact",
  "landingAt": 28.15149150660986,
  "dropTime": 31,
  "audioPosition": 31,
  "error": 0,
  "samplePosition": 31.019175160056804,
  "sourceStarted": true
}
```

- **|audioPosition − 31.0| = 0.000 s** at the interpolated contact mark
  (nearest sample +0.019 s), well inside the 0.05 s target.
- schedule: `{ mode: "synced", startDelay: 0, fileOffset: 2.8485084933901383,
  fadeIn: 0.35, dropAtSequenceTime: 28.15149150660986, aligned: true }`.
- Flight durations recomputed from the route: `BIRD_POV_TRANSITION 7.197`,
  `CITY_DESCENT 11.072`, `HOUSE_APPROACH 2.2`, `BRAKING 0.85`,
  `WINDOW_LANDING 3.767`, `routeEnd 27.318`, `contact 28.151`, `landed 29.485`.

### 3. City / window view (day and night)

- Rebuilding the city against the new `bedroom-window.json` aligned the house
  shell, roof and exterior sill with the new room outer walls; the opening
  route now lands on the new exterior sill at `[-1.351, 1.012, -2.885]`
  (west pane, 3.5 cm from the outer edge), with `normal [0,0,-1]`,
  `facing [0,0,1]`.
- Fixed the sky globe shader wrapping bug above (previously the sky rendered
  as transparent/body background in every opening shot — a visible void).
- Verified day/night through the new north window and the opening flight
  shots: city blocks, street, cars and horizon surround the window; no gaps or
  void. No extra city dressing was needed beyond the shell rebuild and sky
  fix. Night view uses the existing night preset (lit windows, car lights,
  dark facades).
- `tools/city/game-window.mjs` camera views/menu-close updated for the new
  north window.

### 4. Phone flow / phone-adjacent UI

- Phone `wde_51` is on the new nightstand at `[0.30, 0.671, 2.21]`; the
  opening camera, read-phone camera, vibration, pickup and narration prompts
  (“O celular está tocando. Pegue-o na mesa de cabeceira.”) work from the new
  spawn (`[-0.15, 1.53, 0.80]`).
- Verified the full in-game phone flow from the new spawn in headless
  Chromium (`tools/opening-qa/capture-pietra-phone.mjs`): Q/“Ler celular”
  pickup → launcher → dating app intro → identity → preference → browse →
  like/match → night hub → launcher settings (effects + window preset) →
  `IR AO ENCONTRO` starts the real park date (`date.active()` true). See
  evidence in `docs/pietra-bedroom/evidence/opening/phone/`.
- Opening phone menu (COMEÇAR/Ajustes settings round-trip), wake-up and
  pickup are covered by `capture-full.mjs` and `capture-phone.mjs` evidence.
- `src/bedroom-candy-hints.js`: the door hint label offset now uses the
  direction from the door handle toward `roomPoint` instead of the old
  hard-coded `z -= .22` (south-door) offset; corridor behavior itself was not
  changed.
- `src/game-machine.mjs`: when the playable-slice fallback picks Caio for a
  preference with no playable match (e.g. `women`), the saved preference is
  normalised to `all` so the bedroom-to-date handoff validates and
  `IR AO ENCONTRO` works for every preference button.
- `src/bedroom-laptop.js`: default base position/yaw updated to the new
  dresser (`[0.55, 0.867, -2.21]`, yaw π); tests updated to the new desk
  collider.
- `src/main.js`: curtain disturb threshold moved from old `z > 3.04`
  to the new north window (`z < -2.05`, y .9–2.4).
- `src/physics-world.mjs`: unused `buildBedroomColliders` helper updated to
  the new room shell/furniture (no runtime caller; kept for API parity).
- `content/shared/audio-design.json`: added minimal catalog objects (names,
  materials) for the 8 Round-4 style props that appeared in `scene.json`
  during the concurrent asset pass (`desk-pen-cup`, `desk-sticky-notes`,
  `desk-spiral-notebook`, `shelf-book-stack`, `desk-storage-basket`,
  `floor-wastepaper-bin`, `shelf-lucky-cat`, `shelf-pothos`); the audio
  catalog test requires every scene prop.

### 5. Tests and QA tools

- Updated opening anchor/controller fixtures to the Pietra room geometry and
  city contact timestamp (`tests/opening-anchors.test.mjs`,
  `tests/opening-controller.test.mjs`, `tests/opening-music-sync.test.mjs`).
- Added `tests/opening-pietra-room.test.mjs`:
  - the transformed city bird landing point is on the new north window's
    exterior sill (west pane, within the opening span, outside the wall,
    matching the transformed exterior sill bounds) and the flight route never
    enters the room volume;
  - measured opening camera anchors (`window_interior`, `bed_focus`,
    `phone_focus/closeup`, `wake_spawn/low`, landing/looking cameras) and a
    25-sample window-entry path pass `checkCameraClearance` against the real
    room colliders + transformed city bounds; a point inside the wardrobe and
    a point inside the north wall are rejected.
- Updated laptop/audio fixtures and added a handoff assertion for the
  women-preference fallback in `tests/game-machine.test.mjs`.
- `tools/opening-qa/capture-full.mjs`: transforms city bounds/window into the
  room frame for clearance, transforms city traffic poses before the
  low-pass car check, records `__openingMusicDebug.measuredAtContact`, and
  filters audio-clock capture stalls when reporting camera jumps.
- Added `tools/opening-qa/capture-pietra-phone.mjs` (in-game phone flow).
- `npm test`: **1302 tests, 1302 pass, 0 fail**.

## Evidence (`docs/pietra-bedroom/evidence/opening/`)

- `00-begin-gate.png` … `21b-phone-picked-up.png`, `opening-full.mp4`,
  `report.json`, `camera-path.json` — full real-time opening run
  (`capture-full.mjs`): checks all true (`carUnderLowPass`, `reliefVisible`,
  `menuWaits`, `hoverId: start`, `stillRinging`, `birdHidden`, `openingFinished`,
  `cameraJumps: []`), clearance `ok: true` (0 violations), music sync error 0.
  Includes `08-feet-contact-sill.png`, `09-perched-stable.png`,
  `10-view-through-open-window.png`, `12-curtains-react.png`,
  `11-entering-bedroom.png`, `13-anonymous-sleeper.png`, phone menu/ring/wake
  shots.
- `credits/report.json` + `t*.png` — title + 8 names on the new route; no
  collision nudges, no warnings, font loaded.
- `city-window/game-window-view.png`, `game-window-wide.png`,
  `game-window-down.png`, `game-window-view-night.png` — view out of the new
  north window day/night (city/houses/street, no void).
- `phone/01-spawn.png` … `13-date-started.png` + `report.json` — in-game phone
  flow from the new spawn including match/hub narration, settings toggles and
  the park date starting (`dateStarted: true`, all checks true).
- `opening-phone/` — `capture-phone.mjs` opening-half run including
  `17b-settings.png` (Ajustes round trip), menu, wake-up and pickup.

## Remaining issues / notes

- **Looking-inside composition**: the desk monitor sits under the new window
  and overlaps part of the lower bed from outside, so the `LOOKING_INSIDE`
  shot looks over it from a higher/wider outside pose; the bed, sleeper relief
  and room are visible, plus the perched bird on the exterior sill. The
  horizon mullion of the real window crosses the frame.
- **Concurrent work**: `scene.json` and `interaction-profiles.json` changed
  during this task (Round-4 style props). The audio catalog entries for those
  8 props are minimal (name/material only); the style-prop author may want
  bespoke hit/drop cues. Rebuilt `city.glb`/`city-vehicles.glb` were recorded
  in `content/shared/lossless-assets.json` via `npm run assets:ensure`.
- **Legacy fallbacks**: old-room fallback builders remain in
  `src/bedroom-wardrobe.js` (old 2-door GLB path, exercised by old fixture
  tests), `src/bedroom-nightstand.js` (procedural fallback when `Abajur`/
  `Despertador` nodes are absent) and the old-wardrobe collider fallback in
  `src/bedroom-physics.js`; none is used by the new-room runtime.
- **Corridor**: left as-is per instruction (`Corredor`, locked doors, candy
  machine, creature, corridor-relative candy hint text); only the hint label's
  offset was made relative to the room point.
- **Night window view** is intentionally dark like the existing city night
  preset; lit windows and car lights are visible, no void, no additional
  night-only props were added.
- **No commits** were made.
