# Orchestrator notes (measured facts for the agents)

## Laptop placement (measured by raycasting `public/assets/bedroom/scene.glb.gz`)

- Current laptop root `Notebook dobrável` in `src/bedroom-props.js` is at `[-0.43, 1.035, 2.795]`.
  The surface under it is the painted cabinet/drawer unit (`room_Paint-477073`) whose top is **y = 0.852**:
  the laptop floats ~18 cm above the drawer unit. This is the bug the user reported.
- The **main desk** (with the monitor) is `room_Surface-Walnut-FADEBA…`: top at **y = 0.900**,
  spanning roughly **x 0.55 → 1.75, z 2.62 → 3.10+**.
- The monitor (`desk-monitor`, `src/bedroom-furniture.js`) occupies x 0.59 → 1.15, z 2.94 → 3.14 on the back of the desk.
- A fabric desk mat (`room_Surface-Weave-455C54…`) sits on the desk at **y = 0.928**, x ≈ 1.25 → 1.55, z ≈ 2.65 → 2.90.
- Target: put the laptop on the main desk to the right of the monitor, on the mat, base resting on y ≈ 0.928
  (e.g. root `[1.40, 0.928, 2.80]`, facing the chair at −z, i.e. screen hinge at the back +z side),
  and **closed** at start. Re-check with the probe and in the headset; adjust x/z so it does not overlap the monitor,
  headphones (`[1.431, 1.035, 3.160]`, on a riser at y 1.03) or the mat edge. Update its static/dynamic collider
  accordingly (the old static collider in `data.colliders` must be removed: the laptop becomes a dynamic assembly).
- Probe script (copy into the repo under tools/ if useful): a gltf-transform + three.js raycast over the decoded scene
  (meshopt) — see `tools/scene-height-probe.mjs` if the agent adds it.
