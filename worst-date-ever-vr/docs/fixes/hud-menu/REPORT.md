# HUD / menu overlap and event-announcement fix

## Screenshots

- `docs/fixes/hud-menu/before-desktop-picnic-hud-menu.png` — Desktop 1280x720, Picnic: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/before-desktop-picnic-objectives.png` — Desktop 1280x720, Picnic: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-desktop-picnic-pause-menu.png` — Desktop 1280x720, Picnic: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-desktop-picnic-event-dog.png` — Desktop 1280x720, Picnic: dog-poop event announcing "EVENTO · CACHORRO FEZ COCÔ" with a title cue, overlapping HUD.
- `docs/fixes/hud-menu/before-desktop-bar-hud-menu.png` — Desktop 1280x720, Bar: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/before-desktop-bar-objectives.png` — Desktop 1280x720, Bar: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-desktop-bar-pause-menu.png` — Desktop 1280x720, Bar: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-desktop-bar-event-choice.png` — Desktop 1280x720, Bar: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/before-desktop-bar-event-bird.png` — Desktop 1280x720, Bar: bird-heist event (title already hidden by physicalOnly) with HUD/action-card overlap.
- `docs/fixes/hud-menu/before-desktop-sushi-hud-menu.png` — Desktop 1280x720, Sushi: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/before-desktop-sushi-objectives.png` — Desktop 1280x720, Sushi: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-desktop-sushi-pause-menu.png` — Desktop 1280x720, Sushi: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-desktop-sushi-event-choice.png` — Desktop 1280x720, Sushi: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/before-desktop-sushi-event-qte.png` — Desktop 1280x720, Sushi: water-spill QTE with "MOMENTO CRÍTICO" timer/title/countdown overlapping objectives and menu choices.
- `docs/fixes/hud-menu/before-desktop-bistro-hud-menu.png` — Desktop 1280x720, Bistro: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/before-desktop-bistro-objectives.png` — Desktop 1280x720, Bistro: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-desktop-bistro-pause-menu.png` — Desktop 1280x720, Bistro: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-desktop-bistro-event-choice.png` — Desktop 1280x720, Bistro: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/before-vr-picnic-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Picnic: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; action cards are off-screen/misplaced in VR.
- `docs/fixes/hud-menu/before-vr-picnic-objectives.png` — VR (IWER Quest 3 stereo mirror), Picnic: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-vr-picnic-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Picnic: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-vr-picnic-event-dog.png` — VR (IWER Quest 3 stereo mirror), Picnic: dog-poop event announcing "EVENTO · CACHORRO FEZ COCÔ" with a title cue, overlapping HUD.
- `docs/fixes/hud-menu/before-vr-bar-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Bar: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; action cards are off-screen/misplaced in VR.
- `docs/fixes/hud-menu/before-vr-bar-objectives.png` — VR (IWER Quest 3 stereo mirror), Bar: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-vr-bar-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Bar: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-vr-bar-event-choice.png` — VR (IWER Quest 3 stereo mirror), Bar: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/before-vr-bar-event-bird.png` — VR (IWER Quest 3 stereo mirror), Bar: bird-heist event (title already hidden by physicalOnly) with HUD/action-card overlap.
- `docs/fixes/hud-menu/before-vr-sushi-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Sushi: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; action cards are off-screen/misplaced in VR.
- `docs/fixes/hud-menu/before-vr-sushi-objectives.png` — VR (IWER Quest 3 stereo mirror), Sushi: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-vr-sushi-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Sushi: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-vr-sushi-event-choice.png` — VR (IWER Quest 3 stereo mirror), Sushi: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/before-vr-sushi-event-qte.png` — VR (IWER Quest 3 stereo mirror), Sushi: water-spill QTE with "MOMENTO CRÍTICO" timer/title/countdown overlapping objectives and menu choices.
- `docs/fixes/hud-menu/before-vr-bistro-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Bistro: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; action cards are off-screen/misplaced in VR.
- `docs/fixes/hud-menu/before-vr-bistro-objectives.png` — VR (IWER Quest 3 stereo mirror), Bistro: objectives panel open with speech subtitle, timer, relationship bars and action cards; before: relationship bars stack over the objectives panel and notebook hint covers the speech box.
- `docs/fixes/hud-menu/before-vr-bistro-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Bistro: 3D pause Menu 3D overlapping the caption, mic/status, relationship bars and pause hint.
- `docs/fixes/hud-menu/before-vr-bistro-event-choice.png` — VR (IWER Quest 3 stereo mirror), Bistro: event choice window with event notice/cue title ("PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO") and overlapping menu/HUD.
- `docs/fixes/hud-menu/after-desktop-picnic-hud-menu.png` — Desktop 1280x720, Picnic: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-desktop-picnic-objectives.png` — Desktop 1280x720, Picnic: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-desktop-picnic-pause-menu.png` — Desktop 1280x720, Picnic: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-desktop-picnic-event-dog.png` — Desktop 1280x720, Picnic: dog-poop event in the world: the date subtitle stays, with no event title, notice or cue.
- `docs/fixes/hud-menu/after-desktop-bar-hud-menu.png` — Desktop 1280x720, Bar: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-desktop-bar-objectives.png` — Desktop 1280x720, Bar: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-desktop-bar-pause-menu.png` — Desktop 1280x720, Bar: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-desktop-bar-event-choice.png` — Desktop 1280x720, Bar: event choices offered through the menu with no event title, eyebrow, banner or countdown.
- `docs/fixes/hud-menu/after-desktop-bar-event-bird.png` — Desktop 1280x720, Bar: bird-heist event in the world: no title, notice or countdown; HUD/subtitle stay clear.
- `docs/fixes/hud-menu/after-desktop-sushi-hud-menu.png` — Desktop 1280x720, Sushi: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-desktop-sushi-objectives.png` — Desktop 1280x720, Sushi: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-desktop-sushi-pause-menu.png` — Desktop 1280x720, Sushi: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-desktop-sushi-event-choice.png` — Desktop 1280x720, Sushi: event choices offered through the menu with no event title, eyebrow, banner or countdown.
- `docs/fixes/hud-menu/after-desktop-sushi-event-qte.png` — Desktop 1280x720, Sushi: water-spill QTE choices in the menu with objectives open; no "MOMENTO CRÍTICO" timer/title/countdown.
- `docs/fixes/hud-menu/after-desktop-bistro-hud-menu.png` — Desktop 1280x720, Bistro: dialogue HUD with speech subtitle, timer, relationship bars and action cards; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-desktop-bistro-objectives.png` — Desktop 1280x720, Bistro: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-desktop-bistro-pause-menu.png` — Desktop 1280x720, Bistro: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-desktop-bistro-event-choice.png` — Desktop 1280x720, Bistro: event choices offered through the menu with no event title, eyebrow, banner or countdown.
- `docs/fixes/hud-menu/after-vr-picnic-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Picnic: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-vr-picnic-objectives.png` — VR (IWER Quest 3 stereo mirror), Picnic: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-vr-picnic-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Picnic: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-vr-picnic-event-dog.png` — VR (IWER Quest 3 stereo mirror), Picnic: dog-poop event in the world: the date subtitle stays, with no event title, notice or cue.
- `docs/fixes/hud-menu/after-vr-bar-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Bar: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-vr-bar-objectives.png` — VR (IWER Quest 3 stereo mirror), Bar: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-vr-bar-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Bar: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-vr-bar-event-choice.png` — VR (IWER Quest 3 stereo mirror), Bar: event choices offered through the menu with no event title, eyebrow, banner or countdown.
- `docs/fixes/hud-menu/after-vr-bar-event-bird.png` — VR (IWER Quest 3 stereo mirror), Bar: bird-heist event in the world: no title, notice or countdown; HUD/subtitle stay clear.
- `docs/fixes/hud-menu/after-vr-sushi-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Sushi: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-vr-sushi-objectives.png` — VR (IWER Quest 3 stereo mirror), Sushi: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-vr-sushi-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Sushi: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-vr-sushi-event-choice.png` — VR (IWER Quest 3 stereo mirror), Sushi: event choices offered through the menu with no event title, eyebrow, banner or countdown.
- `docs/fixes/hud-menu/after-vr-sushi-event-qte.png` — VR (IWER Quest 3 stereo mirror), Sushi: water-spill QTE choices in the menu with objectives open; no "MOMENTO CRÍTICO" timer/title/countdown.
- `docs/fixes/hud-menu/after-vr-bistro-hud-menu.png` — VR (IWER Quest 3 stereo mirror), Bistro: dialogue HUD with speech subtitle, timer, relationship bars and action cards plus the VR pause hint; side action cards cover HUD/speech.
- `docs/fixes/hud-menu/after-vr-bistro-objectives.png` — VR (IWER Quest 3 stereo mirror), Bistro: objectives panel open with speech subtitle, timer, relationship bars and action cards; all panels sit in separate slots.
- `docs/fixes/hud-menu/after-vr-bistro-pause-menu.png` — VR (IWER Quest 3 stereo mirror), Bistro: 3D pause Menu 3D open (all date HUD, cards and hints hidden while paused).
- `docs/fixes/hud-menu/after-vr-bistro-event-choice.png` — VR (IWER Quest 3 stereo mirror), Bistro: event choices offered through the menu with no event title, eyebrow, banner or countdown.

