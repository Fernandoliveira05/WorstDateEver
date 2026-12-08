# Physical interaction framework: orchestration brief

Every agent working on this branch (`feat/physical-interaction-framework`) reads this file first,
then `REFERENCE_GUIDE.md` (the full technical guide with references), then `PROGRESS.md`.

## Project facts (verified by the orchestrator)

- Engine: **A-Frame 1.8 (three.js) + cannon-es 0.20 WebXR**, built with Vite. Target headset: Meta Quest (browser).
  It is **not** Unity/Unreal: translate the guide's Unity terms (Rigidbody, HingeJoint, ConfigurableJoint,
  FMOD) into cannon-es (`CANNON.Body`, `HingeConstraint`, `LockConstraint`, `PointToPointConstraint`,
  custom PD forces) and Web Audio (the existing `src/audio-design.mjs` + `content/shared/audio-design.json`).
- Tests: `npm test` (node --test, ~430 tests, all green at branch start). Build: `npm run build`.
  Keep all tests green; add tests for every new pure module.
- Physics: `src/physics-world.mjs` (step 1/72, sub-steps 3), `src/bedroom-physics.js` (bedroom bodies,
  grabbing, drawers), `src/bedroom-solid-contact.js`. Hands/grab: `src/hand-grab.mjs`, `src/grasp.mjs`,
  `src/grip-pose.mjs`, `src/hand-pose.mjs`, `src/hand-actions.mjs`, `src/bedroom-grips.mjs`, `src/avatar-hands.js`,
  `src/xr-hands.mjs`, `src/xr-input.js`. Objects: `src/bedroom-props.js`, `src/bedroom-wardrobe.js`,
  `src/bedroom-furniture.js`, `src/bedroom-garment.js`, `src/food-eating.js`. Main glue: `src/main.js`.
- Audio: everything routes through `content/shared/audio-design.json` (cues, `synth:`/`file:` sources,
  3D spatial modes) and `src/audio-design.mjs`. See `docs/audio-design.md`.
- Blender is installed (`blender` on PATH) and can be run headless (`blender -b --python script.py`) to make
  fracture pieces, split meshes and collision proxies. Store scripts in `tools/blender/`.
- Docs in this repo are written in Portuguese (pt-BR) when user-facing; code comments in English.
- Run the game for the Quest: `docker compose up -d --build` (only the orchestrator does this at the end).

## What the user asked for (verbatim intent)

1. **Sound design**: material-based object/ambient interaction sounds (impacts, breaks, touches, scrapes) that
   depend on the material; ambient sound and music targeting the player's feelings; horror stingers/jumpscares.
2. **Hands and grabbing like Half-Life: Alyx**: authored default grab poses per object that the virtual hand
   "sticks" to; an enlarged grab-assist radius to grab/catch objects in the air; throwing driven by real
   acceleration with gravity, object weight and player strength; hands always collide with objects and walls
   (never pass through); slapping/pushing loose objects without pressing grip; doors open by turning the knob
   and pushing/pulling; some objects held with both hands depending on size; **heavy objects can be held one-handed
   only ~2 s, then drop, and need both hands**; cups show a gravity-aligned liquid surface line, sloshing, drinking;
   carrying containers with loose objects inside (plate with food, bucket full of items) with real collision and
   gravity, without contents falling through or jittering unnaturally.
3. **Every object interactable**, explored this way. Wardrobes open/close physically like the drawers and bedroom
   door and contain clothes/other items that can be grabbed and thrown.
4. **Laptop**: currently floats on top of a drawer; must sit on the main desk next to the monitor, start
   **closed**, open/close by grabbing the lid (no button), and be **breakable** (component damage: screen, lid
   hinge, casing). Use Blender for broken pieces if needed.
5. **Reusable**: data-driven components/profiles so new objects and scenes reuse the mechanics without new
   bespoke code.

## Shared architecture (all agents follow it)

One profile per interactable object, composed from optional modules (see REFERENCE_GUIDE.md §5):
`PhysicsBody`, `MaterialProfile`, `GrabProfile` (grab points + poses + `twoHanded` / heavy rules),
`PhysicsAudio`, `MechanicalJoint` (hinge/slider/knob latch), `DamageProfile` (thresholds, fracture pieces),
`Container` (hollow compound colliders, support surface), `LiquidContainer`, `HapticProfile`.
Profiles are data (JSON under `content/shared/` or frozen objects in `.mjs`), consumed by generic runtime code.
Pure logic goes in `.mjs` modules that are unit-testable without a browser.

## Working rules

- Work on the current branch in the shared checkout. Do not create other branches, do not push, do not run
  `docker compose`. Commit your work in small logical commits with clear messages when tests pass.
- Before editing, read the existing implementation; extend and reuse it instead of replacing working systems.
- Do not mark anything done because code was written: run `npm test` and `npm run build`, and state what
  could only be validated in a headset.
- At the end, append a section to `docs/interaction-framework/PROGRESS.md`: what you did, files changed,
  tests added, what is left, and any risk for the next agent.
