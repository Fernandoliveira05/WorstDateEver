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
  // Outdoor near plane: this fraction of the camera-to-bird distance, capped.
  nearFraction: .3,
  outdoorNearMax: .6,
  /** The bedroom interior is not drawn from outside while the window spans less
   *  than this many degrees (see shouldDrawInterior in opening-interior-cull.js). */
  interiorMinDegrees: 2.5,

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

  /**
   * Title pre-roll: hold the world-space "Worst Date Ever" logo dead ahead
   * from far enough to read (≈30% of frame width), then dolly smoothly past it
   * and hand off to the bird chase. The bird stays at its route start until
   * `birdDelay` seconds into the dolly; the rest of the flight keeps its
   * original bird-route timings, shifted by `birdStart`.
   */
  titleIntro: {
    /** CITY_ESTABLISHING duration: static hold (starts under the 1.8 s fade). */
    hold: 5.4,
    /** BIRD_FOLLOW dolly + hand-off to the follow camera (seconds). */
    dolly: 3.54,
    /** Bird stays at the route start this long into BIRD_FOLLOW before flying. */
    birdDelay: .6,
    /** Hold camera distance from the title along its plane normal (metres). */
    distance: 8.0,
    /** Hold/dolly FOV (same as the chase camera). */
    fov: 58,
    /** Last part of the dolly over which the look target eases to the route. */
    targetBlend: .8
  },

  /** Fixed opening states (story timings, in bird-route seconds after the pre-roll). */
  fixed: { CITY_ESTABLISHING: 2.0, BIRD_FOLLOW: 4.0 },
  /** Minimum duration of each derived flight state. */
  minimum: { BIRD_POV_TRANSITION: 6, CITY_DESCENT: 5, HOUSE_APPROACH: 2.2, BRAKING: .8 },

  camera: {
    /** Shot 01: behind and slightly above the gliding bird. */
    // Comfort vs presence (playtests: 0.55 m was dizzying, 2 m and 1.1 m too
    // far): the chase sits ~0.8 m behind and above the bird and aims well ahead on
    // the route, so heading changes along the curvy route turn the view slowly.
    follow: { offset: [.1, .24, .8], lookAhead: 7, fov: 58, smoothing: .35 },
    /** Shot 02: the chase camera slides onto the bird's head (POV). */
    // `mode: 'chase'` replaces the head-locked bird POV (wing beats, banking and
    // head turns made it nauseating, in VR above all) with a calm high chase.
    pov: { mode: 'chase', chase: { offset: [.14, .3, .95], lookAhead: 8, fov: 60 },
      blendStart: .5, blendEnd: 6.2, fov: 64, ahead: .06, above: .03, smoothing: .12, arc: .16 },
    /** Shot 04: POV → three-quarter tracking (camera right of the bird, ahead). */
    approach: {
      blend: 1.0,
      /** Chase offset the camera pulls back to when it leaves the bird's eyes. */
      pullBack: [.14, .3, .95],
      /** Seconds into HOUSE_APPROACH when the swing to three-quarter completes. */
      swing: 1.9,
      /** How far the aim leans from the bird toward the window (both in frame). */
      windowWeight: .45,
      track: { offset: [1.05, .45, 1.2], fov: 52 },
      /** Final yard position relative to the landing contact: [east, up, out]. */
      yard: { offset: [.98, .45, 1.0], fov: 50 }
    },
    /** Shot 05: three-quarter close-up of the feet on the sill. */
    landing: { offset: [.54, .2, .6], look: [0, .07, 0], fov: 42, push: .1 },
    /** Shot 06: just behind/above the bird's head, looking through the pane. */
    looking: { offset: [-.14, .42, .75], lookInto: 3.2, fov: 54, blend: 1.4 },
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
       * Full opacity before the approach (< 9 m) and through the title hold;
       * during the dolly it dissolves between 5.2 m and 3.4 m from the plane,
       * while still fully inside the frame (~78% wide, ~95% tall at the end
       * of the fade), then stays hidden behind the camera.
       */
      fade: { inNear: 9, inFar: 22, outNear: 3.4, outFar: 5.2, behindNear: .2, behindFar: -1.5 }
    },

    /**
     * Eight names, one after another, alternating sides of the path:
     * right → left → right → left → right → left → right → left. The first five
     * are the creators (Isadora Gatto is the game's creator, credited first
     * under "Um jogo de"); the last three are the teachers, spread across the
     * left turn (roughly 0.66–0.80 of the route) with their own tighter fade
     * so each stays readable on its own. Lateral metres are horizontal,
     * measured perpendicular to the tangent (the bird's right = forward × up).
     */
    names: {
      order: [
        'Isadora Gatto', 'Pietra Batista', 'Leonardo Ogata', 'Ian Simão', 'Fernando Oliveira',
        'Murilo Zanini', 'Fabiana Iegawa', 'Bruno Rodilha'
      ],
      sides: [1, -1, 1, -1, 1, -1, 1, -1],
      /** Arc fractions of the bird path; creators first, then the left-turn teachers. */
      fractions: [.24, .33, .42, .51, .60, .66, .725, .78],
      lateral: [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5],
      lift: .15,
      /** Plane height (m); the width follows the rendered text aspect. */
      height: 1.05,
      /** Cap so the longest name stays under ~3.8 m wide. */
      maxWidth: 3.8,
      /** Canvas resolution: font size in px and line box height in px. */
      pixels: { font: 150, height: 300, pad: 70 },
      fade: { inNear: 10, inFar: 28, outNear: .7, outFar: 1.6, behindNear: .5, behindFar: -3.2 },
      /** Tighter fade for the teachers so the three left-turn names read one at a time. */
      fades: [null, null, null, null, null,
        { inNear: 7, inFar: 20, outNear: 3.2, outFar: 5.2, behindNear: .5, behindFar: -3.2 },
        { inNear: 7, inFar: 20, outNear: 3.2, outFar: 5.2, behindNear: .5, behindFar: -3.2 },
        { inNear: 7, inFar: 20, outNear: 3.2, outFar: 5.2, behindNear: .5, behindFar: -3.2 }
      ],
      /** Small rose line above selected names, indexed like `order`. */
      subtitles: ['Um jogo de', null, null, null, null, 'Professores', null, null]
    }
  }
});

/** Opening states the city/bird shots own. */
export const FLIGHT_STATES = Object.freeze([
  'CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING',
  'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY'
]);