## Before: overlaps and announcements found

Evidence JSON: `docs/fixes/hud-menu/before-desktop-vr-observations.json` (desktop + emulated VR IWER Quest 3 stereo eye projections, 1280x720, per-eye NDC rectangles).

Desktop:
- Side action cards (`Pedir a conta`, `Interagir`, `Centralizar`) overlapped each other (e.g. `Pedir a conta` × `Interagir`) and, in sushi, overlapped the caption/speaker/mic HUD; in bar the `Interagir` card was below the viewport (`b < -1`).
- The notebook hint overlapped the `Interagir` card in bar; the speaker tab micro-overlapped the caption panel edge in every venue.
- With the 3D pause menu open, `Menu 3D` intersected the caption panel, speaker tab, mic meter and relationship bars; action cards stayed visible under the menu.
- Sushi QTE: `Objectives` intersected the `Venue qte timer` and the event choice cards.
- Event announcements: `Venue event notice` + `Venue event marker` showed `EVENTO · CACHORRO FEZ COCÔ` / `PEDIDO ERRADO`; loud_guest showed `GARGALHADA NA MESA AO LADO`; water_spill showed the `MOMENTO CRÍTICO` QTE timer/title/countdown (and `s para decidir` status countdown).

VR (IWER Quest 3 stereo mirror, `?xremu=1&perf&venue=...`):
- Relationship bars and the objectives panel overlapped in bar, sushi and picnic; the VR pause hint overlapped the mic meter in every venue.
- The notebook hint overlapped the caption panel and speaker tab; the speaker tab overlapped the caption panel edge.
- Action cards were projected off-screen in bar/picnic/sushi (far outside NDC ±1), overlapped each other and clipped through the caption/mic/objectives when visible; bistro relationship bars sat outside the comfortable view.
- Pause menu open: `Menu 3D` overlapped the VR pause hint, mic meter and relationship bars while cards stayed rendered underneath.
- Event choice/QTE cards overlapped the pause hint, caption panel, mic meter and objectives panel.
- Same event notices/cues/titles/countdowns as desktop (dog `CACHORRO FEZ COCÔ`, wrong_order `PEDIDO ERRADO`, loud_guest `GARGALHADA NA MESA AO LADO`, bird title already hidden by `physicalOnly`, water_spill QTE timer/title).

