> **Superseded on 2026-11-30.** This document describes the rejected sensor/spring reaction layer. It is kept for history. The implemented system is documented in [npc-ragdoll-2026-11-30.md](npc-ragdoll-2026-11-30.md).

# NPC physical reaction QA — 2026-11-30

## Environment
- Venue: bistro (`?venue=bistro`)
- 98 bone-attached NPC colliders across the date scene.
- Camera moved in front of a visible NPC for the case captures.
- Browser: headless Chromium, 1280×720.
- No console exceptions during any case.

## Matrix

| Case | Target | Result |
| --- | --- | --- |
| Idle | — | baseline |
| Gentle tap | head | `head · tap` |
| Push | chest | `chest · push` |
| Slap | head | `head · slap` |
| Punch | head | `head · punch` |
| Punch | left arm | `shoulderL · punch` |
| Punch | left leg | `legL · punch` |
| Light object | chest | `chest · tap` |
| Heavy object | chest | `chest · punch` |
| Rapid consecutive | head + chest + shoulderR | three events, blended reaction |
| Knockdown | Head, heavy punch | Root tilt + drop, hold, spring recovery |
| Recovery | — | spring offsets returned to idle |

A heavy punch now triggers a procedural knockdown: the NPC root tilts ~55° and
drops ~0.39 m, holds, then springs back. This is a stylized partial ragdoll, not
a full collision ragdoll. Evidence: `docs/evidence/npc-qa/knockdown-sequence.png`.

The object cases use a synthetic Cannon body at the collider centre so the
intended body part can be isolated deterministically. The live game path uses
the same `objectImpact()` function for real thrown props; the hand path was
verified separately through `handContact()` with a swept hand, producing a
`shoulderR` event, a changed bone quaternion and recovery within ~300 ms.

## Evidence
- [Contact sheet](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/npc-qa/contact-sheet-cropped.png)
- Individual case images are in `docs/evidence/npc-qa/`.

## Limitations
- The screenshots are from a desktop browser, not a Quest headset. Haptics,
  tracking-loss filtering and controller latency are not visually verifiable here.
- The target is viewed from the bistro floor camera; reactions are localized and
  therefore subtle at this distance. The event log is the stronger assertion.
- No recorded voice barks; the existing impact/startle audio is used.
- Full ragdoll is intentionally disabled.
