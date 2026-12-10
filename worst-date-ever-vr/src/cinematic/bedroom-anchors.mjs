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
 * @param {{min:number[], max:number[]}} input.windowSill  sill board bounds (world)
 * @param {{min:number[], max:number[]}[]} input.curtains   curtain bounds (world)
 * @param {{min:number[], max:number[]}} input.bed          mattress/cover bounds
 * @param {{position:number[], normal:number[], up:number[]}} input.phone screen centre, face normal, screen-up
 * @param {number[]} input.roomPoint  any point well inside the room (player start)
 * @param {number} [input.standHeight=1.53] desktop eye height
 * @param {'near'|'far'} [input.pane='far'] which window pane the bird uses (near = closer to the bed;
 *   the far pane has a clear sightline over the desk in the current bedroom)
 */
export function computeBedroomAnchors(input) {
  const { windowSill, curtains = [], bed, phone, roomPoint, standHeight = 1.53, pane = 'far' } = input;
  const sill = { min: windowSill.min, max: windowSill.max };
  const sillCenter = center(sill);
  // The wall normal is the horizontal axis on which the sill is thinnest.
  const spanX = sill.max[0] - sill.min[0], spanZ = sill.max[2] - sill.min[2];
  const alongX = spanX >= spanZ;
  const toRoom = sub(roomPoint, sillCenter);
  const inward = alongX ? [0, 0, Math.sign(toRoom[2]) || -1] : [Math.sign(toRoom[0]) || -1, 0, 0];
  const outward = scale(inward, -1);
  const tangent = alongX ? [1, 0, 0] : [0, 0, 1];
  const halfWidth = (alongX ? spanX : spanZ) / 2;
  const sillTop = sill.max[1];
  const top = curtains.length ? Math.max(...curtains.map(c => c.max[1])) - .22 : sillTop + 1.05;
  const openingHeight = Math.max(.6, top - sillTop);
  // Outer and inner faces of the wall along the normal.
  const faceOut = alongX ? (outward[2] > 0 ? sill.max[2] : sill.min[2]) : (outward[0] > 0 ? sill.max[0] : sill.min[0]);
  const faceIn = alongX ? (outward[2] > 0 ? sill.min[2] : sill.max[2]) : (outward[0] > 0 ? sill.min[0] : sill.max[0]);
  const onWall = (offsetAlong, y, depth) => {
    const p = add(scale(tangent, offsetAlong), [0, y, 0]);
    const base = alongX ? [sillCenter[0], 0, depth] : [depth, 0, sillCenter[2]];
    return add(base, p);
  };
  // Two panes split by the centre mullion; "near" is the pane closer to the bed.
  const paneOffsets = [-halfWidth / 2, halfWidth / 2];
  const bedCenter = center(bed);
  const paneCenters = paneOffsets.map(o => onWall(o, sillTop + openingHeight / 2, (faceIn + faceOut) / 2));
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

  // Phone: approach from the screen's bottom edge so the menu reads upright.
  const n = normalize(phone.normal), up = normalize(phone.up);
  const phoneFocus = add(add(phone.position, scale(n, .42)), scale(up, -.25));
  const phoneClose = add(add(phone.position, scale(n, .262)), scale(up, -.1));
  const phoneTarget = add(phone.position, scale(up, .004));

  // Wake spawn: standing beside the bedside table, facing the phone.
  const flat = sub(roomPoint, phone.position); flat[1] = 0;
  const away = normalize(flat);
  const spawn = add([phone.position[0], standHeight, phone.position[2]], scale(away, .82));
  const wakeLow = add(add(phone.position, scale(away, .58)), [0, .2, 0]);

  const anchor = (position, target, extra = {}) => ({ position: round(position), target: target && round(target), ...extra });
  return {
    'opening.window_exterior': anchor(add(add(paneCenter, scale(outward, 1.25)), [0, .12, 0]), add(paneCenter, scale(inward, 2)),
      { normal: outward }),
    'opening.window_landing': anchor(onWall(paneOffset, sillTop, faceOut + (alongX ? outward[2] : outward[0]) * -.07),
      add(onWall(paneOffset, sillTop, faceOut), scale(inward, 2)), { normal: [0, 1, 0], inward }),
    'opening.window_opening': anchor(paneCenter, add(paneCenter, scale(inward, 1)), {
      inward, tangent, halfWidth: Math.round((halfWidth / 2 - .06) * 1000) / 1000,
      sillY: Math.round(sillTop * 1000) / 1000, topY: Math.round(top * 1000) / 1000,
      faceIn: Math.round(faceIn * 1000) / 1000, faceOut: Math.round(faceOut * 1000) / 1000,
      panes: paneCenters.map(round)
    }),
    // Inside, drift a little toward the room's centre line so the side wall
    // does not fill half of the frame.
    'opening.window_interior': anchor(add(onWall(paneOffset * .55, sillTop + .5, faceIn), scale(inward, .62)), lookBed),
    'opening.bed_focus': anchor(bedFocus, lookBed, { sleeper: round(body), headward: bedLongX ? [-footward[0], 0, 0] : [0, 0, -footward[2]] }),
    'opening.phone_focus': anchor(phoneFocus, phoneTarget),
    'opening.phone_closeup': anchor(phoneClose, phoneTarget),
    'gameplay.wake_spawn': anchor(spawn, phone.position, { low: round(wakeLow) })
  };
}

export const BEDROOM_ANCHOR_NAMES = Object.freeze([
  'opening.window_exterior', 'opening.window_landing', 'opening.window_opening', 'opening.window_interior',
  'opening.bed_focus', 'opening.phone_focus', 'opening.phone_closeup', 'gameplay.wake_spawn'
]);

export { mix as lerp3 };
