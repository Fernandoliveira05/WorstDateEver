// Entrance music for the opening: fades in when the city shot starts and is
// fully faded out by the time the phone first rings (end of PHONE_FOCUS).
// Plays through the 'music' category bus so the Ajustes volume applies.
//
// Two modes:
//   * legacy (dropTime == null): the original HTMLAudioElement + MediaElementSource
//     stream, starting at 0 on CITY_ESTABLISHING with the original fade-in/out.
//   * synced (dropTime finite): the track is fetched + decoded into an AudioBuffer
//     and scheduled sample-accurately with AudioBufferSourceNode.start(when, offset)
//     so the musical drop lands on the bird sync mark (plan.marks()[syncMark]).
//     The opening clock then follows the AudioContext clock (clockDelta) so the
//     visual landing cannot drift from the drop.
import { volumeBus } from '../audio-design.mjs';
import { OPENING_STATES, S } from './opening-states.mjs';
import { computeMusicSchedule } from './opening-music-sync.mjs';

const RING_INDEX = OPENING_STATES.indexOf(S.FIRST_PHONE_RING);
/** Longest the film waits (s) at its start for the song to finish loading. */
export const LOAD_HOLD_MAX = 8;

/**
 * @param {{ getContext: () => AudioContext|null, src: string, durations: Record<string, number>,
 *   volume?: number, fadeIn?: number, fadeOut?: number,
 *   dropTime?: number|null, syncMark?: string, landingAt?: number|null }} options
 */
const prefetches = new Map();
/**
 * Starts downloading and decoding the opening song. main.js calls it first
 * thing at startup so the track does not queue behind the scene's assets;
 * createOpeningMusic reuses the same promise. Resolves to { buffer } or
 * { data } (raw bytes when no offline decoder exists), or null on failure.
 */
export function prefetchOpeningMusic(src) {
  if (typeof fetch !== 'function') return null;
  if (prefetches.has(src)) return prefetches.get(src);
  const loading = (async () => {
    const response = await fetch(src, { priority: 'high' });
    if (!response.ok) throw new Error('opening music ' + response.status);
    const data = await response.arrayBuffer();
    const Offline = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
    if (!Offline) return { data };
    try {
      return { buffer: await new Offline(2, 1, 44100).decodeAudioData(data.slice(0)) };
    } catch {
      return { data };
    }
  })().catch(() => null);
  prefetches.set(src, loading);
  return loading;
}

