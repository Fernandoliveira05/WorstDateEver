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
export const EVENT_QTE_LEAD_IN = Object.freeze({ water_spill: 3.5, dropped_menu: 3.5, bathroom_mishap: 3.5 });

/** Seated head position (x, z) per venue key, measured in emulated VR. */
export const SEAT_HEAD = Object.freeze({
  bar: [0, .31], sushi: [0, .38], bistro: [-4.01, 2.08], picnic: [0, .72]
});

/** Player's table footprint and the date's seat per venue (measured from the live layouts). */
export const VENUE_GEOMETRY = Object.freeze({
  bar: { table: { minX: -.345, maxX: .345, minZ: -.62, maxZ: .08 }, date: [0, -.82] },
  sushi: { table: { minX: -.55, maxX: .55, minZ: -.67, maxZ: .13 }, date: [0, -.92] },
  bistro: { table: { minX: -4.7033, maxX: -3.3363, minZ: .8217, maxZ: 1.7387 }, date: [-4.04, .66] },
  picnic: { table: null, date: [0, -.66] } // the blanket is flat: people may stand on it
});

/**
 * Clearances every walking cause actor keeps through the whole sequence
 * (checked live by tools/game-qa/fixes/event-causes.mjs): joints of the body
 * (arms and hands excepted) from the date's head and torso, from the
 * player's head, and out of the tabletop footprint.
 */
export const EVENT_CLEARANCE = Object.freeze({ dateBody: .35, dateHand: .15, playerBody: .55, playerHand: .30, tableEdge: .10 });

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

// Approach lanes. Every lane starts outside the forward cone (a walker enters
// from the periphery, nothing pops in) and ends at a stand point BESIDE the
// table (never between the player and the date, never through the table), at
// least .55 m from the player's head and .35 m from the date, and close
// enough that a short arm swing reaches the prop. Lanes are long enough to
// walk at a natural pace (~1 m/s) in the 3.5 s before contact.
const LANES = Object.freeze({
  bar: Object.freeze({
    L: [p(-2.2, 3.0), p(-2.0, 1.8), p(-1.8, .7), p(-1.35, -.2), p(-1.0, -.6)]
  }),
  sushi: Object.freeze({
    R: [p(3.9, 1.9), p(2.6, 1.3), p(1.9, .6), p(1.55, -.15), p(1.2, -.5)],
    L: [p(-3.9, 1.9), p(-2.6, 1.3), p(-1.9, .6), p(-1.55, -.15), p(-1.2, -.4)]
  }),
  bistro: Object.freeze({
    E: [p(-3.0, 5.2), p(-2.9, 3.9), p(-2.8, 2.4), p(-2.65, 1.7), p(-2.85, 1.35)],
    N: [p(.6, -1.35), p(-1.0, -1.4), p(-2.75, -1.25), p(-3.2, -.3)]
  }),
  picnic: Object.freeze({
    R: [p(3.6, 3.0), p(2.6, 2.0), p(1.9, 1.0), p(1.4, -.1)],
    L: [p(-3.6, 3.0), p(-2.6, 2.0), p(-1.9, 1.0), p(-1.4, -.2), p(-1.0, -.4)],
    W: [p(-3.6, 3.0), p(-2.6, 2.0), p(-1.9, 1.0), p(-1.5, -.2), p(-1.15, -.62)],
    F: [p(4.8, -1.8), p(3.6, -1.65), p(2.3, -1.5), p(1.2, -1.25)]
  })
});

/** A bump with a prop the hand can reach, or with the table edge. */
const bump = (venue, lane, stand, actor, extra) => Object.freeze({
  actor, contactTime: 3.5, holdSeconds: .9, ...visit(LANES[venue][lane], p(...stand)), ...extra
});

