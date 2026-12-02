# Articulated active ragdoll for venue NPCs — 2026-11-30

This document supersedes `npc-physical-2026-11-30.md` and
`npc-physical-qa-2026-11-30.md`.


## 2026-12-01 fix pass (current)

The first implementation still activated a rig for every seated actor and let
the active pose drift/jitter. This pass changes the policy and stability:

### Activation

- **No rig at rest.** A seated or walking NPC starts animation-only. The date
  at the table has `rigs: 0`; there is no idle physics body to tremble, clip or
  be mistaken for a ragdoll.
- A rig is created only when a player hand or thrown prop reaches the NPC:
  - fast hand sweep (the same `handImpactKind` gate as before);
  - slow/sustained hand contact with speed > 0.25 m/s inside the sensor shell;
  - a recently released prop moving into the sensor.
- The route reference is frozen on activation, so the pathfinder cannot drag
  the new body.

### Hand scale and force response

- The hand proxy is now **1.0 kg**, not the old 5 kg. A 1.5 m/s tap is a
  `staggering` push, not a ragdoll; a 3 m/s push is near the ragdoll boundary;
  a 5–8 m/s slap/punch enters ragdoll.
- Target-mass severity is floored at 1.5 kg so a light hand/forearm hit does
  not translate a small contact into a full-body ragdoll.
- Sustained slow pushes activate through proximity and keep the rig alive while
  contact continues (`lastContactAt`), then release back to animation.

### Ragdoll stability

- In full ragdoll the muscle target is **0** (not 2.5 %) and the custom hinge
  limit torques are disabled, so the solver is not woken every frame.
- Settled bodies sleep. A downed body reports `fastest: 0`.
- Self-collision is enabled for non-adjacent parts in
  partial/staggering/ragdoll/recovery; active/seated skips it to avoid fighting
  the authored reference.
- NPC contact stiffness was raised to reduce floor/furniture penetration.

### Recovery policy

- A settled body close to its support and with its head off the floor runs the
  recovery ramp and returns to animation.
- A body that cannot get up after the recovery budget becomes **downed**:
  it stays a settled physical body, sleeping, instead of being yanked into the
  chair or teleported into animation.
- A new player hit wakes a downed rig and resets the settle timer.
- The current strong-sweep run has bistro/bar/picnic recovering and sushi
  settling downed. This is the intended difference: recovery is attempted
  only when physically plausible.

### Current verification

- `npm test`: **184/184 passing**.
- Browser interaction harness, all venues: initial `rigs: 0`; all enter
  ragdoll. In the current strong-sweep run bistro/bar/picnic recover→animation
  and sushi settles downed with `fastest: 0`. Downed is the deliberate
  terminal policy when the body cannot get up; a new hit wakes it.
- Bistro speed presets (threshold 3.9): tap 1.5, push 3.0 and slap 5.0 →
  `staggering`; punch 8.0 → `ragdoll`. A horizontal 4 N·s chest impulse still
  crosses the ragdoll threshold.
- Slow sustained push: activated, chest moved 0.060 m, returned to animation.
- Thrown bottle: activated a real rig and produced object impacts on the arm.
- No deep self/environment contacts in the current diagnostics (`deepSelf` and
  `deepEnv` are 0); worst transient floor/self gap is about 1–2 cm.

[Current diagnostics](evidence/ragdoll/diagnostics-current2/README.md) ·
[interaction results](evidence/ragdoll/interaction-current.jsonl)

## What was wrong before

The previous system looked animation-driven because it was:

- **Sensor-only.** Fourteen sphere sensors followed animated bones. They had no
  mass, inertia, velocity or collision response.
- **Kinematic root.** `updateActor()` rewrote `actor.position` from the route
  every tick. Impacts could only add a small cosmetic root offset.
- **Animation-owned bones.** The mixer ran, then seat IK ran, then the reaction
  layer multiplied bone quaternions by spring offsets. The animation always
  owned the pose; physics never did.
- **No joints.** Limbs were visual children of bones. Nothing connected
  body parts or propagated torque through the body.
- **Canned fall.** The “knockdown” was a timed root tilt/drop and a timed
  recovery. It was not a simulation.
- **Classifier-driven.** An impact was converted into a name (`tap`, `punch`,
  `slap`) and a set of bone rotations. Momentum was never transferred.
- **Seated root placement.** The date was moved onto the chair procedurally and
  then animation rewrote it every frame; the chair had no physical relationship
  with the NPC.

The new system removes each of these causes instead of exaggerating the old
reaction layer.

