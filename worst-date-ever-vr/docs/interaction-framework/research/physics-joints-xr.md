# Physics joints and XR grabbing: extracted rules

Sources read: Unity Hinge Joint manual, Unity Configurable Joint manual (2022.3), XR Interaction Toolkit 3.1
"XR Grab Interactable". PhysX rules are in `physx-best-practices.md`. Unity numbers are reference points, not
cannon-es defaults.

## 1. Hinge (door, lever, laptop lid, wardrobe door)

- Anchor and axis are local to the body. Door: axis up (+Y), anchor where door meets frame.
- Connect to the world (static body) for a wall-hinged door; connect to another body only when the hinge must follow it
  (laptop lid ↔ laptop base, wardrobe door ↔ wardrobe carcass if the wardrobe can move).
- **Spring and motor are mutually exclusive**: pick one drive per hinge.
- Spring: `spring` (stiffness), `damper`, `targetPosition` (deg). Motor: `targetVelocity`, `force`, `freeSpin`.
- Limits: `min`/`max` angle, `bounciness` at the stops, `contactDistance` (keeps limit contacts alive near the limit, avoids jitter).
- Breakable: `breakForce` / `breakTorque` → damage systems (door off its hinges, laptop lid torn off).

## 2. Configurable joint (slider/drawer, 6-DOF)

- Per axis: Locked / Limited / Free. Drawer: lock perpendicular axes + rotations, limit the slide axis.
- Linear limit spring 0 = hard stop; >0 elastic with damper. Larger `contactDistance` = more reliable at high speed.
- Drive formula (reproduce manually in cannon-es each step, clamp to maximumForce):
  `force = PositionSpring * (targetPosition - position) + PositionDamper * (targetVelocity - velocity)`
  Clamp lower to stop far-stretched joints snapping back violently.
- Slerp rotation drive = minimum rotation toward target, one strength for all axes.
- Projection: snap back when the solver drifts beyond a distance/angle threshold.
- Breaking is permanent (recreate to reattach).
- **Mass ratio**: solver prefers similar masses on both sides; use mass scaling (inverse mass/inertia scale) when a heavy body
  carries a light one (trade-off: less physical).
- `enableCollision` off between parts of the same object.

## 3. XR grab (held objects)

| Movement type | Behaviour | Trade-off |
|---|---|---|
| Velocity tracking | sets linear + angular velocity toward the hand | collides with the world, can lag (desired for weight feel) |
| Kinematic | moves kinematic body in fixed step | can pass through static colliders |
| Instantaneous | sets pose each frame | lowest latency, passes through colliders |

**For this project: velocity tracking is the default** (held objects must not pass through walls; heavy objects lag).

- Velocity scale + damping (linear and angular); smoothing with Smooth Amount and Tighten (0..1).
- **Throw on detach**: average velocity over a window (example 0.25 s, ≤ 20 frames), with a weighting curve that can favour
  recent samples; throw velocity/angular scales; force gravity back on at release. Throw not supported for kinematic bodies.
- Attach points: primary attach transform, secondary attach transform (two-hand), match position/rotation, **dynamic attach**
  (computed from the hand pose at grab time, for objects with many grip positions), snap to collider volume,
  attach ease-in time (seconds to blend into the pose instead of snapping).
- Two-hand: select mode "Multiple"; separate single-hand and multi-hand transformers (two-hand rotation = direction between
  the hands; primary hand owns position). Option to keep the current pose or revert to the primary attach pose when the second
  hand releases.

## 4. Applied to cannon-es

- Hands: velocity-tracking bodies toward the controller pose, clamped (PD formula above with force limits).
- Held objects: velocity tracking (or a compliant constraint from hand body to object) so they keep colliding.
- Release: smoothed velocity history over ~0.25 s weighted toward recent samples.
- Door: hinge with limits + spring to closed; latch = zero-travel limit released only when the knob angle passes a threshold;
  optional breakable threshold.
- Drawer: prismatic (cannon has no native slider: lock with constraints or project manually along the axis each step) with hard stops.
- Keep connected masses close; record any mass-scale values chosen.