export const EVENT_CAUSE_STAGES = Object.freeze({
  bar: Object.freeze({
    water_spill: bump('bar', 'L', [-.64, -.47], 'waiter', {
      reach: { prop: 'water-glass' }, impulses: [{ prop: 'water-glass', dir: [1, .15], speed: .9, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('bar', 'L', [-.64, -.40], 'visitor', {
      reach: { edge: [-.27, -.12] }, impulses: [{ prop: 'menu', dir: [-1, -.1], speed: 1.7, lift: 1.4, high: .1 }]
    }),
    loud_guest: Object.freeze({ actor: 'diner', contactTime: .4, laughSeconds: 3.4 }),
    awkward_friend: Object.freeze({
      actor: 'visitor', ...visit([p(-2.45, -.55), p(-2.1, -1.25), p(-1.35, -1.2)], p(-.9, -.95), []),
      speed: 1.1, faces: 'date'
    })
  }),
  sushi: Object.freeze({
    water_spill: bump('sushi', 'R', [.82, -.6], 'waiter', {
      reach: { prop: 'sake-flask' }, impulses: [{ prop: 'sake-flask', dir: [-1, .1], speed: .85, lift: .1, high: .4 }]
    }),
    dropped_menu: bump('sushi', 'L', [-.82, -.45], 'visitor', {
      reach: { edge: [-.55, -.45] }, impulses: [{ prop: 'menu', dir: [.6, .8], speed: 1.5, lift: 1.4, high: .1 }]
    }),
    wrong_order: Object.freeze({
      actor: 'waiter', contactTime: 3, holdSeconds: 2.05, ...visit(LANES.sushi.L, p(-.81, -.4)), setdown: { prefer: [.44, -.25] }
    }),
    loud_guest: Object.freeze({ actor: 'diner', contactTime: .4, laughSeconds: 3.4 }),
    awkward_friend: Object.freeze({
      actor: 'visitor', ...visit([p(3.2, -.4), p(2.5, -1.5), p(1.7, -1.5)], p(1.05, -1.05), []),
      speed: 1.1, faces: 'date'
    })
  }),
  bistro: Object.freeze({
    water_spill: bump('bistro', 'E', [-3.08, 1.2], 'waiter', {
      reach: { prop: 'cantina-lemonade-jug' },
      impulses: [{ prop: 'cantina-lemonade-jug', dir: [-1, -.15], speed: .8, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('bistro', 'E', [-3.06, 1.2], 'visitor', {
      reach: { edge: [-3.45, 1.45] }, impulses: [{ prop: 'menu', dir: [1, .3], speed: 1.5, lift: 1.4, high: .1 }]
    }),
    bathroom_mishap: bump('bistro', 'N', [-3.45, .52], 'visitor', {
      reach: { prop: 'cantina-olive-oil' }, hurry: true,
      impulses: [{ prop: 'cantina-olive-oil', dir: [.3, 1], speed: .9, lift: .1, high: .45 }]
    }),
    wrong_order: Object.freeze({
      actor: 'waiter', contactTime: 3, holdSeconds: 2.05, ...visit(LANES.bistro.E, p(-3.05, 1.1)), setdown: { prefer: [-3.44, 1.25] }
    }),
    awkward_friend: Object.freeze({
      actor: 'visitor',
      ...visit([p(.6, -1.35), p(-1.0, -1.4), p(-2.75, -1.25), p(-3.0, -.4)], p(-3.3, .45), []),
      speed: 1.25, faces: 'date'
    })
  }),
  picnic: Object.freeze({
    water_spill: bump('picnic', 'W', [-.78, -.25], 'visitor', {
      reach: { prop: 'cup', foot: true },
      impulses: [{ prop: 'cup', dir: [-1, -.2], speed: .9, lift: .12, high: .4 }]
    }),
    dropped_menu: bump('picnic', 'L', [-.43, -.05], 'visitor', {
      reach: { prop: 'picnic_sandwich', foot: true },
      impulses: [{ prop: 'picnic_sandwich', dir: [.9, .4], speed: 1.5, lift: 1.3, high: .1 }]
    }),
    bathroom_mishap: bump('picnic', 'F', [.5, -.55], 'visitor', {
      reach: { prop: 'park-crate', foot: true }, hurry: true,
      impulses: [{ prop: 'park-crate', dir: [-1, .15], speed: 1.4, lift: 1.1, high: .1 }]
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