## Physics backend

The game already runs **Cannon-es 0.20** for props, tableware, doors and the
venue shell. The ragdoll extends that same world rather than introducing a
second solver:

- shared static furniture/floor colliders;
- shared prop and hand bodies;
- one solver, one contact graph, one fixed timestep;
- no double simulation and no manual re-creation of prop momentum.

Cannon-es does not expose every feature of Bullet/Rapier. The implementation
therefore uses:

- **ConeTwistConstraint** for shoulders, hips, neck, head, wrists, ankles and
  torso segments;
- **HingeConstraint** for elbows and knees, plus bounded limit torques for the
  missing angle limits;
- **PointToPointConstraint** for the bounded seated support;
- box/cylinder/sphere primitives instead of native capsules;
- quaternion PD torques instead of native angular motors.

The fixed step remains `1 / 90 s` with up to five substeps. The venue solver
iterations are raised to 16 while a ragdoll system is active.

## Rig

`src/date/npc-ragdoll.mjs` builds 16 dynamic bodies per NPC:

| Body | Mass (kg) | Collider |
| --- | ---: | --- |
| pelvis | 5.0 | box |
| chest | 8.0 | box |
| neck | 0.6 | cylinder |
| head | 2.6 | sphere |
| upper arms | 1.2 each | cylinder |
| forearms | 0.85 each | cylinder |
| hands | 0.5 each | sphere |
| thighs | 3.4 each | cylinder |
| shins | 1.9 each | cylinder |
| feet | 1.1 each | sphere |

Total mass is about **34.5 kg**; pelvis + chest carry about **38 %**. The
distribution is deliberately cartoon-light so a player-scale hand or a
table prop can produce a visible reaction without breaking the scene scale.

Joints:

- cone-twist shoulders (1.55 rad cone), hips (1.92 rad), wrists/ankles (small
  cones) and torso/neck/head;
- hinges at elbows and knees with bounded angular deviation from the animation
  reference;
- directly connected bodies do not collide (`collideConnected = false`);
- same-rig pairs are excluded in the broadphase, so limbs do not fight the
  torso through self-collision;
- NPC bodies use a low-friction contact material so a shove can slide the body
  off a seat instead of welding it in place.

Each body has velocity, angular velocity, inertia, damping, friction,
restitution and collision filtering. Limbs are not weightless visual children:
they pull the torso and each other through the constraint graph.

## Active animation

The existing mixer, gesture layer and seated IK are still used, but only as a
**reference**:

1. `updateActor()` poses the reference skeleton.
2. `prepare()` samples each mapped bone’s world position/quaternion and applies
   the body/ bone bind offset. This produces a target position and quaternion
   for every rigid body.
3. Each body receives a bounded quaternion PD torque:
   - world-space quaternion error;
   - inertia-scaled proportional gain and damping;
   - maximum torque per body;
   - a small dead zone so a settled body can sleep.
4. The pelvis receives a bounded position spring toward the reference root.
5. The physics world advances with a fixed timestep.
6. `commit()` reads the bodies and writes the actor root and every mapped bone
   from the simulation.
7. Dependent visuals (the candy monster face, debug overlay) read the physical
   head afterwards.

Animation never writes a physics body back to its target, never teleports a
bone, and never runs after the physics pose is committed.

## States

`active`, `partial`, `staggering`, `ragdoll`, `recovery`, `seated` and
`animated` (locomotion before a rig exists).

- **active/seated** — full muscle strength, seated support attached.
- **partial** — the hit body’s muscle resistance drops for a short window;
  the rest of the body keeps posture.
- **staggering** — lower core strength, balance correction, support force
  reduced.
- **ragdoll** — muscles drop to 2.5 %, the seated support is removed, and
  gravity/contacts/joints own the body.
- **recovery** — support stays off; muscle strength and a bounded pelvis lift
  ramp back over 2.4 s. The character stands up from its actual pose.
- **seated** — the support reattaches at the **recovered pelvis position**, not
  at a stale spawn point.

Repeated impacts accumulate instability. A strong impact or accumulated
instability starts the full ragdoll; a settled ragdoll starts recovery; recovery
ends only when the pelvis is near the target and the head is above the floor.

## Seated support

A `PointToPointConstraint` between the pelvis and a static seat point holds the
pelvis while the character is upright. It is:

- bounded (1600 N active, 480 N while staggering);
- **removed** on ragdoll and recovery;
- reattached at the recovered pelvis position;
- never used for standing actors.

This is a seated posture controller, not a permanent weld. The player can
still tilt, rotate and unseat the NPC; repeated shoves do exactly that.

