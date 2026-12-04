import { createDamageState, impactDamage } from './damage.mjs';
import { MATERIALS } from './profiles.mjs';

/** Routes the strongest contact on each pair to its affected components.
 * Flush after the physics step so effects can safely remove bodies or joints. */
export function createBreakables(events) {
  const receivers = new Map();
  const pending = [];

  events.on('impact', impact => {
    for (const [body, other, sign] of [[impact.bodyA, impact.bodyB, -1], [impact.bodyB, impact.bodyA, 1]]) {
      const receiver = receivers.get(body);
      if (!receiver || !receiver.isActive() || receivers.get(other)?.state === receiver.state) continue;
      // Debris inside its no-damage window cannot break another prop, so a
      // break does not cascade into the objects around it.
      if (other.userData?.noDamage) continue;
      const local = body.pointToLocalFrame(impact.point);
      for (const id of receiver.select(local, impact)) {
        const component = receiver.state.components.get(id)?.component;
        if (!component) continue;
        const material = component.material ?? receiver.material;
        const amount = impactDamage(component, {
          mass: body.mass, otherMass: other.mass, normalSpeed: impact.normalSpeed,
          impulse: impact.impulse, brittleness: MATERIALS[material]?.brittleness
        });
        if (amount > 0) pending.push({
          receiver, id, amount, impact: { ...impact, body, other, normal: impact.normal?.scale(sign) }
        });
      }
    }
  });

  function apply(receiver, id, amount, impact) {
    if (!receiver.isActive()) return;
    const change = receiver.state.apply(id, amount);
    if (!change) return;
    const component = receiver.state.components.get(id).component;
    const material = component.material ?? receiver.material;
    const payload = { objectId: receiver.objectId, component: id, material, point: impact.point, ...change };
    events.emit('damage', payload);
    if (change.stage > change.previousStage) receiver.onStage(payload, impact, component);
    if (change.stage === 2) events.emit('break', { ...payload, normalSpeed: impact.normalSpeed });
  }

  return {
    register(body, { profile, state = createDamageState(profile), objectId = body.userData.interactionId,
      material = body.material.name, isActive = () => true, select = () => ['body'], onStage }) {
      const receiver = { state, objectId, material, isActive, select, onStage };
      receivers.set(body, receiver);
      return (id, amount, impact) => apply(receiver, id, amount, impact);
    },
    flush() {
      for (const { receiver, id, amount, impact } of pending) apply(receiver, id, amount, impact);
      pending.length = 0;
    }
  };
}
