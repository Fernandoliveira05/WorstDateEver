> **Superseded on 2026-11-30.** This document describes the rejected sensor/spring reaction layer. It is kept for history. The implemented system is documented in [npc-ragdoll-2026-11-30.md](npc-ragdoll-2026-11-30.md).

# Systemic NPC contact and reaction layer — 2026-11-30

## Architecture
`src/date/npc-physical.mjs` is the shared contact system for date actors and
ambient NPCs:

- 14 cheap sphere colliders per visible NPC, attached to head, neck, chest,
  abdomen, pelvis, shoulders, elbows, hands, upper legs and knees.
- Collider centres are refreshed from the animated skeleton every tick.
- Hands are swept from their previous position to the current position; thrown
  Cannon bodies are swept from `position - velocity * dt` to `position`.
- A central impact record stores actor, body part, point, direction, impact
  kind and intensity. No NPC-specific collision script is required.
- Per-actor profiles control sensitivity, patience and tolerance; the date uses
  the persona profile and the other actors use the guest profile.
- Per-bone spring-damper offsets are layered after the animation mixer and decay
  back to the animated pose. Head, chest, arms and pelvis respond by body group.
- Strong impacts add a temporary root stagger and startle gesture; nearby NPCs
  turn/react as witnesses.
- Repeated date hits feed the existing `impact_light`/`impact_hard` social
  reactions, so relationship state and date willingness are preserved.
- Hand impacts trigger XR haptics through the existing controller source when
  the actuator is available.

## Integration
- `createVenue` creates one system per date scene from the loaded actors, props
  and persona.
- `handContact` always feeds the physical hand sweep, including while pinching.
- Cannon body collisions first ask the system for a localised body hit; the old
  head/torso fallback remains for objects that do not intersect a proxy.
- The system is disposed with the venue; it owns no global listeners.

## Verification
- `npm test`: 144/144 passing.
- Production build succeeds.
- Headless Chromium smoke test: 98 body colliders in a bistro scene; simulated
  left-hand sweep produced an impact event on `shoulderR`, changed the bone
  quaternion, and the spring restored the head within 300 ms. No console errors.

## Limitations
- Collider radii are authored approximations; no per-character anatomical bake.
- Full ragdoll is intentionally not used. High-speed hands are capped and the
  reaction is localised to avoid destabilising navigation.
- Quest 3 hand/controller haptic behaviour and latency still require hardware
  validation.
- NPC verbal barks are currently the existing impact/startle audio; no new
  recorded voice lines were added.
