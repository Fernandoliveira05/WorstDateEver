/**
 * Per-substep force hook.
 *
 * cannon-es clears every body's force/torque at the end of each internal
 * step, and `world.step(fixed, dt, maxSubSteps)` may run 0, 1, 2 or 3 of them
 * per rendered frame. Forces added once per frame (before `world.step`) were
 * therefore applied to the first substep only: a 3-substep frame delivered a
 * third of the intended impulse, a 0-substep frame carried the force into the
 * next frame. Controllers that must act continuously (ragdoll muscles,
 * balance, hand anti-gravity) subscribe here instead and are called right
 * before every internal step, *before* the solver runs, so constraints and
 * contacts see the force exactly like gravity.
 *
 * Event: { type: 'substep', dt } on the world, before each `internalStep`.
 */
export const SUBSTEP_EVENT = 'substep';

const installed = new WeakSet();
const event = { type: SUBSTEP_EVENT, dt: 0 };

export function installSubstepEvent(world) {
  if (installed.has(world)) return world;
  installed.add(world);
  const internalStep = world.internalStep;
  world.internalStep = function substep(dt) {
    event.dt = dt;
    if (this.hasAnyEventListener?.(SUBSTEP_EVENT) ?? true) this.dispatchEvent(event);
    return internalStep.call(this, dt);
  };
  return world;
}

/** Subscribe `listener(dt)`; returns an unsubscribe function. */
export function onSubstep(world, listener) {
  installSubstepEvent(world);
  const handler = ({ dt }) => listener(dt);
  world.addEventListener(SUBSTEP_EVENT, handler);
  return () => world.removeEventListener(SUBSTEP_EVENT, handler);
}
