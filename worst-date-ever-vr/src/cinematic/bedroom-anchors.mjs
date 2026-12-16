// Bedroom-side opening anchors, derived from the live transforms of the real
// window, bed, bedside table and phone (pure math, plain [x, y, z] arrays).
// When the bedroom changes, only the measured inputs change — the shots that
// read these anchors stay untouched. See docs/opening-cinematic/sequence.md.

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const length = a => Math.hypot(a[0], a[1], a[2]);
const normalize = a => { const l = length(a) || 1; return scale(a, 1 / l); };
const mix = (a, b, t) => add(a, scale(sub(b, a), t));
const center = box => scale(add(box.min, box.max), .5);
const round = a => a.map(v => Math.round(v * 1000) / 1000);

/**
 * @param {object} input
 * @param {{min:number[], max:number[]}} input.windowSill  inner sill board bounds (world)
 * @param {{min:number[], max:number[]}|{xMin:number,xMax:number,yMin:number,yMax:number}} [input.windowOpening]
 *   the actual window opening / glass bounds (world); when absent it is inferred from the sill board
 * @param {{inner:number, outer:number}} [input.wall] wall faces along the window normal (room frame)
 * @param {{min:number[], max:number[]}[]} input.curtains   curtain bounds (world)
 * @param {{min:number[], max:number[]}} input.bed          mattress/cover bounds
 * @param {{position:number[], normal:number[], up:number[]}} input.phone screen centre, face normal, screen-up
 * @param {number[]} input.roomPoint  any point well inside the room (player start)
 * @param {number} [input.standHeight=1.53] desktop eye height
 * @param {'near'|'far'} [input.pane='far'] which window pane the bird uses (near = closer to the bed;
 *   the far pane faces the bird's landing pane in the current bedroom)
 */
