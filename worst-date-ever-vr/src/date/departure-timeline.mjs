/**
 * Departure timeline: when the date stands, turns and walks off, and when the
 * end screen may appear. Pure data, shared by the director (game state: the
 * `ending -> completed` deadline), the venue (animation stages, the footsteps
 * cue, the exit walk) and the end panel (its fade), so the three never drift.
 *
 * Every venue but the park keeps the original procedural 0.7 s seat blend.
 * The park date sits cross-legged on a floor cushion; his departure plays the
 * authored Roxo clips instead (see floor-departure.mjs):
 *
 *   0 ............ STAND_UP_CUT_S   Stand_Up_From_Floor, cut upright over the
 *                                   feet (the authored step back is dropped)
 *   ... + LEAVE_TURN_S              Stand_Disgust_Leave (disgust exits only)
 *   walkStart ...                   the exit walk (Walk clip), off the back
 *                                   of the cushion, away from the player
 */

/** Legacy procedural departure (chairs, stools, every venue but the park). */
export const LEGACY_STAND_S = .7;
export const LEGACY_CUE_S = .6;
export const LEGACY_END_FADE_S = 4.1;
export const END_FADE_SECONDS = 1.1;
export const LEGACY_ENDING_S = 5.2;
/** The end screen starts fading in this long after the walk starts. */
const FADE_AFTER_WALK = LEGACY_END_FADE_S - LEGACY_STAND_S;
const ENDING_AFTER_WALK = LEGACY_ENDING_S - LEGACY_STAND_S;

/** Authored clip names in Roxo.glb. */
export const STAND_UP_CLIP = 'Stand_Up_From_Floor';
export const LEAVE_TURN_CLIP = 'Stand_Disgust_Leave';
export const SIT_DOWN_CLIP = 'Sit_Down_To_Floor';
/** Authored lengths (tests check them against the GLB). */
export const STAND_UP_CLIP_S = 2.375;
export const LEAVE_TURN_S = 1.792;
/** Crossfade from the end of the stand-up (Idle pose) into the turn. */
export const STAND_UP_BLEND_S = .25;
/**
 * Where the stand-up is cut: upright over the feet (hips ~1 cm from full
 * standing), before the authored step back onto the cushion (which starts at
 * ~1.88 s). The cut skips that step; the clip's remaining 0.5 s is dropped.
 */
export const STAND_UP_CUT_S = 1.85;
/**
 * The stand-up's forward shift (m): each foot, while airborne, is moved this
 * much further forward (two-bone leg IK) so it lands on the grass clear of the
 * cushion's front edge, and the hips follow over the same distance while they
 * rise (the clip's hips leave the cushion at ~0.8 s and are upright by
 * ~1.85 s). Foot windows are the authored step spans: the right foot plants
 * first (0.0-0.33 s), then the left (0.37-0.67 s); the clip then holds both
 * planted until the cut.
 */
export const STAND_UP_SHIFT = Object.freeze({
  distance: .16,
  hips: Object.freeze([.8, 1.85]),
  feet: Object.freeze({ L: Object.freeze([.37, .67]), R: Object.freeze([0, .33]) })
});
/**
 * The leave turn's forward shift (m): Stand_Disgust_Leave's first step (the
 * right foot, 0.5-0.72 s) reaches back toward the cushion it just stood up
 * from, so it is shifted forward the same way; the left foot's first step
 * (0.78-1.0 s) follows. The turn's own root motion carries the rest.
 */
export const TURN_SHIFT = Object.freeze({
  distance: .16,
  hips: Object.freeze([0, .25]),
  feet: Object.freeze({ L: Object.freeze([.78, 1.0]), R: Object.freeze([.5, .72]) })
});

const clamp01 = value => Math.max(0, Math.min(1, value));
export const smooth01 = value => {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
};
export const windowRamp = ([from, to], t) => smooth01((t - from) / Math.max(1e-6, to - from));

