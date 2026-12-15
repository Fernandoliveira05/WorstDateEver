// Shots 01–07 of the opening (city → bird → window), as plain data.
//
// Everything positional is relative to an anchor or to the bird, never a
// hard-coded world coordinate: the route comes from opening.flight_route
// (city-anchors.json), the landing from opening.window_landing, the hop-in
// perch from the live bedroom (opening.window_opening + measured inner sill).
// Times are in seconds on the bird clock, which equals the opening clock
// (0 = start of CITY_ESTABLISHING). Flight state durations are derived from
// the bird's real route (see planOpeningFlight in opening-shots.js), so the
// camera states always line up with what the bird is doing.
//
// Local camera offsets are [right, up, back] in the bird's heading frame
// (back = behind the bird, opposite to its flight direction).

export const OPENING_SHOTS = Object.freeze({
  /** Far plane while the camera is outdoors (the bedroom camera uses 170 m). */
  outdoorFar: 420,

  route: {
    /** Drop route control points closer than this to the sill: the landing
     *  approach (bird.landAt) adds its own straight final glide. */
    trimNearLanding: 3.6,
    /** Cruise speed (m/s) at named route stretches (city-anchors segments). */
    speeds: [
      ['start', 6.2],
      ['rooftops', 6.0, 'end'],     // gliding over the rooftops
      ['avenue-descent', 6.8, 'mid'],
      ['turn', 6.0, 'mid'],
      ['street-low', 5.2, 'mid'],
      ['house-approach', 3.8, 'start'],
      ['end', 2.6]
    ],
    maxBank: 34,
    brakeDistance: 3.4,
    approachLead: 1.6,
    /** Flap bursts (bird clock). Cena 01: two beats, then glide. */
    flaps: [
      { at: .35, beats: 2 },
      { at: 9.4, beats: 2 },
      { at: 15.2, beats: 3 },
      { at: 20.6, beats: 2 }
    ]
  },

  /** Bird events after landing, relative to the landing marks. */
  perch: {
    /** WINDOW_LANDING runs from the Landing clip start to `settle` after it ends. */
    settle: 1.6,
    /** Head_Turn starts this long into LOOKING_INSIDE. */
    headTurnDelay: .25,
    lookingInside: 5.4,
    /** Hop_In starts this long into WINDOW_ENTRY. */
    hopDelay: .35,
    windowEntry: 7.0,
    /** Inner sill perch: the gap beside the window's clear pane, measured live. */
    innerPerch: { clearance: .04 }
  },

  /** Fixed opening states (story timings). */
  fixed: { CITY_ESTABLISHING: 2.0, BIRD_FOLLOW: 4.0 },
  /** Minimum duration of each derived flight state. */
  minimum: { BIRD_POV_TRANSITION: 6, CITY_DESCENT: 5, HOUSE_APPROACH: 2.2, BRAKING: .8 },

  camera: {
    /** Shot 01: behind and slightly above the gliding bird. */
    follow: { offset: [.06, .15, .55], lookAhead: 4, fov: 58, smoothing: .35 },
    /** Shot 02: the chase camera slides onto the bird's head (POV). */
    pov: { blendStart: .5, blendEnd: 6.2, fov: 64, ahead: .06, above: .03, smoothing: .12, arc: .16 },
    /** Shot 04: POV → three-quarter tracking (camera right of the bird, ahead). */
    approach: {
      blend: 1.0,
      /** Chase offset the camera pulls back to when it leaves the bird's eyes. */
      pullBack: [.25, .4, 1.1],
      /** Seconds into HOUSE_APPROACH when the swing to three-quarter completes. */
      swing: 1.9,
      /** How far the aim leans from the bird toward the window (both in frame). */
      windowWeight: .45,
      track: { offset: [1.0, .4, 1.1], fov: 52 },
      /** Final yard position relative to the landing contact: [east, up, out]. */
      yard: { offset: [.95, .42, .95], fov: 50 }
    },
    /** Shot 05: three-quarter close-up of the feet on the sill. */
    landing: { offset: [.48, .16, .5], look: [0, .07, 0], fov: 38, push: .12 },
    /** Shot 06: just behind/above the bird's head, looking through the pane. */
    looking: { offset: [.36, .25, .42], lookInto: 2.6, fov: 54, blend: 1.4 },
    /** Shot 07: through the opening (centre of the clear pane) into the room. */
    entry: { passHeight: .46, outside: .55, blend: 1.0 }
  },

  audio: {
    cityBed: { traffic: .42, wind: .3, fadeIn: 2.0, fadeOut: 2.2 },
    flap: .55, tap: .6, rustle: .45, chirp: .5,
    chirps: [1.1, 12.6, 26.0],
    carPass: { radius: 9, gain: .8, cooldown: 2.5 }
  },

  /**
   * Title + creator credits, as world-space planes along the real flight route.
   * Positions are arc fractions of the bird path (0 = start of the route,
   * 1 = landing; tune them freely), never hard-coded world coordinates. Each
   * plane faces back toward the oncoming camera and fades in on approach.
   * See src/cinematic/opening-credits.js and opening-credits-plan.mjs.
   */
  credits: {
    /** Font: DM Sans is shipped with the game; bold system-ui is the fallback. */
    fontFamily: '"WDE DM Sans", system-ui, "Segoe UI", sans-serif',
    palette: { cream: '#f7efdf', plum: '#271836', rose: '#c77c93' },

    /** The brand-art lockup across the bird's path (the bird flies through it). */
    title: {
      text: 'Worst Date Ever',
      fraction: .10,
      /** ~5 m wide; the height follows the logo's own aspect. */
      width: 5.0,
      height: 3.45,
      /** Centred on the bird's height so the bird crosses the middle of the logo. */
      lift: 0,
      /**
       * The near ramp starts only once the bird is almost touching the plane,
       * so the bird is visibly silhouetted against the logo as it crosses; it
       * is fully gone ~0.1 s later, before the camera reaches the near plane.
       */
      fade: { inNear: 9, inFar: 22, outNear: .06, outFar: 1.1, behindNear: .2, behindFar: -1.5 }
    },

    /**
     * Four names, one after another, alternating sides of the path:
     * right → left → right → left. Lateral metres are horizontal, measured
     * perpendicular to the tangent (the bird's right = forward × up).
     */
    names: {
      order: ['Pietra Batista', 'Leonardo Ogata', 'Ian Simão', 'Fernando Oliveira', 'Isadora Gatto'],
      sides: [1, -1, 1, -1, 1],
      /** Arc fractions of the bird path, before the turn into Rua das Acácias. */
      fractions: [.25, .37, .49, .61, .73],
      lateral: [2.5, 2.5, 2.5, 2.5, 2.5],
      lift: .15,
      /** Plane height (m); the width follows the rendered text aspect. */
      height: 1.05,
      /** Cap so the longest name stays under ~3.8 m wide. */
      maxWidth: 3.8,
      /** Canvas resolution: font size in px and line box height in px. */
      pixels: { font: 150, height: 300, pad: 70 },
      fade: { inNear: 10, inFar: 32, outNear: .7, outFar: 1.6, behindNear: .5, behindFar: -3.2 },
      /** Small rose line above the first name. */
      subtitle: 'Um jogo de'
    }
  }
});

/** Opening states the city/bird shots own. */
export const FLIGHT_STATES = Object.freeze([
  'CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING',
  'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY'
]);
