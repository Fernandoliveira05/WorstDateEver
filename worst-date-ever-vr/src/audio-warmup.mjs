/**
 * Warm the browser audio backend before a date needs it.
 *
 * Chromium spends 60-80 ms constructing the first `AudioContext` (audio
 * thread, output device, graph setup); the second and later ones are 2-40 ms.
 * A date used to pay that first construction on its first tick, which was the
 * remaining 64-114 ms long task in the entry transition (the venue has two
 * independent contexts: music and ambience). Warming during the loading
 * screen moves the cost out of the date without keeping a stream open.
 */
export function prewarmAudioContext(scope = globalThis) {
  const Ctor = scope?.AudioContext ?? scope?.webkitAudioContext;
  if (typeof Ctor !== 'function') return false;
  try {
    const context = new Ctor();
    try { context.close?.(); } catch { /* already closed */ }
    return true;
  } catch {
    return false;
  }
}
