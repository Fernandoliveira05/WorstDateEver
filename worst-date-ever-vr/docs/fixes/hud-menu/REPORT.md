# HUD / menu overlap and event-announcement fix (plus peripheral HUD follow-up)

## Screenshots

- `docs/fixes/hud-menu/before-desktop-picnic-hud-menu.png` — Desktop 1280x720, Picnic: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-desktop-picnic-objectives.png` — Desktop 1280x720, Picnic: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-desktop-picnic-pause-menu.png` — Desktop 1280x720, Picnic: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-desktop-picnic-event-dog.png` — Desktop 1280x720, Picnic: "EVENTO · CACHORRO FEZ COCÔ" title/notice/cue shown.
- `docs/fixes/hud-menu/before-desktop-bar-hud-menu.png` — Desktop 1280x720, Bar: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-desktop-bar-objectives.png` — Desktop 1280x720, Bar: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-desktop-bar-pause-menu.png` — Desktop 1280x720, Bar: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-desktop-bar-event-choice.png` — Desktop 1280x720, Bar: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/before-desktop-bar-event-bird.png` — Desktop 1280x720, Bar: bird heist running; HUD/card overlap (title already hidden).
- `docs/fixes/hud-menu/before-desktop-sushi-hud-menu.png` — Desktop 1280x720, Sushi: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-desktop-sushi-objectives.png` — Desktop 1280x720, Sushi: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-desktop-sushi-pause-menu.png` — Desktop 1280x720, Sushi: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-desktop-sushi-event-choice.png` — Desktop 1280x720, Sushi: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/before-desktop-sushi-event-qte.png` — Desktop 1280x720, Sushi: "MOMENTO CRÍTICO" timer/title/countdown overlapping objectives/menu.
- `docs/fixes/hud-menu/before-desktop-bistro-hud-menu.png` — Desktop 1280x720, Bistro: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-desktop-bistro-objectives.png` — Desktop 1280x720, Bistro: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-desktop-bistro-pause-menu.png` — Desktop 1280x720, Bistro: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-desktop-bistro-event-choice.png` — Desktop 1280x720, Bistro: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/before-vr-picnic-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Picnic: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-vr-picnic-objectives.png` — VR stereo mirror (Quest 3 IWER), Picnic: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-vr-picnic-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Picnic: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-vr-picnic-event-dog.png` — VR stereo mirror (Quest 3 IWER), Picnic: "EVENTO · CACHORRO FEZ COCÔ" title/notice/cue shown.
- `docs/fixes/hud-menu/before-vr-bar-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Bar: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-vr-bar-objectives.png` — VR stereo mirror (Quest 3 IWER), Bar: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-vr-bar-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Bar: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-vr-bar-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bar: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/before-vr-bar-event-bird.png` — VR stereo mirror (Quest 3 IWER), Bar: bird heist running; HUD/card overlap (title already hidden).
- `docs/fixes/hud-menu/before-vr-sushi-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Sushi: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-vr-sushi-objectives.png` — VR stereo mirror (Quest 3 IWER), Sushi: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-vr-sushi-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Sushi: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-vr-sushi-event-choice.png` — VR stereo mirror (Quest 3 IWER), Sushi: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/before-vr-sushi-event-qte.png` — VR stereo mirror (Quest 3 IWER), Sushi: "MOMENTO CRÍTICO" timer/title/countdown overlapping objectives/menu.
- `docs/fixes/hud-menu/before-vr-bistro-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Bistro: HUD/action cards in the centre or misplaced over the caption/date.
- `docs/fixes/hud-menu/before-vr-bistro-objectives.png` — VR stereo mirror (Quest 3 IWER), Bistro: objectives panel stacked with relationship bars/HUD.
- `docs/fixes/hud-menu/before-vr-bistro-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Bistro: Menu 3D over caption/hint/relationship HUD.
- `docs/fixes/hud-menu/before-vr-bistro-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bistro: "PEDIDO ERRADO"/"GARGALHADA NA MESA AO LADO" notice/cue + overlapping menu.
- `docs/fixes/hud-menu/after-desktop-picnic-hud-menu.png` — Desktop 1280x720, Picnic: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-desktop-picnic-objectives.png` — Desktop 1280x720, Picnic: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-desktop-picnic-pause-menu.png` — Desktop 1280x720, Picnic: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-desktop-picnic-event-choice.png` — Desktop 1280x720, Picnic: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-desktop-picnic-event-dog.png` — Desktop 1280x720, Picnic: dog-poop event in world only: no title/notice/cue; spoken subtitle kept low and central view clear.
- `docs/fixes/hud-menu/after-desktop-bar-hud-menu.png` — Desktop 1280x720, Bar: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-desktop-bar-objectives.png` — Desktop 1280x720, Bar: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-desktop-bar-pause-menu.png` — Desktop 1280x720, Bar: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-desktop-bar-event-choice.png` — Desktop 1280x720, Bar: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-desktop-bar-event-bird.png` — Desktop 1280x720, Bar: bird-heist event in world only: no title/notice/countdown; HUD/subtitle clear.
- `docs/fixes/hud-menu/after-desktop-sushi-hud-menu.png` — Desktop 1280x720, Sushi: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-desktop-sushi-objectives.png` — Desktop 1280x720, Sushi: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-desktop-sushi-pause-menu.png` — Desktop 1280x720, Sushi: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-desktop-sushi-event-choice.png` — Desktop 1280x720, Sushi: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-desktop-sushi-event-qte.png` — Desktop 1280x720, Sushi: water-spill QTE choices in peripheral columns with objectives open; no event timer/title/countdown.
- `docs/fixes/hud-menu/after-desktop-bistro-hud-menu.png` — Desktop 1280x720, Bistro: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-desktop-bistro-objectives.png` — Desktop 1280x720, Bistro: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-desktop-bistro-pause-menu.png` — Desktop 1280x720, Bistro: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-desktop-bistro-event-choice.png` — Desktop 1280x720, Bistro: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-vr-picnic-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Picnic: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-vr-picnic-objectives.png` — VR stereo mirror (Quest 3 IWER), Picnic: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-vr-picnic-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Picnic: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-vr-picnic-event-choice.png` — VR stereo mirror (Quest 3 IWER), Picnic: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-vr-picnic-event-dog.png` — VR stereo mirror (Quest 3 IWER), Picnic: dog-poop event in world only: no title/notice/cue; spoken subtitle kept low and central view clear.
- `docs/fixes/hud-menu/after-vr-bar-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Bar: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-vr-bar-objectives.png` — VR stereo mirror (Quest 3 IWER), Bar: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-vr-bar-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Bar: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-vr-bar-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bar: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-vr-bar-event-bird.png` — VR stereo mirror (Quest 3 IWER), Bar: bird-heist event in world only: no title/notice/countdown; HUD/subtitle clear.
- `docs/fixes/hud-menu/after-vr-sushi-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Sushi: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-vr-sushi-objectives.png` — VR stereo mirror (Quest 3 IWER), Sushi: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-vr-sushi-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Sushi: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-vr-sushi-event-choice.png` — VR stereo mirror (Quest 3 IWER), Sushi: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/after-vr-sushi-event-qte.png` — VR stereo mirror (Quest 3 IWER), Sushi: water-spill QTE choices in peripheral columns with objectives open; no event timer/title/countdown.
- `docs/fixes/hud-menu/after-vr-bistro-hud-menu.png` — VR stereo mirror (Quest 3 IWER), Bistro: dialogue HUD: timer upper-left, relationship bars upper-right, pause hint corner, subtitle low, action cards left/right; central cone clear.
- `docs/fixes/hud-menu/after-vr-bistro-objectives.png` — VR stereo mirror (Quest 3 IWER), Bistro: objectives panel open centred in front; other HUD/action cards stay in the periphery without overlap.
- `docs/fixes/hud-menu/after-vr-bistro-pause-menu.png` — VR stereo mirror (Quest 3 IWER), Bistro: Menu 3D modal centred; date HUD, cards and hints hidden while paused.
- `docs/fixes/hud-menu/after-vr-bistro-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bistro: event choices in peripheral left/right columns with no event title/eyebrow/banner/countdown.
- `docs/fixes/hud-menu/peripheral-desktop-picnic-hud.png` — Desktop 1280x720, Picnic: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-picnic-objectives.png` — Desktop 1280x720, Picnic: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-desktop-picnic-event-choice.png` — Desktop 1280x720, Picnic: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-bar-hud.png` — Desktop 1280x720, Bar: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-bar-objectives.png` — Desktop 1280x720, Bar: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-desktop-bar-event-choice.png` — Desktop 1280x720, Bar: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-sushi-hud.png` — Desktop 1280x720, Sushi: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-sushi-objectives.png` — Desktop 1280x720, Sushi: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-desktop-sushi-event-choice.png` — Desktop 1280x720, Sushi: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-bistro-hud.png` — Desktop 1280x720, Bistro: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-desktop-bistro-objectives.png` — Desktop 1280x720, Bistro: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-desktop-bistro-event-choice.png` — Desktop 1280x720, Bistro: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-picnic-hud.png` — VR stereo mirror (Quest 3 IWER), Picnic: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-picnic-objectives.png` — VR stereo mirror (Quest 3 IWER), Picnic: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-vr-picnic-event-choice.png` — VR stereo mirror (Quest 3 IWER), Picnic: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-bar-hud.png` — VR stereo mirror (Quest 3 IWER), Bar: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-bar-objectives.png` — VR stereo mirror (Quest 3 IWER), Bar: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-vr-bar-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bar: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-sushi-hud.png` — VR stereo mirror (Quest 3 IWER), Sushi: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-sushi-objectives.png` — VR stereo mirror (Quest 3 IWER), Sushi: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-vr-sushi-event-choice.png` — VR stereo mirror (Quest 3 IWER), Sushi: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-bistro-hud.png` — VR stereo mirror (Quest 3 IWER), Bistro: peripheral follow-up: timer upper-left, bars upper-right, pause-hint corner, subtitle low and action cards left/right; centre clear.
- `docs/fixes/hud-menu/peripheral-vr-bistro-objectives.png` — VR stereo mirror (Quest 3 IWER), Bistro: peripheral follow-up: objectives panel open centred in front; peripheral HUD/cards clear of it.
- `docs/fixes/hud-menu/peripheral-vr-bistro-event-choice.png` — VR stereo mirror (Quest 3 IWER), Bistro: peripheral follow-up: event choice cards in peripheral left/right columns; no event title/banner/countdown; centre clear.

