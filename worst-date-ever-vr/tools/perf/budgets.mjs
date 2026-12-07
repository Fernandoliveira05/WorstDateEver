// Quest 2 budgets expressed as desktop numbers for the headless harness.
//
// Scaling assumption (documented in docs/interaction-framework/PROGRESS.md):
//   - Quest 2 runs at 72 Hz: 13.9 ms per frame, of which ~11 ms can go to the
//     page's main thread (the browser compositor and WebXR submit take the
//     rest).
//   - A Quest 2 core (Snapdragon XR2, Cortex-A77 class at ~2.4 GHz with
//     thermal limits) runs this JavaScript about 5x slower than the desktop
//     core the harness is calibrated on. So 11 ms on the headset ≈ 2.2–2.5 ms
//     here; p95 gets headroom for GC and audio callbacks.
//   - A desktop long task of 50 ms ≈ 250 ms on the headset: ~18 dropped
//     frames, the visible "freeze" threshold. Transitions must stay under it.
//   - Renderer counters are per view. The harness renders one 1280x720 view;
//     the headset renders two (A-Frame without multiview doubles draw calls),
//     so 200 draw calls here is ~400 submitted per frame on the Quest.
//   - GPU time is not measured: headless Chromium on a desktop GPU says
//     nothing about the Adreno 650 fill rate, which needs a device capture.
//
// `null` disables a check for a scenario. Every value is a maximum.

export const QUEST2_CPU_FACTOR = 5;

const steady = {
  maxLongTaskMs: 50,
  totalBlockingMs: 100,
  frameCpuAvgMs: 2.5,
  frameCpuP95Ms: 4,
  drawCalls: 200,
  triangles: 500_000,
  programs: 40,
  // Real-time (per-fragment) lights; the rest are vertex lights.
  lights: 1,
  skinnedMeshes: 24
};

export const BUDGETS = {
  'bedroom-idle': { ...steady, awakeBodies: 2 },
  // A burst of 30+ thrown/broken props: frames may spike while everything
  // is in the air, but the world must go back to sleep.
  'bedroom-stress': { ...steady, frameCpuAvgMs: 4, frameCpuP95Ms: 8, totalBlockingMs: 150, awakeBodiesAfterSettle: 4 },
  // Night shows the street through the window on top of the bedroom, so its
  // triangle ceiling is the intended 550k (steady's 500k is the closed-room
  // idle figure); draw calls stay at the 200 ceiling.
  'night': { ...steady, triangles: 550_000 },
  'night-switch': { maxLongTaskMs: 50, totalBlockingMs: 50 },
  // The transition is judged on blocking only: no single task may freeze the
  // headset; the fade keeps head tracking alive meanwhile.
  'date-entry': { maxLongTaskMs: 50, totalBlockingMs: 150 },
  'date-running': { ...steady, bedroomPhysicsSteps: 0, bedroomMounted: 0 },
  'return-bedroom': { maxLongTaskMs: 50, totalBlockingMs: 150 }
};

/** Compare one scenario's metrics with its budget; returns failure strings. */
export function checkBudget(name, metrics, budgets = BUDGETS) {
  const budget = budgets[name];
  if (!budget) return [];
  const failures = [];
  for (const [key, limit] of Object.entries(budget)) {
    if (limit === null || limit === undefined) continue;
    const value = metrics[key];
    if (value === undefined || value === null || Number.isNaN(value)) continue;
    if (value > limit) failures.push(`${name}: ${key} ${round(value)} > ${limit}`);
  }
  return failures;
}

const round = value => (Number.isInteger(value) ? value : Math.round(value * 100) / 100);