export function createOpeningMusic({
  getContext, src, durations, volume = .5, fadeIn = 4, fadeOut = 6,
  dropTime = null, syncMark = 'contact', landingAt = null
}) {
  const synced = Number.isFinite(dropTime);
  let element = null, gain = null, ended = false;

  // Synced (WebAudio AudioBuffer) state.
  let ctx = null;
  let buffer = null, bufferLoading = null, bufferError = null;
  let source = null, started = false, startPending = false;
  let schedule = null;
  let anchorCtx = null, anchorSequence = 0;
  let sourceStartCtx = null, sourceFileOffset = null;
  let lastMaster = 0, prevAudioPos = null, measuredAtMark = null;
  let holdFrom = null;

  function ensure() {
    if (gain) return true;
    const current = getContext();
    if (!current) return false;
    ctx = current;
    gain = current.createGain();
    gain.gain.value = 0;
    if (synced) {
      gain.connect(volumeBus(current, 'music', 'nondiegetic') ?? current.destination);
      void loadBuffer();
      return true;
    }
    element = new Audio(src);
    element.crossOrigin = 'anonymous';
    element.loop = true;
    element.preload = 'auto';
    current.createMediaElementSource(element).connect(gain);
    gain.connect(volumeBus(current, 'music', 'nondiegetic') ?? current.destination);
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

  // The track (~5 MB) is fetched and decoded while the page loads and waits at
  // the begin gate. Loaded on the first state change it arrived seconds after
  // the cutscene had started over a slow link (playtest: the song began late).
  // An AudioBuffer is not tied to the context that decoded it, so an offline
  // context decodes it before the real one exists (that needs a user gesture).
  const preloaded = synced ? prefetchOpeningMusic(src) : null;

  function loadBuffer() {
    bufferLoading ??= (async () => {
      try {
        const early = await preloaded;
        if (early?.buffer) buffer = early.buffer;
        else {
          let data = early?.data;
          if (!data) {
            const response = await fetch(src);
            if (!response.ok) throw new Error('opening music ' + response.status);
            data = await response.arrayBuffer();
          }
          buffer = await ctx.decodeAudioData(data);
        }
        // Guard against a file shorter than the computed start offset.
        if (!started && !ended && schedule?.mode === 'synced') {
          const checked = computeMusicSchedule({
            musicStartAt: anchorSequence, landingAt, dropTime, fadeIn, duration: buffer.duration
          });
          if (checked.mode !== schedule.mode || checked.fileOffset !== schedule.fileOffset || checked.startDelay !== schedule.startDelay) {
            schedule = checked;
          }
        }
        tryStart();
      } catch (error) {
        bufferError = error?.message ?? String(error);
        console.warn('[opening] music load failed', error);
      }
    })();
    return bufferLoading;
  }

  function tryStart() {
    if (started || !startPending) return;
    if (!buffer || !ctx || !gain || !schedule || anchorCtx == null) return;
    const now = ctx.currentTime;
    const desired = anchorCtx + schedule.startDelay;
    let when, offset;
    if (now <= desired) {
      when = desired;
      offset = schedule.fileOffset;
    } else {
      // Decode finished after the ideal start: catch up so the drop still lands.
      const late = now - desired;
      when = desired;
      offset = schedule.fileOffset + late;
      const duration = buffer.duration;
      if (Number.isFinite(duration) && duration > 0 && offset >= duration) offset %= duration;
    }
    if (!Number.isFinite(when) || !Number.isFinite(offset) || offset < 0) return;
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    const param = gain.gain;
    const fade = Math.max(.05, schedule.fadeIn);
    const startAt = Math.max(now, when);
    param.cancelScheduledValues(now);
    param.setValueAtTime(0, startAt);
    param.linearRampToValueAtTime(volume, startAt + fade);
    source.start(startAt, offset);
    sourceStartCtx = when;
    sourceFileOffset = schedule.fileOffset;
    started = true;
    startPending = false;
  }

  function audioPosition() {
    if (!synced) return element ? element.currentTime : null;
    if (!ctx || !started || sourceStartCtx == null) return null;
    if (ctx.currentTime <= sourceStartCtx) return sourceFileOffset;
    return sourceFileOffset + (ctx.currentTime - sourceStartCtx);
  }

  /**
   * Delta for the opening clock. In synced mode it follows AudioContext.currentTime
   * while the audio clock is running; otherwise it returns the frame delta unchanged.
   */
  function clockDelta(fallbackDelta) {
    if (!synced) return fallbackDelta;
    const frame = Number.isFinite(fallbackDelta) ? Math.max(0, fallbackDelta) : 0;
    if (ended || !ctx || anchorCtx == null) return frame;
    // Song still downloading/decoding: hold the film at its start (under the
    // black fade-in) and slide the anchor along, so the music begins with the
    // cutscene instead of joining seconds in. Capped so a slow or failed load
    // cannot stall the opening.
    if (startPending && !started && !buffer && !bufferError && holdFrom != null &&
        ctx.state === 'running' && ctx.currentTime >= holdFrom &&
        ctx.currentTime - holdFrom < LOAD_HOLD_MAX) {
      anchorCtx = ctx.currentTime - (lastMaster - anchorSequence);
      return 0;
    }
    const previous = lastMaster;
    let candidate;
    if (ctx.state === 'running') {
      candidate = ctx.currentTime - anchorCtx + anchorSequence;
      if (candidate < lastMaster - 1e-6) candidate = lastMaster;
    } else {
      candidate = lastMaster + frame;
    }
    let delta = candidate - previous;
    if (!(delta > 0)) delta = 0;

    const position = audioPosition();
    if (!measuredAtMark && Number.isFinite(landingAt) && previous < landingAt && candidate >= landingAt && position != null) {
      const span = candidate - previous;
      let measured = position;
      if (span > 1e-6 && prevAudioPos != null) {
        const f = Math.min(1, Math.max(0, (landingAt - previous) / span));
        measured = prevAudioPos + (position - prevAudioPos) * f;
      }
      measuredAtMark = {
        mark: syncMark,
        landingAt,
        dropTime,
        audioPosition: measured,
        error: measured - dropTime,
        samplePosition: position,
        sequenceTimeAtSample: candidate,
        audioClock: ctx.currentTime,
        sourceStarted: started
      };
    }
    prevAudioPos = position;
    lastMaster = candidate;
    return delta;
  }

  function stop(seconds = .8) {
    if (ended) return;
    ended = true;
    if (!gain) return;
    ramp(0, seconds);
    if (synced) {
      if (source && ctx) {
        try { source.stop(ctx.currentTime + seconds + .2); } catch { /* already stopped */ }
      }
    } else {
      setTimeout(() => element?.pause(), (seconds + .2) * 1000);
    }
  }

  function onState({ state }) {
    if (ended) return;
    const index = OPENING_STATES.indexOf(state);
    // Skipped straight to the phone/menu or beyond: never start, fade if playing.
    if (index >= RING_INDEX) { stop(); return; }
    if (state === S.INITIALIZING || !ensure()) return;
    if (synced) {
      if (anchorCtx == null) {
        // Sequence time 0 = CITY_ESTABLISHING start (the music start moment).
        anchorCtx = ctx.currentTime;
        holdFrom = ctx.currentTime;
        anchorSequence = 0;
        lastMaster = 0;
        prevAudioPos = null;
        schedule = computeMusicSchedule({ musicStartAt: anchorSequence, landingAt, dropTime, fadeIn });
      }
      if (!started && !startPending) {
        void ctx.resume?.();
        startPending = true;
        tryStart();
      }
    } else if (element.paused) {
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

  function debug() {
    return {
      mode: synced ? 'synced' : 'legacy',
      config: { src, dropTime, syncMark, landingAt, volume, fadeIn, fadeOut },
      schedule,
      ready: synced ? Boolean(buffer) : Boolean(element),
      started,
      audioPosition: audioPosition(),
      measuredAtMark,
      anchorCtx,
      ctxState: ctx?.state ?? null,
      bufferDuration: buffer?.duration ?? null,
      error: bufferError
    };
  }

  return { onState, stop, clockDelta, audioPosition, debug };
}
