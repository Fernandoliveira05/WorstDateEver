/**
 * Energy voice-activity detector for the always-on date microphone.
 *
 * It is fed one RMS level per PCM frame (the AudioWorklet emits 20 ms frames
 * from 16 kHz PCM). Speech starts after a short attack, ends after a hangover
 * of quiet frames, and never runs longer than the turn cap. The noise floor
 * follows the room: it drops quickly when the input gets quieter and rises
 * slowly over steady background noise, but only while no speech is being
 * tracked. The pre-roll window reports how much audio before the detected
 * start should be prepended to the turn, so the first syllable is kept.
 *
 * Pure on purpose: no DOM, no audio, no timers. See tests/voice-activity.test.mjs.
 */

export const VOICE_ACTIVITY_DEFAULTS = Object.freeze({
  // Frames above the threshold for this long open a turn.
  attackMs: 160,
  // Frames below the threshold for this long close it.
  hangoverMs: 800,
  // Audio kept before the attack and sent with the turn.
  preRollMs: 320,
  // Hard cap for one turn, matching the previous recording limit.
  maxTurnMs: 10000,
  // A frame counts as speech above max(minThreshold, floor * ratio + margin).
  minThreshold: .008,
  floorRatio: 2.2,
  floorMargin: .0015,
  floorInitial: .0025,
  floorMin: .0004,
  floorMax: .05,
  // Time constants (s) for the adaptive floor.
  floorFallTau: .35,
  floorRiseTau: 1.8
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createVoiceActivity(options = {}) {
  const config = { ...VOICE_ACTIVITY_DEFAULTS, ...options };
  // The public options are milliseconds; audio frames are measured in seconds.
  const attackSeconds = config.attackMs / 1000;
  const hangoverSeconds = config.hangoverMs / 1000;
  const maxTurnSeconds = config.maxTurnMs / 1000;
  const preRollLimit = config.preRollMs / 1000;
  let floor = clamp(config.floorInitial, config.floorMin, config.floorMax);
  let speaking = false;
  let candidateMs = 0;
  let quietMs = 0;
  let turnMs = 0;
  let preRollMs = 0;
  let startPreRollMs = 0;
  const preRollFrames = [];

  function clearPreRoll() {
    preRollFrames.length = 0;
    preRollMs = 0;
  }

  function reset() {
    speaking = false;
    candidateMs = quietMs = turnMs = startPreRollMs = 0;
    clearPreRoll();
  }

  function push(level, dt, { muted = false, blocked = false } = {}) {
    const energy = Number.isFinite(level) ? Math.max(0, level) : 0;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const threshold = Math.max(config.minThreshold, floor * config.floorRatio + config.floorMargin);

    if (step > 0) {
      preRollFrames.push(step);
      preRollMs += step;
      while (preRollMs > preRollLimit && preRollFrames.length > 1)
        preRollMs -= preRollFrames.shift();
    }

    // While muted, or while the character is speaking through the speakers,
    // nothing may start and the stale pre-roll is dropped so the other voice
    // is never sent to transcription.
    if (muted || blocked) {
      const end = speaking ? (muted ? 'muted' : 'blocked') : null;
      speaking = false;
      candidateMs = quietMs = turnMs = 0;
      clearPreRoll();
      return { level: energy, threshold, floor, loud: false, speaking, start: false, end,
        preRollMs: 0, turnMs: 0 };
    }

    const loud = energy > threshold;
    let start = false;
    let end = null;

    if (speaking) {
      turnMs += step;
      quietMs = loud ? 0 : quietMs + step;
      if (turnMs >= maxTurnSeconds) {
        speaking = false;
        end = 'max';
        candidateMs = quietMs = turnMs = 0;
      } else if (quietMs >= hangoverSeconds) {
        speaking = false;
        end = 'silence';
        candidateMs = quietMs = turnMs = 0;
      }
    } else {
      candidateMs = loud ? candidateMs + step : 0;
      if (candidateMs >= attackSeconds) {
        speaking = true;
        start = true;
        startPreRollMs = preRollMs;
        turnMs = 0;
        quietMs = 0;
      } else if (candidateMs === 0) {
        // Follow a quieter room quickly, but let a steady background rise
        // slowly so a cough or a chair does not immediately become speech.
        const tau = energy < floor ? config.floorFallTau : config.floorRiseTau;
        floor += (energy - floor) * (1 - Math.exp(-step / Math.max(.001, tau)));
        floor = clamp(floor, config.floorMin, config.floorMax);
      }
    }

    return { level: energy, threshold, floor, loud, speaking, start, end,
      preRollMs: (start ? startPreRollMs : preRollMs) * 1000, turnMs: turnMs * 1000 };
  }

  return {
    push,
    reset,
    get state() { return { speaking, floor, threshold:
      Math.max(config.minThreshold, floor * config.floorRatio + config.floorMargin), preRollMs: preRollMs * 1000 }; }
  };
}
