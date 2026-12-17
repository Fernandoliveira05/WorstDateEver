# World events: visible physical causes (VR evidence)

Captions (each image is a timestamped left-eye VR contact sheet from the seated player's head, HUD hidden, one row per venue, 13 timestamps from t = 0 to 9 s, dense around the contact; cause first, consequence after; the row title gives the head pitch and the glance toward the actor):

- `water_spill-vr-sequence.png` — a waiter walks in from behind the player's shoulder, stops beside the table (or, in the picnic, beside the glass on the blanket), puts a hand on the glass, flask or jug (a foot against the glass at the picnic) and bumps it; the cannon-es impulse tips it and the liquid pours out (bar, sushi, bistro, picnic).
- `wrong_order-vr-sequence.png` — a waiter carries a dish in from the periphery and sets it down on the table in front of the player (sushi, bistro).
- `loud_guest-vr-sequence.png` — the diner at the next table throws back their head and roars with laughter; the date reacts to it (bar, sushi).
- `bathroom_mishap-vr-sequence.png` — a hurried guest comes up at the date's end of the table and clips the olive-oil bottle with a hand (bistro) or the crate with a foot (picnic), which topples or hops off under physics.
- `dropped_menu-vr-sequence.png` — a passer-by stops at the side of the table with a hand on the edge (a foot against the sandwich at the picnic) and the menu is knocked into the air and falls off the table (bar, sushi, bistro, picnic); the timestamps are dense around the knock so the menu is seen leaving the table.
- `awkward_friend-vr-sequence.png` — the date's friend walks across the room from outside the view, up to the table, and stands facing the date (bar, sushi, bistro, picnic).

## Clearances (this revision)

Every cause actor now walks in from behind the player's shoulder (outside the ±50° cone), stops BESIDE the table or at its end, never between the player and the date and never inside the table, and reaches the prop with a short arm swing (a foot for props on the picnic blanket). The characters are stylised and short (about 1.4 m, arms about 0.35 m), so stand points are 0.26–0.5 m from the prop they reach.

Asserted live, sampled every tick of the whole sequence for all 17 venue/event combinations (`tools/game-qa/fixes/event-causes.mjs`):

- body joints (head, neck, torso, hips, legs, shoulders) at least 35 cm from the date's head and torso; hands at least 15 cm;
- body joints at least 55 cm from the player's head; hands at least 30 cm;
- no body joint below the clutter line inside the tabletop footprint plus 10 cm (a torso bowing over the table is allowed, only an arm or hand crosses the edge), and no body joint inside any furniture box;
- the hand (or foot) is on the target at contact (the probe reads the pose the player sees);
- the whole upper body (head, chest, hips, shoulders) stays inside the left-eye frustum from 0.4 s before contact to the end of the hold, and fills at most 85% of the frame height and 60% of its width.

Evidence camera: the seated head looks down at the table (12°–26° depending on the event) and glances toward the actor by at most 30° (a person turns to someone walking up). All cone assertions (actor and prop within ±50°) are measured from the straight-ahead seat, not from the glance. Dropped-menu props leave the table by hopping 8 mm clear first (cannon-es friction note below).

## What changed

- `src/date/event-causes.mjs` (new): per venue/event cause stages (actor lane, contact time, impulses), view-cone helpers, timeline.
- `src/date/venue.js`: events no longer pop in. A visible actor walks in from outside the ±50° forward cone (the player's seated head), makes contact, and only then the consequence follows: a cannon-es impulse on the prop (water spills through the real liquid runtime, no teleport), a real wrong-order dish carried and set down, a laugh, a friend that walks up. All event notices, cues and flashes are gone; the HUD layout is untouched.
- `src/date/director.mjs`: opt-in `qteLeadIn` — quick-time events (water_spill, dropped_menu, bathroom_mishap) open their slow-motion window when the cause makes contact (3 s) instead of at the instant the beat is scheduled. Choices, scoring and the state machine are unchanged.
- dog_poop and bird_heist are untouched.

## Physics note

cannon-es bounds its friction constraint by an impulse of μ·m·g (no dt), which cancels a few m/s of sideways speed in a single step for any resting prop, even one that is already separating. A prop that must fly off the table (menu, plate, crate) is therefore lifted 8 mm clear of the surface when the knock is applied; a cup that merely tips is not.

## Probe

`node tools/game-qa/fixes/event-causes.mjs --dist dist --out docs/fixes/event-causes` (one headless Chromium, emulated Quest 3 via `?xremu=1&perf&venue=...`). 404 checks over all 17 venue/event combos: 404 passed, 0 failed (`probe-results.json`). Per combo it asserts: actor enters from outside the cone (no pop-in); actor and affected object are inside ±50° at contact; the body does not move before contact; it then moves under cannon-es (peak speed, continuous steps, impulse timed at contact); water spill tips and loses water; menu leaves the table; dish rests on the table; laugh/friend motion; no event title text on screen.