## Peripheral HUD follow-up (VR first, then desktop)

- The central gaze cone (±22° horizontal, −15°…+18° vertical) is now kept clear while playing: timer (`az −32°, el +24°`), relationship bars (`+34°, +24°`), VR pause hint (top-left corner, `az −30°, el +33°`, scale 0.85, opacity 0.8), subtitle/speech block (`el −27°`, header strip still below −15°), notices above `+18°`, and the low-left notebook hint are all peripheral.
- Action cards and event choices moved from the central band to left/right peripheral columns around `±34°` azimuth and `−6°/−17°` elevation (over the table edge, readable and raycastable).
- The TASKS/objectives panel is the on-demand exception: centred in front at depth 1.25 m, opened only while the objective hold/palm gesture is active and cleared on release; other HUD elements do not overlap it.
- Pause `Menu 3D` remains modal and centred; all HUD/cards/hints hide while paused.
- VR HUD is no longer rigidly head-locked: `updateHudAnchor` eases the HUD anchor after the viewer with a 3° angular / 3.5 cm deadzone and exponential damping, so peripheral items can be glanced at without jitter; desktop keeps the established camera-local layout.
- `tools/game-qa/fixes/hud-menu.mjs` now computes per-eye angular bounds (azimuth/elevation) for every visible panel/card, fails if any non-objectives, non-pause element intersects the central cone, and asserts the objectives panel is centred (|az|, |el| ≤ 4°) when open. Overlap/FOV/viewport checks remain.
- New evidence: `docs/fixes/hud-menu/peripheral-vr-{bar,bistro,picnic,sushi}-{hud,objectives,event-choice}.png` and matching `peripheral-desktop-*.png` (plus refreshed `after-*` shots).