export function computeBedroomAnchors(input) {
  const { windowSill, windowOpening = null, wall = null, curtains = [], bed, phone, roomPoint,
    standHeight = 1.53, pane = 'far' } = input;
  const sill = { min: windowSill.min, max: windowSill.max };
  const sillCenter = center(sill);
  // The wall normal is the horizontal axis on which the sill is thinnest.
  const spanX = sill.max[0] - sill.min[0], spanZ = sill.max[2] - sill.min[2];
  const alongX = spanX >= spanZ;
  const toRoom = sub(roomPoint, sillCenter);
  const inward = alongX ? [0, 0, Math.sign(toRoom[2]) || -1] : [Math.sign(toRoom[0]) || -1, 0, 0];
  const outward = scale(inward, -1);
  const tangent = alongX ? [1, 0, 0] : [0, 0, 1];
  const sillTop = sill.max[1];
  // Opening extents: use the authored wall gap / glass when supplied, else the
  // old sill-board estimate (sill span and the curtain tops).
  let opAlongMin, opAlongMax, opYMin, opYMax, opXMin, opXMax;
  if (windowOpening) {
    if (windowOpening.min && windowOpening.max) {
      const a = windowOpening.min, b = windowOpening.max;
      opXMin = Math.min(a[0], b[0]); opXMax = Math.max(a[0], b[0]);
      const along = alongX ? [opXMin, opXMax] : [Math.min(a[2], b[2]), Math.max(a[2], b[2])];
      opAlongMin = along[0]; opAlongMax = along[1];
      opYMin = Math.min(a[1], b[1]); opYMax = Math.max(a[1], b[1]);
    } else {
      opXMin = Math.min(windowOpening.xMin, windowOpening.xMax);
      opXMax = Math.max(windowOpening.xMin, windowOpening.xMax);
      const along = alongX ? [opXMin, opXMax] : [sill.min[2], sill.max[2]];
      opAlongMin = along[0]; opAlongMax = along[1];
      opYMin = Math.min(windowOpening.yMin, windowOpening.yMax);
      opYMax = Math.max(windowOpening.yMin, windowOpening.yMax);
    }
  } else {
    const alongSpan = alongX ? spanX : spanZ;
    const localCenter = alongX ? sillCenter[0] : sillCenter[2];
    opAlongMin = localCenter - alongSpan / 2;
    opAlongMax = localCenter + alongSpan / 2;
    opXMin = alongX ? opAlongMin : sill.min[0];
    opXMax = alongX ? opAlongMax : sill.max[0];
    opYMin = sillTop;
    opYMax = curtains.length ? Math.max(...curtains.map(c => c.max[1])) - .22 : sillTop + 1.05;
  }
  const top = opYMax;
  const openingHeight = Math.max(.6, top - opYMin);
  const centerAlong = (opAlongMin + opAlongMax) / 2;
  const halfWidth = (opAlongMax - opAlongMin) / 2;
  // Outer and inner faces of the wall along the normal.
  let faceOut, faceIn;
  if (wall && Number.isFinite(wall.inner) && Number.isFinite(wall.outer)) {
    faceIn = wall.inner;
    faceOut = wall.outer;
  } else {
    faceOut = alongX ? (outward[2] > 0 ? sill.max[2] : sill.min[2]) : (outward[0] > 0 ? sill.max[0] : sill.min[0]);
    faceIn = alongX ? (outward[2] > 0 ? sill.min[2] : sill.max[2]) : (outward[0] > 0 ? sill.min[0] : sill.max[0]);
  }
  const onWall = (offsetAlong, y, depth) => {
    const p = add(scale(tangent, offsetAlong), [0, y, 0]);
    const base = alongX ? [centerAlong, 0, depth] : [depth, 0, centerAlong];
    return add(base, p);
  };
  // Two panes split by the centre mullion; "near" is the pane closer to the bed.
  const paneOffsets = [-halfWidth / 2, halfWidth / 2];
  const bedCenter = center(bed);
  const paneCenters = paneOffsets.map(o => onWall(o, (opYMin + opYMax) / 2, (faceIn + faceOut) / 2));
  const nearIndex = length(sub(paneCenters[0], bedCenter)) <= length(sub(paneCenters[1], bedCenter)) ? 0 : 1;
  const paneIndex = pane === 'far' ? 1 - nearIndex : nearIndex;
  const paneOffset = paneOffsets[paneIndex];
  const paneCenter = paneCenters[paneIndex];

  // Sleeper: lies along the bed's long axis, head at the end farther from the room.
  const bedLongX = (bed.max[0] - bed.min[0]) > (bed.max[2] - bed.min[2]);
  const bedTop = bed.max[1];
  const roomSide = sub(roomPoint, bedCenter);
  const body = [bedCenter[0], bedTop, bedCenter[2]];
  const lookBed = add(body, [0, .08, 0]);
  // Camera at the open side of the bed (toward the room), a little toward the foot.
  const side = bedLongX ? [0, 0, Math.sign(roomSide[2]) || 1] : [Math.sign(roomSide[0]) || 1, 0, 0];
  const bedHalfAcross = bedLongX ? (bed.max[2] - bed.min[2]) / 2 : (bed.max[0] - bed.min[0]) / 2;
  const footward = bedLongX ? [Math.sign(roomSide[0]) || 1, 0, 0] : [0, 0, Math.sign(roomSide[2]) || 1];
  const bedFocus = add(add(add(body, scale(side, bedHalfAcross + .55)), scale(footward, .35)), [0, .5, 0]);

  // Phone: square on to the screen (playtest: the angled approach read badly).
  // The camera sits on the screen's normal; `up` is the screen's top edge so
  // the shot can roll the menu upright (lookAt with world-up is undefined
  // when looking straight down at a phone lying flat).
  const n = normalize(phone.normal), up = normalize(phone.up);
  const phoneFocus = add(phone.position, scale(n, .42));
  // VR menu viewpoint direction: the previous approach from the screen's bottom
  // edge. Square on, the focus sits straight above a phone lying flat, and the
  // XR viewpoint (out along the horizontal toward this point) ended directly
  // over the phone, too close to touch (playtest).
  const phoneXrToward = add(add(phone.position, scale(n, .42)), scale(up, -.25));
  // Above the bedside lamp shade (it overhangs the nightstand beside the phone).
  const phoneClose = add(phone.position, scale(n, .34));
  const phoneTarget = phone.position;

  // Wake spawn: standing beside the bedside table, facing the phone.
  const flat = sub(roomPoint, phone.position); flat[1] = 0;
  const away = normalize(flat);
  const spawn = add([phone.position[0], standHeight, phone.position[2]], scale(away, .82));
  const wakeLow = add(add(phone.position, scale(away, .58)), [0, .2, 0]);

  // Inner sill board's outer edge (along outward), inset 7 cm.
  const sillOuterEdge = alongX
    ? (outward[2] > 0 ? sill.max[2] : sill.min[2])
    : (outward[0] > 0 ? sill.max[0] : sill.min[0]);
  const landingDepth = sillOuterEdge + (alongX ? inward[2] : inward[0]) * .07;

  const anchor = (position, target, extra = {}) => ({ position: round(position), target: target && round(target), ...extra });
  return {
    'opening.window_exterior': anchor(add(add(paneCenter, scale(outward, 1.25)), [0, .12, 0]), add(paneCenter, scale(inward, 2)),
      { normal: outward }),
    'opening.window_landing': anchor(onWall(paneOffset, sillTop, landingDepth),
      add(onWall(paneOffset, sillTop, faceOut), scale(inward, 2)), { normal: [0, 1, 0], inward }),
    'opening.window_opening': anchor(paneCenter, add(paneCenter, scale(inward, 1)), {
      inward, tangent, halfWidth: Math.round((halfWidth / 2 - .06) * 1000) / 1000,
      sillY: Math.round(sillTop * 1000) / 1000, topY: Math.round(top * 1000) / 1000,
      faceIn: Math.round(faceIn * 1000) / 1000, faceOut: Math.round(faceOut * 1000) / 1000,
      panes: paneCenters.map(round),
      sill: { min: round(sill.min), max: round(sill.max) },
      opening: { xMin: Math.round(opXMin * 1000) / 1000, xMax: Math.round(opXMax * 1000) / 1000,
        yMin: Math.round(opYMin * 1000) / 1000, yMax: Math.round(opYMax * 1000) / 1000 }
    }),
    // Inside, drift a little toward the room's centre line so the side wall
    // does not fill half of the frame.
    'opening.window_interior': anchor(add(onWall(paneOffset * .55, sillTop + .5, faceIn), scale(inward, .62)), lookBed),
    'opening.bed_focus': anchor(bedFocus, lookBed, { sleeper: round(body), headward: bedLongX ? [-footward[0], 0, 0] : [0, 0, -footward[2]] }),
    'opening.phone_focus': anchor(phoneFocus, phoneTarget, { up: round(up), xrToward: round(phoneXrToward) }),
    'opening.phone_closeup': anchor(phoneClose, phoneTarget, { up: round(up) }),
    'gameplay.wake_spawn': anchor(spawn, phone.position, { low: round(wakeLow) })
  };
}

export const BEDROOM_ANCHOR_NAMES = Object.freeze([
  'opening.window_exterior', 'opening.window_landing', 'opening.window_opening', 'opening.window_interior',
  'opening.bed_focus', 'opening.phone_focus', 'opening.phone_closeup', 'gameplay.wake_spawn'
]);

export { mix as lerp3 };
