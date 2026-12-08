/**
 * Animation sampling cadence for venue NPCs.
 *
 * Background extras sample their skeleton (mixer + seat IK) at a reduced rate
 * to save CPU on the headset. The root transform is still written every
 * frame, so a held frame must not change anything the sample produced:
 *   - the seat IK lowers the actor root onto the cushion. That offset has to
 *     be re-applied on held frames, or the body pops up by the full seat drop
 *     (16 cm on the bistro chairs) on two of every three frames;
 *   - a walking NPC samples every frame. Its root moves every frame, and a
 *     skeleton held at 24 Hz under a 72 Hz root reads as stutter and foot
 *     sliding;
 *   - a seat transition (sitting down or standing up) samples every frame, so
 *     the IK and the cached seat drop stay in step.
 */
export function shouldSampleAnimation(state, { interval = 0, moving = false, sitting = 0 } = {}) {
  if (!interval || moving) return true;
  if ((state.sampledSitting ?? 0) !== sitting) return true;
  // Tolerate float accumulation: 2 × (1/60) must count as one 1/30 interval.
  return (state.animationClock ?? 0) + 1e-6 >= interval;
}

/**
 * One animation pass for a venue NPC, after its root was placed at floor
 * height this frame. Samples the clips and the seat IK when the cadence says
 * so; on a held frame it re-applies the cached seat drop and clears last
 * frame's gesture overlays instead.
 */
export function animateNpc(character, dt, { moving = false, sitting = 0 } = {}) {
  const { actor, mixer, seatPose, animation } = character;
  character.animationClock = (character.animationClock ?? 0) + dt;
  if (shouldSampleAnimation(character, { interval: character.animationInterval ?? 0, moving, sitting })) {
    animation.reset();
    seatPose.reset();
    mixer.update(character.animationClock);
    character.seatDrop = sitting > 0 ? seatPose.apply(sitting) || 0 : 0;
    character.sampledSitting = sitting;
    character.animationClock = 0;
    return true;
  }
  // Held frame: the skeleton keeps its last sample, but the root was just
  // re-placed at floor height and the gesture overlays are about to be
  // applied again on top of last frame's. Return both to the sample so
  // neither the seat height nor a nod/sip changes between samples.
  actor.position.y -= character.seatDrop ?? 0;
  animation.reset();
  return false;
}
