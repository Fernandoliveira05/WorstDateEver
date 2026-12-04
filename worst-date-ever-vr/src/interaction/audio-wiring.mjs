/**
 * One-call installer for the Agent C audio layer.
 *
 * `src/main.js` is shared with the physics/hands agent, so this module keeps
 * the wiring in one place. The orchestrator only needs to call
 * `installInteractionAudio()` once the AudioContext exists and forward the
 * interaction bus, listener pose, room and door state. Everything here is
 * defensive: if a bus, context or venue music is absent the game keeps
 * running silently instead of throwing.
 *
 * Minimal main.js integration:
 *
 *   import { installInteractionAudio } from './interaction/audio-wiring.mjs';
 *   const audio = installInteractionAudio({
 *     events: interactionEvents,          // src/interaction/events.mjs
 *     context: sound.context,             // existing AudioContext
 *     design: ensureBedroomAudio(),       // existing catalog runtime
 *     listener: () => cameraListenerPose(scene.camera),
 *     room: 'bedroom',
 *     doorOpen: () => doorState.open01,
 *     venueMusic: currentVenueMusic,      // src/date/venue-music.js
 *     bedroomAudio: () => sound           // optional tension hook
 *   });
 *   // every frame:
 *   audio.update(dt, { threatProximity, environmentalDanger, playerIsolation,
 *     darkness, narrativePhase, timeSinceLastScare });
 *
 * The director also works without this module (`createHorrorDirector`), so
 * tests and tools can run the pure plan without Web Audio.
 */
import {
  createHorrorScore, createPhysicsAudioRuntime, installAgentCSynths, runtimeOcclusion
} from './audio-runtime.mjs';
import { createInteractionAudioSubscriber } from './interaction-audio-bus.mjs';
import { createHorrorDirector } from './horror-director.mjs';

const FEELING = Object.freeze({
  calm: { cutoff: 16000, level: .95 },
  uneasy: { cutoff: 10500, level: .88 },
  tense: { cutoff: 6800, level: .78 },
  panic: { cutoff: 3800, level: .66 },
  recovery: { cutoff: 12000, level: .9 }
});

function stateNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/**
 * Installs the impact/continuous/occlusion/horror graph.
 * Returns a small controller; `update(dt, state)` must be called once a frame.
 */
export function installInteractionAudio({
  events = null, context = null, design = null, output = null,
  listener = null, catalog = null, room = 'bedroom', doorOpen = null,
  venueMusic = null, bedroomAudio = null, reduced = false, intensity = null,
  onPlan = null, onImpact = null
} = {}) {
  if (design) installAgentCSynths(design);
  const runtime = createPhysicsAudioRuntime({
    context, catalog, design, output, reduced, listener
  });
  // Generate the first room bed eagerly; later setRoom() calls crossfade.
  if (context && room) runtime.setRoom(room);
  const score = createHorrorScore({ context, catalog, listener, reduced });
  const director = createHorrorDirector({ catalog: catalog ?? undefined, intensity, reduced });
  let currentRoom = room;
  let currentDoorOpen = typeof doorOpen === 'function' ? doorOpen : () => doorOpen ?? 0;
  let lastScareAt = null;

  function occlusionFor(sourceRoom) {
    if (!context || !sourceRoom) return null;
    return runtimeOcclusion({
      sourceRoom, listenerRoom: currentRoom,
      doorOpen: stateNumber(currentDoorOpen(), 0),
      distanceM: 2, portal: { kind: 'door', material: 'wood' }, catalog: catalog ?? undefined
    });
  }

  let currentVenueMusic = venueMusic;

  const subscriber = createInteractionAudioSubscriber({
    bus: events, catalog: catalog ?? undefined, now: context?.currentTime ?? 0,
    onImpact: (resolved, payload) => {
      const position = payload.point ?? payload.position ?? null;
      const sourceRoom = payload.room ?? payload.sourceRoom ?? currentRoom;
      const occlusion = sourceRoom === currentRoom ? null : occlusionFor(sourceRoom);
      runtime.playImpact(resolved, { position, room: sourceRoom, occlusion });
      onImpact?.(resolved, payload);
    },
    onContinuous: (message, payload) => {
      runtime.playContinuous(message.commands, {
        position: payload?.point ?? payload?.position ?? message.joint?.point ?? null
      });
    },
    onLiquid: (message, payload) => {
      runtime.playContinuous(message.commands, {
        position: payload?.point ?? payload?.position ?? null
      });
    },
    onGesture: gesture => {
      // Grab/touch/throw one-shots use the catalogue when a design runtime is
      // available; a missing design is silent, never an exception.
      if (!gesture?.cue) return;
      let cue = null;
      try { cue = design?.resolve?.(gesture.objectId, 'hit')?.cue ?? null; } catch { cue = null; }
      if (cue) {
        try {
          design.playCue(cue, {
            objectId: gesture.objectId, event: 'hit', volume: gesture.gain,
            position: gesture.position ?? undefined, section: 'objects'
          });
        } catch { /* audio is optional */ }
      }
    },
    onDirector: null
  });

  if (events) subscriber.attach(events);

  function setRoom(next) {
    if (!next || next === currentRoom) return false;
    currentRoom = next;
    runtime.setRoom(next);
    return true;
  }

  function setDoorOpen(value) {
    currentDoorOpen = () => value;
    // Cross-room sources are the ones that hear the door; keep the shared
    // target updated so the next impact/creature event is already occluded.
    runtime.setOcclusion('cross-room', occlusionFor(
      currentRoom === 'bedroom' ? 'corridor' : 'bedroom'));
    return stateNumber(value, 0);
  }

  /**
   * `state` accepts the director inputs (all 0..1 unless stated): tension,
   * threatProximity, environmentalDanger, playerIsolation, darkness, unrest,
   * priorAmbience, narrativePhase, timeSinceLastScare, allowScare.
   */
  function update(dt = 1 / 72, state = {}) {
    const now = context?.currentTime ?? 0;
    runtime.update(dt);
    const plan = director.update({
      ...state,
      currentRoom,
      allowScare: state.allowScare !== false
    }, now);
    score.applyPlan(plan);
    const feeling = FEELING[plan.level] ?? FEELING.calm;
    try { currentVenueMusic?.setFeeling?.(feeling); } catch { /* optional */ }
    try { bedroomAudio?.setTension?.(plan); } catch { /* optional */ }
    if (plan.scare && plan.scare.at !== lastScareAt) {
      lastScareAt = plan.scare.at;
      try { currentVenueMusic?.setFeeling?.({ cutoff: 3200, level: .55 }); } catch { /* optional */ }
    }
    onPlan?.(plan);
    return plan;
  }

  function setVenueMusic(next) {
    currentVenueMusic = next ?? null;
    return currentVenueMusic;
  }

  function dispose() {
    subscriber.detach(events ?? undefined);
    score.dispose?.();
    runtime.dispose?.();
  }

  return {
    runtime, score, director, subscriber,
    update, setRoom, setDoorOpen, setVenueMusic, occlusionFor, dispose,
    get room() { return currentRoom; },
    get doorOpen() { return stateNumber(currentDoorOpen(), 0); }
  };
}
