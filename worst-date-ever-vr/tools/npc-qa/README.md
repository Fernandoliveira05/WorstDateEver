# NPC ragdoll QA harness

Prerequisites:

- `npm run dev` on `http://127.0.0.1:5173/`
- a Chromium with remote debugging on `http://127.0.0.1:9222`
  (headless SwiftShader is enough for the numeric tests and screenshots)

Run from the project root.

```sh
node tools/npc-qa/acceptance.mjs   # A/B/C/D/E/F/G/H/J/K/L/N/O -> docs/evidence/ragdoll/acceptance.json
node tools/npc-qa/impulse.mjs      # clean directional/off-centre/limb numbers
node tools/npc-qa/object.mjs       # light vs heavy prop impact
node tools/npc-qa/direction.mjs    # horizontal / vertical / diagonal force response
node tools/npc-qa/video.mjs fall   # frame sequence -> docs/evidence/ragdoll/fall
node tools/npc-qa/video.mjs gravity
node tools/npc-qa/video.mjs push
node tools/npc-qa/video.mjs walking  # walking actor gets a rig on a fast hand hit
```

The video harness pauses the A-Frame loop, hides HUD/table props, and renders
with a temporary side camera so the physical body is visible. It does not change
gameplay code paths; the physics world, rig, states and solver are the same.
The `walking` scenario warms up only to the seating transition, before the date
has a rig, then delivers a hand punch through the sensor activation path.

The in-game debug surface is available at:

- `?debug=ragdoll`
- `?ragdollMuscles=0`
- `window.__wde.date.active().npcPhysics.debugState()`
- `window.__wde.date.active().npcPhysics.setMusclesEnabled(false, 0)`
- `window.__wde.date.active().npcPhysics.applyImpulse(0, 'pelvis', {x: 40, y: 0, z: 0})`
