/**
 * Warm the browser audio backend before a date needs it.
 *
 * Chromium spends 60-80 ms constructing the first `AudioContext` (audio
 * thread, output device, graph setup); the second and later ones are 2-40 ms.
 * Warming during the loading screen moves that first construction out of
 * the venue entry without keeping a stream open.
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
