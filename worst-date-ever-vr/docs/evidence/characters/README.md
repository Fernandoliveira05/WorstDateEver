# Character models and animation: evidence

Spec: `tools/character-spec.json`. Audit: `node tools/character-audit.mjs` (`npm run characters:audit`).
Fix: `node tools/normalize-characters.mjs` (`npm run characters:normalize`), run after any character export.
Enforced by `tests/character-spec.test.mjs` and `tests/face-contract.test.mjs`.

| Area | Before (open issues) | After |
|---|---:|---:|
| scale (skeleton height, real-world stature) | 23 | 0 (dog waived) |
| origin (soles at y=0, hips over the origin) | 9 | 0 |
| skeleton (hand + head end bones) | 12 | 0 |
| clips (missing clips, root motion, unplanted Walk) | 15 | 0 |
| grounding (standing clips lift/sink the soles) | 10 | 0 |
| materials (one human material response) | 56 | 0 |
| **total** | **124** | **0** |

- `audit-before.md` / `audit-after.md`: full per-character tables (`--rev 7a9bc50 --fit bbox` audits the old GLBs as the old runtime placed them).
- `lineup-before.png` / `lineup-after.png`: every human at runtime scale. Before, each bounding box (hair and hats included) was fitted to 1.68 m, so bodies on one shared skeleton differed by 8 %. After, the skeleton sets the scale: the same body for every man (Neck 1.08 m) and for every woman (Neck 1.01 m) on a rig; hair and hats add to the height.
- `walk-before.png` / `walk-after.png`: Walk cycle, legs only. Rows 1-2 use the venue rig: before, stiff legs swing from a fixed hip and a flat foot is never planted; after, the teammate gait is mapped onto the venue rig. Rows 3-4 are the teammate dates: before, the body leaves its origin tick (0.82 m of root motion per cycle, then it snaps back); after, the cycle stays in place.
- `park-walker-before.png` / `park-walker-after.png`, `park-feet.md`: built game, picnic venue, NPC feet probe (`tools/character-qa/venue-feet.mjs`). After the fix, the lowest vertex of every walker is at y = 0.000. The remaining gap of -2.1 to +4.4 cm is the park terrain under the walker lanes, because `venue.js` `updateActor` pins actors to y = 0. That is a navigation/terrain-sampling follow-up.
- `bistro-seated-before.png` / `bistro-seated-after.png`: seated extras at their new real heights. The seat IK still lands them on the chair pads.
- `staff-tray-carry.png`: `poseWaiter`'s tray carry on all four staff rigs, with `alignHand` working now that every rig has Index2/Pinky2.
