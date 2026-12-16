// Opening sequence controller: owns the state machine, the central timeline
// clock, the camera during the cinematic and the phone's opening screens.
// Shots are pluggable per state:
//
//   opening.registerShot('BIRD_FOLLOW', {
//     enter(ctx) {},                 // state entered (ctx.entryPose = camera pose at entry)
//     update(ctx) { return pose; },  // per frame; return { position, target, fov } or null
//     exit(ctx) {}
//   });
//
// `ctx` = { THREE, state, clock, duration, progress, delta, anchors, entryPose,
//           timeline, immersive, rail(keyframes, options), blend(a, b, t), store }.
// Default handlers cover every state; the city/bird states ship with a simple
// exterior approach toward the real window until the bird shots replace them.
// See docs/opening-cinematic/sequence.md.

import { OPENING_STATES, S, CAMERA_STATES, initialOpening, openingTransition } from './opening-states.mjs';
import { resolveTimeline, durationOf, cuesBetween } from './opening-timeline.mjs';
import { createCameraRail, blendPoses, applyCameraPose, readCameraPose, ease } from './cinematic-camera-rail.js';
import { wakeSample, WAKE_SWITCH_AT } from './wake-up-transition.js';
import { dipLevel, phoneViewpoint, XR_COMFORT } from './xr-cinematic-rig.js';

const CITY_SPAN = [S.CITY_ESTABLISHING, S.BIRD_FOLLOW, S.BIRD_POV_TRANSITION, S.CITY_DESCENT, S.HOUSE_APPROACH, S.BRAKING];

/**
 * @param {object} o
 * @param o.THREE
 * @param o.cameraObject      A-Frame camera entity object3D (desktop camera)
 * @param o.threeCamera       the PerspectiveCamera (fov)
 * @param o.anchors           anchor registry (scene-anchor.js)
 * @param o.menu              phone screen menu (phone-screen-menu.js)
 * @param o.vibration         phone vibration (phone-vibration.js)
 * @param o.audio             opening audio (opening-audio.js)
 * @param o.eyelids           eyelid overlay (wake-up-transition.js)
 * @param o.relief            sleeping bed relief (sleeping-bed-relief.js)
 * @param o.airflow           curtain airflow (curtain-reactive.js)
 * @param o.vr                { supported(): Promise<boolean>, request(): Promise<boolean> }
 * @param o.hooks             main.js integration callbacks (see sequence.md)
 * @param o.ui                DOM overlay controls (begin gate, skip, fade, letterbox)
 * @param o.xr                immersive rig (xr-cinematic-rig.js); shots drive the rig in XR
 * @param o.viewCamera        render camera (head position in XR)
 */
