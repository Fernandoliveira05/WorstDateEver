/**
 * Visible, physical causes for the date's world events.
 *
 * No event is announced. Instead every event has a *cause* the seated player
 * can watch inside the forward view cone (a waiter walks up and bumps a cup, a
 * passer-by knocks the menu, the next table roars with laughter, a friend
 * walks over) and a *consequence* that follows from it in time (the cup
 * topples under a cannon-es impulse and its water spills, the menu slides off
 * the table, the dish is set down).
 *
 * This module is pure data and helpers (no THREE/DOM): the venue drives the
 * actors and bodies with it, tests/event-causes.test.mjs checks it, and
 * tools/game-qa/fixes/event-causes.mjs measures the same promises live in VR.
 *
 * Coordinates are venue-local metres, [x, 0, z]. The seated head looks along
 * -z, so the forward cone is |azimuth| <= EVENT_VIEW_CONE_DEG.
 */
export const EVENT_VIEW_CONE_DEG = 50;

/**
 * Quick-time events open their slow-motion reaction window when the cause
 * makes contact, not when the beat is scheduled: seconds of normal-speed
 * lead-in. It equals each stage's `contactTime`.
 */
export const EVENT_QTE_LEAD_IN = Object.freeze({ water_spill: 3, dropped_menu: 3, bathroom_mishap: 3 });

/** Seated head position (x, z) per venue key, measured in emulated VR. */
export const SEAT_HEAD = Object.freeze({
  bar: [0, .30], sushi: [0, .41], bistro: [-4.01, 2.11], picnic: [0, .75]
});

const p = (x, z) => [x, 0, z];
const reverse = points => [...points].reverse();

/**
 * One visit: the actor walks `approach` to `stand` (arriving at the stage's
 * contactTime), then leaves along `approach` reversed (or `leave`).
 */
function visit(approach, stand, leave) {
  const route = [...approach, stand, ...(leave ?? reverse(approach))];
  return { route, contactIndex: approach.length };
}

// Per-venue approach lanes. Each starts just outside the forward cone (a
// walker enters from the periphery, nothing pops in), ends at a stand point
// beside the table that keeps the NPC body clear of furniture (>= .235 m).
const LANES = Object.freeze({
  bar: Object.freeze({
    R: [[p(2.7, -1.15), p(1.5, -1.1), p(.98, -.72)], p(.62, -.40)],
    L: [[p(-2.45, -1.2), p(-1.5, -1.15), p(-.98, -.72)], p(-.62, -.40)]
  }),
  sushi: Object.freeze({
    R: [[p(3.0, -1.55), p(1.9, -1.3), p(1.3, -.85)], p(.95, -.55)],
    L: [[p(-3.0, -1.55), p(-1.9, -1.3), p(-1.3, -.85)], p(-.95, -.55)]
  }),
  bistro: Object.freeze({
    R: [[p(.6, -1.35), p(-1.0, -1.4), p(-2.75, -1.25), p(-2.95, .1), p(-3.0, .9)], p(-3.05, 1.15)]
  }),
  picnic: Object.freeze({
    R: [[p(3.6, -1.65), p(2.3, -1.4), p(1.25, -.75)], p(.72, -.20)],
    L: [[p(-3.6, -1.65), p(-2.3, -1.4), p(-1.25, -.75)], p(-.72, -.20)]
  })
});

function lane(venue, side) {
  const [approach, stand] = LANES[venue][side];
  return visit(approach, stand);
}

/** A bump with a prop the hand can reach, or with the table edge. */
const bump = (venue, side, actor, extra) => Object.freeze({
  actor, contactTime: 3, holdSeconds: .9, ...lane(venue, side), ...extra
});

