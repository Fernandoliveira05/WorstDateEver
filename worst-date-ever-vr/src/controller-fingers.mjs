// Controller finger mapping modelled on Half-Life: Alyx's Touch/Index hands.
//
// Inputs are raw WebXR "xr-standard" values from a Meta Quest Touch (or an
// Index controller exposed through the same layout). Outputs are normalised
// curl values in [0, 1] for [thumb, index, middle, ring, pinky], plus a
// separate thumb raise in [0, 1] (0 = resting/down, 1 = extended up) so the
// rig can ease the thumb away from the other digits when lifted.
//
// The mapping is intentionally free of three.js so tests and other scenes can
// reuse it. createFingerFilter/updateControllerFingers smooth the values with
// a short exponential filter and write in place: no per-frame allocation.

export const FINGER = Object.freeze({ thumb: 0, index: 1, middle: 2, ring: 3, pinky: 4 });

// An index finger resting on the trigger (touch without press) is slightly
// curled, matching Alyx. Pressing the trigger adds on top of this baseline.
export const INDEX_TOUCH_CURL = 0.3;
// Thumb resting on any capacitive thumb surface: curled over the side.
export const THUMB_REST_CURL = 0.55;
// Thumb lifted off every surface: extended for the thumbs-up pose.
export const THUMB_EXTENDED_CURL = 0.06;
// Pressing a face button (A/B/X/Y) or the thumbstick folds the thumb clearly
// further into the hand: pressed > touched > lifted. The filter below blends it.
export const THUMB_PRESS_CURL = 0.45;
// Default exponential filter time constant (~50 ms).
export const FINGER_FILTER_TAU = 0.05;

const clamp01 = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : 0;
};

function writeTargets(targets, input) {
  const grip = clamp01(input.grip ?? input.squeeze);
  const trigger = clamp01(input.trigger);
  const triggerTouch = Boolean(input.triggerTouch ?? input.indexTouch);
  const thumbPress = clamp01(input.thumbPress);
  const thumbTouch = Boolean(input.thumbTouch) || thumbPress > 0;

  // Grip closes the ulnar fingers together; the trigger owns the index. A
  // touched trigger with no value is a resting finger, not an extended one.
  targets[FINGER.index] = Math.max(trigger, triggerTouch ? INDEX_TOUCH_CURL : 0);
  targets[FINGER.middle] = targets[FINGER.ring] = targets[FINGER.pinky] = grip;

  // Thumb down when it rests on a thumb surface, up when it is lifted off.
  targets[FINGER.thumb] = thumbTouch
    ? Math.min(1.2, THUMB_REST_CURL + grip * 0.2 + thumbPress * THUMB_PRESS_CURL)
    : THUMB_EXTENDED_CURL;
  return thumbTouch ? 0 : 1;
}

// Read the xr-standard Touch/Index buttons into a reusable input object:
// [0] trigger, [1] squeeze, [3] thumbstick, [4] A/X, [5] B/Y, [6] thumbrest.
// A missing thumbrest simply never reports touched.
export function readControllerFingerInput(gamepad, out = {}) {
  const button = index => gamepad?.buttons?.[index];
  out.trigger = clamp01(button(0)?.value);
  out.triggerTouch = Boolean(button(0)?.touched) || out.trigger > 0.02;
  out.grip = clamp01(button(1)?.value);
  out.thumbTouch = Boolean(button(3)?.touched || button(4)?.touched ||
    button(5)?.touched || button(6)?.touched);
  const pressValue = index => {
    const item = button(index);
    if (!item) return 0;
    return clamp01(item.pressed ? Math.max(0.5, item.value ?? 1) : item.value ?? 0);
  };
  out.thumbPress = Math.max(pressValue(3), pressValue(4), pressValue(5));
  return out;
}

// Pure target values. Allocates a small result, so the render path uses the
// filter below instead.
export function controllerFingerTargets(input = {}) {
  const curls = new Float32Array(5);
  const thumbRaise = writeTargets(curls, input);
  return { curls: Array.from(curls), thumbRaise };
}

export function createFingerFilter(tau = FINGER_FILTER_TAU) {
  return {
    tau: Math.max(0.001, Number(tau) || FINGER_FILTER_TAU),
    initialized: false,
    curls: new Float32Array(5),
    thumbRaise: 0,
    targets: new Float32Array(5),
    targetRaise: 0
  };
}

// Advance one frame. The target arrays and the returned curls are reused, so
// callers can hold the reference across frames (no allocations per frame).
// The first sample snaps to its target; later samples use an exponential
// filter that converges monotonically without overshoot.
export function updateControllerFingers(filter, input, dt) {
  filter.targetRaise = writeTargets(filter.targets, input);
  if (!filter.initialized) {
    for (let finger = 0; finger < 5; finger++) filter.curls[finger] = filter.targets[finger];
    filter.thumbRaise = filter.targetRaise;
    filter.initialized = true;
    return filter;
  }
  const step = Math.min(0.1, Math.max(0, Number(dt) || 0));
  const alpha = 1 - Math.exp(-step / filter.tau);
  for (let finger = 0; finger < 5; finger++)
    filter.curls[finger] += (filter.targets[finger] - filter.curls[finger]) * alpha;
  filter.thumbRaise += (filter.targetRaise - filter.thumbRaise) * alpha;
  return filter;
}

export function resetFingerFilter(filter) {
  filter.initialized = false;
  filter.curls.fill(0);
  filter.thumbRaise = 0;
  filter.targets.fill(0);
  filter.targetRaise = 0;
}
