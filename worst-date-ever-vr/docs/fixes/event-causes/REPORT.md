# World events: visible physical causes (VR evidence)

Captions (each image is a timestamped left-eye VR contact sheet from the seated player's head, HUD hidden, one row per venue, t = 0 → 9 s; cause first, consequence after):

- `water_spill-vr-sequence.png` — a waiter walks in from the edge of the view, reaches for the glass/flask/jug/cup and bumps it; the cannon-es impulse tips it and the liquid pours out (bar, sushi, bistro, picnic).
- `wrong_order-vr-sequence.png` — a waiter carries a dish in from the periphery and sets it down on the table in front of the player (sushi, bistro).
- `loud_guest-vr-sequence.png` — the diner at the next table throws back their head and roars with laughter; the date reacts to it (bar, sushi).
- `bathroom_mishap-vr-sequence.png` — a hurried guest rushes past the table and clips a plate/bottle/crate, which slides or hops off under physics (bistro, picnic).
- `dropped_menu-vr-sequence.png` — a passer-by brushes the table, the menu is knocked into the air and falls off the edge (bar, sushi, bistro, picnic).
- `awkward_friend-vr-sequence.png` — the date's friend walks across the room from outside the view, up to the table, and stands facing the date (bar, sushi, bistro, picnic).

## What changed

- `src/date/event-causes.mjs` (new): per venue/event cause stages (actor lane, contact time, impulses), view-cone helpers, timeline.
- `src/date/venue.js`: events no longer pop in. A visible actor walks in from outside the ±50° forward cone (the player's seated head), makes contact, and only then the consequence follows: a cannon-es impulse on the prop (water spills through the real liquid runtime, no teleport), a real wrong-order dish carried and set down, a laugh, a friend that walks up. All event notices, cues and flashes are gone; the HUD layout is untouched.
- `src/date/director.mjs`: opt-in `qteLeadIn` — quick-time events (water_spill, dropped_menu, bathroom_mishap) open their slow-motion window when the cause makes contact (3 s) instead of at the instant the beat is scheduled. Choices, scoring and the state machine are unchanged.
- dog_poop and bird_heist are untouched.

## Physics note

cannon-es bounds its friction constraint by an impulse of μ·m·g (no dt), which cancels a few m/s of sideways speed in a single step for any resting prop, even one that is already separating. A prop that must fly off the table (menu, plate, crate) is therefore lifted 8 mm clear of the surface when the knock is applied; a cup that merely tips is not.

## Probe

`node tools/game-qa/fixes/event-causes.mjs --dist dist --out docs/fixes/event-causes` (one headless Chromium, emulated Quest 3 via `?xremu=1&perf&venue=...`). 236 checks over all 17 venue/event combos: 236 passed, 0 failed (`probe-results.json`). Per combo it asserts: actor enters from outside the cone (no pop-in); actor and affected object are inside ±50° at contact; the body does not move before contact; it then moves under cannon-es (peak speed, continuous steps, impulse timed at contact); water spill tips and loses water; menu leaves the table; dish rests on the table; laugh/friend motion; no event title text on screen.