## Fix

- Removed all event announcement rendering paths in `src/date/venue.js`: no event marker/cue, notice, flash, QTE timer, event eyebrow or on-screen `s para decidir` countdown. `src/date/event-presentation.mjs` has no titles anymore and `eventCueState()` always returns `null`; event choices in the menu, the date's spoken reaction/subtitle, passive dog-poop behaviour, physical bird-heist behaviour and QTE world timing/choices remain. `content/shared/events.json` and `unity/.../events.json` remain byte-identical (`cmp` confirms no change was needed).
- Rebuilt the date HUD layout around non-overlapping camera-space slots (`src/date/hud-layout.mjs`, `src/date/venue.js`, `src/main.js`):
  - timer top-left; VR pause hint (from `show()`) top-right (desktop DOM corner stays clear); relationship bars top-right in VR / top-centre on desktop; objectives left column below the timer; notices top-centre below bars; captions bottom-centre with the speaker tab lifted clear of the caption panel; notebook hint top-left and hidden while action cards/objectives are visible.
  - Action cards now live in a dedicated camera-space horizontal band between the caption header and top HUD (rows for >4 cards), billboarded to the camera with a fixed comfortable depth, so they stay readable and inside the view in every venue/VR/desktop; objective/toast open states share the same band without intersecting.
  - The 3D pause menu is modal: `setPaused(true)` hides all date HUD, caption, hint and action cards, and the VR pause hint is suppressed until the menu closes.
  - VR safe window widened from 0.90×0.77 m to 1.0×0.95 m at 1.55 m (~33°×31.5°), still comfortably inside the 90–100° headset cone.

## Tests changed

- `tests/event-presentation.test.mjs`: replaced title/cue assertions with the new rule (no `title` metadata, `eventCueState()` null for every event/phase, no event cue/notice/timer objects or strings in `venue.js`; `eventArcPlacement` kept).
- `tests/date-hud-layout.test.mjs`: action-card layout test now asserts the camera-space menu band (`DATE_HUD.menuRowYFractions`, `SIDE_MENU_STYLE.scale`) instead of the old side-card stack regex.
- New probe `tools/game-qa/fixes/hud-menu.mjs` (desktop + VR IWER, optional `--xrinput hand`, `--report-only` for before evidence).

## Verification

- `node tools/game-qa/fixes/hud-menu.mjs --dist dist --prefix after --modes desktop,vr` → 120 checks, 0 failed (desktop 53, VR 67); VR also passed with `--xrinput hand` on bar+picnic (35 checks, 0 failed).
- `node tools/game-qa/bird-heist/run.mjs --dist dist --smoke --tests bird-heist.mjs` → smoke pass + bird-heist recover/punish/escape scenarios pass (exit 0).
- `npm test` → 1335 pass, 0 fail (exit 0).
- `npm run build` → passes (exit 0).
