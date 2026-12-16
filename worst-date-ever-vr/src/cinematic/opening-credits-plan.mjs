// Pure placement plan for the opening title + creator credits (no three.js).
//
// Turns route arc fractions (or bird-clock times) into arc lengths on the *real*
// flight path, then into world positions offset sideways from the path:
//
//   fraction ──· length──> arc ──path.positionAt()──> point + right * lateral + up * lift
//   time ──arcAt()──> arc ───────────────────────────┘
//
// `right` is horizontal and perpendicular to the path tangent (the bird's
// right, forward × up); the plane's normal points back along the route toward
// the oncoming camera. Nothing here is a hard-coded world coordinate, so the
// items follow the route whenever it changes (city rebuilt, landing moved…).
//
// The plan also rejects placements that would cut into a city footprint: it
// tries a series of sideways / vertical / along-route nudges and records a
// warning when it has to move (or when nothing is clear).
//
// Tested in tests/opening-credits.test.mjs.

/** Kinds of city footprint the credit planes must not intersect. */
const SOLID = new Set(['building', 'wall', 'pole', 'lamp', 'wire', 'tree', 'skyline', 'sill']);
const EPS = 1e-6;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Arc of a placement spec: explicit arc fraction or a bird-clock pass time. */
export function placementArc(spec, path, arcAt) {
  if (Number.isFinite(spec?.fraction)) return clamp(spec.fraction, 0, 1) * path.length;
  if (spec?.pass && arcAt) {
    const time = (Number.isFinite(spec.pass.boundary) ? spec.pass.boundary : 0) + (spec.pass.at ?? 0);
    return creditArcAt(time, arcAt, path.length);
  }
  return clamp(spec?.arc ?? 0, 0, path.length);
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || EPS), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Arc length at bird time `t` (clamped to the route). */
export function creditArcAt(time, arcAt, length) {
  const arc = arcAt(time);
  return clamp(Number.isFinite(arc) ? arc : 0, 0, Math.max(0, length));
}

/**
 * Horizontal frame of the route at a point.
 * @param {number[]} tangent unit tangent [x, y, z]
 * @returns {{right:number[], normal:number[]}} right = forward × up;
 *   normal = −flattened forward (toward the oncoming camera).
 */
export function pathFrame(tangent) {
  const length = Math.hypot(tangent[0], tangent[2]) || 1;
  const fx = tangent[0] / length, fz = tangent[2] / length;
  // `|| 0` keeps exact zeros positive (no −0 in the returned arrays).
  return { right: [(-fz) || 0, 0, fx || 0], normal: [(-fx) || 0, 0, (-fz) || 0] };
}

/** Axis-aligned bounds of a plane of `width` × `height` facing `normal`. */
export function planeBounds(position, { width, height, normal, right, depth = .12 }) {
  const hw = width / 2, hh = height / 2, hd = depth / 2;
  const ex = hw * Math.abs(right[0]) + hd * Math.abs(normal[0]);
  const ez = hw * Math.abs(right[2]) + hd * Math.abs(normal[2]);
  return {
    min: [position[0] - ex, position[1] - hh, position[2] - ez],
    max: [position[0] + ex, position[1] + hh, position[2] + ez]
  };
}

function overlaps(a, b, margin) {
  return a.min[0] < b.max[0] + margin && a.max[0] > b.min[0] - margin &&
    a.min[1] < b.max[1] + margin && a.max[1] > b.min[1] - margin &&
    a.min[2] < b.max[2] + margin && a.max[2] > b.min[2] - margin;
}

/** First city footprint the plane would cut into (or null). */
export function firstHit(bounds, boxes, margin = .2) {
  if (!boxes?.length) return null;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box?.kind && !SOLID.has(box.kind)) continue;
    if (!box?.min || !box?.max) continue;
    if (overlaps(bounds, box, margin)) return box;
  }
  return null;
}

/** Nudges tried in order: sideways first (clear of buildings), then up, then along. */
const NUDGES = Object.freeze([
  { side: .9, up: 0, along: 0 },
  { side: 1.8, up: 0, along: 0 },
  { side: -.9, up: 0, along: 0 },
  { side: -.18, up: 0, along: 0 },
  { side: 0, up: 1.4, along: 0 },
  { side: 0, up: 2.8, along: 0 },
  { side: 0, up: 0, along: 2.5 },
  { side: 0, up: 0, along: -2.5 },
  { side: 0, up: 0, along: 5 },
  { side: 1.4, up: 1.6, along: 0 },
  { side: -1.4, up: 1.6, along: 0 }
]);

function placeOnPath(path, arc, { side = 0, lateral = 0, lift = 0, extraSide = 0, extraUp = 0, extraAlong = 0 }) {
  const s = clamp(arc + extraAlong, 0, path.length);
  const base = path.positionAt(s);
  const tangent = path.tangentAt(s);
  const frame = pathFrame(tangent);
  const offset = side * (lateral + extraSide);
  const position = [
    base[0] + frame.right[0] * offset,
    base[1] + lift + extraUp,
    base[2] + frame.right[2] * offset
  ];
  return { position, right: frame.right, normal: frame.normal, arc: s };
}