## Walking activation

Walking actors are not permanently animation-only. A lightweight sensor layer
tracks their animated bone spheres. When a fast hand proxy or thrown prop
reaches an unrigged visible actor within range, the system:

1. detects the swept/proximity contact **before** the physics step;
2. creates the full 16-body rig at the actor’s current pose;
3. freezes that actor’s route reference so the pathfinder cannot drag the
   physical body;
4. lets the real hand proxy or prop collide in the same solver step.

The sensor is an **activation trigger only**. It does not apply an impulse and
does not decide the pose. Once the rig exists, the solver transfers momentum
and the target body’s mass/inertia determines the result. The state gate is
target-mass aware:

`severity = impulse * sqrt(8 kg / targetBodyMass) * (0.60 + 0.40 * horizontalFraction) * leverFactor`

so a head or arm impact is more compromising than the same impulse on the
chest, horizontal/diagonal impulses are more destabilising than pure vertical
ones, and an off-centre contact adds a bounded lever term. A light thrown glass
may leave the actor staggering; a hand punch or a heavier/faster object can
start the full ragdoll. The route stays frozen while the actor is physical, so
recovery happens at the impact location instead of snapping back onto the old
path.

## Self-collision

The previous version disabled same-rig collisions globally to keep the solver
quiet, which allowed limbs to pass through the torso in a ragdoll. That global
filter is gone.

- **Active/seated:** same-rig pairs are skipped because the authored reference
  pose already occupies the chair and the solver would fight the reference.
- **Partial/staggering/ragdoll/recovery:** non-adjacent body parts collide.
  Arms, hands, head, legs and feet cannot merge into the torso or each other.
- Directly jointed parts keep `collideConnected = false` at the socket, and
  shoulder/hip cylinder colliders are shifted slightly distally. Socket overlap
  at the joint is intentional; it avoids a constant separation impulse.
- The fall/walking videos are rendered with self-collision active in the
  knocked-over state.

The collision shapes are simplified primitives, so a fully extreme fold can
still show a small socket overlap; it is no longer the case that an entire arm
or leg can pass through the body.

## Impact transfer

### Hands

`npc-physical.mjs` maintains a dynamic sphere proxy per tracked hand/source:

- mass 5.0, radius 0.068 m;
- servo-driven toward the tracked wrist point;
- velocity capped at 9 m/s;
- teleports and tracking-loss spikes rejected;
- collision mask only against NPC bodies;
- anti-gravity force so it behaves as a held interaction body.

The solver transfers momentum from the proxy to the NPC. No manual impulse is
added after the collision. Sustained contact keeps pushing for as long as the
hand target keeps moving. The proxy has no collision with props or the room, so
it cannot destabilize held items. The contact normal, incoming velocity and
contact point determine the linear/angular response; the same force applied
from the other side moves the body the other way.

### Props

Props already collide with the shared world. NPC bodies are dynamic and collide
with props directly. The solver transfers mass-, speed- and contact-dependent
momentum. The NPC collision listener classifies the hit for emotion, audio and
debug data but **does not apply a second impulse**.

The old sensor fallback `objectImpact()` remains as a classification-only
compatibility entry point; the sensor spheres are collision-disabled.

### Grabbing

Sustained hand contact and dragging are supported through the physical hand
proxy. An explicit “grab this limb with a temporary constraint” action is not
bound to the current input scheme; it is listed as a limitation below.

## Skeleton ownership

`syncSkeleton()` writes **both position and quaternion** for every mapped bone
from its rigid body:

- apply the body pose plus the bind offset;
- convert the target world position through the parent’s full world matrix
  (including armature scale) with `worldToLocal`;
- convert the world quaternion through the parent world quaternion;
- process bones parent-first;
- update the actor root from the pelvis before writing children.

This is why the feet no longer slide below the floor and why the ragdoll
silhouette matches the collider positions. The cost is that bone lengths can
stretch slightly when the constraints are stressed; no later animation system
can overwrite the physical pose.

## Update order in the venue

```
animation + gestures + seat IK
  -> npcPhysics.prepare()          sample reference; hand servo; muscles; limits; balance
  -> world.step(1/90, dt, 5)       solve contacts and constraints
  -> prop/HUD/physical-scene work
  -> npcPhysics.commit()           clamp; write actor root and all mapped bones
  -> candyEffects.tick()           face proxy and perception effects attach to physical head
  -> render
```

