# Horizon evidence

`node tools/opening-qa/horizon-shots.mjs <dir> [flight|window|both]`
(dev server with HMR off on :5199). A probe camera renders fixed poses:

- **Flight points:** `a-follow-start` (68, 30, 124), and route arc lengths `b` 2 m,
  `c` 55, `d` 95, `e` 128 and `f` 146 m. Each point looks
  `fwd/left/right/back/up/down-left/down-right` relative to the route heading.
- **Window views:** `w<time>-window-*`, the bedroom window by time of day
  (0 golden, 1 day, 2 night).

Contents:

- **`before/`:** points a–d only. The first run was cut short by a dev-server
  reload, so the low points e–f and the window views were not captured before.
- **`after/`:** every point, plus the window views.
- **`stats.json`:** draw calls and triangles for each frame.
- **`sheet-*.png`:** contact sheets.