/**
 * @param {{ floorSeat?: boolean, disgust?: boolean }} options
 *   floorSeat: the park's cushion date (authored clips);
 *   disgust:   the departure closes the dog-poop disgust sequence.
 */
export function departurePlan({ floorSeat = false, disgust = false } = {}) {
  if (!floorSeat) {
    return Object.freeze({ floorSeat: false, disgust: Boolean(disgust), standUpEnd: LEGACY_STAND_S,
      turnEnd: LEGACY_STAND_S, walkStart: LEGACY_STAND_S, cueAt: LEGACY_CUE_S,
      endFadeStart: LEGACY_END_FADE_S, endFadeSeconds: END_FADE_SECONDS, endingDelay: LEGACY_ENDING_S });
  }
  const standUpEnd = STAND_UP_CUT_S;
  const turnEnd = standUpEnd + (disgust ? LEAVE_TURN_S : 0);
  const walkStart = turnEnd;
  return Object.freeze({
    floorSeat: true, disgust: Boolean(disgust), standUpEnd, turnEnd, walkStart,
    // Grass footsteps start with his first step: the turn's first step lands
    // ~0.6 s into Stand_Disgust_Leave; otherwise the walk's.
    cueAt: disgust ? standUpEnd + .55 : walkStart - .1,
    endFadeStart: walkStart + FADE_AFTER_WALK, endFadeSeconds: END_FADE_SECONDS,
    endingDelay: walkStart + ENDING_AFTER_WALK
  });
}

/** Exit-walk progress along the exit route: 0 until the walk starts. */
export function exitProgress(plan, leave, routeLength) {
  return clamp01((leave - plan.walkStart) / Math.max(4.1, routeLength / 2));
}

/**
 * Which part of the departure `leave` seconds after `departureAt` is in.
 *   'none' before departure; 'standUp' | 'turn' | 'walk' after.
 * Legacy plans report the procedural seat blend in `sitting` (1 -> 0).
 */
export function departureStage(plan, leave) {
  if (!(leave >= 0)) return { stage: 'none', sitting: 1, clipTime: 0 };
  if (!plan.floorSeat) {
    return { stage: leave > plan.walkStart ? 'walk' : 'standUp', clipTime: leave,
      sitting: clamp01(1 - leave / plan.standUpEnd) };
  }
  if (leave < plan.standUpEnd) return { stage: 'standUp', clipTime: leave, sitting: 0 };
  if (leave < plan.turnEnd) return { stage: 'turn', clipTime: leave - plan.standUpEnd, sitting: 0 };
  return { stage: 'walk', clipTime: leave - plan.walkStart, sitting: 0 };
}

/** End-screen fade-in progress (0..1) `elapsed` seconds after departureAt. */
export function endFadeProgress(plan, elapsed) {
  return clamp01((elapsed - plan.endFadeStart) / plan.endFadeSeconds);
}

/**
 * The park date's exit routes (x, z on the ground), from where he stands on
 * his cushion. The front of the cushion is boxed in by the picnic (cheese
 * plate, kombucha, crate, then the player), so he steps off its back: the
 * plain exit is the arrival lane reversed (back-right, as he came); the
 * disgust exit carries on from the authored turn (to his right, back-left)
 * behind the basket.
 *
 * He stands up just in front of the cushion's front edge, so neither route
 * may cut straight back across it: each first leg clears the cushion's
 * front-right / front-left corner (the walk eases the turn onto it), then
 * curls round the side onto the arrival lane.
 */
export function parkExitRoute(start, { disgust = false } = {}) {
  return disgust ? [
    [start[0], 0, start[2]],
    [-.9, 0, -.35],
    [-1.2, 0, -.85],
    [-1.55, 0, -1.3],
    [-5.6, 0, -1.2]
  ] : [
    [start[0], 0, start[2]],
    [.6, 0, -.15],
    [.8, 0, -.8],
    [.9, 0, -1.05],
    [1.5, 0, -1.1],
    [5.8, 0, -1.1]
  ];
}