Locomotion actors remain animation/navigation-driven until they stop and become
interaction targets. This avoids a navigation-versus-physics tug of war at the
entrance and during departure. Leaving dates detach their rig and return to
animated locomotion.

## Debug and test controls

- URL `?debug=ragdoll` enables the overlay.
- URL `?ragdollMuscles=0` creates rigs with motors disabled; the NPC collapses
  under gravity.
- `window.__wde.date.active().npcPhysics` exposes:
  - `setDebug(true|false)`, `debugState()`;
  - `setMusclesEnabled(false, 0)`;
  - `setState(0, 'ragdoll'|'recovery'|...)`;
  - `applyImpulse(0, 'chest'|'pelvis'|'head'|..., impulse, worldPoint)`;
  - `rigs`, `hands`, `events`, `world`.

The overlay shows every body collider, joint links, reference skeleton points,
body-to-reference displacement lines, COM, support ring, contact/impulse arrows,
velocity arrows, state, muscle strength, instability and root displacement.

## Evidence

- [Fall and recovery video](evidence/ragdoll/fall.mp4)
- [Gravity/motor-off video](evidence/ragdoll/gravity.mp4)
- [Sustained-push video](evidence/ragdoll/push.mp4)
- [Fall contact sheet](evidence/ragdoll/fall-contact.png)
- [Gravity contact sheet](evidence/ragdoll/gravity-contact.png)
- [Push contact sheet](evidence/ragdoll/push-contact.png)
- [Walking-impact video](evidence/ragdoll/walking.mp4)
- [Walking-impact contact sheet](evidence/ragdoll/walking-contact.png)
- [Debug overlay](evidence/ragdoll/debug-overlay.png)
- [Acceptance JSON](evidence/ragdoll/acceptance.json)
- [Impulse results](evidence/ragdoll/impulse-results.json)
- [Object results](evidence/ragdoll/object-results.json)
- [Direction results](evidence/ragdoll/direction-results.json)

## Acceptance results

| Test | Result |
| --- | --- |
| A — gravity | `?ragdollMuscles=0` leaves `state: ragdoll`; motor-off video shows the whole body collapsing. API measurement: head falls from 1.13 m to 0.595 m within 90 ticks while the chair/floor support the pelvis. |
| B — animation-independent | With no hit clip applied, a +4 N·s chest impulse produces immediate +0.5 m/s chest velocity and visible displacement. |
| C — directional | +4 → +0.5 m/s / +0.0032 m; −4 → −0.5 m/s / −0.0117 m. Opposite directions produce opposite motion. |
| D — off-centre | Off-centre head impulse produces immediate angular velocity `[-0.436, 3.054, -4.275] rad/s`. |
| E — limb isolation | Arm impulse moves the hand 0.165 m relative to the chest while the arm stays attached (`staggering`, not a full ragdoll). |
| F — propagation | Chest impulse propagates through the constraints: head/arm angular speeds 2.66 and 11.98 rad/s, chest +0.012 m, arm −0.031 m. |
| G — sustained push | 30-frame hand servo push moves the chest 0.068 m and head 0.125 m; state passes through `staggering`/`ragdoll`. |
| H — seated reaction | Three 55 N·s pelvis shoves move the pelvis off the seat (x −0.01 → 0.30 m, y 0.62 → 0.53 m) and drop the head from 1.13 m to 0.44 m; the video shows the full floor fall and recovery. |
| P — walking activation | Walking date at `seating`, no rig. A hand punch creates the rig before the solver step and sets `ragdoll`; hand event impulse 14.78 (chest). A thrown 0.31 kg bottle creates the same rig but only `staggering` (1.60 impulse). |
| Q — force vector | Horizontal 4 N·s chest → `ragdoll`, immediate +0.5 m/s x; downward 4 → `staggering`, −0.5 m/s y; upward 4 → `staggering`, +0.5 m/s y; diagonal 3/−2 → `ragdoll`, +0.38/−0.25 m/s. The state gate is direction/lever aware; the physical motion follows the vector. |
| I — object mass | 0.16 kg glass → impulse 0.926, `partial`; 0.31 kg bottle → impulse 1.761, `staggering`; head angular speed 5.08 vs 5.88 rad/s. |
| J — accumulated instability | Repeated shoves produce progressive pelvis/head displacement instead of resetting; video shows a multi-hit fall. |
| K — environment | Fall sequence minimum body heights: pelvis 0.11 m, chest 0.41 m, head 0.52 m. No body passes below the floor (`< −0.05 m`); the chair/floor collide. |
| L — recovery | Max per-frame pelvis jump 0.032 m (no teleport); states progress `ragdoll → recovery → seated`; recovery re-seats from the actual pose. |
| M — VR hardware | **Not performed.** No Meta Quest/WebXR hardware is available in this environment. |
| N — candy compatibility | Paçoca face is a child of the physical head; local offset `[0, 0.015, 0.095]` is unchanged before/after a head impact, and the face stays visible while the head moves. |
| O — animation ownership | Worst rendered-bone vs physical-body world-quaternion error over 12 frames: **0.00008 rad**. No later animation pass overwrites the physical pose. |

