# Half-Life: Alyx developer commentary: implementation takeaways

Source: combineoverwiki.net "Developer commentary/Half-Life: Alyx" (read in full). Paraphrased; node ids for lookup.

## Grabbing and catching (gravity gloves: `a1_02_gg_training1/2`)
- Remote pull is a physical gesture (flick), not a button; the player must **catch** the object, no snap to hand.
- The pull launches the object **through the physics engine** with a velocity chosen for a **consistent flight time**;
  each frame small **impulses steer it toward the hand**, correcting for collisions and gravity.
- **Generous catch radius with subtle haptics on entry** makes catches reliable even when distracted.
- Physics handles mass/size/inertia without per-object special cases.
→ Our grab-assist: large detection volume, haptic pulse on entry, catch with grip buffering, impulse homing for
  near-hand objects (never teleport/attach through geometry).

## Throwing (`a3_01_throwing`)
- Controllers sampled once per frame (~11 ms at 90 Hz; hand moves ~15 cm in that time).
- The Lab: average velocity of frame samples. Moondust: bias toward higher velocity + IMU.
- **Alyx: average the three frames around peak controller velocity within a ten-frame window before release.**
  Detect the release moment rather than the last frame. Test below 90 fps.
→ Our throw: ring buffer of ~10 hand samples (pos, rot, t); find peak speed; average 3 samples around it;
  angular velocity likewise; then apply mass/strength limits.

## Holding, center of mass, two hands (`a2_04_shotgun_design1/2`, `a2_04_flashlight2`, `a5_02_gman_room`)
- Grip placed at the center of mass so the controller's feel matches what is seen.
- Two-handed objects without physical feedback make hands drift into inconsistent poses: **two-hand only when the
  object physically constrains both hands** (large/heavy objects), and snap the off hand to a natural grip when it
  contacts the object.
- Two-handle grip is easy to read for a big action.

## Physics sounds (`a3_02_physics_sounds`, `a3_07_sounds`)
- Players expect impact sounds to match material, **size and assumed weight**.
- ~2,000 object-specific sounds for 160+ objects; runtime modification by **impact velocity** and **hardness of the
  surface struck**.
- **Contents layering**: objects with internal contents (matchbox, jerrycan) layer contents sounds into shake and
  high-speed impacts. → our bucket/box/drawer with items, bottle with liquid.
- Move from per-material classes to **per-object sound sets** (material fallback).
- When sound has gameplay meaning (noise attracts a monster), it must be predictable from what the player sees;
  don't place decorative things that sound like hazards.
- Heavy things: layer frequency bands (sub thump + mid body + high transient) merged as one sound.

## Liquid in bottles (`a3_02_liquid_bottles`)
- Random fill at spawn; **agitation/foam derived from movement**, stored in an unused material param.
- Fill level depends on orientation so apparent volume stays consistent.
- Surface ripples = sine waves modulated by agitation; bubbles rise against gravity; meniscus curls at edges.
- Opaque with cubemap refraction for batching. No fluid simulation.

## Breakables (`a2_02_breakable_glass`, `a4_04_destructible_cover`)
- Glass shatters **at the impact point** (radial panels, recursive).
- **Visible damage stages before the break** (cracks/dust, then pre-cut physics pieces), thresholds tuned by playtest.
→ Laptop: screen cracks stage, then broken screen pieces; hinge loosens then tears off.

## Analog interactables (`a4_01_anim_interactables`)
- Levers, dials, crank wheels, rolling cabinet door driven by the tracked hand: each is an authored motion range;
  every frame pick the playback direction that brings the interaction point closer to the controller → drag,
  reverse, hold. Non-linear paths allowed. No rigid-body cost.
→ Fallback for mechanisms where a cannon joint is unstable: project the hand onto the mechanism's 1-DOF path.
- State changes must have visible + audible feedback (sparks/noise when a door moves).

## Hand-driven details
- Per-keystroke sounds tied to the visible key press (`a1_02_russell_typing`) → laptop keyboard.
- Covering the mouth with a hand as a mechanic (`a3_07_coughing`) → drinking/eating uses a mouth point.
- Players try illogical targets (inject the head): decide what to support.
- Rooms full of cheap reactive props for tinkerers (`a2_03_hideout_interactivity`); players spent 30 min on one
  object → interactivity per room is worth it.

## Horror audio and ambience
- Simple music as a **state signal**, not constant score (`a1_01_music`).
- Soundscapes overlap; **volume depends on player position and door open/closed state**; outdoor ambience fades behind
  a closed door (`a3_06_soundscapes`).
- Repeat an off-screen cue at varying volume to signal a hidden source.
- Enemy **pre-attack audio tells** (hunting → chasing → acquired) make danger fair (`a4_04_strider_sounds`).
- Short-falloff aggressive loops for proximity danger (`a2_05_manhack_introduction`).
- HRTF spatialization lets players locate overhead threats (`a2_05_barnacle_sounds`).
- Prefer **transient** sounds over rumbles to direct gaze (`a2_06_train_crash`).
- VR intensity is high by default: **deliberately lower tension** to teach, foreshadow scares with sounds/shadows
  (`a3_03_reviver_foreshadowing`, `a2_02_headcrab_foreshadowing`).
- Keep jumpscare entities out of the player's personal space (`a3_05_substation_vort`).
- Too many NPC reactions break tension; keep only near-universal ones.
- Darkness must be tested on low-black-level headsets; remove stray light sources.
- Drive visuals from the audio system signals so they stay in sync.

## Cross-cutting
- Physical, body-respecting designs; audio as primary feedback; visible state; procedural data-light systems;
  playtest for unexpected behavior.
