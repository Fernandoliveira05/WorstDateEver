export function createInteractionEvents() {
  const listeners = new Map();
  return {
    on(type, listener) {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set);
      set.add(listener);
      return () => set.delete(listener);
    },
    emit(type, detail) {
      const set = listeners.get(type);
      if (set) for (const listener of [...set]) listener(detail);
    }
  };
}

/** Capture approach speed before the solve and the normal impulse after it. */
export function observeImpacts(world, events, { minimumSpeed = .3, accept = null } = {}) {
  const candidates = new Map();
  const keyFor = (a, b) => `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
  function capture({ contact }) {
    const { bi: bodyA, bj: bodyB } = contact;
    const normalSpeed = contact.getImpactVelocityAlongNormal();
    if (normalSpeed < minimumSpeed) return;
    const key = keyFor(bodyA, bodyB);
    if (normalSpeed <= (candidates.get(key)?.normalSpeed ?? 0)) return;
    candidates.set(key, {
      impulse: 0, bodyA, bodyB, normalSpeed,
      materials: [bodyA.material?.name ?? null, bodyB.material?.name ?? null],
      point: bodyA.position.vadd(contact.ri), normal: contact.ni.clone()
    });
  }
  world.addEventListener('postStep', () => {
    if (!candidates.size) return;
    for (const contact of world.contacts) {
      const hit = candidates.get(keyFor(contact.bi, contact.bj));
      if (hit && contact.enabled) hit.impulse += Math.max(0, contact.multiplier) * world.dt;
    }
    for (const event of candidates.values()) if (!accept || accept(event, world.time)) events.emit('impact', event);
    candidates.clear();
  });
  return body => body.addEventListener('collide', capture);
}

export function hapticPulse(profile, type, intensity = 1) {
  const haptic = profile?.modules.HapticProfile;
  const level = haptic?.[type] ?? .2;
  return { amount: Math.max(0, Math.min(1, level * intensity)),
    duration: Math.max(16, Math.min(75, (type === 'resistance' ? 4000 : 2200) / (haptic?.frequencyHz ?? 70))) };
}
