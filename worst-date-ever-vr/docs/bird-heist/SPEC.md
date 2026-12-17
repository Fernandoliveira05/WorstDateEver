# Pássaros Safados (bird heist at the boteco)

From the design sketches: during Luiza's date at the boteco (`bar` venue, persona `luiza`) — an open-air street bar with sky — a few birds hang around the bar table. One of them steals the beer bottle `bar-bottle` (node `Boteco_Garrafa_600_01`, glass, in `content/shared/boteco-layout.json`) and tries to fly away with it. The player gets a short window to react, by throwing something at the bird or slapping it. Whichever way they hit it, the result is the same: the bird is hit, drops the bottle, tumbles to the ground (ragdoll), and the bottle shatters on the bar floor/sidewalk. The bird gets back up and flies off. The date reacts to what the player was trying to do.

The heist happens only at the bar, never at the park picnic. The bird arrives from the open street side (clear of the facade, umbrellas and planters), lands on/near the bar table, steals the bottle from the ice bucket and flees into the street.

There is no on-screen event UI: no event title, notice, countdown or choice buttons. The event simply plays out in the world; the outcome comes only from physical actions and the date's spoken reaction line (with her normal speech subtitle) is the only UI.

## Update: ambient birds, fixed time, slow heist

- The three birds are in the bar from the first tick of the date (phase `ambient`): the thief on the far planter ledge, one companion on the near ledge, one on the sidewalk, all on the street side, looking around (Idle / Perch_Idle / Head_Turn cycle).
- The heist starts once per date at `BIRD_HEIST_AT_SECONDS` (90 s of date time, `src/date/bird-heist.mjs`). The module asks the director for the `bird_heist` beat (`openBeat`) only when no other beat is active and the beer is on the table. `bird_heist` is `scripted` in `events.json`: the random scheduler never rolls it.
- Slow pace (`HEIST_TIMING`): flight to the table 4.2 s, 1.4 s on the perch, hop 1.17 s, grab at 2.2 s, take-off at 2.8 s, lift 0.9 s, reaction window 8 s, flight 14 s. The beat's choice window is 30 s.
- If the date ends first the ambient birds fly off; mid-heist cancel restores a never-stolen bottle.
- Probe: `node tools/game-qa/fixes/bird-heist-ambient.mjs --dist dist` (evidence in `docs/fixes/bird-heist-ambient/`).

## Behaviour

1. **Arrive.** Two or three birds fly in from the street side (reuse the opening's bird model, clips and flight-path code) and land on or beside the bar table. Ambient, harmless.
2. **Steal.** One bird, the thief, hops to the bottle. It grabs the bottle's neck in its beak: the bottle becomes kinematic and follows a beak attachment point. The steal lasts at least 0.5 s.
3. **Flee.** The thief takes off with the bottle along a flight path that climbs away from the boteco into the street, slowly enough to be hit (it is carrying a 0.29 kg bottle). The reaction window is open while it flees, about 5 s.
4. **Hit (player).** Two player types, same physical result:
   - *recover*: the player goes for the bottle (grabs at it or throws to knock it loose to save it).
   - *punish*: the player goes for the bird (slaps it or throws a prop at it to hurt it).
   In the game the intent is inferred from what the player did: a hand reaching for the carried bottle, or a throw that hits the bottle, is *recover*; a slap or a throw that hits the bird's body is *punish*.
   Either way: the thief lets go of the bottle (it becomes a free cannon-es body again and falls, and the existing glass breakage in `venue-impacts.js` shatters it on landing), and the thief switches to a ragdoll: a small cannon-es body that tumbles to the ground with the wings limp. Only the hand that hit gets a haptic pulse; the QA path has no hand and pulses nothing.
5. **Recover and leave.** After 2–4 s on the ground the thief gets up (Takeoff clip) and flies away. All birds leave and are removed.
6. **Escape.** If the window closes with no hit, the thief flies off with the bottle and both disappear down the street. The bottle does not break; it stays hidden with no physics body for the rest of the date.
7. **The bottle stays gone.** A shattered bottle stays broken as the venue's shards for the rest of that date; the venue's restock logic never brings `bar-bottle` back. The bottle is restored only on venue teardown/restart, or when the event is cancelled before the steal completes.
8. **Date reaction** (`bird_heist` entry in `events.json`, persona `luiza`, venue `bar`, with lines in `event-feedback.mjs`):
   - `recover`: amused/touched that you went after the beer. Interest up a little.
   - `punish`: put off that you went for the bird. Interest down, awkwardness up.
   - `escaped`: laughing it off, "goodbye, beer". Awkwardness up.
   The event is marked `physicalOnly: true` (not `passive`, which would auto-resolve to `recover`): the director keeps resolving through `director.choose(...)` but the menu hides the choices, the presentation shows no title/notice/countdown, and the choice-window timeout still resolves to `escaped`.

## Debug hook (contract for the scene test)

Expose on the venue API, next to `dogEventQA`:

```js
const qa = window.__wde.date.active().birdHeistQA();
qa.start();      // open the director beat `bird_heist` now (no scheduler wait) and start the event; returns true
qa.state();      // { phase: 'idle'|'arrive'|'steal'|'flee'|'hit'|'ragdoll'|'recover'|'leave'|'done',
                 //   birds: number of bird actors in the scene,
                 //   thief: { position: [x,y,z] (world), ragdoll: boolean, holding: string|null } | null,
                 //   bottle: { id: 'bar-bottle', position: [x,y,z] (world), attached: boolean,
                 //             broken: boolean, present: boolean },
                 //   windowOpen: boolean,
                 //   outcome: null | 'recover' | 'punish' | 'escaped' }
qa.hit(intent);  // 'recover' | 'punish': hit the thief through the same code path a real hit uses; false if there is nothing to hit
```

Time only advances through `window.__wde.date.tick(dt)`; the event must be fully driven by that tick (no `setTimeout`, no wall-clock time). The director needs a way to open a specific beat on demand for the hook; add it without changing how scheduled events work.

## Scene tests

- `tools/game-qa/bird-heist/bird-heist.mjs` (run: `npm run build && node tools/game-qa/bird-heist/run.mjs --dist dist --smoke --tests bird-heist.mjs`; default query `?perf&venue=bar`)
- `tools/game-qa/bird-heist/closeup.mjs` renders four close-up stills (~0.8 m from the thief) to `docs/bird-heist/evidence/closeup-*.png`.

## Manual VR checklist

- The birds read as birds at bar-table distance on Quest (size, animation, not floating above the floor or clipping the facade/umbrellas).
- Grabbing at the carried bottle in VR counts as *recover*; slapping the bird or throwing a prop at it counts as *punish*.
- The thief is slow enough to hit with a thrown prop, but the moment still feels sudden.
- Hitting the bird gives a haptic pulse on the hitting hand only; the bottle shatter is audible and spatialized at the landing spot.
- The ragdoll tumble looks like a stunned bird, not a rigid box; it gets up and leaves cleanly.
- Frame rate holds on Quest during the event (no hitches when birds spawn or the bottle shatters).
- No event title/notice/countdown or bird_heist choice buttons appear; the date's line and face match the outcome.
- After the event the beer bottle is gone (broken shards or escaped), never restored during the same date.
