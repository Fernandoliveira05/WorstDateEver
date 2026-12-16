// Opening cinematic state machine (pure). See docs/opening-cinematic/sequence.md.
//
// The opening is a strict, ordered list of states. Timed states advance on
// `ADVANCE` (sent by the timeline when a state's duration has elapsed). Three
// states are gated on real events instead of time:
//
//   INITIALIZING      -> needs `BEGIN` (the first user gesture; unlocks audio)
//   MAIN_MENU_IDLE    -> needs `START_PRESSED` (the COMEÇAR button). No timeout.
//   SECOND_PHONE_RING -> needs both `RING_HELD` (phone kept in frame long
//                        enough) and `SESSION_RESOLVED` (VR entered, refused or
//                        unavailable). Either order.
//
// `SKIP` jumps a timed pre-menu state straight to MAIN_MENU_IDLE. It never
// skips past the menu: the player always presses COMEÇAR on the phone.

export const OPENING_STATES = Object.freeze([
  'INITIALIZING',
  'CITY_ESTABLISHING',
  'BIRD_FOLLOW',
  'BIRD_POV_TRANSITION',
  'CITY_DESCENT',
  'HOUSE_APPROACH',
  'BRAKING',
  'WINDOW_LANDING',
  'LOOKING_INSIDE',
  'WINDOW_ENTRY',
  'BED_REVEAL',
  'PHONE_FOCUS',
  'FIRST_PHONE_RING',
  'MAIN_MENU_IDLE',
  'START_PRESSED',
  'SECOND_PHONE_RING',
  'WAKE_UP',
  'FIRST_PERSON_GAMEPLAY'
]);

export const S = Object.freeze(Object.fromEntries(OPENING_STATES.map(name => [name, name])));

/** States driven by the shared timeline clock (ADVANCE when their time is up). */
export const TIMED_STATES = Object.freeze(OPENING_STATES.slice(1, OPENING_STATES.indexOf('MAIN_MENU_IDLE'))
  .concat(['START_PRESSED', 'WAKE_UP']));

/** Pre-menu states that SKIP may cut short. */
export const SKIPPABLE_STATES = Object.freeze(OPENING_STATES.slice(0, OPENING_STATES.indexOf('MAIN_MENU_IDLE')));

/** States where the cinematic owns the camera (no player look/move). */
export const CAMERA_STATES = Object.freeze(OPENING_STATES.slice(0, OPENING_STATES.indexOf('WAKE_UP')));

export const index = state => OPENING_STATES.indexOf(state);

export function initialOpening(startAt = S.INITIALIZING) {
  if (!OPENING_STATES.includes(startAt)) startAt = S.INITIALIZING;
  // Starting after the menu would bypass COMEÇAR; clamp to the menu.
  if (index(startAt) > index(S.MAIN_MENU_IDLE)) startAt = S.MAIN_MENU_IDLE;
  return Object.freeze({ state: startAt, ringHeld: false, sessionResolved: false, skipped: false, history: Object.freeze([startAt]) });
}

function go(snapshot, state, extra = {}) {
  return Object.freeze({
    ...snapshot,
    ringHeld: false,
    sessionResolved: state === S.SECOND_PHONE_RING ? snapshot.sessionResolved : false,
    ...extra,
    state,
    history: Object.freeze([...snapshot.history, state])
  });
}

function next(state) { return OPENING_STATES[index(state) + 1]; }

/** Returns the next snapshot, or the same object when the event is not allowed. */
export function openingTransition(snapshot, event) {
  const type = typeof event === 'string' ? event : event?.type;
  const { state } = snapshot;
  switch (type) {
    case 'BEGIN':
      return state === S.INITIALIZING ? go(snapshot, S.CITY_ESTABLISHING) : snapshot;
    case 'ADVANCE':
      if (!TIMED_STATES.includes(state)) return snapshot;
      return go(snapshot, next(state));
    case 'SKIP':
      if (!SKIPPABLE_STATES.includes(state)) return snapshot;
      return go(snapshot, S.MAIN_MENU_IDLE, { skipped: true });
    case 'START_PRESSED':
      return state === S.MAIN_MENU_IDLE ? go(snapshot, S.START_PRESSED) : snapshot;
    case 'RING_HELD':
    case 'SESSION_RESOLVED': {
      if (state !== S.SECOND_PHONE_RING) {
        // A session may resolve while START_PRESSED is still animating; keep it.
        if (type === 'SESSION_RESOLVED' && state === S.START_PRESSED && !snapshot.sessionResolved)
          return Object.freeze({ ...snapshot, sessionResolved: true });
        return snapshot;
      }
      const updated = { ...snapshot, [type === 'RING_HELD' ? 'ringHeld' : 'sessionResolved']: true };
      if (updated.ringHeld && updated.sessionResolved) return go(updated, S.WAKE_UP);
      if (updated.ringHeld === snapshot.ringHeld && updated.sessionResolved === snapshot.sessionResolved) return snapshot;
      return Object.freeze(updated);
    }
    default:
      return snapshot;
  }
}

/**
 * Resolves the `?opening=` mode. `off` skips the opening entirely; `phone`
 * starts at BED_REVEAL; `menu` starts at MAIN_MENU_IDLE; any state name starts
 * there. QA/benchmark URLs (perf, benchmark, assetQA, venue, simple, qa) default
 * to off so the existing harnesses keep their old start.
 */
export function openingMode(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search ?? '');
  const value = (params.get('opening') ?? '').trim();
  const lowered = value.toLowerCase();
  if (['off', '0', 'false', 'no', 'skip'].includes(lowered)) return { enabled: false, startAt: null };
  const harness = ['perf', 'benchmark', 'assetQA', 'venue', 'simple', 'qa'].some(key => params.has(key));
  if (!value && (harness || params.get('weddingDev') === '1')) return { enabled: false, startAt: null };
  if (lowered === 'city' || lowered === 'flight') return { enabled: true, startAt: S.CITY_ESTABLISHING };
  if (lowered === 'phone' || lowered === 'bed') return { enabled: true, startAt: S.BED_REVEAL };
  if (lowered === 'menu') return { enabled: true, startAt: S.MAIN_MENU_IDLE };
  if (lowered === 'window') return { enabled: true, startAt: S.LOOKING_INSIDE };
  if (OPENING_STATES.includes(value.toUpperCase())) return { enabled: true, startAt: value.toUpperCase() };
  return { enabled: true, startAt: S.INITIALIZING };
}
