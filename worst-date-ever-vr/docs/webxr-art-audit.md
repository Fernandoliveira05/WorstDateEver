# WebXR environment and prop review

This pass uses the supplied convenience-store image as an art-direction reference for clear silhouettes, concentrated saturated colors, legible signs, and objects on the front, sides, and rear of the player. The bedroom, night corridor, park picnic, sushi room, bistro, bar, and street viewed from the bedroom were reviewed in the A-Frame build.

## Sourced art in use

| Area | Change | In-game behavior |
| --- | --- | --- |
| Bedroom | Kenney ceiling fan and shelf plant, CreativeTrio headphones | The existing pull cord toggles the separate imported blade meshes. The potted plant and headphones use the bedroom physics and grip system. |
| Night corridor | Kenney inset-panel door on each side room | The handles use the original touch and ray response for locked doors. The dark finish and vending-machine lighting remain part of the scene. |
| Street | Two Kenney houses and two commercial buildings | Fixed façades visible from the window. Porch and road space, traffic, pedestrians, and night windows are separate scene elements. |
| Picnic | Kay Lousberg's crate of produce and re-staged park dressing | The crate at the blanket is a loose prop. The kiosk crates are part of the distant display. Existing basket, blanket, kombucha, and sandwich keep their grip and mechanism definitions. |
| Sushi | Quaternius floorboards, shoji, lattice, shelf walls, doors, counter, stools, and food from the Modular Sushi Restaurant Kit. The paper lantern is a previously imported asset. | The sushi pieces and ramen use the same pick-up, movement, release and re-grab paths as the place settings. The door leaves retain the scripted venue events and support manual selection. |
| Bistro | Sourced windows, wall panels, tiled floor, sideboard, tabletop towel and sauce, and storefronts outside the windows | The towel and sauce are loose props. The windows and dining-room structure are fixed. |
| Bar | Sourced wall panels, windows, bar counter, tabletop mustard, and exterior façades | The tabletop condiment is a loose prop. The service counter has a solid collider. |

The [source manifest](../content/shared/sourced-assets.json) includes a publisher page, creator, license, and SHA-256 for each newly downloaded file. The four earlier picnic props also have their published source and upstream hash linked from the [hand QA manifest](../assets/hand-qa/manifest.json). Only files used by these scenes were copied from the candidate downloads.

The new models come from Quaternius, Kenney, CreativeTrio, and Kay Lousberg. [Modular Sushi Restaurant Kit](https://poly.pizza/bundle/Modular-Sushi-Restaurant-Kit-LJZrZsNPM7), [Building Kit](https://poly.pizza/bundle/Building-Kit-HMVCsp80XU), [Furniture Kit](https://poly.pizza/l/NoG1sEUD1z), [City Kit](https://poly.pizza/bundle/City-Kit-0CkvGrBJ0u), [Suburban Houses Pack](https://poly.pizza/bundle/Suburban-Houses-Pack-dZQwy8vcDv), [Headphones](https://poly.pizza/m/PSsWSIAYIL), [Restaurant Bits](https://poly.pizza/bundle/Restaurant-Bits-ejkcnWf78Q).

## Coverage and open items

- The model fitting test checks rotated assets against their authored bounds. The production JavaScript build uses the same loader and provenance-checked files as the browser inspection.
- Browser probes pick up, move, and release 18 date props twice, switching hand identifiers, and exercise both hand identifiers on the new plant and headphones. This verifies object selection and movement through the game runtime.
- The camera set covers the front, reverse, side, and tabletop views of the four dates. It includes the bedroom, corridor, and building façades. The isolated model sheets cover three views of each of the 26 newly downloaded GLBs. The seven new tabletop props also have both left- and right-hand screenshots taken with the existing avatar and simulated input.
- The existing hands, bed, phone mechanics, character rigs, and soft objects are outside the replacement edits. Further candidates are needed for remaining authored assets, including the bedroom shell and doors, fan-cord hardware, the vending machine shell, menu and food-service artwork, park paths, exterior vegetation, and the bar ceiling. Asset dependencies of the original bedroom export require review before swapping the remaining mesh batches.
- Manual Meta Quest testing, independent review of finger contact, and whole-catalog art approval remain open. Fixed architecture uses fixed collision or scripted motion as appropriate.
