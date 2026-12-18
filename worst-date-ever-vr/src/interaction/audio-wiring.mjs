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
import { corridorContains } from '../corridor-layout.js';
import { createHorrorDirector } from './horror-director.mjs';
import { DEFAULT_AUDIO_CATALOG } from '../audio-design.mjs';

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
  preloadSamples = true,
  onPlan = null, onImpact = null, now = () => context?.currentTime ?? 0
} = {}) {
  if (design) installAgentCSynths(design);
  const runtime = createPhysicsAudioRuntime({
    context, catalog, design, output, reduced, listener
  });
  // Generate the first room bed eagerly; later setRoom() calls crossfade.
  if (context && room) runtime.setRoom(room);
  if (preloadSamples) try { design?.preloadSamples?.('bedroom'); } catch { /* samples are optional */ }
  const score = createHorrorScore({ context, catalog, listener, reduced, design });
  const director = createHorrorDirector({ catalog: catalog ?? undefined, intensity, reduced });
  let currentRoom = room;
  let currentDoorOpen = typeof doorOpen === 'function' ? doorOpen : () => doorOpen ?? 0;
  let lastScareAt = null;

  const voiceSources = new Map();

  function sourceRoomFor(payload, position) {
    if (payload?.sourceRoom || payload?.room) return payload.sourceRoom ?? payload.room;
    if (!position || !['bedroom', 'corridor'].includes(currentRoom)) return currentRoom;
    const point = Array.isArray(position) ? { x: position[0], z: position[2] } : position;
    return corridorContains(point) ? 'corridor' : 'bedroom';
  }

  function occlusionFor(sourceRoom, position) {
    const head = typeof listener === 'function' ? listener()?.position : listener?.position;
    const point = Array.isArray(position) ? position : position && [position.x, position.y, position.z];
    const distanceM = head && point ? Math.hypot(...point.map((value, axis) => value - head[axis])) : 2;
    return runtimeOcclusion({
      sourceRoom, listenerRoom: currentRoom,
      doorOpen: stateNumber(currentDoorOpen(), 0),
      distanceM, portal: { kind: 'door', material: 'wood' }, catalog: catalog ?? undefined
    });
  }

  function playContinuous(message, payload) {
    const position = payload?.point ?? payload?.position ?? payload?.body?.position ?? null;
    const sourceRoom = sourceRoomFor(payload, position);
    const occlusion = occlusionFor(sourceRoom, position);
    runtime.playContinuous(message.commands, { position, occlusion });
    for (const command of message.commands) {
      if (command.action === 'stop') voiceSources.delete(command.key);
      else if (command.targetGain > 0 && position) {
        voiceSources.set(command.key, { sourceRoom, position });
        runtime.setOcclusion(command.key, occlusion);
      }
    }
  }

  /** Walk a dotted catalogue path (`events.throw`, `materials.glass.hit`). */
  function cueAtPath(path) {
    if (!path || typeof path !== 'string') return null;
    let target = catalog ?? design?.catalog ?? DEFAULT_AUDIO_CATALOG;
    if (!target) return null;
    for (const part of path.split('.')) {
      if (!target || typeof target !== 'object') return null;
      target = target[part];
    }
    return target && typeof target === 'object' ? target : null;
  }

  let currentVenueMusic = venueMusic;

  const subscriber = createInteractionAudioSubscriber({
    bus: events, catalog: catalog ?? undefined, now,
    onImpact: (resolved, payload) => {
      const position = payload.point ?? payload.position ?? null;
      const sourceRoom = sourceRoomFor(payload, position);
      const occlusion = occlusionFor(sourceRoom, position);
      runtime.playImpact(resolved, { position, occlusion, emitterId: payload.objectIdA ?? payload.objectIdB });
      onImpact?.(resolved, payload);
    },
    onContinuous: playContinuous,
    onLiquid: playContinuous,
    onGesture: (gesture, payload) => {
      // A key press has a dedicated recorded bank; the catalogue cue remains
      // the fallback when the sample is not decoded.
      if (gesture?.type === 'touch' && payload?.kind === 'key') {
        try {
          if (design?.playCue?.({ layer: 'diegetic', source: 'todo', sample: 'mechanism.key' }, {
            objectId: gesture.objectId, event: 'key', section: 'objects', volume: gesture.gain,
            position: gesture.position ?? payload.position ?? payload.point ?? payload.body?.position
          })) return;
        } catch { /* fall back to the cue */ }
      }
      // Gestures/one-shots carry a catalogue *path*: material hits, the throw
      // whoosh (events.throw) and the swallow (events.swallow). Resolve that
      // path first; only grab/touch still fall back to the object's hit cue.
      if (!gesture?.cue) return;
      let cue = cueAtPath(gesture.cue);
      if (!cue && gesture.type !== 'throw' && gesture.type !== 'swallow') {
        try { cue = design?.resolve?.(gesture.objectId, 'hit')?.cue ?? null; } catch { cue = null; }
      }
      if (!cue) return;
      try {
        design.playCue(cue, {
          objectId: gesture.objectId, event: gesture.type,
          section: gesture.type === 'throw' || gesture.type === 'swallow' ? 'events' : 'objects',
          volume: gesture.gain,
          rate: gesture.rate ?? 1,
          follow: payload?.follow ?? null,
          position: gesture.position ?? payload.position ?? payload.point ?? payload.body?.position,
          spatial: cue.spatial ?? (gesture.type === 'throw' || gesture.type === 'swallow' ? 'object' : undefined)
        });
      } catch { /* audio is optional */ }
    },
    onDirector: null
  });

  if (events) subscriber.attach(events);

  function setRoom(next) {
    if (!next || next === currentRoom) return false;
    subscriber.resetContinuous();
    currentRoom = next;
    runtime.setRoom(next);
    if (next !== 'bedroom' && next !== 'corridor') {
      try { design?.preloadSamples?.('venue'); } catch { /* samples are optional */ }
    }
    return true;
  }

  function setDoorOpen(value) {
    currentDoorOpen = () => value;
    return stateNumber(value, 0);
  }

  /**
   * `state` accepts the director inputs (all 0..1 unless stated): tension,
   * threatProximity, environmentalDanger, playerIsolation, darkness, unrest,
   * priorAmbience, narrativePhase, timeSinceLastScare, allowScare.
   */
  function update(dt = 1 / 72, state = {}) {
    const at = now();
    subscriber.update(at);
    for (const [key, { sourceRoom, position }] of voiceSources) {
      runtime.setOcclusion(key, occlusionFor(sourceRoom, position));
    }
    runtime.update(dt);
    const plan = director.update({
      ...state,
      currentRoom,
      allowScare: state.allowScare !== false
    }, at);
    score.applyPlan(plan);
    const feeling = FEELING[plan.level] ?? FEELING.calm;
    try { currentVenueMusic?.setFeeling?.(feeling); } catch { /* optional */ }
    try { bedroomAudio?.setTension?.(plan); } catch { /* optional */ }
    if (state.relationship) {
      try { currentVenueMusic?.setRelationship?.(state.relationship); } catch { /* optional */ }
    }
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
    subscriber.detach();
    subscriber.resetContinuous();
    score.dispose?.();
    runtime.dispose?.();
  }

  const controller = {
    runtime, score, director, subscriber,
    update, setRoom, setDoorOpen, setVenueMusic, occlusionFor, dispose,
    attachBus: subscriber.attach,
    detachBus(bus) {
      if (!bus) return;
      subscriber.detach(bus);
      subscriber.reset();
      runtime.resetVoices?.();
      voiceSources.clear();
    },
    get room() { return currentRoom; },
    get doorOpen() { return stateNumber(currentDoorOpen(), 0); }
  };
  // QA/debug handle: tools/game-qa drives the *installed* graph from the live
  // page instead of building a second one. Never used by gameplay code.
  try { globalThis.__wdeInteractionAudio = controller; } catch { /* no global */ }
  return controller;
}
