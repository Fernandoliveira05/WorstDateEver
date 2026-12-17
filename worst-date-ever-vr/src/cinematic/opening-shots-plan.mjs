// Pure planning for the opening flight (no three.js): turns the city's flight
// route + window landing anchors and the bird's clip metadata into
//   * the bird route (trimmed control points, speed keys, flaps),
//   * the landing on the sill,
//   * the durations of the flight states, derived from where the bird really is,
//   * key marks (bird clock = opening clock) the shots and audio use.
// Tested in tests/opening-shots.test.mjs.

import { createBirdSequence } from './bird-sequence.mjs';
import { createFlightPath } from './bird-flight-path.mjs';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Arc length on `path` of the point closest to `p` (coarse + refine). */
export function arcOf(path, p, steps = 400) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i <= steps; i++) {
    const s = path.length * i / steps;
    const d = dist(path.positionAt(s), p);
    if (d < bestD) { bestD = d; best = s; }
  }
  const h = path.length / steps;
  for (let s = Math.max(0, best - h); s <= Math.min(path.length, best + h); s += h / 20) {
    const d = dist(path.positionAt(s), p);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function sampleAtArc(route, s) {
  const i = route.s ? route.s.findIndex(v => v >= s) : -1;
  if (i >= 0) return route.samples[i];
  // city-anchors.json stores samples every ~0.5 m without explicit s values.
  let acc = 0;
  for (let k = 1; k < route.samples.length; k++) {
    acc += dist(route.samples[k - 1], route.samples[k]);
    if (acc >= s) return route.samples[k];
  }
  return route.samples.at(-1);
}

/**
 * @param {object} o
 * @param {object} o.route     opening.flight_route anchor (control, samples, segments)
 * @param {object} o.landing   opening.window_landing anchor (position, normal)
 * @param {object} o.meta      bird.clips.json
 * @param {object} o.config    OPENING_SHOTS
 * @param {object} [o.sequence] a bird sequence to configure (else a fresh pure one)
 */
export function planOpeningFlight({ route, landing, meta, config, sequence }) {
  const seq = sequence ?? createBirdSequence(meta);
  const rc = config.route;
  const contact = landing.position;
  const points = route.control.filter(p => dist(p, contact) >= rc.trimNearLanding);
  if (points.length < 3) throw new Error('flight route too short after trimming');

  // Speed keys by named stretch → fraction of the bird path (before braking).
  const probePath = createFlightPath(points);
  const segment = name => route.segments.find(item => item.name === name);
  const keys = [];
  for (const [name, speed, where = 'start'] of rc.speeds) {
    let s;
    if (name === 'start') s = 0;
    else if (name === 'end') s = probePath.length;
    else {
      const seg = segment(name);
      if (!seg) continue;
      const at = where === 'end' ? seg.to : where === 'mid' ? (seg.from + seg.to) / 2 : seg.from;
      s = Math.min(probePath.length, arcOf(probePath, sampleAtArc(route, at)));
    }
    keys.push([s / probePath.length, speed]);
  }
  keys.sort((a, b) => a[0] - b[0]);

  seq.clearEvents();
  seq.setRoute(points, {
    speed: keys, flaps: rc.flaps, maxBank: rc.maxBank, brakeDistance: rc.brakeDistance, approachLead: rc.approachLead
  });
  const land = seq.landAt({ position: contact, normal: landing.normal ?? [0, 0, 1] });
  const marks0 = seq.marks();

  // Time at which the bird passes a named stretch of the city route.
  const timeAtPoint = p => {
    const target = arcOf(seq.path, p);
    let lo = 0, hi = marks0.routeEnd;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (seq.evaluate(mid).distance < target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const tDescent = timeAtPoint(sampleAtArc(route, segment('avenue-descent').from));
  const tApproach = timeAtPoint(sampleAtArc(route, segment('house-approach').from));

  const fixed = config.fixed, min = config.minimum, perch = config.perch;
  const intro = config.titleIntro ?? {};
  const title = {
    hold: Math.max(0, intro.hold ?? fixed.CITY_ESTABLISHING),
    dolly: Math.max(0, intro.dolly ?? fixed.BIRD_FOLLOW),
    birdDelay: Math.max(0, intro.birdDelay ?? 0)
  };
  // Bird-route clock starts `birdStart` seconds into the opening (the title
  // hold + the small bird delay inside the dolly). Everything the bird plan
  // measures is in bird-route seconds; opening boundaries add birdStart.
  const birdStart = title.hold + title.birdDelay;
  const horizon = {};
  horizon.BIRD_POV_TRANSITION = fixed.CITY_ESTABLISHING + fixed.BIRD_FOLLOW;
  horizon.CITY_DESCENT = Math.max(horizon.BIRD_POV_TRANSITION + min.BIRD_POV_TRANSITION, tDescent);
  horizon.HOUSE_APPROACH = Math.max(horizon.CITY_DESCENT + min.CITY_DESCENT, tApproach);
  horizon.BRAKING = Math.min(marks0.routeEnd - min.BRAKING, Math.max(horizon.HOUSE_APPROACH + min.HOUSE_APPROACH, marks0.brakeStart));
  horizon.WINDOW_LANDING = marks0.routeEnd;
  horizon.LOOKING_INSIDE = marks0.landed + perch.settle;
  horizon.WINDOW_ENTRY = horizon.LOOKING_INSIDE + perch.lookingInside;
  horizon.BED_REVEAL = horizon.WINDOW_ENTRY + perch.windowEntry;
  const boundaries = { CITY_ESTABLISHING: 0, BIRD_FOLLOW: title.hold };
  for (const [state, time] of Object.entries(horizon)) boundaries[state] = birdStart + time;
  const order = Object.keys(boundaries);
  const durations = {};
  const warnings = [];
  for (let i = 0; i < order.length - 1; i++) {
    durations[order[i]] = Math.round((boundaries[order[i + 1]] - boundaries[order[i]]) * 1000) / 1000;
    if (durations[order[i]] <= 0) warnings.push(`${order[i]} has no time`);
  }
  if (boundaries.HOUSE_APPROACH >= birdStart + marks0.routeEnd) warnings.push('route too short for the approach');

  // Bird-sequence events are in bird-route seconds (the shots seek the bird
  // with max(0, openingClock - birdStart)).
  const headTurnAt = horizon.LOOKING_INSIDE + perch.headTurnDelay;
  const hopAt = horizon.WINDOW_ENTRY + perch.hopDelay;
  seq.headTurn(headTurnAt);
  const marks = () => ({ ...seq.marks(), tDescent, tApproach });
  return {
    sequence: seq, points, speedKeys: keys, landing: land, durations, boundaries, warnings,
    title: { ...title, birdStart }, birdStart,
    headTurnAt, hopAt,
    /** Schedule the hop once the live inner perch is known. */
    scheduleHop(target, height = .1) { seq.hopInto(target, hopAt, { height }); return seq.marks(); },
    marks,
    /** Absolute opening-clock marks (for music sync / QA). */
    openingMarks() {
      const out = {};
      for (const [key, value] of Object.entries(marks())) if (Number.isFinite(value)) out[key] = birdStart + value;
      return out;
    }
  };
}
