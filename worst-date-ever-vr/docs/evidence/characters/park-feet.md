# Park NPC foot grounding (runtime probe)

node tools/character-qa/venue-feet.mjs <dist> <out> picnic — built game, headless, the date ticked at 30 Hz between samples.
feetY = lowest skinned vertex (world), groundY = park terrain under the actor (raycast on ParkStatic), gap = feetY - groundY.
The actor root is pinned at y = 0 by venue.js updateActor, so after the clip fix the remaining gap is the terrain height.

## Before (dist from 7a9bc50)

| sample | actor | x | z | feetY | groundY | gap | height |
|---|---|---:|---:|---:|---:|---:|---:|
| 0 | Venue actor 0 | 6.84 | 4.62 | -0.004 | 0.017 | -0.021 | 1.675 |
| 0 | Venue actor 1 | -5.14 | -2.82 | -0.007 | -0.009 | 0.002 | 1.677 |
| 0 | Venue actor 2 | 1.07 | -3.08 | -0.018 | 0.001 | -0.02 | 1.691 |
| 0 | Venue actor 3 | -6.16 | -3.72 | -0.019 | -0.009 | -0.01 | 1.69 |
| 0 | Venue actor 4 | 4.38 | -3 | -0.008 | 0.014 | -0.022 | 1.674 |
| 1 | Venue actor 0 | 1.92 | -1.1 | 0 | 0.007 | -0.007 | 1.655 |
| 1 | Venue actor 1 | -5.14 | -2.84 | -0.007 | -0.009 | 0.002 | 1.682 |
| 1 | Venue actor 2 | 1.62 | -3.08 | -0.019 | 0.002 | -0.021 | 1.692 |
| 1 | Venue actor 3 | -6.71 | -3.72 | -0.02 | -0.01 | -0.01 | 1.691 |
| 1 | Venue actor 4 | 4.38 | -3.09 | -0.008 | 0.014 | -0.022 | 1.68 |
| 2 | Venue actor 0 | 0.6 | -1.1 | 0 | 0.002 | -0.002 | 1.657 |
| 2 | Venue actor 1 | -5.14 | -2.83 | -0.007 | -0.009 | 0.002 | 1.678 |
| 2 | Venue actor 2 | 4.71 | -3.08 | -0.037 | 0.016 | -0.054 | 1.71 |
| 2 | Venue actor 3 | -9.75 | -3.72 | -0.037 | -0.023 | -0.013 | 1.708 |
| 2 | Venue actor 4 | 4.38 | -3.09 | -0.008 | 0.014 | -0.022 | 1.68 |
| 3 | Venue actor 0 | -2.82 | 1.65 | 0 | -0.025 | 0.024 | 1.639 |
| 3 | Venue actor 1 | -5.14 | -2.83 | -0.007 | -0.009 | 0.002 | 1.679 |
| 3 | Venue actor 2 | 8.71 | -3.08 | -0.021 | 0.021 | -0.042 | 1.694 |
| 3 | Venue actor 3 | -13.8 | -3.72 | -0.019 | -0.045 | 0.026 | 1.691 |
| 3 | Venue actor 4 | 4.38 | -3.09 | -0.008 | 0.014 | -0.022 | 1.68 |

## After

| sample | actor | x | z | feetY | groundY | gap | height |
|---|---|---:|---:|---:|---:|---:|---:|
| 0 | Venue actor 0 | 6.84 | 4.71 | -0.004 | 0.017 | -0.021 | 1.765 |
| 0 | Venue actor 1 | -5.16 | -2.85 | 0 | -0.009 | 0.009 | 1.632 |
| 0 | Venue actor 2 | 1.02 | -3.1 | 0 | 0.001 | -0.001 | 1.608 |
| 0 | Venue actor 3 | -6.03 | -3.72 | 0 | -0.009 | 0.009 | 1.696 |
| 0 | Venue actor 4 | 4.32 | -2.99 | 0 | 0.014 | -0.014 | 1.623 |
| 1 | Venue actor 0 | 2.42 | -1.1 | -0.001 | 0.008 | -0.009 | 1.741 |
| 1 | Venue actor 1 | -5.16 | -2.86 | 0 | -0.009 | 0.009 | 1.637 |
| 1 | Venue actor 2 | 1.54 | -3.08 | 0 | 0.002 | -0.002 | 1.616 |
| 1 | Venue actor 3 | -6.55 | -3.72 | 0 | -0.009 | 0.009 | 1.705 |
| 1 | Venue actor 4 | 4.32 | -3.08 | 0 | 0.014 | -0.014 | 1.629 |
| 2 | Venue actor 0 | 0.76 | -1.1 | 0 | 0.003 | -0.003 | 1.754 |
| 2 | Venue actor 1 | -5.16 | -2.85 | 0 | -0.009 | 0.009 | 1.633 |
| 2 | Venue actor 2 | 4.59 | -3.1 | 0 | 0.015 | -0.016 | 1.632 |
| 2 | Venue actor 3 | -9.6 | -3.72 | 0 | -0.023 | 0.022 | 1.72 |
| 2 | Venue actor 4 | 4.32 | -3.08 | 0 | 0.014 | -0.014 | 1.629 |
| 3 | Venue actor 0 | -2.81 | 1.62 | 0 | -0.025 | 0.025 | 1.727 |
| 3 | Venue actor 1 | -5.16 | -2.86 | 0 | -0.009 | 0.009 | 1.634 |
| 3 | Venue actor 2 | 8.62 | -3.08 | 0 | 0.021 | -0.021 | 1.616 |
| 3 | Venue actor 3 | -13.6 | -3.72 | 0 | -0.044 | 0.044 | 1.72 |
| 3 | Venue actor 4 | 4.32 | -3.08 | 0 | 0.014 | -0.014 | 1.629 |

