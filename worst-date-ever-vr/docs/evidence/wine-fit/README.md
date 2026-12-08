# Wine fit: the bottle, the glass and the drink share one origin

Branch: `fix/wine-fit`

## What was wrong

The Cantina live props (the wine bottle, the wine glass, the olive oil, the
lemonade jug and every other bistro prop) are exported with their **origin at
the base**. `cantina.js` zeroed the authored node position and the venue then
placed the prop group, its physics body and its liquid profile around the
**bounding-box centre**. The result was a half-height split:

- The visual floated half a prop above the table (`propGroup.y = table + h/2`
  while the mesh base stayed at `propGroup`).
- The drink, authored in centre coordinates, sat half a prop below the glass.
  The wine bottle showed a red cylinder hanging under the bottle, and the wine
  glass held its wine around the stem instead of in the bowl.

The previous `fix/liquid-tint` attempt changed the shell colour and added an
inner glass wall. That made the authored bottle look worse and was reverted in
`c334124`; it never addressed the origin mismatch. The reverted commit also
changed the meniscus cap from 62% white to 15% white, which was the right part
of that change: the cap is the drink, not foam. It is re-applied here on its
own.

## Fix

1. **Re-centre the live prop visual.** `centrePropNode()` in
   `src/date/cantina.js` subtracts the bounding-box centre from the node
   position after zeroing the authored transform. The visual base now rests on
   the support the layout authored, the physics body sits on the same centre
   and the liquid profile (already centre-based) lines up with the glass.
2. **Keep the drink colour in the surface.** `liquid-shader.mjs` mixes the
   cross-section only 15% toward white (was 62%), so red wine, olive oil and
   beer get their own colour on the surface; the meniscus band still adds the
   bright rim.
3. **Audit in the same frame.** `tools/liquid-audit/audit.mjs` now mirrors the
   re-centre for Cantina nodes (`centerNode`), so the inner-wall fixture is
   measured in the frame the renderer actually uses.
4. **Regression guard.** `tests/cantina.test.mjs` checks that a base-anchored
   prop becomes centred with base and top symmetric about the origin.

## Evidence

Player-eye close-up of the bistro table, same camera, before/after:

| Before | After |
| --- | --- |
| [bistro-table-before.png](bistro-table-before.png) | [bistro-table-after.png](bistro-table-after.png) |

Isolated 50% fills, same camera:

| Vessel | Before | After |
| --- | --- | --- |
| Wine bottle | [bistro-wine-bottle-side-before.png](bistro-wine-bottle-side-before.png) | [bistro-wine-bottle-side-after.png](bistro-wine-bottle-side-after.png) |
| Wine glass | [bistro-wine-glass-side-before.png](bistro-wine-glass-side-before.png) | [bistro-wine-glass-side-after.png](bistro-wine-glass-side-after.png) |

Runtime probe of the player table (world Y, metres):

| Prop | Before visual | After visual | Liquid (after) |
| --- | --- | --- | --- |
| `cantina-wine-bottle` | 0.9307 .. 1.2583 (floating) | 0.7670 .. 1.0945 | 0.7680 .. 1.0808 |
| `cantina-wine-glass` | 0.8695 .. 1.0720 (floating) | 0.7670 .. 0.9720 | 0.8765 .. 0.9695 |
| `cantina-olive-oil` | 0.8660 .. 1.0580 (floating) | 0.7730 .. 0.9650 | 0.7740 .. 0.9350 |

The bistro table top is 0.767 m, so the after base sits exactly on the support
and the wine stays inside the glass.

## Verification

- `npm test`: 843 tests, 842 pass, 0 fail, 1 skipped.
- `WDE_QA_DIST=dist-probe WDE_QA_NUMBERS_ONLY=1 node tools/game-qa/liquid-containment.mjs`:
  `{ "saved": [], "failures": [] }` for the bistro, sushi, boteco and park
  vessels, upright and at 60 degrees.
- `node tools/wine-fit/probe.mjs bistro` records the world boxes above.
- `node tools/wine-fit/table-eye.mjs <dist> <out.png>` reproduces the player-eye
  frames.

## Still needs a Quest check

- The bottle now sits on the table and the wine fills the shoulder; confirm at
  arm's length that the darker 15% cap does not look flat under the tinted
  shell.
- The same re-centre moves every bistro prop down by half its height. Spot-check
  the bar glass and tiramisu on their shelf and the cutlery on the tablecloth
  in the headset.