function placeItem(path, spec, boxes, note) {
  const { arc, side, lateral, lift, width, height } = spec;
  let best = placeOnPath(path, arc, { side, lateral, lift });
  best.bounds = planeBounds(best.position, { width, height, normal: best.normal, right: best.right });
  const direct = firstHit(best.bounds, boxes);
  if (!direct) return { ...best, nudged: null };

  const direction = side || 1;
  for (const nudge of NUDGES) {
    const extraSide = nudge.side ? direction * Math.sign(nudge.side) * Math.abs(nudge.side) : 0;
    const candidate = placeOnPath(path, arc, {
      side, lateral, lift,
      extraSide, extraUp: nudge.up, extraAlong: nudge.along
    });
    candidate.bounds = planeBounds(candidate.position, { width, height, normal: candidate.normal, right: candidate.right });
    if (firstHit(candidate.bounds, boxes)) continue;
    note(`${spec.text} intersected ${direct.kind ?? 'city'} "${direct.tag ?? '?'}" and was nudged` +
      `${nudge.side ? ` ${nudge.side > 0 ? 'outward' : 'inward'} ${Math.abs(nudge.side)} m` : ''}` +
      `${nudge.up ? ` up ${nudge.up} m` : ''}${nudge.along ? ` ${nudge.along > 0 ? 'forward' : 'back'} ${Math.abs(nudge.along)} m` : ''}`);
    return { ...candidate, nudged: { ...nudge, hit: direct.tag ?? direct.kind } };
  }
  note(`${spec.text} has no clear placement on the route (kept the base spot)`);
  return { ...best, nudged: { blocked: true, hit: direct.tag ?? direct.kind } };
}

/**
 * @param {object} o
 * @param {object} o.config      OPENING_SHOTS.credits (data config)
 * @param {object} o.boundaries  plan.boundaries (state name → absolute bird time)
 * @param {{length:number, positionAt:Function, tangentAt:Function}} o.path
 * @param {(t:number)=>number} o.arcAt bird-clock time → route arc length
 * @param {object[]} [o.boxes]   city-bounds footprints to avoid
 * @param {{width:number,height:number}[]} [o.sizes] measured plane sizes per name
 * @param {{width:number,height:number}} [o.titleSize] measured title plane size
 * @param {(message:string)=>void} [o.warn]
 */
export function planOpeningCredits({ config, boundaries, path, arcAt, boxes = [], sizes = [], titleSize = null, warn = null }) {
  if (!config || !path) return { title: null, names: [], warnings: [] };
  const warnings = [];
  const note = message => { warnings.push(message); warn?.(message); };
  const timeOf = when => (Number.isFinite(boundaries?.[when.state]) ? boundaries[when.state] : 0) + (when.at ?? 0);

  const title = config.title;
  const titleTime = title.pass ? timeOf(title.pass) : null;
  const titleArc = Number.isFinite(title.fraction)
    ? clamp(title.fraction, 0, 1) * path.length
    : creditArcAt(titleTime ?? 0, arcAt, path.length);
  const titleDimensions = titleSize ?? { width: title.width, height: title.height };
  const titleSpec = {
    kind: 'title', text: title.text ?? 'Worst Date Ever', time: titleTime, arc: titleArc,
    side: 0, lateral: 0, lift: title.lift ?? 0,
    width: titleDimensions.width, height: titleDimensions.height, fade: title.fade,
    subtitle: null
  };
  const placedTitle = placeItem(path, titleSpec, boxes, message => note('[credits] ' + message));

  const group = config.names;
  const start = group.start ? timeOf(group.start) : 0;
  const step = group.spacing ?? (group.fractions?.length > 1 ? 0 : 3);
  const subtitleFor = index => {
    const subtitles = group.subtitles;
    if (Array.isArray(subtitles)) return subtitles[index] ?? null;
    if (typeof subtitles === 'function') return subtitles(index) ?? null;
    if (subtitles && typeof subtitles === 'object') return subtitles[index] ?? null;
    return index === 0 ? config.subtitle ?? group.subtitle ?? null : null;
  };
  const names = group.order.map((text, index) => {
    const fraction = group.fractions?.[index];
    const time = group.start ? start + index * step : null;
    const arc = Number.isFinite(fraction)
      ? clamp(fraction, 0, 1) * path.length
      : creditArcAt(time ?? 0, arcAt, path.length);
    const dimensions = sizes[index] ?? { width: group.width, height: group.height };
    const fadeFor = () => {
      const fades = group.fades;
      if (Array.isArray(fades)) return fades[index] ?? group.fade;
      if (typeof fades === 'function') return fades(index) ?? group.fade;
      if (fades && typeof fades === 'object') return fades[index] ?? group.fade;
      return group.fade;
    };
    const spec = {
      kind: 'name', text, time, arc, fraction,
      side: group.sides[index] ?? (index % 2 ? -1 : 1),
      lateral: group.lateral?.[index] ?? group.lateralDefault ?? 2.5,
      lift: group.lift ?? 0,
      width: dimensions.width, height: dimensions.height, fade: fadeFor(),
      subtitle: subtitleFor(index)
    };
    return { ...spec, ...placeItem(path, spec, boxes, message => note('[credits] ' + message)) };
  });
  return { title: { ...titleSpec, ...placedTitle }, names, warnings };
}

/**
 * Opacity of a credit plane for the current camera.
 * `ahead` = item.arc − camera arc (positive while the item is still ahead),
 * `distance` = camera → item centre distance. Both ramps are smooth and the
 * near ramp guarantees a title is invisible before the camera reaches it.
 */
export function creditOpacity(ahead, distance, fade) {
  if (!fade) return 1;
  const approach = 1 - smoothstep(fade.inNear ?? 0, fade.inFar ?? 1, distance);
  const near = Number.isFinite(fade.outFar)
    ? smoothstep(fade.outNear ?? 0, fade.outFar, distance)
    : 1;
  const passed = smoothstep(fade.behindFar ?? -1, fade.behindNear ?? 0, ahead);
  return clamp(approach * near * passed, 0, 1);
}
