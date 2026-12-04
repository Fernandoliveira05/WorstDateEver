# PhysX 5.4.1 rules applied to cannon-es (hands + containers + joints)

Sources: nvidia-omniverse.github.io/PhysX/physx/5.4.1/docs/{BestPractices,RigidBodyDynamics,Joints}.html.
Numbers not in the pages (CCD, sleep defaults, damping defaults, contact offset defaults) are deliberately absent:
tune them in cannon-es by test. Verify each API in cannon-es before relying on it.

## Mass ratios
- Avoid mass ratios > **10** across a constrained chain or a light object squeezed between heavy ones.
- Put the lighter/dynamic body second in a joint. Mass/inertia scaling fixes ratios non-physically (retune break thresholds).
- Mass 0 = infinite (kinematic-like).
- Container rule: a 0.3 kg plate carrying a 0.05 kg cookie is fine; a 0.05 kg hand constraint driving a 10 kg box is not.

## Solver
- Default 4 position + 1 velocity iteration. Raise only for jointed/tight objects; > 30 means rethink the setup.
- Duplicated constraints help locally (interleave A,B,C,A,B,C). Alternative: N substeps of dt/N with 1 iteration.
- cannon-es: `world.solver.iterations` (GSSolver), `world.solver.tolerance`; `SplitSolver` for many islands.

## Timestep
- Fixed timestep, small capped substeps; avoid variable dt. Guard the "well of despair": cap catch-up steps,
  drop time after spikes. (Project already: step 1/72, max 3 substeps.)

## Fast / thin objects
- No CCD in cannon-es: rely on substeps, thicker colliders for thin parts (plate bottom, laptop lid, bucket walls),
  clamp speeds of held and thrown objects, and raycast/sweep the hand target against walls before moving.

## Sleep
- Sleep when kinetic energy stays under threshold for long enough; waking on contact, force, or losing static contact.
- Kinematic bodies sleep unless targeted. Gravity change does not wake: wake manually. Changing drives does not wake.
- Piles that never settle: stabilization-like damping for container contents (not for jointed parts).
- cannon-es: `allowSleep`, `sleepSpeedLimit`, `sleepTimeLimit`, `body.wakeUp()`. **Wake all contents when their container is grabbed.**

## Damping / speeds
- Free-spinning parts need angular damping ~0. Cap angular velocity for stability (PhysX 4 default cap 100 rad/s).

## Depenetration and jitter
- Bodies created overlapping or after dt drops explode: cap depenetration speed (cannon-es: clamp velocities after step
  for newly spawned/overlapping bodies, spawn without overlap).
- Ground jitter with flickering contacts → increase contact offset (cannon-es: `contactEquationStiffness`,
  `contactEquationRelaxation`, `frictionEquationStiffness` on ContactMaterial; slightly larger collision margins).

## Kinematic vs dynamic hand (critical)
- Kinematic moved by target each step pushes dynamics with infinite mass and **can crush them into static geometry**.
- Teleporting (`setGlobalPose` ≈ setting cannon `position` directly) does **not** push; use only for real teleports.
- Kinematic vs static: no collision → a kinematic hand passes through walls.
- Therefore: physical hand = **dynamic** body driven by a PD (or velocity) toward the tracked pose, with force limits;
  stiff tracking alternative = object jointed to a kinematic actor moved with velocity.

## Breakable joints
- Default unbreakable; example `setBreakForce(100, 200)` (force, torque). Check after solve, remove joint on break.
  Drive force does not count toward break. cannon-es: read `constraint.equations[i].multiplier` (impulse/dt) to measure
  force and remove the constraint above the threshold (lid torn off the laptop, door off hinges, overloaded grip).

## Drives (hands, doors, knobs)
- `F = k(xt - x) + d(vt - v)` clamped to a force limit; **acceleration drives are easier to tune** (scale by mass /
  inertia so the same gains work for any object). SLERP for rotation (shortest arc).
- Drive force limits = player strength: the hold breaks or the object lags when required force > strength.

## Limits
- Radians. Hard limits by default (zero restitution); soft limits with stiffness/damping (example 100 / 20).
- Revolute drive without freespin brakes when faster than target (useful for door/lid hinge friction).
- Tiny cone limits jitter.

## Jitter checklist
1. Flickering contacts → contact offset. 2. More position iterations. 3. Mass ratios < 10. 4. Larger cone limits.
5. Smaller timestep. 6. Sleep/stabilization for piles. 7. Cap depenetration / compliant contacts.
