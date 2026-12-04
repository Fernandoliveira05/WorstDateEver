const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function effectiveMass(a, b) {
  const inverse = (a > 0 ? 1 / a : 0) + (b > 0 ? 1 / b : 0);
  return inverse ? 1 / inverse : 0;
}

export function impactEnergy(mass, normalSpeed) {
  return .5 * mass * Math.max(0, normalSpeed) ** 2;
}

/** An impact at the reference speed supplies one health unit by default. */
export function impactDamage(component, { mass, otherMass, normalSpeed, impulse = 0, brittleness = .5 }) {
  const energy = impactEnergy(effectiveMass(mass, otherMass), normalSpeed);
  const threshold = component.energyJ ?? impactEnergy(mass, component.threshold);
  const energyRatio = energy / Math.max(threshold, 1e-6);
  const impulseRatio = component.impulseNs > 0 ? impulse / component.impulseNs : 0;
  const severity = Math.max(energyRatio, impulseRatio);
  const minimum = component.minimumRatio ?? .23;
  if (severity < minimum) return 0;
  // Brittle materials preserve a smaller share of subcritical impacts.
  return severity < 1 ? severity ** (.8 + brittleness) : severity;
}

export function createDamageState(profile) {
  const components = new Map(profile.components.map(component => [component.id, {
    component, damage: 0, stage: 0
  }]));
  const health = Math.max(profile.health, 1e-6);
  return {
    components,
    apply(id, amount) {
      const state = components.get(id);
      if (!state || state.stage === 2 || !(amount > 0)) return null;
      const previousStage = state.stage;
      const damage = clamp(state.damage + amount, 0, health);
      const applied = damage - state.damage;
      state.damage = damage;
      state.stage = damage >= health ? 2 : damage >= health * (state.component.crackAt ?? .42) ? 1 : 0;
      return { amount: applied, stage: state.stage, previousStage };
    }
  };
}
