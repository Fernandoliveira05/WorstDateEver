/**
 * Venue doors are real hinges, but most of their motion is scripted: the
 * entrance swings open whenever the date or a guest is near it and the
 * restroom door opens for the guest's bathroom trip. Every one of those
 * swings re-turned the knob and re-engaged the latch, so a guest standing by
 * the entrance produced a click every second or two (32 knob/latch one-shots
 * in 40 s at the sushi bar with nobody touching anything).
 *
 * This gate sits between the venue mechanisms and the interaction event bus.
 * Door joint events only reach the audio when the player touched that door
 * recently (push, handle grab, press). Scripted motion stays silent; the
 * story beats that need a door sound (friend arrives, date leaves) play their
 * own cue. The bedroom does not use this gate.
 */
export const VENUE_DOOR_PREFIX = 'venue-door';

export function createVenueDoorAudioGate(events, {
  now = () => 0, playerWindowS = 3.5, isDoor = id => typeof id === 'string' && id.startsWith(VENUE_DOOR_PREFIX)
} = {}) {
  const touchedAt = new Map();
  const audible = new Set();
  const stats = { passed: 0, muted: 0 };

  const recentlyTouched = id => now() - (touchedAt.get(id) ?? -Infinity) <= playerWindowS;

  function emit(type, detail) {
    if (type === 'joint' && isDoor(detail?.objectId)) {
      const key = `${detail.kind ?? 'hinge'}:${detail.objectId}`;
      if (!recentlyTouched(detail.objectId)) {
        stats.muted++;
        // A creak loop that was playing when the player let go fades out on a
        // still event instead of hanging at its last level.
        if (audible.delete(key))
          events.emit(type, { ...detail, velocity: 0, limitHit: false, moment: null });
        return;
      }
      audible.add(key);
      stats.passed++;
    }
    events.emit(type, detail);
  }

  return {
    events: { on: (...args) => events.on(...args), emit },
    /** The player pushed, grabbed or pressed this door. */
    touch(objectId) { if (objectId) touchedAt.set(objectId, now()); },
    stats
  };
}
