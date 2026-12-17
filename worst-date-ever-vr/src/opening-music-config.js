// Opening music configuration.
//
// The replacement song (public/assets/audio/opening/opening-song.mp3, 209.9 s)
// has its musical drop at 31.0 s. After the title pre-roll the bird's feet
// contact with the sill happens at plan.openingMarks().contact ≈ 34.151 s of
// the opening sequence (6 s pre-roll + 28.151 s route), so synced playback
// schedules the song to start at 3.151 s (from file time 0, fade-in 4 s) and
// the 31.0 s drop still lands exactly on the feet-contact frame. The opening
// clock follows AudioContext time, so the landing cannot drift from the music.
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
