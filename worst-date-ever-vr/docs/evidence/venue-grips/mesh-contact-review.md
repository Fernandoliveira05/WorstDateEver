# Venue grip review

The before observations are from the contact sheets at `8e57e52`. The updated renderer measures signed fingertip distances to visible triangles in the prop frame. The old measurements used physics colliders, so the two sets of distances have different reference surfaces.

The table reports the worst result across both views and all hands for each prop. The gate checks penetration on all five fingertips and the gap on thumb and index for pinches or all five digits for wraps.

| Prop | Before | Updated pose | Penetration (mm) | Largest required gap (mm) | Result |
| --- | --- | --- | ---: | ---: | --- |
| sake cup | Index extended across the top. | Smaller side wrap, with the thumb and fingers closing around the cup. | 0.0 | 11.0 | Pass |
| sake flask | Hand held the teapot body. | Fingers close over the top arch, leaving the body clear. | 0.0 | 10.0 | Pass |
| chopsticks | Hand floated above the sticks. | Thumb and index close onto the sticks in a pickup pinch. | 0.0 | 13.3 | Pass |
| nigiri | Hand approached from beneath or beside the piece. | Top approach seats the pinch against the sushi. | 0.0 | 10.5 | Pass |
| beer bottle | Hand floated beside the bottle in angle B. | Fingers close around the bottle body. | 0.0 | 13.0 | Pass |
| beer bucket (two hands) | Both hands already supported the bucket. | Both hands close against the visible outer walls. | 0.0 | 13.5 | Pass |
| coxinha | Pinch closed beside the snack in angle B. | Thumb and index close against the snack from above. | 0.0 | 10.5 | Pass |
| water glass | Hand hovered over the rim in angle B. | Fingers follow the visible glass wall. | 0.0 | 11.7 | Pass |
| lemonade jug | Fingers crossed the glass body. | Primary grip wraps the side handle. Body zones remain available. | 0.0 | 11.8 | Pass |
| wine glass | Side hold was visually close. | The grip closes against the curved glass. | 0.0 | 12.8 | Pass |
| plate (rim pinch) | Index pointed toward the rim. | The edge grip curls the fingers at the plate rim. | 0.0 | 10.9 | Pass |
| bread basket | Side hold was visually close. | The hand seats against the basket wall. | 0.0 | 10.9 | Pass |
| menu | Hand supported the underside. | The closed menu is pinched at its edge. | 0.0 | 12.0 | Pass |
| picnic basket | Hand floated over the arch or just touched it. | Fingers close over the arch. | 0.0 | 10.1 | Pass |
| venue chair (two hands) | Both hands were near the seat edges. | Both hands seat on the visible chair at the sides of the seat. | 0.0 | 13.8 | Pass |

The menu render covers the closed menu edge. Its open reading animation uses a separate pose. The two-handed chair render uses dedicated seat zones. Tracked adaptive holds use the existing tracked-hand proxy.

[Per-view measurements](venue-grips-render.md) · [Raw per-digit data](venue-grips-render.json)

[Sushi](sushi-contact-sheet.png) · [Bar](bar-contact-sheet.png) · [Bistro](bistro-contact-sheet.png) · [Picnic](picnic-contact-sheet.png) · [Chair](chair-contact-sheet.png)