## Before: overlaps and announcements found

Evidence JSON: `docs/fixes/hud-menu/before-desktop-vr-observations.json` and `after-desktop-vr-observations.json` (desktop + emulated VR IWER Quest 3 stereo eye projections, 1280x720, per-eye NDC rectangles and angular bounds).

Desktop before:
- Action cards overlapped each other and (sushi) captions/speaker/mic; `Interagir` was clipped below the viewport in bar.
- Notebook hint overlapped `Interagir` in bar; speaker tab overlapped caption edge.
- `Menu 3D` overlapped caption/speaker/mic/relationship bars while cards remained underneath.
- Sushi QTE: objectives overlapped the qte timer and event choice cards.
- Event notices/cues showed `EVENTO · CACHORRO FEZ COCÔ`, `EVENTO · PEDIDO ERRADO`, `GARGALHADA NA MESA AO LADO`, `MOMENTO CRÍTICO` timer/title and `s para decidir` countdown.

VR before:
- Relationship bars overlapped objectives in bar/sushi/picnic; VR pause hint overlapped mic meter; notebook hint overlapped caption/speaker.
- Action cards projected off-screen, overlapped each other and clipped caption/mic/objectives; bistro relationship bars were outside view.
- Pause menu overlapped pause hint, mic meter and relationship bars; event choice/QTE cards overlapped hint/caption/mic/objectives.
- Same event notices/cues/countdowns as desktop.

