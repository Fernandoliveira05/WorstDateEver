# perf-opening — opening cutscene frame-time work

Probe: `node tools/game-qa/fixes/perf-opening.mjs --label <name> [--dist dir] [--throttle 4] [--profile] [--shots] [--cull-ab]`
(headless Chromium, IWER Quest 3 emulator `?openingQA&xremu=1`, CDP CPU throttle 4x).

- `before-*` / `after-*` `-rN-timing.json`: three alternating before/after runs (per-state cpu/gpu ms, long frames, draw calls, triangles, GC, GL call time).
- `summary-before-after.json`: per-state medians of those runs.
- `before-profile.json`: CPU profile of the pre-fix build around the opening.
- `before-shots.json` / `after-shots.json` + `before-tNN.png` / `after-tNN.png`: same opening frames (t = seconds into the opening) before/after.
- `after-cull-ab.json`: pixel A/B of every second of the flyover, interior cull on vs. off (traffic frozen). Seconds 0-23 are culled and have 0 differing pixels; from t=24 the interior is drawn (`culled:false`), so there is nothing to compare.

Caveats: the emulator is not a Quest. Its `onDeviceFrame` does a per-frame GPU wait, so absolute ms are inflated and the host was heavily loaded (load avg ~10). Trust the draw-call / triangle counters and the relative cpu numbers, not the absolutes.