export function createOpeningSequence(o) {
  const { THREE, cameraObject, threeCamera, anchors, menu, vibration, audio, eyelids, relief, airflow, vr, hooks, ui, xr } = o;
  const viewCamera = o.viewCamera ?? threeCamera;
  const timeline = resolveTimeline(o.timeline);
  let snapshot = initialOpening(o.startAt ?? S.INITIALIZING);
  let clock = 0;
  let fresh = true; // cues at t = 0 of a new state fire on its first tick
  let finished = false;
  let vrSupported = false;
  let immersive = false;
  let pickedUp = false;
  let pose = null;
  let entryPose = null;
  // Last shot pose applied (desktop camera or XR rig): the next state's entry pose.
  const lastShot = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: null, valid: false };
  // XR: true when the cinematic itself plays in the headset (entered before
  // COMEÇAR). False for the desktop film that only enters VR at COMEÇAR.
  let xrFilm = false;
  let pendingVrBegin = false;
  let skipProgress = 0;
  let xrRise = null;
  const viewAt = new THREE.Vector3();
  const shots = new Map();
  const listeners = new Map();
  const shotState = new Map();
  const originalFov = threeCamera?.fov ?? 80;
  const scratch = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: null };
  const xrPose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: null };

  vr?.supported?.().then(value => { vrSupported = Boolean(value); }).catch(() => { vrSupported = false; });

  function emit(type, detail) { for (const fn of listeners.get(type) ?? []) { try { fn(detail); } catch (error) { console.error(error); } } }

  function context(delta) {
    const duration = durationOf(timeline, snapshot.state);
    return {
      THREE, state: snapshot.state, clock, delta, duration,
      progress: Number.isFinite(duration) && duration > 0 ? Math.min(1, clock / duration) : 0,
      anchors, entryPose, timeline, immersive,
      rail: (keyframes, options = {}) => createCameraRail(THREE, keyframes, { anchors, ...options }),
      blend: (a, b, t) => blendPoses(THREE, a, b, t),
      store: shotState
    };
  }

  // --- immersive helpers ----------------------------------------------------

  /** Opening black level for this frame (gate, fade-in, XR perspective dips). */
  function blackLevel() {
    const state = snapshot.state;
    if (state === S.INITIALIZING) return 1;
    const fadeIn = state === S.CITY_ESTABLISHING ? 1 - Math.min(1, clock / 1.8) : 0;
    return Math.max(fadeIn, dipLevel(state, clock, XR_COMFORT.dips));
  }

  function showXrGatePrompt() {
    xr?.setPrompt('Aperte o gatilho para começar', 'ou faça a pinça · segure B/Y ou a pinça para pular a abertura');
  }

  /** XR menu viewpoint: the head ~0.5 m above/out from the real phone. */
  function phoneView() {
    return cached('xr-phone-view', () => {
      const focus = anchors.get('opening.phone_focus');
      const view = phoneViewpoint(focus.target, focus.xrToward ?? focus.position, XR_COMFORT.phone);
      return { position: new THREE.Vector3().fromArray(view.position), target: new THREE.Vector3().fromArray(view.target), fov: null };
    });
  }

  /** XR phone shots: a calm, reachable viewpoint instead of the desktop close-up. */
  function xrPhonePose(ctx) {
    const view = phoneView();
    if (ctx.state === S.PHONE_FOCUS && ctx.entryPose) {
      return blendPoses(THREE, ctx.entryPose, view, ease('inOutSine', ctx.progress), xrPose);
    }
    xrPose.position.copy(view.position);
    xrPose.target.copy(view.target);
    xrPose.fov = null;
    return xrPose;
  }
  const XR_PHONE_STATES = [S.PHONE_FOCUS, S.FIRST_PHONE_RING, S.MAIN_MENU_IDLE, S.START_PRESSED, S.SECOND_PHONE_RING];

  function showXrMenuPrompt() {
    const view = phoneView();
    const at = view.target.clone().add(view.target.clone().sub(view.position).setY(0).normalize().multiplyScalar(.2));
    at.y += .16;
    xr?.setPrompt('Toque em COMEÇAR', 'com o dedo, o gatilho ou a pinça', at);
  }

  // --- default shots -------------------------------------------------------

  function cached(key, build) {
    if (!shotState.has(key)) shotState.set(key, build());
    return shotState.get(key);
  }

  function spanProgress(states) {
    let total = 0, before = 0;
    for (const state of states) {
      const d = durationOf(timeline, state);
      if (OPENING_STATES.indexOf(state) < OPENING_STATES.indexOf(snapshot.state)) before += d;
      total += d;
    }
    return Math.min(1, (before + clock) / Math.max(.001, total));
  }

  /** Placeholder approach until the city/bird shots are registered. */
  const exteriorApproach = {
    update(ctx) {
      const rail = cached('exterior-approach', () => {
        const out = anchors.get('opening.window_exterior');
        const opening = anchors.get('opening.window_opening');
        const n = new THREE.Vector3().fromArray(out.normal ?? [0, 0, 1]);
        const pane = new THREE.Vector3().fromArray(opening.position);
        const along = new THREE.Vector3().fromArray(opening.tangent ?? [1, 0, 0]);
        const at = (outward, side, up) => pane.clone().addScaledVector(n, outward).addScaledVector(along, side).setY(pane.y + up);
        return ctx.rail([
          { position: at(8.5, 4.5, 6.2), target: at(-2, 1, -1), fov: 62 },
          { position: at(6.2, 2.6, 3.3), target: at(0, .3, -.2) },
          { position: at(3.2, .9, 1.1), target: at(-1, 0, -.15) },
          { position: out.position, target: out.target, fov: 55 }
        ], { ease: 'dolly' });
      });
      return rail.sample(spanProgress(CITY_SPAN), scratch);
    }
  };

  const windowHold = {
    update(ctx) {
      const rail = cached('window-hold', () => {
        const out = anchors.get('opening.window_exterior');
        const landing = anchors.get('opening.window_landing');
        const opening = anchors.get('opening.window_opening');
        const n = new THREE.Vector3().fromArray(out.normal ?? [0, 0, 1]);
        const sill = new THREE.Vector3().fromArray(landing.position);
        const inside = new THREE.Vector3().fromArray(opening.position).addScaledVector(n, -1.8);
        inside.y = opening.sillY - .1;
        return ctx.rail([
          { position: out.position, target: out.target, fov: 55 },
          { position: sill.clone().addScaledVector(n, .62).setY(sill.y + .36), target: inside, fov: 52 }
        ], { ease: 'inOutSine' });
      });
      return rail.sample(spanProgress([S.WINDOW_LANDING, S.LOOKING_INSIDE]), scratch);
    }
  };

  const windowEntry = {
    update(ctx) {
      const rail = cached('window-entry', () => {
        const landing = anchors.get('opening.window_landing');
        const opening = anchors.get('opening.window_opening');
        const interior = anchors.get('opening.window_interior');
        const inward = new THREE.Vector3().fromArray(opening.inward);
        const pane = new THREE.Vector3().fromArray(opening.position);
        // Pass through the centre of the pane, clear of sill, head and mullion.
        const eye = Math.min(opening.topY - .22, Math.max(opening.sillY + .5, pane.y + .04));
        const outside = pane.clone().addScaledVector(inward, -.62).setY(opening.sillY + .42);
        const through = pane.clone().setY(eye);
        const inside = new THREE.Vector3().fromArray(interior.position);
        const target = new THREE.Vector3().fromArray(interior.target);
        return ctx.rail([
          { position: outside, target: through.clone().addScaledVector(inward, 2).setY(opening.sillY + .1), fov: 52 },
          { position: through, target: through.clone().addScaledVector(inward, 2.4).setY(eye - .35) },
          { position: inside, target, fov: 58 }
        ], { ease: 'inOutSine' });
      });
      const sample = rail.sample(ctx.progress, scratch);
      // Smooth hand-off from wherever the previous shot left the camera.
      if (ctx.entryPose && ctx.clock < 1.2) return blendPoses(THREE, ctx.entryPose, sample, ease('inOutSine', ctx.clock / 1.2), scratch);
      return sample;
    }
  };

  const bedReveal = {
    update(ctx) {
      const rail = cached('bed-reveal', () => {
        const interior = anchors.get('opening.window_interior');
        const bed = anchors.get('opening.bed_focus');
        const sleeper = new THREE.Vector3().fromArray(bed.sleeper);
        const from = new THREE.Vector3().fromArray(interior.position);
        const to = new THREE.Vector3().fromArray(bed.position);
        const mid = from.clone().lerp(to, .55).setY((from.y + to.y) / 2 + .05);
        return ctx.rail([
          { position: from, target: interior.target, fov: 58 },
          { position: mid, target: sleeper.clone().setY(sleeper.y + .12), fov: 54 },
          { position: to, target: bed.target, fov: 50 }
        ], { ease: 'dolly' });
      });
      return rail.sample(ctx.progress, scratch);
    }
  };

  const phoneFocus = {
    update(ctx) {
      const rail = cached('phone-focus', () => {
        const bed = anchors.get('opening.bed_focus');
        const focus = anchors.get('opening.phone_focus');
        const close = anchors.get('opening.phone_closeup');
        const bedAt = new THREE.Vector3().fromArray(bed.position);
        const phoneAt = new THREE.Vector3().fromArray(focus.target);
        const focusAt = new THREE.Vector3().fromArray(focus.position);
        // Drift away from the bed while the look slides onto the nightstand.
        const drift = bedAt.clone().lerp(focusAt, .4).setY(Math.max(bedAt.y, focusAt.y) + .06);
        const glance = new THREE.Vector3().fromArray(bed.target).lerp(phoneAt, .55);
        return ctx.rail([
          { position: bedAt, target: bed.target, fov: 50 },
          { position: drift, target: glance, fov: 48 },
          { position: focusAt, target: phoneAt, fov: 44 },
          { position: new THREE.Vector3().fromArray(focus.position).lerp(new THREE.Vector3().fromArray(close.position), .45), target: phoneAt, fov: 38 }
        ], { ease: 'inOutSine' });
      });
      return phoneUp(rail.sample(ctx.progress, scratch));
    }
  };

  // Looking straight down at the phone, world-up gives lookAt no roll to keep:
  // blend the camera's up onto the screen's top edge as the view turns
  // vertical, so the screen reads upright and never spins.
  const phoneUpVector = new THREE.Vector3();
  const phoneForward = new THREE.Vector3();
  function phoneUp(pose) {
    const screenUp = anchors.get('opening.phone_focus')?.up;
    if (!screenUp) return pose;
    phoneForward.subVectors(pose.target, pose.position).normalize();
    const w = THREE.MathUtils.clamp((-phoneForward.y - .55) / .4, 0, 1);
    pose.up = phoneUpVector.set(0, 1, 0).lerp(new THREE.Vector3().fromArray(screenUp), w).normalize();
    return pose;
  }

  /** Close on the phone with a very slow push and micro-drift. */
  function phoneHold(push = 0, shake = 0) {
    return {
      update(ctx) {
        const focus = anchors.get('opening.phone_focus');
        const close = anchors.get('opening.phone_closeup');
        const start = new THREE.Vector3().fromArray(focus.position).lerp(new THREE.Vector3().fromArray(close.position), .45);
        const end = new THREE.Vector3().fromArray(close.position);
        const target = new THREE.Vector3().fromArray(close.target);
        const settle = push ? ease('outCubic', ctx.progress) : 1;
        scratch.position.copy(start).lerp(end, settle);
        scratch.target.copy(target);
        scratch.fov = 36;
        const t = performance.now() / 1000;
        scratch.position.x += Math.sin(t * .7) * .0015 + Math.sin(t * 23) * shake;
        scratch.position.z += Math.cos(t * .55) * .0015 + Math.cos(t * 19) * shake;
        return phoneUp(scratch);
      }
    };
  }

  const wakeUp = {
    enter() {
      shotState.delete('wake-placed');
      xrRise = null;
      // Entered VR through COMEÇAR: the eyes are already shut, start at the switch.
      if (immersive && !xrFilm) { clock = WAKE_SWITCH_AT - .05; fresh = false; }
    },
    update(ctx) {
      const sample = wakeSample(ctx.clock);
      eyelids?.set(sample.closure, sample.haze);
      if (ctx.clock >= WAKE_SWITCH_AT && !shotState.get('wake-placed')) {
        shotState.set('wake-placed', true);
        relief?.hide();
        hooks.onPerspectiveSwitch?.();
        if (immersive) {
          // Eyes shut: hand the rig back, then stand the player by the nightstand.
          xr?.release();
          hooks.placePlayer?.(anchors.get('gameplay.wake_spawn'), { immersive: true });
          const spawn = anchors.get('gameplay.wake_spawn');
          const rig = o.rig;
          if (rig && spawn?.low && spawn?.position) xrRise = { base: rig.position.y, drop: Math.min(0, spawn.low[1] - spawn.position[1]) };
        }
      }
      if (immersive) {
        if (ctx.clock < WAKE_SWITCH_AT) return xrFilm ? xrPhonePose(ctx) : null;
        // Lying low, then rising gently with the eyelids (the head stays free).
        if (xrRise && o.rig) {
          const u = Math.min(1, (ctx.clock - WAKE_SWITCH_AT) / Math.max(.1, ctx.duration - WAKE_SWITCH_AT));
          const rise = ease('inOutCubic', Math.max(0, (u - .18) / .82));
          o.rig.position.y = xrRise.base + xrRise.drop * (1 - rise);
        }
        return null;
      }
      if (ctx.clock < WAKE_SWITCH_AT) return phoneHold(0, .0006).update(ctx);
      // Desktop: low, beside the nightstand, rising and steadying.
      const spawn = anchors.get('gameplay.wake_spawn');
      const low = new THREE.Vector3().fromArray(spawn.low);
      const stand = new THREE.Vector3().fromArray(spawn.position);
      const phoneAt = new THREE.Vector3().fromArray(spawn.target);
      const u = Math.min(1, (ctx.clock - WAKE_SWITCH_AT) / Math.max(.1, ctx.duration - WAKE_SWITCH_AT));
      const rise = ease('inOutCubic', Math.max(0, (u - .18) / .82));
      scratch.position.copy(low).lerp(stand, rise);
      const sway = (1 - u) * .018;
      const t = ctx.clock;
      scratch.position.x += Math.sin(t * 1.7) * sway;
      scratch.position.y += Math.sin(t * 2.3) * sway * .6;
      // Look at the phone, then lift the gaze a little toward the room.
      scratch.target.copy(phoneAt).lerp(stand.clone().setY(phoneAt.y + .25).addScaledVector(
        phoneAt.clone().sub(stand).setY(0).normalize(), 1.2), rise * .35);
      scratch.fov = 80 + (1 - rise) * -12;
      return scratch;
    },
    exit() { eyelids?.set(0, 0); }
  };

  const defaults = new Map([
    ...CITY_SPAN.map(state => [state, exteriorApproach]),
    [S.WINDOW_LANDING, windowHold], [S.LOOKING_INSIDE, windowHold],
    [S.WINDOW_ENTRY, windowEntry], [S.BED_REVEAL, bedReveal], [S.PHONE_FOCUS, phoneFocus],
    [S.FIRST_PHONE_RING, phoneHold(1)], [S.MAIN_MENU_IDLE, phoneHold(0)],
    [S.START_PRESSED, phoneHold(0)], [S.SECOND_PHONE_RING, phoneHold(0, .0009)],
    [S.WAKE_UP, wakeUp]
  ]);
  const shotFor = state => shots.get(state) ?? defaults.get(state);

  // --- cues ----------------------------------------------------------------

  function phoneAction(action) {
    switch (action) {
      case 'screen:activation': menu.show('activation'); break;
      case 'screen:dark': menu.show('dark'); break;
      case 'screen:menu': menu.show('menu'); break;
      case 'screen:pressed': menu.show('pressed'); break;
      case 'screen:incoming': menu.show('incoming'); break;
      case 'ring:first': audio?.ring('first'); vibration?.start('soft'); break;
      case 'ring:second': audio?.ring('second'); vibration?.start('strong'); break;
      case 'ring:stop': audio?.stopRing(.1); vibration?.stop(); break;
    }
  }

  function fireCues(from, to) {
    for (const cue of cuesBetween(timeline, snapshot.state, from, to)) {
      if (cue.kind === 'phone') phoneAction(cue.action);
      emit('cue', cue);
      if (cue.kind === 'narration') emit('narration', cue);
      if (cue.kind === 'camera' && cue.id === 'cross-window') airflow?.gust(.14);
    }
  }

  // --- state changes -------------------------------------------------------

  function enterState(previous) {
    const state = snapshot.state;
    shotFor(previous)?.exit?.(context(0));
    entryPose = lastShot.valid
      ? { position: lastShot.position.clone(), target: lastShot.target.clone(), fov: lastShot.fov }
      : readCameraPose(THREE, cameraObject, threeCamera);
    clock = 0;
    fresh = true;
    hooks.onState?.(state, previous);
    ui?.state?.(state, snapshot);
    // Bedroom set dressing for the room shots.
    const roomIndex = OPENING_STATES.indexOf(state);
    if (relief) {
      if (roomIndex >= OPENING_STATES.indexOf(S.CITY_ESTABLISHING) && roomIndex < OPENING_STATES.indexOf(S.WAKE_UP)) relief.show();
    }
    if (state === S.WINDOW_ENTRY) airflow?.enable(true);
    if (roomIndex < OPENING_STATES.indexOf(S.FIRST_PHONE_RING) && menu.mode !== 'off') menu.show('off');
    if (state === S.MAIN_MENU_IDLE) {
      // Reached by skip or by the ring: make sure the phone is quiet and lit.
      audio?.stopRing(.1);
      vibration?.stop();
      if (menu.mode !== 'menu' && menu.mode !== 'settings') menu.show('menu');
    }
    if (state === S.WAKE_UP) eyelids?.set(immersive && !xrFilm ? 1 : 0, immersive && !xrFilm ? 1 : 0);
    if (immersive) {
      xr?.setPrompt(null);
      xr?.setSkipProgress(0);
      // Each shot opens where the user is looking.
      xr?.shotEntry();
      // The phone sits below eye level: guide the gaze down to the menu.
      if (state === S.MAIN_MENU_IDLE && xrFilm) queueMicrotask(showXrMenuPrompt);
    }
    if (state === S.FIRST_PERSON_GAMEPLAY) finishToGameplay();
    shotFor(state)?.enter?.(context(0));
    emit('state', { state, previous, snapshot });
  }

  function send(event) {
    const before = snapshot;
    snapshot = openingTransition(snapshot, event);
    if (snapshot !== before && snapshot.state !== before.state) enterState(before.state);
    return snapshot !== before;
  }

  function remember(next) {
    lastShot.position.copy(next.position);
    lastShot.target.copy(next.target);
    lastShot.fov = next.fov ?? null;
    lastShot.valid = true;
  }

  function finishToGameplay() {
    if (xrRise && o.rig) { o.rig.position.y = xrRise.base; xrRise = null; }
    if (xr?.engaged) xr.release();
    xr?.setFade(0);
    xr?.setSkipProgress(0);
    xr?.setPrompt(null);
    relief?.hide();
    airflow?.enable(false);
    eyelids?.set(0, 0);
    if (threeCamera && Math.abs(threeCamera.fov - originalFov) > 1e-3) { threeCamera.fov = originalFov; threeCamera.updateProjectionMatrix(); }
    const spawn = anchors.get('gameplay.wake_spawn');
    hooks.releaseCamera?.(immersive ? null : { position: cameraObject.position.clone(),
      direction: new THREE.Vector3(0, 0, -1).applyQuaternion(cameraObject.quaternion) }, spawn);
    hooks.onGameplay?.();
  }

  // --- public API ----------------------------------------------------------

  const api = {
    timeline,
    get state() { return snapshot.state; },
    get snapshot() { return snapshot; },
    /** True while the opening still runs (including the ringing in gameplay). */
    get active() { return !finished; },
    /** True while the cinematic drives the desktop camera. */
    get ownsCamera() { return !finished && !immersive && (CAMERA_STATES.includes(snapshot.state) || snapshot.state === S.WAKE_UP); },
    /** True while the cinematic drives the immersive rig (the head stays free). */
    get ownsRig() {
      if (finished || !immersive || !xrFilm || !xr) return false;
      const index = OPENING_STATES.indexOf(snapshot.state);
      if (index < OPENING_STATES.indexOf(S.WAKE_UP)) return true;
      return snapshot.state === S.WAKE_UP && !shotState.get('wake-placed');
    },
    /** True when the film itself plays in the headset (VR entered before COMEÇAR). */
    get xrFilm() { return xrFilm && immersive; },
    get immersive() { return immersive; },
    /** XR black level this frame (QA). */
    get xrFade() { return xr?.fade ?? 0; },
    /** True while pointer/keyboard input belongs to the opening (not the room). */
    get capturesInput() { return !finished && OPENING_STATES.indexOf(snapshot.state) < OPENING_STATES.indexOf(S.FIRST_PERSON_GAMEPLAY); },
    /** True while the room should look like the sunny morning of the script. */
    get forcesDay() { return !finished && (OPENING_STATES.indexOf(snapshot.state) < OPENING_STATES.indexOf(S.WAKE_UP) ||
      (snapshot.state === S.WAKE_UP && clock < WAKE_SWITCH_AT)); },
    get vrSupported() { return vrSupported; },
    /** The phone screen menu (for QA: screen.buttons(), screen.mode). */
    get screen() { return menu; },
    anchors,
    registerShot(state, handler) {
      if (!OPENING_STATES.includes(state)) throw new Error('Unknown opening state ' + state);
      shots.set(state, handler);
      return () => { if (shots.get(state) === handler) shots.delete(state); };
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    /** The first user gesture: unlocks audio and starts the film. */
    begin() {
      hooks.unlockAudio?.();
      void audio?.load();
      if (snapshot.state === S.INITIALIZING) send('BEGIN');
    },
    /**
     * The gate's "ENTRAR EM VR": requests the immersive session inside this
     * user gesture and starts the film in the headset once it presents.
     * Resolves false (and stays on the gate) if VR was refused.
     */
    beginVr() {
      hooks.unlockAudio?.();
      void audio?.load();
      if (!vr?.request) return Promise.resolve(false);
      pendingVrBegin = true;
      let request;
      try { request = vr.request(); } catch { request = false; }
      return Promise.resolve(request).then(ok => {
        pendingVrBegin = false;
        if (ok && snapshot.state === S.INITIALIZING) send('BEGIN');
        return Boolean(ok);
      }, () => { pendingVrBegin = false; return false; });
    },
    skip() {
      if (!send('SKIP')) return false;
      return true;
    },
    /** COMEÇAR. Must be called inside the user gesture (VR request). */
    start() {
      if (snapshot.state !== S.MAIN_MENU_IDLE) return false;
      hooks.unlockAudio?.();
      audio?.tap();
      send('START_PRESSED');
      if (immersive) send('SESSION_RESOLVED');
      else if (vrSupported && vr?.request) {
        let settled = false;
        const resolve = () => { if (!settled) { settled = true; send('SESSION_RESOLVED'); } };
        try {
          Promise.resolve(vr.request()).then(resolve, resolve);
        } catch { resolve(); }
      } else send('SESSION_RESOLVED');
      return true;
    },
    /** Pointer from the desktop/browser canvas, already projected to the screen canvas. */
    pointer(kind, at) {
      if (!at) { if (kind !== 'down') menu.hover(null); return null; }
      if (![S.MAIN_MENU_IDLE].includes(snapshot.state)) return null;
      if (kind === 'move') return menu.hover(at);
      if (kind === 'down') return menu.press(at);
      if (kind === 'up') return menu.up(at);
      return null;
    },
    key(code) {
      if (snapshot.state === S.INITIALIZING && ['Enter', 'Space'].includes(code)) { api.begin(); return true; }
      if (SKIP_KEYS.includes(code) && api.skip()) return true;
      if (snapshot.state === S.MAIN_MENU_IDLE && ['Enter', 'NumpadEnter'].includes(code) && menu.mode === 'menu') return menu.activate('start');
      return false;
    },
    setImmersive(value) {
      const was = immersive;
      immersive = Boolean(value);
      eyelids?.setImmersive?.(immersive);
      if (immersive && !was && !finished) {
        if (OPENING_STATES.indexOf(snapshot.state) >= OPENING_STATES.indexOf(S.START_PRESSED)) {
          // Entered through COMEÇAR: keep the eyes shut until the wake-up runs.
          xrFilm = false;
          eyelids?.set(1, 1);
        } else {
          // The film continues in the headset from the current state; the rig
          // engages (under a short blink) on the next tick.
          xrFilm = true;
          if (snapshot.state === S.INITIALIZING && !pendingVrBegin) queueMicrotask(() => { if (immersive && snapshot.state === S.INITIALIZING) showXrGatePrompt(); });
        }
      }
      if (!immersive && was) {
        if (xrRise && o.rig) { o.rig.position.y = xrRise.base; xrRise = null; }
        if (xr?.engaged) xr.release();
        xr?.setFade(0);
        xr?.setPrompt(null);
        xr?.setSkipProgress(0);
        xrFilm = false;
        // The desktop camera takes over again from the last shot pose.
        if (cameraObject) cameraObject.matrixAutoUpdate = true;
      }
    },
    /** XR skip indicator (0..1) driven by the held button / pinch. */
    setSkipProgress(progress) { skipProgress = progress; xr?.setSkipProgress(progress); },
    get skipProgress() { return skipProgress; },
    /** Phone was picked up in gameplay: stop ringing, hand the screen back. */
    notifyPhoneHeld() {
      if (pickedUp || snapshot.state !== S.FIRST_PERSON_GAMEPLAY) return;
      pickedUp = true;
      audio?.stopRing(.08);
      vibration?.reset();
      menu.release();
      finished = true;
      hooks.onFinished?.();
      emit('done', {});
    },
    tick(delta) {
      if (finished) return;
      const state = snapshot.state;
      if (state !== S.INITIALIZING) {
        const before = fresh ? -1 : clock;
        fresh = false;
        clock += delta;
        fireCues(before, clock);
      }
      menu.tick(delta);
      vibration?.tick(delta);
      relief?.tick(delta);
      airflow?.tick(delta);
      if (state === S.WINDOW_ENTRY) airflow?.follow(immersive ? viewCamera.getWorldPosition(viewAt) : cameraObject.position);
      if (state === S.SECOND_PHONE_RING && clock >= timeline.secondRingHold && !snapshot.ringHeld) send('RING_HELD');
      if (state === S.FIRST_PERSON_GAMEPLAY && hooks.phoneHeld?.()) api.notifyPhoneHeld();
      // Camera.
      if (api.ownsCamera && state !== S.INITIALIZING) {
        const handler = shotFor(snapshot.state);
        scratch.up = undefined;   // only the phone shots set their own up
        const next = handler?.update?.(context(delta));
        if (next) { pose = next; remember(next); applyCameraPose(THREE, cameraObject, next, threeCamera); }
      } else if (api.ownsRig) {
        let next = null;
        if (state !== S.INITIALIZING) {
          const ctx = context(delta);
          next = XR_PHONE_STATES.includes(state) ? xrPhonePose(ctx) : shotFor(state)?.update?.(ctx);
        }
        if (next) { pose = next; remember(next); }
        // The wake-up may have handed the rig back during its update.
        if (api.ownsRig) xr.apply(next, delta, blackLevel());
        if (state === S.MAIN_MENU_IDLE && clock > 10 && !xr.promptVisible) showXrMenuPrompt();
      } else if (state === S.WAKE_UP) shotFor(state)?.update?.(context(delta));
      ui?.tick?.(snapshot.state, clock, delta);
      // Timed transitions last, so this frame's cues all fired.
      if (snapshot.state === state && clock >= durationOf(timeline, state)) send('ADVANCE');
    },
    /** For QA: jump the clock inside the current state. */
    seek(seconds) {
      const before = clock;
      clock = Math.max(0, seconds);
      if (clock > before) fireCues(fresh ? -1 : before, clock);
      fresh = false;
    },
    send,
    /** Dev/QA: enter `state` directly (cues before `at` fire). Not for gameplay. */
    jump(state, at = 0) {
      if (!OPENING_STATES.includes(state)) throw new Error('Unknown opening state ' + state);
      const before = snapshot;
      snapshot = Object.freeze({ ...snapshot, state, ringHeld: false, history: Object.freeze([...snapshot.history, state]) });
      enterState(before.state);
      if (at > 0) api.seek(at);
      return snapshot.state;
    },
    get clock() { return clock; },
    get pose() { return pose; }
  };

  // The phone is asleep on the table until the first ring lights it up.
  if (OPENING_STATES.indexOf(snapshot.state) < OPENING_STATES.indexOf(S.MAIN_MENU_IDLE)) menu.show('off');
  // Start immediately when a dev param starts mid-sequence.
  if (snapshot.state !== S.INITIALIZING) queueMicrotask(() => enterState(S.INITIALIZING));
  else ui?.state?.(S.INITIALIZING, snapshot);
  return api;
}

const SKIP_KEYS = ['Escape'];