## Verification

- `npm test`: **184/184 passing** (ragdoll, solver, interaction and existing suites).
- `npm run build`: succeeds.
- Headless Chromium: no console exceptions during the acceptance/video runs.
- The live build is served from `dist/`; the same Cannon world is used in-game
  and in the tests.

## Files

- `src/date/npc-ragdoll.mjs` — bodies, constraints, muscles, states, support,
  sync and debug state.
- `src/date/npc-ragdoll-debug.mjs` — collider/joint/COM/support/contact overlay.
- `src/date/npc-physical.mjs` — per-scene orchestration, walking activation
  sensors, hand proxies, prop collision classification, social/haptic hooks and
  test API.
- `src/date/venue.js` — rig integration, ordering, seat colliders, collision
  sensor disabling, navigation reference separation.
- `src/date/candy-effects.mjs` — excludes the debug overlay from perception
  material snapshots.
- `tests/npc-ragdoll.test.mjs` — synthetic skeleton physics tests.
- `tools/npc-qa/` — acceptance, impulse, object, interaction, diagnostics and video harnesses.
- `docs/evidence/ragdoll/` — videos, contact sheets, JSON results and overlay.

## Limitations

- **No Quest hardware validation (Test M).** Stereo comfort, controller
  tracking, hand-tracking latency and 72/90 Hz performance on device are not
  measured. The implementation uses world-space bodies and no fullscreen
  post-processing, but this is not a hardware claim.
- **Cannon-es gaps.** No native capsule, no native angular motors and no native
  hinge-angle limit. The implementation uses primitives, quaternion PD torques
  and bounded limit torques. These are stable in desktop Chromium but are not
  identical to Bullet/Rapier joint motors.
- **Bone lengths can stretch slightly.** The visual skeleton is placed from the
  physical bodies for exact collider alignment; extreme constraint stress can
  stretch a limb a few centimetres. This is the trade-off chosen to prevent
  feet/hands from drifting away from their colliders.
- **Self-collision is state-gated.** Active/seated poses skip same-rig collision to avoid fighting the authored reference; displaced/ragdoll states enable non-adjacent self-collision. Directly jointed sockets still overlap intentionally. The simplified primitive colliders can show a small socket overlap in extreme folds.
- **Explicit limb grabbing is not bound.** Sustained pushing and dragging
  through the dynamic hand proxy work; a dedicated “grab the forearm with a
  temporary constraint” action is not exposed by the current input scheme.
- **Seated support is a bounded controller.** It is removed in ragdoll and
  recovery and reattached at the recovered pelvis position. It prevents a
  normal date from slowly sliding off the chair, but it is not a chair weld.
- **Object masses are small.** The game’s table props are 0.13–0.62 kg. The
  solver demonstrates a clear mass ordering, but a thrown glass will not knock
  a seated NPC off a chair in one hit. Repeated impacts, heavy props and
  player-scale hand punches do.
- **Hand proxies are simplified.** They are 0.068 m spheres, not full hand
  collision meshes. Index-finger pinches still drive the existing prop system;
  the ragdoll sees the wrist-space proxy.
- **Activation is impact/proximity gated.** A seated or walking actor remains
  animation/navigation driven until a hand or released prop reaches it. A slow
  walk-by or resting pose does not instantiate a rig. Once activated, the route
  freezes and the actor is fully physical.
- **Downed is a valid terminal state.** A body that cannot physically get back
  up within the recovery budget remains downed and sleeping. It is not
  teleported into the chair or animation. A new interaction can wake it.
- **Residual primitive-collider penetration is about 1–2 cm.** The current
  diagnostics report zero deep self/environment contacts (< −2 cm), but the
  simplified boxes/cylinders can still show a small transient socket or floor
  overlap. Eradicating that requires finer collider geometry or a different
  solver.
- **Hand proxy mass is 1.0 kg.** It is deliberately not the player’s full arm
  mass; the servo represents a bounded hand contact. This keeps a tap from
  ragdolling while a punch still transfers enough momentum.
