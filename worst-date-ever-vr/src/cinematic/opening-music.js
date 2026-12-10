// Entrance music for the opening: fades in when the city shot starts and is
// fully faded out by the time the phone first rings (end of PHONE_FOCUS).
// Plays through the 'music' category bus so the Ajustes volume applies, and
// streams from a media element so the 2 MB track never blocks the cinematic.
import { categoryBus } from '../audio-design.mjs';
import { OPENING_STATES, S } from './opening-states.mjs';

const RING_INDEX = OPENING_STATES.indexOf(S.FIRST_PHONE_RING);

/**
 * @param {{ getContext: () => AudioContext|null, src: string, durations: Record<string, number>,
 *   volume?: number, fadeIn?: number, fadeOut?: number }} options
 */
export function createOpeningMusic({ getContext, src, durations, volume = .5, fadeIn = 4, fadeOut = 6 }) {
  let element = null, gain = null, ended = false;

  function ensure() {
    if (gain) return true;
    const ctx = getContext();
    if (!ctx) return false;
    element = new Audio(src);
    element.crossOrigin = 'anonymous';
    element.loop = true;
    element.preload = 'auto';
    gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(element).connect(gain);
    gain.connect(categoryBus(ctx, 'music', 'nondiegetic') ?? ctx.destination);
    return true;
  }

  function ramp(to, seconds, delay = 0) {
    const now = gain.context.currentTime;
    const param = gain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    if (delay > 0) param.setValueAtTime(param.value, now + delay);
    param.linearRampToValueAtTime(to, now + delay + Math.max(.05, seconds));
  }

  function stop(seconds = .8) {
    if (ended) return;
    ended = true;
    if (!gain) return;
    ramp(0, seconds);
    setTimeout(() => element?.pause(), (seconds + .2) * 1000);
  }

  function onState({ state }) {
    if (ended) return;
    const index = OPENING_STATES.indexOf(state);
    // Skipped straight to the phone/menu or beyond: never start, fade if playing.
    if (index >= RING_INDEX) { stop(); return; }
    if (state === S.INITIALIZING || !ensure()) return;
    if (element.paused) {
      void gain.context.resume?.();
      element.play().catch(() => {});
      ramp(volume, fadeIn);
    }
    if (state === S.PHONE_FOCUS) {
      // Silent exactly when FIRST_PHONE_RING begins.
      const hold = durations[S.PHONE_FOCUS] ?? fadeOut;
      const out = Math.min(fadeOut, hold);
      ramp(0, out, hold - out);
    }
  }

  return { onState, stop };
}
