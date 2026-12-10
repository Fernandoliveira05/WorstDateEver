# Liquid tint: liquid colour must live inside the glass

> **Superseded.** The shell-tint and inner-glass parts of this change were
> reverted in `c334124`: they made the authored Cantina bottle look worse and
> did not fix the real problem. The floating drink came from a base-vs-centre
> origin mismatch; see [../wine-fit/README.md](../wine-fit/README.md). The
> 15%-white surface cap introduced here was kept in the replacement fix.

Branch: `fix/liquid-tint`

## What was wrong

On the Quest, the imported bottles read as a solid block of drink colour. The
glass above the fill level was coloured too, so there was no clear neck and no
waterline: the whole vessel looked stained.

The imported vessels bake their colour into the mesh **vertex colours**, and the
see-through shell code cloned the material without dropping them:

```js
const copy = material.clone();
copy.transparent = true;
copy.opacity = profile.shellOpacity;
// vertexColors stayed true
```

For the beer bottle the glass mesh is uniformly amber (`0.195, 0.048, 0.007` in
the GLB), for the sake bottle it is dark brown, and so on. At `shellOpacity`
0.5-0.55 that bake covers the whole bottle, including the neck, and the dynamic
liquid volume inside cannot be told apart from the glass. The surface cap also
mixed 62% white, so what little surface was visible read as foam rather than
the drink.

The Cantina bottles are a second case: their GLB only models the neck/shoulder
as glass and bakes the body into the liquid. At a partial fill the empty body
had no wall at all, leaving a hole above the liquid after the tint was removed.

## Fix

1. **Shell is glass only.** `liquid-runtime.mjs` now clears
   `vertexColors` on the cloned shell, uses the authored `shellColor` (or
   white), and the five heavily tinted bottle profiles use a pale `shellColor`
   at `shellOpacity` 0.34 instead of 0.5-0.55. The liquid volume alone carries
   the drink colour; the glass above stays clear/pale.
2. **Surface keeps the drink colour.** `liquid-shader.mjs` lerps the cap only
   15% toward white (was 62%); the meniscus band still adds the bright rim.
   The result: dark wine has a wine-coloured surface, not a white disk.
3. **Empty body gets a glass wall.** Profiles with `innerGlass: true` (the two
   Cantina wine bottles, olive oil and vinegar) draw the same interior lathe
   again above the fill line as a faint clear wall, clipped below the surface
   and with `depthWrite: false`. This closes the hole that the baked-body GLBs
   leave at partial fill without changing spherical glasses.
4. **QA access.** `createSceneLiquids` mirrors the live fill state onto the
   venue prop and exposes the vessel map on the `Table props` group, matching
   the bedroom `prop.liquid` API.

## Evidence

All captures use a 50% fill (the bar beer bottle uses the same 0.377 L as the
authored setup), a side camera and a 60-degree-from-above camera, against a
neutral background. Left/right composites are before/after at identical camera
poses.

| Vessel | Composite |
| --- | --- |
| Bar beer bottle (acceptance) | [compare-bar-beer-bottle.png](compare-bar-beer-bottle.png) |
| Bistro wine bottle | [compare-bistro-wine-bottle.png](compare-bistro-wine-bottle.png) |
| Bistro wine glass | [compare-bistro-wine-glass.png](compare-bistro-wine-glass.png) |
| Sushi sake bottle | [compare-sushi-sake-bottle.png](compare-sushi-sake-bottle.png) |
| Bedroom water bottle | [compare-bedroom-water-bottle.png](compare-bedroom-water-bottle.png) |

Individual frames:

- `bar-beer-bottle-side-{before,after}.png`, `bar-beer-bottle-above-60-{before,after}.png`
- `bistro-wine-bottle-{side,above-60}-{before,after}.png`
- `bistro-olive-oil-{side,above-60}-{before,after}.png`
- `bistro-wine-glass-{side,above-60}-{before,after}.png`
- `sushi-sake-bottle-{side,above-60}-{before,after}.png`
- `bedroom-water-bottle-{side,above-60}-{before,after}.png`
- `bedroom-alcohol-bottle-{side,above-60}-{before,after}.png`
- `bedroom-mug-{side,above-60}-{before,after}.png`

`measurements-{before,after}.json` records every camera, fill and file. The
before build was `origin/main` plus only the non-visual QA accessor from step 4.

## Verification

- `npm test`: 819 tests, 818 pass, 0 fail, 1 skipped.
- `WDE_QA_DIST=dist-liquid WDE_QA_NUMBERS_ONLY=1 node tools/game-qa/liquid-containment.mjs`:
  `{ "saved": [], "failures": [] }` — upright and 60-degree rims keep the
  surface inside the vessel.
- `tools/game-qa/liquid-tint.mjs` regenerates the evidence:
  `WDE_QA_DIST=dist-liquid WDE_QA_TAG=after node tools/game-qa/liquid-tint.mjs`.

## Still needs a Quest check

- Beer bottle on the bar table: confirm the pale shell does not look frosted in
  the headset's direct sunlight, and that the amber fill reads at arm's length.
- Cantina wine bottle: the new inner wall is faint by design; check the
  shoulder/neck transition at Quest brightness.
- Sake bottle: it is a glazed bottle made see-through to show the pour; confirm
  the paler shell still matches the intended material.
- Tilt and pour on the picked-up bottles: the containment run is numeric, but
  the surface stiffness/meniscus under fast wrist motion is a headset feel
  check.
