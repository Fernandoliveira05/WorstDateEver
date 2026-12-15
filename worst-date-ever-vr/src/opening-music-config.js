// Opening music configuration.
//
// To integrate the new song:
//   1. Drop the file at public/assets/audio/opening/<name> (e.g. public/assets/audio/opening/new-song.mp3).
//   2. Set `src` below to the path relative to public/ (e.g. 'assets/audio/opening/new-song.mp3').
//   3. Set `dropTime: 31.0` (seconds into the audio file where the musical drop hits).
//
// With `dropTime: null` the current legacy behaviour is kept exactly: the
// track starts at the beginning of CITY_ESTABLISHING and fades in over
// `fadeIn` seconds. With `dropTime` set, the track is scheduled with WebAudio
// so the drop lands on `syncMark` of the bird plan (default: feet contact,
// plan.marks().contact ≈ 28.132 s) and the opening clock follows the audio
// clock so the landing cannot drift from the drop.
export const OPENING_MUSIC = Object.freeze({
  /** Path relative to public/ (import.meta.env.BASE_URL is prepended in main.js). */
  src: 'assets/audio/opening/entrance-jazz.mp3',
  /** Seconds into the audio file where the drop hits; null = legacy (no sync). */
  dropTime: null,
  /** Bird-plan mark the drop must land on: 'contact' (feet on the sill) by default. */
  syncMark: 'contact',
  volume: 0.5,
  fadeIn: 4.0,
  fadeOut: 6.0
});
