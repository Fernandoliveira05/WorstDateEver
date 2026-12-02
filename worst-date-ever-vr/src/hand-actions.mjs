import { Vector3 } from 'three';

// Joint chains use the WebXR hand joint order. The metacarpal is intentionally
// left out of the curl chain: it sits at the back of the hand and would make a
// straight finger look bent.
export const FINGER_JOINTS = Object.freeze({
  thumb: [1, 2, 3, 4],
  index: [6, 7, 8, 9],
  middle: [11, 12, 13, 14],
  ring: [16, 17, 18, 19],
  pinky: [21, 22, 23, 24]
});

/**
 * Every action has its own enter/exit threshold, expressed as a normalized
 * finger curl (0 = straight, 1 = fully curled) except pinch, which is a
 * multiplier over the two fingertip radii. Enter/exit hysteresis prevents a
 * gesture from flickering while a finger is near the threshold.
 */
export const HAND_ACTION_THRESHOLDS = Object.freeze({
  pinch: Object.freeze({ enter: 0.92, exit: 1.30 }),
  point: Object.freeze({ indexEnter: 0.30, indexExit: 0.42, othersEnter: 0.48, othersExit: 0.38 }),
  open: Object.freeze({ enter: 0.24, exit: 0.34 }),
  fist: Object.freeze({ enter: 0.60, exit: 0.48, thumbEnter: 0.42, thumbExit: 0.32 }),
  // A hand wrapped around a mug, bottle or lever stops at the object surface,
  // well short of a fist, and the curl chain leaves out the knuckle (MCP) bend.
  grab: Object.freeze({ enter: 0.42, exit: 0.32, thumbEnter: 0.28, thumbExit: 0.20, minFingers: 3 }),
  teleport: Object.freeze({ maxDistance: 4.4 })
});

const fingers = ['index', 'middle', 'ring', 'pinky'];
const FINGER_TIPS = Object.freeze({ index: 9, middle: 14, ring: 19, pinky: 24 });

/**
 * A hand wrapped around an object bends mostly at the knuckles, which the
 * curl chain leaves out, and the thumb often stays fairly straight. Wrap
 * closure measures each fingertip's distance to the palm centre in units of
 * palm length (wrist -> middle knuckle): an open hand is about 1.3, a relaxed
 * hand about 1.2, a hand around a mug about 0.75, a fist about 0.3.
 */
export const HAND_WRAP = Object.freeze({ enter: .85, exit: .95, minFingers: 3 });
const wrist = new Vector3();
const knuckle = new Vector3();
const palmCentre = new Vector3();
const tip = new Vector3();

export function wrapClosure(worldMatrices) {
  wrist.setFromMatrixPosition(worldMatrices[0]);
  knuckle.setFromMatrixPosition(worldMatrices[11]);
  const length = wrist.distanceTo(knuckle);
  const ratios = {};
  if (!(length > .02)) {
    for (const finger of fingers) ratios[finger] = Infinity;
    return ratios;
  }
  palmCentre.copy(wrist).lerp(knuckle, .66);
  for (const finger of fingers)
    ratios[finger] = tip.setFromMatrixPosition(worldMatrices[FINGER_TIPS[finger]]).distanceTo(palmCentre) / length;
  return ratios;
}
const a = new Vector3();
const b = new Vector3();
const first = new Vector3();

export function fingerCurl(worldMatrices, chain) {
  let bend = 0;
  for (let i = 1; i < chain.length - 1; i++) {
    first.setFromMatrixPosition(worldMatrices[chain[i]]).sub(
      a.setFromMatrixPosition(worldMatrices[chain[i - 1]]));
    b.setFromMatrixPosition(worldMatrices[chain[i + 1]]).sub(
      a.setFromMatrixPosition(worldMatrices[chain[i]]));
    bend += first.angleTo(b);
  }
  return Math.min(1, Math.max(0, bend / (Math.PI * 1.1)));
}

export function fingerCurls(worldMatrices) {
  const curls = {};
  for (const [name, chain] of Object.entries(FINGER_JOINTS))
    curls[name] = fingerCurl(worldMatrices, chain);
  return curls;
}

function threshold(previous, name, enter, exit) {
  return previous?.[name] ? exit : enter;
}

export function emptyHandActions() {
  return {
    pinch: false, justPinch: false, justReleased: false,
    point: false, justPoint: false,
    open: false, justOpen: false,
    fist: false, justFist: false,
    grab: false, justGrab: false,
    curls: { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0 }
  };
}

export function classifyHandActions(hand, previous = emptyHandActions()) {
  const curls = fingerCurls(hand.worldMatrices);
  const others = fingers.reduce((sum, finger) => sum + curls[finger], 0) / fingers.length;

  const openLimit = threshold(previous, 'open',
    HAND_ACTION_THRESHOLDS.open.enter, HAND_ACTION_THRESHOLDS.open.exit);
  const wrap = wrapClosure(hand.worldMatrices);
  // Fingers bent only at the knuckles have low joint curl but are not open:
  // an open hand also needs its fingertips away from the palm.
  const open = curls.thumb <= openLimit && fingers.every(finger => curls[finger] <= openLimit) &&
    fingers.every(finger => wrap[finger] > HAND_WRAP.exit);

  const fistLimit = threshold(previous, 'fist',
    HAND_ACTION_THRESHOLDS.fist.enter, HAND_ACTION_THRESHOLDS.fist.exit);
  const fistThumb = threshold(previous, 'fist',
    HAND_ACTION_THRESHOLDS.fist.thumbEnter, HAND_ACTION_THRESHOLDS.fist.thumbExit);
  const fist = curls.thumb >= fistThumb && fingers.every(finger => curls[finger] >= fistLimit);

  const grabLimit = threshold(previous, 'grab',
    HAND_ACTION_THRESHOLDS.grab.enter, HAND_ACTION_THRESHOLDS.grab.exit);
  const grabThumb = threshold(previous, 'grab',
    HAND_ACTION_THRESHOLDS.grab.thumbEnter, HAND_ACTION_THRESHOLDS.grab.thumbExit);
  const wrapLimit = previous?.grab ? HAND_WRAP.exit : HAND_WRAP.enter;
  // A real wrap always closes the index finger; requiring it keeps the point
  // pose (index straight, others curled) and fingers draped over an edge
  // from reading as a grab.
  const wrapped = wrap.index <= wrapLimit &&
    fingers.filter(finger => wrap[finger] <= wrapLimit).length >= HAND_WRAP.minFingers;
  const curled = curls.thumb >= grabThumb && curls.index >= grabLimit &&
    fingers.filter(finger => curls[finger] >= grabLimit).length >= HAND_ACTION_THRESHOLDS.grab.minFingers;

  const indexLimit = threshold(previous, 'point',
    HAND_ACTION_THRESHOLDS.point.indexEnter, HAND_ACTION_THRESHOLDS.point.indexExit);
  const othersLimit = threshold(previous, 'point',
    HAND_ACTION_THRESHOLDS.point.othersEnter, HAND_ACTION_THRESHOLDS.point.othersExit);
  const point = curls.index <= indexLimit && others >= othersLimit;
  const grab = (wrapped || curled) && !point;

  return {
    pinch: Boolean(hand.pinched),
    justPinch: Boolean(hand.justPinched),
    justReleased: Boolean(hand.justReleased),
    point, justPoint: point && !previous.point,
    open, justOpen: open && !previous.open,
    fist, justFist: fist && !previous.fist,
    grab, justGrab: grab && !previous.grab,
    curls, wrap
  };
}
