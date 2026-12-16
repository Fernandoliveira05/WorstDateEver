// Opening music configuration.
//
// The replacement song (public/assets/audio/opening/opening-song.mp3, 209.9 s)
// has its musical drop at 31.0 s. The bird's feet contact with the sill happens
// at plan.marks().contact ≈ 28.151 s of the opening sequence, so synced
// playback starts the song 2.849 s into the file at sequence time 0 (short
// 0.35 s fade-in) and the song's 31.0 s drop lands exactly on the feet-contact
// frame. The opening clock follows AudioContext time, so the landing cannot
// drift from the music.
//
// With `dropTime: null` the legacy behaviour is kept: the track starts at the
// beginning of CITY_ESTABLISHING and fades in over `fadeIn` seconds.
export const OPENING_MUSIC = Object.freeze({
  /** Path relative to public/ (import.meta.env.BASE_URL is prepended in main.js). */
  src: 'assets/audio/opening/opening-song.mp3',
  /** Seconds into the audio file where the drop hits; null = legacy (no sync). */
  dropTime: 31.0,
  /** Bird-plan mark the drop must land on: 'contact' (feet on the sill) by default. */
  syncMark: 'contact',
  volume: 0.5,
  fadeIn: 4.0,
  fadeOut: 6.0
});