## Original fix (commit a76605e) + peripheral follow-up

- Removed all event title/notice/flash/cue/QTE-timer rendering and on-screen countdowns from `src/date/venue.js` and `src/date/event-presentation.mjs`; `eventCueState()` always returns `null`. Menu choices, spoken reactions/subtitles, passive dog-poop and physical bird-heist behavior remain. `content/shared/events.json` and `unity/.../events.json` are byte-identical (`cmp`).
- Rebuilt HUD slots in `src/date/hud-layout.mjs`, `src/date/venue.js`, `src/main.js` around `DATE_HUD.centralCone` / `DATE_HUD.peripheral` and `peripheralPlacement()`, with lazy-follow VR anchor, centred on-demand objectives and modal pause menu.

## Tests changed

- `tests/event-presentation.test.mjs`: no event titles, `eventCueState()` null for every event/phase, no cue/notice/timer objects or strings in `venue.js`.
- `tests/date-hud-layout.test.mjs`: asserts `peripheralPlacement` exact azimuth/elevation, central-cone constants, peripheral panel angle bounds and action cards using peripheral side columns.
- New probe `tools/game-qa/fixes/hud-menu.mjs` (desktop + VR, optional `--xrinput hand`, `--report-only`).

## Verification

- `node tools/game-qa/fixes/hud-menu.mjs --dist dist --prefix after --modes desktop,vr` → 175 checks, 0 failed (includes central-cone, centred-objectives, overlap, viewport and no-event-title checks).
- VR hand input `--xrinput hand` on bar+picnic → 52 checks, 0 failed.
- `node tools/game-qa/bird-heist/run.mjs --dist dist --smoke --tests bird-heist.mjs` → smoke pass + recover/punish/escape pass (exit 0).
- `npm test` → 1336 pass, 0 fail.
- `npm run build` → passes.
