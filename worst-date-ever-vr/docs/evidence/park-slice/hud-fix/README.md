# Date HUD + end-of-date readability fix

Evidence captured with the visual-QA C harness (`date-hud.mjs`, `dog-event.mjs`) at the same camera: 1280×720, `?venue=picnic`, scene fov 80, player eye `[0, .96, .72]`, date head `[-.002, .723, -.654]` (1.38 m). `before/` is from HEAD `127af7d` (C scratchpad captures); `after/` from this fix. Numbers in [`metrics.json`](./metrics.json).

## What changed

1. **Objectives header** (`createObjectiveHud` in `src/date/venue.js`): meta and stage labels are measured with `measureText` and laid out by `objectiveHeaderLayout` (`src/date/hud-layout.mjs`) — stage pinned right at x=1005, meta right-aligned 20 px before it, title measured on the left. Canvas raised to 2080×880 (2× logical 1040×440). All 24 count (0–7) × stage (`COMEÇO`/`MEIO`/`FIM`) combinations fit with ≥331.8 px title–meta gap and exactly 20 px meta–stage gap; 0 overlap.
2. **Timer + relationship bars**: timer plane moved from top-center (5 px top margin, clipped) to top-left with a 24 px inset at 1280×720 (after bbox x=23..146, y=24..66; right margin 1134 px, bottom 653 px); timer canvas also 2× (880×304). Desktop NDC bounds `[-.9625, -.7722]×[.8165, .9333]`; VR angles top 24.88°, bottom 20.08°, azimuth −29.20°..−15.38°, well inside a 90°/100° FOV. Feeling bars now clamp their top edge to 22° elevation above the eye (after screen bbox y=69..142 instead of y≈28..102; no timer overlap, face top ≈215 px untouched).
3. **End-of-date screen** (`createFailureScreen`): the white page is replaced by a dark plum backdrop (`#211628`, desktop only) and a world-anchored rounded card with an explicit solid backing mesh (`Date failure backing`, `#2b1630`, cubic ShapeGeometry, opacity synced with the text). Desktop scales the card ×1.85 (95.4°×47.4° at 1.6 m); VR uses ×1 (61.4°×26.7°). Line sizes at VR scale: eyebrow 1.67°, title 4.12°, body 2.68°, body min 1.93°, cue 2.02° (all ≥1.2°); desktop body 4.95°. Contrast on panel: eyebrow 9.19, title bad 8.72 / good 12.26, body 15.36, cue 10.82, rule 5.39 (all ≥4.5:1). In VR the camera-attached backdrop stays hidden so only the backed card sits over the world; from `dateCam` (`dog-event-033`) the card is now solid and high-contrast.
4. **"Interagir" / "Centralizar" cards**: these are **not** desktop-only. Both are gaze-triggered interaction controls shown on desktop and in VR: **Interagir** opens the physical-action categories (pick up/throw/eat), **Centralizar** re-centres the seated view (same as the R key / VR recentre). They were moved from `y=+0.22` (date eye level) to `y=-0.12` (0.34 m lower, row gap 0.20 m) and scaled to 0.85×, so they sit below eye level over the blanket/basket instead of over background NPCs beside the head.

## Before / after pairs

| Subject | Before | After |
|---|---|---|
| Timer + bars | `before/000-hud-timer.png`, `before/001-timer-crop.png` | `after/000-hud-timer.png`, `after/001-timer-crop.png` |
| Objectives (0/7) | `before/010-hud-objectives.png`, `before/011-objectives-crop.png` | `after/010-hud-objectives.png`, `after/011-objectives-crop.png` |
| Objectives completed | `before/030-hud-objectives-completed.png`, `before/031-objectives-completed-crop.png` | `after/030-hud-objectives-completed.png`, `after/031-objectives-completed-crop.png` |
| End screen (desktop) | `before/dog-event-031-end-screen.png` | `after/dog-event-031-end-screen.png` |
| End screen (world/dateCam) | `before/dog-event-033-end-screen-world.png` | `after/dog-event-033-end-screen-world.png` |

Tests: `tests/date-hud-layout.test.mjs` covers header non-overlap for all counts/stages, timer bounds inside the 16:9 frustum and VR FOV, bar clamp, backing mesh + contrast ≥4.5, line angular size ≥1.2°, and side-card placement. Full suite: `node --test tests/*.test.mjs`.
