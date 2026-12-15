// Pure scheduling math for the opening music (no DOM, no WebAudio).
//
// All times are seconds from the start of CITY_ESTABLISHING unless noted.
// `musicStartAt` is the sequence time when music may start (0 in the opening),
// `landingAt` is the absolute sequence time of the bird sync mark (contact),
// `dropTime` is the drop position inside the audio file.
//
// Desired invariant: audio file position at `landingAt` === `dropTime`.
//   offset = (landingAt - musicStartAt) - dropTime
//   offset >= 0: wait `offset` s, then play from file position 0
//   offset <  0: play from file position `-offset` immediately
// A mid-file start uses a short fade-in so there is no abrupt cut.

/** Short fade applied when playback starts mid-file (seconds). */
export const MID_FILE_FADE_IN = 0.35;

/**
 * @param {object} o
 * @param {number} [o.musicStartAt] sequence time when the music may start
 * @param {number} o.landingAt      sequence time of the sync mark (e.g. feet contact)
 * @param {number|null} o.dropTime  seconds into the audio file of the drop; null = legacy
 * @param {number} [o.fadeIn]       requested fade-in (seconds)
 * @param {number} [o.duration]     audio file duration, if known (used to guard impossible starts)
 */
export function computeMusicSchedule({ musicStartAt = 0, landingAt, dropTime = null, fadeIn = 4, duration = Infinity } = {}) {
  const requestedFade = Number.isFinite(fadeIn) ? Math.max(0, fadeIn) : 4;
  const legacy = !Number.isFinite(dropTime);

  if (legacy) {
    return Object.freeze({
      mode: 'legacy',
      startDelay: 0,
      fileOffset: 0,
      fadeIn: requestedFade,
      dropAtSequenceTime: null,
      aligned: false,
      reason: 'dropTime not set'
    });
  }

  if (!Number.isFinite(landingAt) || !Number.isFinite(musicStartAt)) {
    return Object.freeze({
      mode: 'fallback',
      startDelay: 0,
      fileOffset: 0,
      fadeIn: requestedFade,
      dropAtSequenceTime: null,
      aligned: false,
      reason: 'landingTime unavailable'
    });
  }

  const relativeLanding = landingAt - musicStartAt;
  const offset = relativeLanding - dropTime;
  const startDelay = Math.max(0, offset);
  const fileOffset = Math.max(0, -offset);

  // Impossible alignment: the computed start position (or the drop itself) is
  // outside the audio file. Fall back to a plain start from 0, marked unaligned
  // so QA/config validation can see why the drop cannot land.
  const fileDuration = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  if (fileOffset >= fileDuration || dropTime > fileDuration) {
    return Object.freeze({
      mode: 'fallback',
      startDelay: 0,
      fileOffset: 0,
      fadeIn: requestedFade,
      dropAtSequenceTime: null,
      aligned: false,
      reason: fileOffset >= fileDuration ? 'fileOffset exceeds file duration' : 'dropTime exceeds file duration'
    });
  }

  const effectiveFadeIn = fileOffset > 0 ? Math.min(requestedFade, MID_FILE_FADE_IN) : requestedFade;
  return Object.freeze({
    mode: 'synced',
    startDelay,
    fileOffset,
    fadeIn: effectiveFadeIn,
    dropAtSequenceTime: musicStartAt + startDelay + (dropTime - fileOffset),
    aligned: true,
    reason: null
  });
}
