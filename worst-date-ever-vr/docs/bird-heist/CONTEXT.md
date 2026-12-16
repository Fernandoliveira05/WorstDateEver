# Codebase context for the bird-heist build

What a builder needs to know about the codebase before implementing `docs/bird-heist/SPEC.md`.

## Stack and layout

- A-Frame 1.8 (three.js) WebXR game, plain JavaScript ES modules, built with Vite 7. No TypeScript, no framework.
- Physics: `cannon-es` 0.20 (`src/physics-world.mjs`, `src/physics-substep.mjs`). Characters use the ragdoll rig in `src/date/npc-ragdoll.mjs` and `src/date/hit-reactions.mjs`.
- `src/main.js` boots the scene and registers the root `wde-bedroom` component. A-Frame components are few (`AFRAME.registerComponent` appears in `src/main.js` and `src/cinematic/*.js`). Most game objects are plain three.js objects driven by per-frame `tick(dt)` functions, not components.
- `src/date/`: the date (all venues). `venue.js` (~5000 lines) builds a venue and returns its API (`tick`, `events`, `npcPhysics`, QA hooks). `director.mjs` is the pure date state machine (beats, choices, relationship). `coordinator.js` owns the active date (`window.__wde.date`).
- `src/date/picnic.js`, `park-scene.js`: the park picnic. The park venue id is `cafe`, persona `caio`. Picnic props come from `content/shared/park-layout.json`.
- `src/cinematic/`: the opening cinematic, including the bird (`bird-controller.js`, `bird-animation-controller.js`, `bird-flight-path.mjs`, `bird-sequence.mjs`).
- `content/shared/*.json`: authored data (events, reactions, dialogue, layouts). `unity/.../FirstDate/events.json` mirrors `events.json`; leave the Unity copy alone unless a task names it.
- `tests/*.test.mjs`: `node --test` unit tests (about 1300, all passing). Never edit existing tests; you may add a new test file.
- Player-facing text is Brazilian Portuguese.

## How a scripted event works (the dog-poop event is the template)

1. Catalog entry in `content/shared/events.json` (`id`, `category`, `visual`, `passive`, `personaIds`, `venueIds`, timing gates, `choices` with `relationshipDelta` and `contextSummary`, `summaryTemplate`). The schema is `specs/002-vr-first-date/contracts/world-event.schema.json`.
2. The director (`director.mjs`) opens a beat for the event: phases `announce` → `animate` → `choice_window` → `resolve` → `cooldown`. `director.choose(choiceId, { passive })` resolves it, applies the choice's relationship delta and records `{ eventId, choiceId }` in `view().actions`.
3. `event-presentation.mjs` (title/anchor/gesture) and `event-feedback.mjs` (the date's spoken line and gesture per choice and persona).
4. `venue.js` drives the visuals per frame. See `driveDogEvent(...)` near line 1660: it starts on the beat's phases, moves the actor, plays clips, and on any exit (resolved, abandoned, teardown) restores everything it changed.
5. A QA hook on the venue API, next to `dogEventQA` (near line 3889): deterministic control for headless tests. `window.__wde.date.active()` is that venue API on a `?perf` build.

Clean-up rule: anything an event spawns or changes is undone when the beat ends or the venue tears down. No per-frame allocations in `tick` (Quest frame budget); reuse vectors.

## Props, breakage and audio

- Picnic props are cannon-es bodies with a `prop` record (`id`, `mesh`, `body`, `material`, `breakSpeed`, `owner`, `broken`). `src/date/venue-impacts.js` shatters a free prop when an impact exceeds its material threshold: it sets `prop.broken = true`, hides the mesh, removes the body, spawns shards and emits `damage` and `break` events that the audio layer turns into sound. Reuse it; do not write a second breakage system.
- The picnic bottle is `picnic_kombucha` ("Kombucha de morango", glass, `breakSpeed` 3, size 0.10 × 0.33 × 0.10 m, on the blanket).
- A prop held by a hand has `prop.owner` set and cannot break.
- Audio cues are resolved by `src/audio-design.mjs` from `content/shared/audio-design.json`; impacts and breaks already sound through the venue events.

## Assets (reuse; do not add new ones unless the task says so)

- Bird: `public/assets/bird/bird.glb` + `bird.clips.json` (sabiá, ~0.19 m long, +Y up, +Z beak forward, origin between the feet). Clips: Idle, Fly_Flap, Fly_Glide, Bank_Left, Bank_Right, Descend, Brake_Flare, Landing, Perch_Idle, Head_Turn, Takeoff, Hop_In. Load with `loadBird(THREE, loader)` / `createBirdController` from `src/cinematic/bird-controller.js`; animate with `createBirdAnimator`.
- Flight paths: `createFlightPath(points)` and `createSpeedProfile` in `src/cinematic/bird-flight-path.mjs` (centripetal Catmull-Rom, arc-length parametrised).
- Park ambience already has bird song (`public/assets/audio/sfx/ambience/park-birds-*.ogg`).
- Do not change anything under `public/`. If an asset change is truly needed (an attachment point, a missing clip), say so instead.

## Checking your work

- `node --test tests/<file>.test.mjs` for focused unit tests; `npm test` runs all ~1300 (all must keep passing).
- `npm run build` builds the game into `dist/`.
- `npm run build && node tools/game-qa/bird-heist/run.mjs --dist dist --smoke --tests bird-heist.mjs` loads `?perf&venue=picnic` in headless Chromium, fails on any console error, exception, failed asset or unregistered component, then runs the bird-heist scene test. It prints one `RESULT {...}` JSON line.
- Headless Chromium has no VR: controller, hand and haptics paths must be reachable from a QA hook, and their feel is checked by a human afterwards.