export const EVENT_CAUSE_STAGES = Object.freeze({
  bar: Object.freeze({
    water_spill: bump('bar', 'L', 'waiter', {
      reach: { prop: 'water-glass' }, impulses: [{ prop: 'water-glass', dir: [.8, -.6], speed: .9, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('bar', 'L', 'visitor', {
      reach: { prop: 'menu' }, impulses: [{ prop: 'menu', dir: [-1, .45], speed: 1.5, lift: 1.4, high: .1 }]
    }),
    loud_guest: Object.freeze({ actor: 'diner', contactTime: .4, laughSeconds: 3.4 }),
    awkward_friend: Object.freeze({
      actor: 'visitor', ...visit([p(-2.45, -.55), p(-2.1, -1.25), p(-1.35, -1.2)], p(-.9, -.95), []),
      speed: 1.1, faces: 'date'
    })
  }),
  sushi: Object.freeze({
    water_spill: bump('sushi', 'R', 'waiter', {
      reach: { prop: 'sake-flask' }, impulses: [{ prop: 'sake-flask', dir: [-1, .1], speed: .85, lift: .1, high: .4 }]
    }),
    dropped_menu: bump('sushi', 'L', 'visitor', {
      reach: { edge: [-.55, -.3] }, impulses: [{ prop: 'menu', dir: [.2, 1], speed: 1.5, lift: 1.4, high: .1 }]
    }),
    wrong_order: Object.freeze({
      actor: 'waiter', contactTime: 2.4, holdSeconds: 1.2, ...lane('sushi', 'R'), setdown: { prefer: [.4, -.2] }
    }),
    loud_guest: Object.freeze({ actor: 'diner', contactTime: .4, laughSeconds: 3.4 }),
    awkward_friend: Object.freeze({
      actor: 'visitor', ...visit([p(3.2, -.4), p(2.5, -1.5), p(1.7, -1.5)], p(1.05, -1.05), []),
      speed: 1.1, faces: 'date'
    })
  }),
  bistro: Object.freeze({
    water_spill: bump('bistro', 'R', 'waiter', {
      reach: { prop: 'cantina-lemonade-jug' },
      impulses: [{ prop: 'cantina-lemonade-jug', dir: [-1, -.15], speed: .8, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('bistro', 'R', 'visitor', {
      reach: { prop: 'menu' }, impulses: [{ prop: 'menu', dir: [.3, 1], speed: 1.5, lift: 1.4, high: .1 }]
    }),
    bathroom_mishap: bump('bistro', 'R', 'visitor', {
      reach: { edge: [-3.34, 1.0] }, hurry: true,
      impulses: [{ prop: 'cantina-olive-oil', dir: [-.5, -1], speed: .9, lift: .1, high: .45 }]
    }),
    wrong_order: Object.freeze({
      actor: 'waiter', contactTime: 3, holdSeconds: 1.2, ...lane('bistro', 'R'), setdown: { prefer: [-3.8, 1.25] }
    }),
    awkward_friend: Object.freeze({
      actor: 'visitor',
      ...visit([p(.6, -1.35), p(-1.0, -1.4), p(-2.75, -1.25), p(-3.0, -.4)], p(-3.3, .45), []),
      speed: 1.25, faces: 'date'
    })
  }),
  picnic: Object.freeze({
    water_spill: bump('picnic', 'R', 'waiter', {
      reach: { prop: 'park-cup-0' },
      impulses: [{ prop: 'park-cup-0', dir: [-1, .1], speed: .9, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('picnic', 'L', 'visitor', {
      reach: { prop: 'picnic_sandwich' },
      impulses: [{ prop: 'picnic_sandwich', dir: [-1, .2], speed: 1.5, lift: 1.3, high: .1 }]
    }),
    bathroom_mishap: bump('picnic', 'R', 'visitor', {
      reach: { prop: 'park-crate' }, hurry: true,
      impulses: [{ prop: 'park-crate', dir: [-1, -.2], speed: 1.4, lift: 1.1, high: .1 }]
    }),
    awkward_friend: Object.freeze({
      actor: 'visitor', ...visit([p(-4.8, -1.7), p(-3.0, -1.5), p(-1.7, -1.1)], p(-1.2, -.85), []),
      speed: 1.2, faces: 'date'
    })
  })
});

export function eventStage(venueKey, eventId) {
  return EVENT_CAUSE_STAGES[venueKey]?.[eventId] ?? null;
}

export function routeLengths(route) {
  const lengths = [0];
  for (let i = 1; i < route.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][2] - route[i - 1][2]));
  return lengths;
}

/** Horizontal angle (deg) of a point from the seated head's forward (-z). */
export function viewAzimuthDeg(venueKey, point) {
  const [hx, hz] = SEAT_HEAD[venueKey];
  return Math.atan2(point[0] - hx, hz - point[2]) * 180 / Math.PI;
}

export const inViewCone = (venueKey, point, limit = EVENT_VIEW_CONE_DEG) =>
  Math.abs(viewAzimuthDeg(venueKey, point)) <= limit;

/**
 * Where the actor is at `clock` seconds after the beat opened:
 * `amount` 0..1 along the whole route, `walking`, and a coarse `phase`.
 * The actor walks to the stand point at constant speed, arriving exactly at
 * `contactTime`, holds there for `holdSeconds`, then leaves (hurried visitors
 * leave faster). Stages without a route (a laughing diner) stay at amount 0.
 */
export function stageTimeline(stage, clock) {
  if (!stage.route) return { amount: 0, walking: false, phase: clock < stage.contactTime ? 'approach' : 'contact', done: false };
  const lengths = routeLengths(stage.route);
  const total = lengths.at(-1);
  const contactDistance = lengths[stage.contactIndex];
  const hold = stage.holdSeconds ?? 0;
  const outSpeed = stage.hurry ? 2.1 : 1.5;
  const leaveSeconds = (total - contactDistance) / outSpeed;
  if (clock < stage.contactTime) {
    return { amount: contactDistance / total * clock / stage.contactTime, walking: true, phase: 'approach', done: false };
  }
  if (clock < stage.contactTime + hold)
    return { amount: contactDistance / total, walking: false, phase: 'contact', done: false };
  const leave = Math.min(1, (clock - stage.contactTime - hold) / Math.max(.01, leaveSeconds));
  return { amount: (contactDistance + (total - contactDistance) * leave) / total,
    walking: leave < 1, phase: 'leave', done: leave >= 1 };
}

/** How long a friend takes to walk up (seconds), capped to the beat's arrival. */
export function friendArrivalSeconds(stage, maxSeconds = 5) {
  const lengths = routeLengths(stage.route);
  return Math.min(maxSeconds, Math.max(2.4, lengths.at(-1) / (stage.speed ?? 1.2)));
}
